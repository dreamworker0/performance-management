/**
 * useSettings — 기관 설정 상태 관리 + 비즈니스 로직
 * Settings에서 추출된 커스텀 훅
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from './useAuth';
import { useToast } from './useToast';
import { useConfirm } from './useConfirm';
import { getCustomHolidays, addCustomHoliday, deleteCustomHoliday } from '../lib/firestore';
import { getMyOrganization, updateMyOrganization, regenerateInviteCode } from '../lib/api/organizations';
import { fetchPublicHolidays, groupHolidaysByMonth } from '../lib/holidayApi';
import { formatDateKr } from '../lib/dateUtils';
import { formatPhoneNumber } from './useOrgApplication';
import type { Organization } from '../types/organization';
import type { CustomHoliday } from '../types/holiday';

interface SettingsForm {
    name: string;
    adminEmail: string;
    address: string;
    phone: string;
    approvalLine: { title: string }[];
    hideApprovalLine: boolean;
    requireReservationApproval: boolean;
}

interface HolidayForm {
    date: string;
    name: string;
}

export default function useSettings() {
    const { userData } = useAuth();
    const { showToast } = useToast();
    const { confirm } = useConfirm();
    const [org, setOrg] = useState<Organization | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [success, setSuccess] = useState(false);
    const [form, setForm] = useState<SettingsForm>({
        name: '',
        adminEmail: '',
        address: '',
        phone: '',
        approvalLine: [{ title: '담당' }, { title: '팀장' }],
        hideApprovalLine: false,
        requireReservationApproval: false,
    });

    // 공휴일 관리 상태
    const [holidayYear, setHolidayYear] = useState(new Date().getFullYear());
    const [customHolidays, setCustomHolidays] = useState<CustomHoliday[]>([]);
    const [holidayForm, setHolidayForm] = useState<HolidayForm>({ date: '', name: '' });
    const [addingHoliday, setAddingHoliday] = useState(false);
    const [publicHolidays, setPublicHolidays] = useState<Record<string, { date: string; name: string }[]>>({});

    const orgId = userData?.organizationId;

    useEffect(() => {
        if (!orgId) {
            setLoading(false);
            return;
        }
        const fetch = async () => {
            try {
                // 기관 정보 정본은 PG(REST) — 공휴일 서브컬렉션만 Firestore 유지 (2026-07-06 이관)
                const [data, holidays] = await Promise.all([
                    getMyOrganization(),
                    getCustomHolidays(orgId),
                ]);
                if (data) {
                    const orgData = data as unknown as Organization;
                    setOrg(orgData);
                    setForm({
                        name: orgData.name || '',
                        adminEmail: orgData.adminEmail || '',
                        address: orgData.address || '',
                        phone: formatPhoneNumber(orgData.phone || ''),
                        approvalLine: (orgData.approvalLine && orgData.approvalLine.length > 0)
                            ? orgData.approvalLine
                            : [{ title: '담당' }, { title: '팀장' }],
                        hideApprovalLine: orgData.hideApprovalLine ?? false,
                        requireReservationApproval: orgData.requireReservationApproval ?? false,
                    });
                }
                setCustomHolidays(holidays as CustomHoliday[]);
            } catch (err) {
                console.error('기관 정보 로드 실패:', err);
            } finally {
                setLoading(false);
            }
        };
        fetch();
    }, [orgId]);

    useEffect(() => {
        let cancelled = false;
        const loadHolidays = async () => {
            try {
                const map = await fetchPublicHolidays(holidayYear);
                if (!cancelled) setPublicHolidays(groupHolidaysByMonth(map));
            } catch (err) {
                console.error('공휴일 로드 실패:', err);
            }
        };
        loadHolidays();
        return () => { cancelled = true; };
    }, [holidayYear]);

    const filteredCustomHolidays = useMemo(() => {
        return customHolidays
            .filter(h => h.date?.startsWith(String(holidayYear)))
            .sort((a, b) => a.date.localeCompare(b.date));
    }, [customHolidays, holidayYear]);

    const handleSave = useCallback(async (e?: React.FormEvent | null, overrides?: Partial<SettingsForm>) => {
        if (e) e.preventDefault();
        if (!orgId) return;
        setSaving(true);
        const targetData = { ...form, ...overrides };
        try {
            // 서버(PATCH /organizations/me)가 PG 갱신 + Firestore 미러를 함께 처리한다
            // — 기관 정보 쓰기의 단일 창구. (과거 Firestore만 갱신해 REST를 읽는
            // 화면에 옛 기관명이 남던 문제 수정)
            await updateMyOrganization({
                name: targetData.name.trim(),
                adminEmail: targetData.adminEmail.trim(),
                address: targetData.address.trim(),
                phone: targetData.phone.trim(),
                approvalLine: targetData.approvalLine.filter(a => a.title.trim()).map(a => ({ title: a.title.trim() })),
                hideApprovalLine: targetData.hideApprovalLine,
                requireReservationApproval: targetData.requireReservationApproval,
            });
            if (overrides) {
                setForm(targetData as SettingsForm);
            }
            setSuccess(true);
            setTimeout(() => setSuccess(false), 3000);
        } catch (err) {
            console.error('저장 실패:', err);
            showToast('저장에 실패했습니다.', 'error');
        } finally {
            setSaving(false);
        }
    }, [orgId, form, showToast]);

    // 전화번호 포맷팅 핸들러 (010-0000-0000)
    const handlePhoneChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const formatted = formatPhoneNumber(e.target.value);
        setForm(prev => ({ ...prev, phone: formatted }));
    }, []);

    const handleRegenCode = useCallback(async () => {
        if (!orgId) return;
        if (!await confirm({ message: '초대 코드를 재발급하시겠습니까?\n기존 코드는 더 이상 사용할 수 없습니다.', confirmColor: 'warning' })) return;
        try {
            const newCode = await regenerateInviteCode(orgId);
            setOrg(prev => prev ? ({ ...prev, inviteCode: newCode }) : null);
        } catch (err) {
            console.error('코드 재발급 실패:', err);
        }
    }, [orgId, confirm]);

    const handleAddHoliday = useCallback(async (e: React.FormEvent) => {
        e.preventDefault();
        if (!holidayForm.date || !holidayForm.name.trim() || !orgId) return;
        setAddingHoliday(true);
        try {
            const id = await addCustomHoliday(orgId, {
                date: holidayForm.date,
                name: holidayForm.name.trim(),
            });
            setCustomHolidays(prev => [...prev, { id, date: holidayForm.date, name: holidayForm.name.trim() }]);
            setHolidayForm({ date: '', name: '' });
        } catch (err) {
            console.error('휴일 추가 실패:', err);
            showToast('휴일 추가에 실패했습니다.', 'error');
        } finally {
            setAddingHoliday(false);
        }
    }, [holidayForm, orgId, showToast]);

    const handleDeleteHoliday = useCallback(async (holidayId: string) => {
        if (!orgId) return;
        if (!await confirm({ message: '이 휴일을 삭제하시겠습니까?', confirmColor: 'danger' })) return;
        try {
            await deleteCustomHoliday(orgId, holidayId);
            setCustomHolidays(prev => prev.filter(h => h.id !== holidayId));
        } catch (err) {
            console.error('휴일 삭제 실패:', err);
            showToast('휴일 삭제에 실패했습니다.', 'error');
        }
    }, [orgId, confirm, showToast]);

    return {
        org, orgId, loading, saving, success,
        form, setForm,
        // 공휴일
        holidayYear, setHolidayYear,
        holidayForm, setHolidayForm,
        addingHoliday, publicHolidays,
        filteredCustomHolidays,
        // 핸들러
        handleSave, handleRegenCode, handlePhoneChange,
        handleAddHoliday, handleDeleteHoliday,
        formatDate: formatDateKr,
    };
}

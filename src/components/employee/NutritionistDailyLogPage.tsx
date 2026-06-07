/**
 * NutritionistDailyLogPage — 영양사 전용 식단 운영일지 입력/수정 화면
 * 모바일 최적화. 사진 업로드(카메라/갤러리), 메뉴, 수행인력 등 입력.
 * - 기본: 새 입력 전용 (같은 날+사업 중복 시 차단)
 * - 목록에서 수정 버튼 → 편집 모드로 진입
 */
import { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../../lib/firebase';
import imageCompression from 'browser-image-compression';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { createMealServiceLog, updateMealServiceLog, findExistingLog } from '../../lib/firestore/mealServiceLogs';
import { getCategories } from '../../lib/api/categories';
import type { CategoryNode } from '../../types/category';
import type { MealServiceLog } from '../../types/mealServiceLog';

interface ImageFile { file: File; preview: string }

export default function NutritionistDailyLogPage() {
    const { user, userData } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const fileInputRef = useRef<HTMLInputElement>(null);

    // 목록에서 수정 버튼으로 진입한 경우 state에 editLog가 담김
    const editLog = (location.state as { editLog?: MealServiceLog })?.editLog ?? null;
    const isEditMode = editLog !== null;

    const [categories, setCategories] = useState<CategoryNode[]>([]);
    const [saving, setSaving] = useState(false);
    const [images, setImages] = useState<ImageFile[]>([]);
    const [duplicateExists, setDuplicateExists] = useState(false);

    // 편집 모드: 기존 사진 URL
    const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(
        editLog?.photoUrls?.[0] ?? null
    );

    const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

    const [form, setForm] = useState({
        date: editLog?.date ?? today,
        categoryId: editLog?.categoryId ?? '',
        menu: editLog?.menu ?? '',
        personnel: editLog?.personnel ?? '',
        issues: editLog?.issues ?? '',
        unreceivedReason: editLog?.unreceivedReason ?? '',
        notes: editLog?.notes ?? '',
    });

    // 급식 사업 목록 불러오기
    useEffect(() => {
        getCategories()
            .then(cats => setCategories(cats.filter(c => c.isMealService && c.isLeaf && c.isActive)))
            .catch(() => toast.error('사업 목록을 불러오지 못했습니다.'));
    }, []);

    // 카테고리 1개면 자동 선택 (새 입력 모드에서만)
    useEffect(() => {
        if (!isEditMode && categories.length === 1 && !form.categoryId) {
            setForm(prev => ({ ...prev, categoryId: categories[0].id }));
        }
    }, [categories, form.categoryId, isEditMode]);

    // 새 입력 모드: 날짜+사업 변경 시 중복 체크
    useEffect(() => {
        if (isEditMode) return; // 편집 모드에서는 중복 체크 안 함
        if (!form.date || !form.categoryId || !user?.uid || !userData?.organizationId) {
            setDuplicateExists(false);
            return;
        }

        let cancelled = false;
        findExistingLog(userData.organizationId, form.categoryId, form.date, user.uid)
            .then(existing => {
                if (!cancelled) setDuplicateExists(existing !== null);
            })
            .catch(() => { /* ignore */ });

        return () => { cancelled = true; };
    }, [form.date, form.categoryId, user?.uid, userData?.organizationId, isEditMode]);

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!['image/jpeg', 'image/png', 'image/jpg', 'image/heic', 'image/heif'].includes(file.type)) {
            toast.error('JPG 또는 PNG 이미지만 업로드 가능합니다.');
            return;
        }
        setImages(prev => {
            prev.forEach(img => URL.revokeObjectURL(img.preview));
            return [{ file, preview: URL.createObjectURL(file) }];
        });
        setExistingPhotoUrl(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const removeImage = () => {
        setImages(prev => {
            prev.forEach(img => URL.revokeObjectURL(img.preview));
            return [];
        });
        setExistingPhotoUrl(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.categoryId) { toast.error('사업을 선택해주세요.'); return; }
        if (!form.menu.trim()) { toast.error('금일메뉴를 입력해주세요.'); return; }
        if (!user || !userData) { toast.error('로그인이 필요합니다.'); return; }
        if (!isEditMode && duplicateExists) { toast.error('해당 날짜에 이미 작성된 일지가 있습니다.'); return; }

        setSaving(true);
        try {
            // 사진 처리
            let photoUrls: string[];
            if (images.length > 0) {
                photoUrls = [];
                const compressed = await imageCompression(images[0].file, {
                    maxSizeMB: 1, maxWidthOrHeight: 1600, useWebWorker: true, fileType: 'image/jpeg',
                });
                const path = `mealServicePhotos/${userData.organizationId}/${form.date}_${Date.now()}_0.jpg`;
                const storageRef = ref(storage, path);
                await uploadBytes(storageRef, compressed);
                const url = await getDownloadURL(storageRef);
                photoUrls.push(url);
            } else if (existingPhotoUrl) {
                photoUrls = [existingPhotoUrl];
            } else {
                photoUrls = [];
            }

            if (isEditMode && editLog) {
                await updateMealServiceLog(editLog.id, {
                    menu: form.menu.trim(),
                    photoUrls,
                    personnel: form.personnel.trim(),
                    issues: form.issues.trim(),
                    unreceivedReason: form.unreceivedReason.trim(),
                    notes: form.notes.trim(),
                });
                toast.success('운영일지가 수정되었습니다.');
            } else {
                const selectedCat = categories.find(c => c.id === form.categoryId);
                await createMealServiceLog({
                    organizationId: userData.organizationId || '',
                    categoryId: form.categoryId,
                    categoryName: selectedCat?.name || '',
                    date: form.date,
                    menu: form.menu.trim(),
                    photoUrls,
                    personnel: form.personnel.trim(),
                    issues: form.issues.trim(),
                    unreceivedReason: form.unreceivedReason.trim(),
                    notes: form.notes.trim(),
                    createdById: user.uid,
                    createdByName: userData.name || '',
                });
                toast.success('운영일지가 저장되었습니다.');
            }
            navigate('/employee/meal-logs');
        } catch (err) {
            console.error('일지 저장 실패:', err);
            toast.error('저장 중 오류가 발생했습니다.');
        } finally {
            setSaving(false);
        }
    };

    const displayPhoto = images.length > 0
        ? { src: images[0].preview }
        : existingPhotoUrl
            ? { src: existingPhotoUrl }
            : null;

    return (
        <div className="max-w-lg mx-auto animate-fade-in">
            <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-4">
                🍱 식단 운영일지 {isEditMode ? '수정' : '작성'}
            </h1>

            {/* 편집 모드 안내 */}
            {isEditMode && (
                <div className="mb-3 px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 text-sm text-amber-700 dark:text-amber-300 flex items-center gap-2">
                    <span>✏️</span>
                    <span>{editLog?.date} · {editLog?.categoryName} 일지를 수정합니다.</span>
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
                {/* 날짜 */}
                <div className="glass-card p-4">
                    <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">날짜</label>
                    <input
                        type="date"
                        value={form.date}
                        onChange={e => setForm(prev => ({ ...prev, date: e.target.value }))}
                        disabled={isEditMode}
                        className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30 disabled:opacity-60"
                    />
                </div>

                {/* 사업 선택 */}
                <div className="glass-card p-4">
                    <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">
                        사업 선택 <span className="text-red-500">*</span>
                    </label>
                    {isEditMode ? (
                        <p className="text-sm text-surface-700 dark:text-surface-300 py-2">{editLog?.categoryName}</p>
                    ) : categories.length === 0 ? (
                        <p className="text-xs text-surface-400 py-2">관리자가 급식 사업을 설정하지 않았습니다.</p>
                    ) : (
                        <select
                            value={form.categoryId}
                            onChange={e => setForm(prev => ({ ...prev, categoryId: e.target.value }))}
                            className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30"
                        >
                            <option value="">사업을 선택하세요</option>
                            {categories.map(c => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                        </select>
                    )}
                </div>

                {/* 중복 일지 존재 여부에 따른 조건부 분기 */}
                {!isEditMode && duplicateExists ? (
                    <div className="glass-card p-6 text-center space-y-4 border border-red-200 dark:border-red-900/30 bg-red-50/20 dark:bg-red-950/10 animate-fade-in">
                        <div className="text-4xl">🍱</div>
                        <div className="space-y-1">
                            <p className="text-sm font-bold text-red-600 dark:text-red-400">이미 작성된 일지입니다</p>
                            <p className="text-xs text-surface-500 dark:text-surface-400 leading-relaxed">
                                {form.date} 날짜의 <strong className="text-surface-900 dark:text-surface-100 font-semibold">[{categories.find(c => c.id === form.categoryId)?.name}]</strong> 일지가 이미 존재합니다.<br />
                                일지 내용을 수정하려면 목록에서 수정해 주세요.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate('/employee/meal-logs')}
                            className="w-full py-2.5 rounded-xl bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 font-semibold text-xs transition-colors border border-surface-200 dark:border-surface-750"
                        >
                            📋 일지 목록으로 이동
                        </button>
                    </div>
                ) : (
                    <>
                        {/* 금일메뉴 */}
                        <div className="glass-card p-4">
                            <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">
                                금일메뉴 <span className="text-red-500">*</span>
                            </label>
                            <textarea
                                value={form.menu}
                                onChange={e => setForm(prev => ({ ...prev, menu: e.target.value }))}
                                placeholder="예: 아욱국, 우육낙지볶음, 메추리알조림"
                                className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30 min-h-[60px] resize-y"
                            />
                        </div>

                        {/* 식단사진 */}
                        <div className="glass-card p-4">
                            <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">
                                식단사진 (1장)
                            </label>
                            <div className="flex gap-2 flex-wrap">
                                {displayPhoto ? (
                                    <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-surface-200 dark:border-surface-600">
                                        <img src={displayPhoto.src} alt="식단 사진" className="w-full h-full object-cover" />
                                        <button
                                            type="button"
                                            onClick={removeImage}
                                            className="absolute top-0.5 right-0.5 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-xs opacity-80 active:opacity-100"
                                        >✕</button>
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        className="w-20 h-20 rounded-xl border-2 border-dashed border-surface-300 dark:border-surface-600 flex flex-col items-center justify-center gap-1 active:bg-surface-100 dark:active:bg-surface-800 transition-colors"
                                    >
                                        <svg className="w-6 h-6 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" />
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" />
                                        </svg>
                                        <span className="text-[10px] text-surface-400">촬영/선택</span>
                                    </button>
                                )}
                            </div>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                capture="environment"
                                onChange={handleImageChange}
                                className="hidden"
                            />
                        </div>

                        {/* 수행인력 */}
                        <div className="glass-card p-4">
                            <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">수행인력</label>
                            <textarea
                                value={form.personnel}
                                onChange={e => setForm(prev => ({ ...prev, personnel: e.target.value }))}
                                placeholder="예: 포장: 영산일자리(2명), 배달: 사회복지사(1명)"
                                className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30 min-h-[60px] resize-y"
                            />
                        </div>

                        {/* 문제점 및 건의사항 */}
                        <div className="glass-card p-4">
                            <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">문제점 및 건의사항</label>
                            <input
                                type="text"
                                value={form.issues}
                                onChange={e => setForm(prev => ({ ...prev, issues: e.target.value }))}
                                placeholder="없으면 비워두세요"
                                className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30"
                            />
                        </div>

                        {/* 미수령 사유 */}
                        <div className="glass-card p-4">
                            <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">도시락/밀반찬 미수령 사유</label>
                            <input
                                type="text"
                                value={form.unreceivedReason}
                                onChange={e => setForm(prev => ({ ...prev, unreceivedReason: e.target.value }))}
                                placeholder="없으면 비워두세요"
                                className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30"
                            />
                        </div>

                        {/* 기타사항 */}
                        <div className="glass-card p-4">
                            <label className="text-xs font-semibold text-surface-500 dark:text-surface-400 block mb-1.5">기타사항</label>
                            <textarea
                                value={form.notes}
                                onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))}
                                placeholder="없으면 비워두세요"
                                className="w-full px-3 py-2.5 rounded-xl bg-surface-100 dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 border border-surface-200 dark:border-surface-700 focus:outline-none focus:ring-2 focus:ring-primary-500/30 min-h-[60px] resize-y"
                            />
                        </div>

                        {/* 저장 버튼 */}
                        <button
                            type="submit"
                            disabled={saving || !form.categoryId || !form.menu.trim()}
                            className="w-full py-3.5 rounded-xl bg-primary-600 text-white font-semibold text-sm hover:bg-primary-700 active:bg-primary-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
                        >
                            {saving ? (
                                <><span className="w-4 h-4 spinner" />저장 중...</>
                            ) : isEditMode ? '✏️ 운영일지 수정' : '📝 운영일지 저장'}
                        </button>
                    </>
                )}
            </form>
        </div>
    );
}

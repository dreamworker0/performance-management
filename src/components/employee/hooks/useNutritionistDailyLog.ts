import { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../../../lib/firebase';
import imageCompression from 'browser-image-compression';
import toast from 'react-hot-toast';
import { useAuth } from '../../../hooks/useAuth';
import { useFiscalYear } from '../../../hooks/useFiscalYear';
import { createMealServiceLog, updateMealServiceLog, findExistingLog } from '../../../lib/firestore/mealServiceLogs';
import { getCategories } from '../../../lib/api/categories';
import { toLocalDateStr } from '../../../lib/dateUtils';
import type { CategoryNode } from '../../../types/category';
import type { MealServiceLog } from '../../../types/mealServiceLog';

export interface ImageFile { file: File; preview: string }

export function useNutritionistDailyLog() {
    const { user, userData } = useAuth();
    const { year: activeYear } = useFiscalYear();
    const navigate = useNavigate();
    const location = useLocation();
    const fileInputRef = useRef<HTMLInputElement>(null);

    const editLog = (location.state as { editLog?: MealServiceLog })?.editLog ?? null;
    const isEditMode = editLog !== null;

    const [categories, setCategories] = useState<CategoryNode[]>([]);
    const [saving, setSaving] = useState(false);
    const [images, setImages] = useState<ImageFile[]>([]);
    const [duplicateExists, setDuplicateExists] = useState(false);
    const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(
        editLog?.photoUrls?.[0] ?? null
    );

    const today = useMemo(() => toLocalDateStr(), []);

    const [form, setForm] = useState({
        date: editLog?.date ?? today,
        categoryId: editLog?.categoryId ?? '',
        menu: editLog?.menu ?? '',
        personnel: editLog?.personnel ?? '',
        issues: editLog?.issues ?? '',
        unreceivedReason: editLog?.unreceivedReason ?? '',
        notes: editLog?.notes ?? '',
    });

    // 급식 사업 목록도 활성 회계연도를 따른다 (다른 연도를 선언한 기관에서 목록이 비어 일지를 못 썼다)
    useEffect(() => {
        getCategories(activeYear)
            .then(cats => setCategories(cats.filter(c => c.isMealService && c.isLeaf && c.isActive)))
            .catch(() => toast.error('사업 목록을 불러오지 못했습니다.'));
    }, [activeYear]);

    useEffect(() => {
        if (!isEditMode && categories.length === 1 && !form.categoryId) {
            setForm(prev => ({ ...prev, categoryId: categories[0].id }));
        }
    }, [categories, form.categoryId, isEditMode]);

    useEffect(() => {
        if (isEditMode) return;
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

    return {
        form,
        setForm,
        categories,
        isEditMode,
        editLog,
        saving,
        images,
        duplicateExists,
        existingPhotoUrl,
        fileInputRef,
        handleImageChange,
        removeImage,
        handleSubmit,
        navigate
    };
}

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { getPerformanceRecords, deletePerformanceRecord } from '../../../lib/api/performance';
import type { PerformanceRecord } from '../../../types/performance';
import { useToast } from '../../../hooks/useToast';
import { useConfirm } from '../../../hooks/useConfirm';

export function useMyRecords() {
    const { user } = useAuth();
    const [records, setRecords] = useState<PerformanceRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(() => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    });
    const [selectedCategory, setSelectedCategory] = useState('all');
    const [showSearch, setShowSearch] = useState(false);
    
    const { showToast } = useToast();
    const { confirm } = useConfirm();

    useEffect(() => {
        if (!user?.uid) { setLoading(false); return; }
        let isMounted = true;
        const fetchRecords = async () => {
            try {
                setLoading(true);
                const data = await getPerformanceRecords();
                if (isMounted) {
                    const myData = data.filter(r => r.createdById === user?.uid);
                    setRecords(myData);
                }
            } catch (err) {
                console.error('실적 로드 실패:', err);
                if (isMounted) showToast('실적 기록을 불러오는데 실패했습니다.', 'error');
            } finally {
                if (isMounted) setLoading(false);
            }
        };
        fetchRecords();
        return () => { isMounted = false; };
    }, [user?.uid, showToast]);

    const handleDelete = async (id: string) => {
        if (!await confirm({ message: '이 실적 기록을 정말 삭제하시겠습니까?\n삭제된 실적은 복구할 수 없습니다.', confirmColor: 'danger' })) return;
        try {
            await deletePerformanceRecord(id);
            showToast('실적 기록이 성공적으로 삭제되었습니다.', 'success');
            setRecords(prev => prev.filter(r => r.id !== id));
        } catch (err) {
            console.error('실적 삭제 실패:', err);
            showToast('실적 기록 삭제에 실패했습니다.', 'error');
        }
    };

    const handleToggleSearch = () => {
        setShowSearch(prev => {
            if (prev) setSearchQuery('');
            return !prev;
        });
    };

    const filteredRecords = useMemo(() => {
        if (!searchQuery.trim()) return records;
        const q = searchQuery.trim().toLowerCase();
        return records.filter(rec =>
            (rec.category?.name || '').toLowerCase().includes(q) ||
            (rec.client?.name || '').toLowerCase().includes(q) ||
            (rec.partner?.name || '').toLowerCase().includes(q) ||
            (rec.participant?.name || '').toLowerCase().includes(q) ||
            (rec.note || '').toLowerCase().includes(q)
        );
    }, [records, searchQuery]);

    const monthOptions = useMemo(() => {
        const months = new Set<string>();
        records.forEach(rec => {
            const d = new Date(rec.date);
            if (!isNaN(d.getTime())) months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        });
        return Array.from(months).sort().reverse();
    }, [records]);

    const categoryOptions = useMemo(() => {
        const cats = new Set<string>();
        records.forEach(rec => {
            if (rec.category?.name) cats.add(rec.category.name);
        });
        return Array.from(cats).sort();
    }, [records]);

    const finalRecords = useMemo(() => {
        return filteredRecords.filter(rec => {
            if (selectedMonth !== 'all') {
                const d = new Date(rec.date);
                const recMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                if (recMonth !== selectedMonth) return false;
            }
            if (selectedCategory !== 'all') {
                if ((rec.category?.name || '기타 사업') !== selectedCategory) return false;
            }
            return true;
        });
    }, [filteredRecords, selectedMonth, selectedCategory]);

    const totalParticipants = useMemo(() => {
        return finalRecords.reduce((sum, r) => {
            if (r.headCount != null) return sum + r.headCount;
            const m = (r.freeMaleCount ?? 0) + (r.paidMaleCount ?? 0);
            const f = (r.freeFemaleCount ?? 0) + (r.paidFemaleCount ?? 0);
            if (m + f > 0) return sum + (m + f);
            return sum + (r.clientId ? 1 : 0);
        }, 0);
    }, [finalRecords]);

    return {
        records,
        loading,
        expandedId,
        setExpandedId,
        searchQuery,
        setSearchQuery,
        selectedMonth,
        setSelectedMonth,
        selectedCategory,
        setSelectedCategory,
        showSearch,
        handleToggleSearch,
        handleDelete,
        finalRecords,
        monthOptions,
        categoryOptions,
        totalParticipants
    };
}

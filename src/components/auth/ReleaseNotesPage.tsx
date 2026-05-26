import { useState, useEffect } from 'react';
import { loadReleaseNotes, type ReleaseItem, type ReleaseNote } from '../../lib/releaseNotes';
import useForceLightMode from '../../hooks/useForceLightMode';
import SEOHead from '../common/SEOHead';
import PublicNav from '../common/PublicNav';

const TYPE_CONFIG: Record<ReleaseItem['type'], { emoji: string; label: string; color: string }> = {
    new: { emoji: '✨', label: '신규', color: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' },
    improved: { emoji: '💡', label: '개선', color: 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/20' },
    fixed: { emoji: '🐛', label: '수정', color: 'bg-amber-500/10 text-amber-300 border border-amber-500/20' },
};

export default function ReleaseNotesPage() {
    useForceLightMode();
    const [notes, setNotes] = useState<ReleaseNote[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        loadReleaseNotes().then((data) => {
            setNotes(data);
            setLoading(false);
        });
    }, []);

    return (
        <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white">
            <SEOHead
                title="업데이트 소식"
                description="사회복지 실적관리 프로그램의 신규 기능, 개선 사항, 개편 내역을 확인하세요."
                path="/release-notes"
            />
            {/* 프리미엄 배경 장식 */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute -top-40 -right-40 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl" />
                <div className="absolute top-1/3 left-1/4 w-80 h-80 bg-violet-600/10 rounded-full blur-3xl" />
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-slate-400/5 rounded-full blur-3xl" />
            </div>

            <PublicNav variant="overlay" />
            
            <div className="relative flex-1 py-12 px-4 z-10">
                <div className="w-full max-w-2xl mx-auto animate-fade-in">
                    <div className="bg-slate-900/60 border border-white/5 backdrop-blur-md rounded-2xl shadow-2xl p-6 md:p-8 space-y-8">
                        <div className="text-center border-b border-white/5 pb-6">
                            <h1 className="text-2xl font-bold text-white mb-1">📋 업데이트 소식</h1>
                            <p className="text-sm text-indigo-200/70">
                                사회복지 실적관리 프로그램 서비스의 변경 사항을 확인하세요.
                            </p>
                        </div>

                        {loading ? (
                            <div className="flex justify-center py-12">
                                <div className="w-8 h-8 border-4 border-white/10 border-t-indigo-500 rounded-full animate-spin" />
                            </div>
                        ) : (
                            notes.map((note, noteIdx) => (
                                <section key={note.date + noteIdx} className="space-y-3">
                                    {/* 날짜 헤더 */}
                                    <div className="flex items-center gap-3">
                                        <time className="text-sm font-mono font-semibold text-indigo-400 whitespace-nowrap">
                                            {note.date}
                                        </time>
                                        {note.title && (
                                            <span className="text-sm font-medium text-slate-200 truncate">
                                                {note.title}
                                            </span>
                                        )}
                                    </div>

                                    {/* 변경 사항 리스트 */}
                                    <ul className="space-y-2 pl-1">
                                        {note.items.map((item, idx) => {
                                            const cfg = TYPE_CONFIG[item.type];
                                            return (
                                                <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-300 leading-relaxed">
                                                    <span
                                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium whitespace-nowrap mt-0.5 ${cfg.color}`}
                                                    >
                                                        {cfg.emoji} {cfg.label}
                                                    </span>
                                                    <span>{item.text}</span>
                                                </li>
                                            );
                                        })}
                                    </ul>

                                    {/* 구분선 (마지막 제외) */}
                                    {noteIdx < notes.length - 1 && (
                                        <hr className="border-white/5" />
                                    )}
                                </section>
                            ))
                        )}

                        <div className="border-t border-white/5 pt-4 text-center">
                            <p className="text-xs text-slate-400">
                                © 2026 사회복지 실적관리 프로그램. 지속적으로 개선하고 있습니다.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

import { useNavigate } from 'react-router-dom';
import SEOHead from '../common/SEOHead';

export default function PrivacyPage() {
    const navigate = useNavigate();

    return (
        <div className="min-h-dvh bg-gradient-to-br from-surface-50 to-primary-50 py-8 px-4">
            <SEOHead
                title="개인정보 처리방침"
                description="사회복지 실적관리 프로그램 서비스의 개인정보 수집·이용·보호에 관한 방침입니다."
                path="/privacy"
            />
            <div className="w-full max-w-2xl mx-auto animate-fade-in">
                {/* 뒤로가기 */}
                <button
                    onClick={() => navigate(-1)}
                    className="flex items-center gap-1.5 text-sm text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300 mb-6 transition-colors"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                    </svg>
                    돌아가기
                </button>

                <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-soft p-6 md:p-8 space-y-8">
                    <div className="text-center border-b border-surface-100 dark:border-surface-700 pb-6">
                        <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 mb-1">개인정보 처리방침</h1>
                        <p className="text-sm text-surface-600 dark:text-surface-400">시행일: 2026년 2월 1일</p>
                    </div>

                    {/* 제1조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제1조 (수집하는 개인정보 항목)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <p>
                                서비스가 처리하는 개인정보는 <strong>① 서비스 제공자가 직접 수집하는 회원(직원) 계정 정보</strong>와
                                <strong>② 기관이 사업 수행을 위해 입력·관리하는 이용자(대상자) 정보</strong>로 구분됩니다.
                            </p>

                            <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">① 회원(직원) 계정 정보 — 서비스 제공자가 수집</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>이메일 주소, 이름 (Google 로그인을 통해 자동 수집)</li>
                                    <li>전화번호 (기관 사용 신청 시, 선택)</li>
                                    <li>비영리 증빙서류(고유번호증·사업자등록증) — 기관 심사 목적</li>
                                </ul>
                            </div>

                            <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">② 이용자(대상자) 정보 — 기관이 입력·관리</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>이름 또는 식별번호, 성별, 생년월일</li>
                                    <li>연락처, 주소, 행정동(거주 지역)</li>
                                    <li>소득 구간, 장애 정보 등 민감정보 (제5조 참조)</li>
                                    <li>상담 기록, 사업 참여·출석 기록, 기관별 추가 항목</li>
                                </ul>
                                <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                                    ② 항목은 <strong>기관(개인정보처리자)</strong>이 사업 수행을 위해 입력하며,
                                    서비스 제공자는 이를 <strong>위탁받아 처리(수탁자)</strong>합니다.
                                </p>
                            </div>

                            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 dark:bg-blue-900/20 dark:border-blue-800">
                                <p className="font-medium text-blue-800 dark:text-blue-300 mb-1">🔒 비밀번호 미저장</p>
                                <p className="text-blue-700 dark:text-blue-400 text-xs">
                                    본 서비스는 Google OAuth 2.0을 통해 인증하며,
                                    비밀번호를 직접 저장하거나 관리하지 않습니다.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* 제2조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제2조 (개인정보의 이용 목적)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>회원(직원) 식별 및 인증</li>
                                <li>기관 사용 신청 처리 및 승인 연락</li>
                                <li>이용자(대상자) 실적·출석·상담 기록 관리</li>
                                <li>사업 일정 및 사업 관리</li>
                                <li>사업 통계 및 평가 대비 보고서 생성</li>
                                <li>서비스 운영 관련 공지 전달</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제3조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제3조 (AI 처리 및 이미지 데이터)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 dark:bg-amber-900/20 dark:border-amber-800">
                                <p className="font-medium text-amber-800 dark:text-amber-300 mb-2">📄 실적 증빙 문서/이미지 분석</p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-amber-700 dark:text-amber-400 text-xs">
                                    <li>활동 증빙 사진이나 서류 사본은 <strong>Google Gemini API</strong>를 통해 정제 및 텍스트 추출을 위해 사용될 수 있습니다.</li>
                                    <li>분석 목적: 활동 날짜, 시간, 참여 인원수 등 실적 데이터 자동 입력 지원</li>
                                    <li>이미지 데이터는 임시 분석 후 <strong>즉시 파기</strong>되며, 서버에 무단 보관되지 않습니다.</li>
                                </ul>
                            </div>

                            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 dark:bg-amber-900/20 dark:border-amber-800">
                                <p className="font-medium text-amber-800 dark:text-amber-300 mb-2">📄 비영리 증빙서류 처리</p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-amber-700 dark:text-amber-400 text-xs">
                                    <li>비영리 증빙서류(고유번호증 또는 사업자등록증)는 기관 신청 심사 목적으로 업로드됩니다.</li>
                                    <li>AI(Google Gemini API)가 문서 유형을 판별하고 기관 정보를 추출합니다.</li>
                                    <li>업로드된 사본은 Firebase Storage에 암호화되어 저장되며, <strong>심사 완료(승인) 후 30일 경과 시 자동 삭제</strong>됩니다.</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* 제4조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제4조 (데이터 소유권 및 보존)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 dark:bg-green-900/20 dark:border-green-800">
                                <p className="font-medium text-green-800 dark:text-green-300 mb-2">🏢 데이터 소유</p>
                                <p className="text-green-700 dark:text-green-400 text-xs">
                                    서비스 내 모든 실적 기록, 프로그램 정보, 대상자 데이터는 <strong>해당 기관의 소유</strong>입니다.
                                    기관 삭제 시 해당 기관의 모든 데이터가 완전히 삭제됩니다.
                                </p>
                            </div>

                            <div className="space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">보존 기간</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>
                                        실적 및 프로그램 데이터: 지자체 감사 및 평가 대응을 위해 <strong>최소 3년~5년</strong> 보존을 권장합니다.
                                    </li>
                                    <li>기관 삭제를 요청하지 않는 한 데이터는 유지됩니다.</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* 제5조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제5조 (이용자 정보 정책)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 dark:bg-purple-900/20 dark:border-purple-800">
                                <p className="font-medium text-purple-800 dark:text-purple-300 mb-2">👥 이용자(대상자) 개인정보 처리 원칙</p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-purple-700 dark:text-purple-400 text-xs">
                                    <li>서비스는 이용자 식별을 위해 시스템이 자동 생성한 <strong>식별번호</strong>를 부여하며, 실명 대신 식별 기호로 관리하는 것을 권장합니다.</li>
                                    <li><strong>주민등록번호는 수집·저장하지 않으며</strong>, 서비스 내에 별도 입력란을 제공하지 않습니다.</li>
                                    <li>장애 정보·소득 구간 등 <strong>민감정보</strong>는 사회복지 사업 수행 및 실적 관리 목적에 한해 처리됩니다.</li>
                                    <li>이용자(대상자) 정보의 수집 및 민감정보 처리에 대한 <strong>정보주체의 동의 확보와 적법한 처리 근거 마련은 입력 주체인 기관(개인정보처리자)의 책임</strong>입니다.</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* 제6조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제6조 (개인정보의 제3자 제공 및 처리위탁)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <p>
                                서비스는 이용자의 개인정보를 제3자에게 제공하지 않습니다.
                                다만, 법령에 의한 요청이 있는 경우 관련 법률에 따라 제공될 수 있습니다.
                            </p>
                            <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">처리위탁 현황</p>
                                <p className="text-xs">
                                    안정적인 서비스 제공을 위해 다음 업무를 외부 전문업체에 위탁하며,
                                    수탁사는 위탁 목적 범위 내에서만 정보를 처리합니다.
                                </p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-xs">
                                    <li>Google LLC (Firebase 인증·Cloud 인프라) — 계정 인증 및 데이터 저장·운영 (저장은 국내 서울 리전)</li>
                                    <li>Google Gemini API — 증빙서류·실적 자료 분석 (분석 후 즉시 파기), <strong>국외 처리</strong></li>
                                    <li>오류 모니터링 서비스 — 장애 진단을 위한 오류 정보 수집, <strong>국외 처리</strong></li>
                                    <li>이메일 발송 대행 — 승인·안내 메일 전송, <strong>국외 처리</strong> / 알림톡 발송 — 국내 처리</li>
                                </ul>
                                <p className="text-xs mt-1">
                                    ※ 위 수탁사 중 일부는 국외에서 정보를 처리하므로 개인정보의 국외 이전이 발생하며,
                                    이전되는 항목·국가·목적·보유기간은 관련 법령에 따라 본 방침을 통해 고지합니다.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* 제7조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제7조 (개인정보의 파기)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>기관 삭제 시 해당 기관의 모든 사용자 정보와 데이터가 완전히 삭제됩니다.</li>
                                <li>실적 증빙용 임시 이미지는 AI 분석 직후 즉시 파기됩니다.</li>
                                <li>비영리 증빙서류(고유번호증/사업자등록증) 사본은 <strong>승인 후 30일 경과 시 자동 파기</strong>됩니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제8조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제8조 (이용자의 권리)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>이용자는 자신의 개인정보 열람, 정정, 삭제를 요청할 수 있습니다.</li>
                                <li>기관관리자는 소속 직원의 정보를 관리할 수 있습니다.</li>
                                <li>개인정보 관련 문의는 서비스 내 피드백 기능을 통해 접수할 수 있습니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제9조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제9조 (개인정보 보호 조치)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>모든 데이터 전송은 HTTPS(SSL/TLS)로 암호화됩니다.</li>
                                <li>이용자·실적 등 핵심 데이터는 구글 클라우드의 국내(서울) 리전 서버에 암호화되어 저장됩니다. 다만 일부 기능은 국외 사업자에 위탁 처리되며, 자세한 내용은 제6조를 참고해 주세요.</li>
                                <li>모든 데이터는 기관 식별자 기반으로 기관 간 완전히 격리되며, 데이터베이스 접근 권한과 보안 규칙으로 타 기관 접근이 차단됩니다.</li>
                                <li>역할 기반 접근 제어(슈퍼관리자, 기관관리자, 직원 등)로 권한이 관리됩니다.</li>
                            </ul>
                        </div>
                    </section>

                    <div className="border-t border-surface-100 dark:border-surface-700 pt-4 text-center">
                        <p className="text-xs text-surface-600 dark:text-surface-400">본 개인정보 처리방침은 2026년 2월 1일부터 시행됩니다.</p>
                    </div>
                </div>
            </div>
        </div>
    );
}

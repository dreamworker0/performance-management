import { Link, useNavigate } from 'react-router-dom';
import SEOHead from '../common/SEOHead';

/**
 * 국외 이전 고지 항목 — 개인정보 보호법 제28조의8에 따라
 * 이전받는 자별로 항목·국가·시기·방법·목적·보유기간을 표기한다.
 */
function TransferItem({ name, country, items, timing, purpose, retention }: {
    name: string;
    country: string;
    items: string;
    timing: string;
    purpose: string;
    retention: string;
}) {
    return (
        <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900/40 p-3 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-xs font-medium text-surface-800 dark:text-surface-200">{name}</span>
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300">
                    {country}
                </span>
            </div>
            <dl className="grid grid-cols-[4.25rem_1fr] gap-x-2 gap-y-1 text-[11px] leading-relaxed">
                <dt className="whitespace-nowrap text-surface-500 dark:text-surface-400">이전 항목</dt>
                <dd className="text-surface-700 dark:text-surface-300">{items}</dd>
                <dt className="whitespace-nowrap text-surface-500 dark:text-surface-400">시기·방법</dt>
                <dd className="text-surface-700 dark:text-surface-300">{timing}</dd>
                <dt className="whitespace-nowrap text-surface-500 dark:text-surface-400">이용 목적</dt>
                <dd className="text-surface-700 dark:text-surface-300">{purpose}</dd>
                <dt className="whitespace-nowrap text-surface-500 dark:text-surface-400">보유 기간</dt>
                <dd className="text-surface-700 dark:text-surface-300">{retention}</dd>
            </dl>
        </div>
    );
}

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
                        <p className="text-sm text-surface-600 dark:text-surface-400">시행일: 2027년 1월 4일</p>
                        <p className="mt-1 text-xs text-surface-600 dark:text-surface-400">2027년 1월 4일 전까지는 2026년 10월 12일 시행본이 적용됩니다.</p>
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
                                    <li>이메일 주소, 이름, Google 계정 고유 식별자 (Google 로그인을 통해 자동 수집)</li>
                                    <li>프로필 사진 (Google 로그인 시 전달받아 화면 표시에만 사용하며, 서비스 데이터베이스에는 저장하지 않음)</li>
                                    <li>전화번호 (기관 사용 신청 시, 선택)</li>
                                    <li>비영리 증빙서류(고유번호증·사업자등록증) — 기관 심사 목적</li>
                                </ul>
                            </div>

                            <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">② 이용자(대상자) 정보 — 기관이 입력·관리</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>이름 또는 식별번호, 성별, 생년월일</li>
                                    <li>연락처, 주소, 행정동(거주 지역)</li>
                                    <li>소득 구간</li>
                                    <li>상담 기록, 사업 참여·출석 기록, 비고, 기관별 추가 항목 (민감정보는 제5조 참조)</li>
                                </ul>
                                <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                                    ② 항목은 <strong>기관(개인정보처리자)</strong>이 사업 수행을 위해 입력하며,
                                    서비스 제공자는 이를 <strong>위탁받아 처리(수탁자)</strong>합니다.
                                </p>
                            </div>

                            <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">③ 서비스 이용 과정에서 자동으로 생성·수집되는 정보</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>접속 IP 주소, 접속 일시</li>
                                    <li>기기·운영체제·브라우저 정보, 대략적인 접속 지역</li>
                                    <li>서비스 이용 기록(방문한 화면, 기능 사용, 앱 설치 여부 등)과 쿠키 등 기기 식별자</li>
                                    <li>기관 공지를 읽은 직원과 읽은 시각 (공지를 관리하는 직원이 확인)</li>
                                    <li>오류가 났을 때의 기록(오류 내용, 당시 요청 정보)</li>
                                    <li>푸시 알림 수신 토큰 (알림을 허용한 경우)</li>
                                </ul>
                                <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
                                    ③ 항목은 이름·이메일과 연결하지 않고 이용 통계와 오류 진단에만 사용합니다.
                                    다만 공지를 읽은 기록은 공지 전달 여부를 확인하기 위해 직원 이름과 함께 보여주고,
                                    오류 기록은 원인 추적을 위해 회원 식별자·이메일과 함께 남깁니다.
                                    또한 「개인정보의 안전성 확보조치 기준」에 따른 접속기록으로서, 실적 입력·수정·삭제와
                                    개인정보 내보내기·권한 변경 등의 처리 이력에는 처리한 직원과 접속 IP 주소를 함께 남깁니다.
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
                                <li>서비스 이용 통계 분석, 오류 진단 및 서비스 개선</li>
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
                                </p>
                            </div>

                            <div className="space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">보존 기간</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>
                                        실적 및 프로그램 데이터: 지자체 감사 및 평가 대응을 위해 <strong>최소 3년~5년</strong> 보존을 권장합니다.
                                    </li>
                                    <li>기관 삭제를 요청하지 않는 한 데이터는 유지됩니다.</li>
                                    <li>기관을 삭제하면 <strong>30일의 유예 기간</strong> 동안 복구할 수 있고, 그 뒤 해당 기관의 데이터는 자동으로 파기됩니다(제7조).</li>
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
                                    <li>장애·건강 상태 같은 <strong>민감정보</strong>를 적는 전용 입력란은 제공하지 않습니다. 다만 기관이 상담 기록·비고·기관별 추가 항목에 직접 적을 수 있으며, 이 경우 사회복지 사업 수행 및 실적 관리 목적에 한해 처리됩니다.</li>
                                    <li>소득 구간은 사회복지 사업 수행 및 실적 관리 목적에 한해 처리됩니다.</li>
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
                                <p className="font-medium text-surface-700 dark:text-surface-300">① 국내 처리위탁 현황</p>
                                <p className="text-xs">
                                    안정적인 서비스 제공을 위해 다음 업무를 외부 전문업체에 위탁하며,
                                    수탁사는 위탁 목적 범위 내에서만 정보를 처리합니다.
                                </p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-xs">
                                    <li><strong>주식회사 카페24</strong> — 알림톡 발송 중계 서버 호스팅 (수신자 이름·휴대전화번호가 경유)</li>
                                    <li><strong>주식회사 알리는사람들(알리고)</strong> — 카카오 알림톡 발송 대행</li>
                                    <li><strong>주식회사 카카오</strong> — 알림톡 메시지 전송</li>
                                </ul>
                            </div>

                            <div className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 space-y-3">
                                <p className="font-medium text-surface-700 dark:text-surface-300">② 개인정보의 국외 이전 현황</p>
                                <p className="text-xs">
                                    다음 수탁사는 국외에서 개인정보를 처리합니다.
                                    개인정보 보호법 제28조의8에 따라 이전되는 항목·국가·시기·방법·목적·보유기간을 아래와 같이 고지합니다.
                                </p>

                                <div className="space-y-2">
                                    <TransferItem
                                        name="Databricks, Inc. (Neon 데이터베이스 호스팅)"
                                        country="싱가포르 (AWS ap-southeast-1)"
                                        items="2026년 12월 26일 전에 저장된 이용자 이름·식별번호·성별·생년월일·연락처·주소·행정동·소득 구간·비고·기관별 추가 항목, 상담 및 실적 기록(기관이 직접 적은 민감정보가 있으면 포함), 회원 계정 정보(알림 수신 토큰 포함), 기관 공지를 읽은 직원과 시각 (연락처·주소는 암호화된 상태로 저장)"
                                        timing="2026년 12월 26일까지 서비스 이용 시점에 정보통신망을 통해 전송·저장. 같은 날 데이터베이스를 국내(서울)로 옮긴 뒤에는 새로 전송하지 않음"
                                        purpose="데이터베이스 이전 후 안정성 확인을 위한 이전 전 자료 임시 보관"
                                        retention="안정성 확인 후 삭제 시까지 (2026년 12월 26일부터 최대 90일 이내)"
                                    />
                                    <TransferItem
                                        name="Google LLC (Firebase·Cloud 인프라)"
                                        country="미국 — 저장 리전은 국내(서울)"
                                        items="이용자 이름·식별번호·성별·생년월일·연락처·주소·행정동·소득 구간·비고·기관별 추가 항목, 상담 및 실적 기록(기관이 직접 적은 민감정보가 있으면 포함), 회원 계정 정보(이메일·이름·고유 식별자·프로필 사진 주소·알림 수신 토큰), 기관 공지를 읽은 직원과 시각, 기관 신청 정보, 비영리 증빙서류 사본 (이용자 연락처·주소는 암호화된 상태로 저장)"
                                        timing="서비스 이용 시점에 정보통신망을 통해 상시 전송·저장"
                                        purpose="서비스 데이터베이스 운영, 계정 인증, 애플리케이션 실행, 파일 저장"
                                        retention="이용자·상담·실적 정보는 기관 삭제 또는 위탁계약 종료 시까지, 회원 정보는 회원 탈퇴 또는 기관 삭제 시까지 (증빙서류는 승인 후 30일)"
                                    />
                                    <TransferItem
                                        name="Google LLC (Google Analytics)"
                                        country="미국"
                                        items="쿠키 등 기기 식별자, 기기·브라우저 정보, 대략적인 접속 지역, 서비스 이용 기록 (이름·이메일·연락처는 보내지 않음)"
                                        timing="서비스 이용 중 정보통신망을 통해 수시 전송"
                                        purpose="서비스 이용 통계 분석 및 개선"
                                        retention="수집일로부터 2개월 (같은 기기로 다시 이용하면 그 기기 식별자의 보존 기간이 갱신됨)"
                                    />
                                    <TransferItem
                                        name="Google LLC (Gemini API)"
                                        country="미국 등 글로벌 리전"
                                        items="업로드된 증빙 사진·서류 사본 이미지 및 해당 이미지에 포함된 정보"
                                        timing="AI 분석 요청 시 정보통신망을 통해 일시 전송"
                                        purpose="문서 유형 판별 및 텍스트 추출"
                                        retention="분석 직후 즉시 파기 (별도 저장하지 않음)"
                                    />
                                    <TransferItem
                                        name="Google LLC (Gmail SMTP)"
                                        country="미국"
                                        items="수신자 이메일 주소, 이름, 기관명"
                                        timing="승인·반려 등 안내 메일 발송 시 전송"
                                        purpose="기관 심사 결과 및 서비스 안내 전달"
                                        retention="발송 후 메일 서비스의 보관 정책에 따름"
                                    />
                                    <TransferItem
                                        name="Discord Inc."
                                        country="미국"
                                        items="기관 신청자 이름, 신청자 연락처, 기관 이메일"
                                        timing="기관 신청·승인·보류 발생 시 웹훅으로 전송"
                                        purpose="운영자에 대한 신청 처리 알림"
                                        retention="운영 채널의 메시지 보관 정책에 따름"
                                    />
                                    <TransferItem
                                        name="Functional Software, Inc. d/b/a Sentry"
                                        country="미국 (US 리전)"
                                        items="오류 발생 시점의 회원 고유 식별자·이메일 주소, 역할·소속 기관 식별자, 접속 환경 정보, 요청 컨텍스트"
                                        timing="오류 발생 시 정보통신망을 통해 전송"
                                        purpose="장애 진단 및 서비스 안정화"
                                        retention="오류 이벤트 보관 정책에 따름 (최대 90일)"
                                    />
                                </div>

                                <p className="text-xs">
                                    ※ 정보주체는 개인정보의 국외 이전을 거부할 수 있습니다.
                                    다만 거부하는 경우 AI 문서 분석·이메일 안내·이용 통계 수집 등 해당 기능의 이용이 제한되며,
                                    데이터베이스 호스팅에 대한 거부는 서비스 이용 자체가 불가능해질 수 있습니다.
                                    거부 의사는 소속 기관, 서비스 내 피드백 기능 또는 제11조의 연락처로 전달해 주세요.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* 제7조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제7조 (개인정보의 파기)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>실적 증빙용 임시 이미지는 AI 분석 직후 즉시 파기됩니다.</li>
                                <li>비영리 증빙서류(고유번호증/사업자등록증) 사본은 <strong>승인 후 30일 경과 시 자동 파기</strong>됩니다.</li>
                                <li>반려된 기관 신청서(신청자 이름·연락처·이메일, 고유번호, 증빙서류 사본)는 <strong>반려일로부터 90일 경과 시 자동 파기</strong>됩니다.</li>
                                <li>실적 입력·수정·삭제 이력(처리한 직원, 일시, 접속 IP, 변경 항목)은 <strong>기록 후 3년 경과 시 자동 파기</strong>됩니다.</li>
                                <li>기관 공지를 읽은 기록은 그 공지나 직원 계정을 삭제할 때 함께 파기되며, 그 외에는 기관이 서비스를 이용하는 동안 보관합니다.</li>
                                <li>개인정보 내보내기·권한 변경 등 고위험 행위의 감사 기록(처리한 직원, 일시, 접속 IP)은 사고 경위 확인을 위해 기관이 서비스를 이용하는 동안 보관하며, 내보낸 개인정보의 내용은 기록하지 않습니다.</li>
                                <li>
                                    기관을 삭제하면 30일의 유예 기간 동안 복구할 수 있으며, 유예 기간이 지나면 이용자·실적·상담 기록·사업·단체 정보 등
                                    <strong>해당 기관의 데이터를 자동으로 파기</strong>합니다. 소속 직원의 계정은 삭제되지 않고 기관 소속만 해제됩니다.
                                </li>
                                <li>
                                    다만 관계 법령에 따라 결제 기록은 결제일로부터 5년, 해당 기관의 감사 기록은 파기일로부터 2년간 보관한 뒤 파기하며,
                                    기관 이름은 이 기록들이 어느 기관의 것인지 확인하기 위해 남깁니다.
                                </li>
                                <li>파기된 정보가 남아 있을 수 있는 백업은 <strong>최대 90일 이내</strong>에 순차적으로 삭제됩니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제8조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제8조 (이용자의 권리)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>이용자(대상자)와 회원(직원)은 자신의 개인정보 열람, 정정, 삭제를 요청할 수 있습니다.</li>
                                <li>이용자(대상자) 정보는 기관이 관리하므로 <strong>이용 중인 기관</strong>에 먼저 요청해 주세요. 기관에 요청하기 어려우면 제11조의 연락처로 알려 주시면 해당 기관에 전달합니다.</li>
                                <li>기관관리자는 소속 직원의 정보를 관리할 수 있습니다.</li>
                                <li>개인정보 관련 문의는 제11조의 연락처로 접수할 수 있으며, 회원은 서비스 내 피드백 기능도 이용할 수 있습니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제9조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제9조 (개인정보 보호 조치)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>모든 데이터 전송은 HTTPS(SSL/TLS)로 암호화됩니다.</li>
                                <li>이용자·실적 등 핵심 데이터와 회원 계정·기관 신청 정보는 구글 클라우드의 국내(서울) 리전에 암호화되어 저장됩니다. 2026년 12월 26일 데이터베이스를 싱가포르에서 서울로 옮겼으며, 옮기기 전 자료는 삭제할 때까지 싱가포르에 남아 있습니다. 국외에서 처리되는 범위와 이전 내역은 제6조를 참고해 주세요.</li>
                                <li>이용자의 연락처와 주소는 저장 전 AES-256-GCM으로 한 번 더 암호화되어, 데이터베이스에 직접 접근하더라도 원문을 확인할 수 없습니다. 이름·생년월일·소득 구간·상담 기록·비고 등 <strong>그 밖의 항목에는 이 추가 암호화가 적용되지 않으며</strong>, 데이터베이스 저장소 암호화와 접근 권한 관리로 보호합니다.</li>
                                <li>모든 데이터는 기관 식별자 기반으로 기관 간 완전히 격리되며, 데이터베이스 접근 권한과 보안 규칙으로 타 기관 접근이 차단됩니다.</li>
                                <li>역할 기반 접근 제어(슈퍼관리자, 기관관리자, 직원 등)로 권한이 관리됩니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제10조 — 개인정보 보호법 제30조 제1항: 자동 수집 장치의 설치·운영 및 거부 사항 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제10조 (개인정보 자동 수집 장치의 설치·운영 및 거부)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-2">
                            <p>서비스는 다음 목적으로 쿠키와 브라우저 저장소를 사용합니다.</p>
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>로그인 상태 유지 (필수)</li>
                                <li>Google Analytics를 이용한 서비스 이용 통계 분석 (선택)</li>
                            </ul>
                            <p>정보주체는 다음 방법으로 거부할 수 있습니다.</p>
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>브라우저 설정에서 쿠키 저장을 막거나 삭제합니다. (예: Chrome — 설정 → 개인정보 보호 및 보안 → 서드 파티 쿠키)</li>
                                <li>이용 통계 수집만 막으려면 Google이 제공하는 &lsquo;Google 애널리틱스 차단 브라우저 부가기능&rsquo;을 설치합니다.</li>
                            </ul>
                            <p>
                                로그인 상태 유지에 필요한 저장소까지 막으면 서비스를 이용할 수 없습니다.
                                통계 수집을 거부해도 서비스 이용에는 제한이 없습니다.
                            </p>
                        </div>
                    </section>

                    {/* 제11조 — 개인정보 보호법 제30조 제1항: 보호책임자 또는 고충처리 부서의 이름과 연락처 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제11조 (운영 주체 및 개인정보 보호책임자)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <p>서비스를 운영하는 곳과, 개인정보 처리에 관한 문의·불만·피해 구제를 맡는 책임자는 다음과 같습니다.</p>
                            <dl className="bg-surface-50 dark:bg-surface-800 rounded-xl p-4 grid sm:grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                                <dt className="text-surface-500 dark:text-surface-400">운영 주체</dt>
                                <dd className="text-surface-700 dark:text-surface-300">소셜프리즘</dd>
                                <dt className="text-surface-500 dark:text-surface-400">개인정보 보호책임자</dt>
                                <dd className="text-surface-700 dark:text-surface-300">김종원 (대표)</dd>
                                <dt className="text-surface-500 dark:text-surface-400">연락처</dt>
                                <dd className="text-surface-700 dark:text-surface-300 break-all">
                                    <a href="mailto:ehsheh@gmail.com" className="min-h-12 inline-flex items-center text-primary-600 underline dark:text-primary-400">ehsheh@gmail.com</a>
                                </dd>
                            </dl>
                            <p>개인정보 침해에 대한 신고나 상담, 분쟁 조정이 필요하면 다음 기관에도 문의할 수 있습니다.</p>
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>개인정보침해신고센터: 국번 없이 118 (privacy.kisa.or.kr)</li>
                                <li>개인정보분쟁조정위원회: 1833-6972 (www.kopico.go.kr)</li>
                            </ul>
                        </div>
                    </section>

                    <div className="border-t border-surface-100 dark:border-surface-700 pt-4 text-center">
                        <p className="text-xs text-surface-600 dark:text-surface-400">
                            본 개인정보 처리방침은 2027년 1월 4일부터 시행됩니다.
                            (바뀐 내용 — 제1조·제5조·제6조 장애 정보 전용 입력란이 없음을 반영, 제1조·제6조·제7조 공지 읽음 기록 추가,
                            제6조·제9조 데이터베이스를 싱가포르에서 국내(서울)로 이전한 내용 반영, 제8조 권리 행사 방법 보완, 제9조 추가 암호화 범위 명시, 제11조 운영 주체, 개인정보 보호책임자 및 권익침해 구제 기관 신설)
                        </p>
                        <Link
                            to="/privacy/2026-10-12"
                            className="mt-2 mr-4 min-h-12 inline-flex items-center text-xs font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
                        >
                            직전 처리방침 보기 (2026년 10월 12일 시행)
                        </Link>
                        <Link
                            to="/privacy/2026-07-28"
                            className="mt-2 min-h-12 inline-flex items-center text-xs font-medium text-primary-600 underline hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
                        >
                            이전 개인정보 처리방침 보기 (2026년 7월 28일 시행)
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}

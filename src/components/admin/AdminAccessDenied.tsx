/**
 * 권한이 없는 관리자 화면 주소로 들어왔을 때의 안내.
 *
 * 메뉴에서 숨긴 화면도 주소를 직접 입력하거나 즐겨찾기로 올 수 있다. 예전에는 그대로 열리거나
 * 본문이 빈 채로 남았다. 조용히 다른 화면으로 돌려보내면 왜 옮겨졌는지 알 수 없어 이유를 적는다.
 * 여기는 안내일 뿐이고 데이터 접근은 서버가 따로 막는다.
 */
import { Link } from 'react-router-dom';

export default function AdminAccessDenied({ homePath }: { homePath: string }) {
    return (
        <div className="flex flex-col items-center justify-center gap-3 py-20 px-4 text-center">
            <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100">
                접근 권한이 없습니다
            </h1>
            <p className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                이 화면을 볼 수 있는 권한이 없습니다.<br />
                필요하면 기관 관리자에게 권한을 요청해 주세요.
            </p>
            <Link to={homePath} replace className="btn-primary min-h-12 inline-flex items-center justify-center">
                내 화면으로 돌아가기
            </Link>
        </div>
    );
}

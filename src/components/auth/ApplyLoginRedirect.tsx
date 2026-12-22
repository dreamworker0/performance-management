import { Navigate } from 'react-router-dom';
import { rememberPostLoginPath } from '../../lib/postLoginRedirect';

/**
 * 비로그인 방문자의 /apply — 신청 API가 로그인 토큰을 요구하므로 신청서를 보여주지 않고
 * 로그인 화면으로 보낸다. 로그인을 마치면 신청서로 돌아온다(postLoginRedirect).
 */
export default function ApplyLoginRedirect() {
    // 자식 Navigate의 이동(effect)이 이 컴포넌트의 effect보다 먼저 돈다 — 렌더 시점에 기억한다.
    // 같은 값을 덮어쓰기만 하므로 여러 번 렌더돼도 무해하다.
    rememberPostLoginPath('/apply');
    return <Navigate to="/login" replace state={{ from: 'apply' }} />;
}

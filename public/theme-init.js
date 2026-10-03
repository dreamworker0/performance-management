// React 마운트 전 theme-color 초기화 (FOUC 방지).
// CSP script-src 에서 'unsafe-inline' 을 빼기 위해 index.html 인라인 스크립트에서 옮겼다.
// head 에서 defer 없이 불러 동기로 실행된다.
(function () {
  try {
    var s = localStorage.getItem('theme-preference');
    var d = s === 'dark' || (s !== 'light' && window.matchMedia('(prefers-color-scheme:dark)').matches);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = d ? '#020617' : '#f8fafc';
  } catch { /* 저장소 접근 차단 등은 기본값 유지 */ }
})();

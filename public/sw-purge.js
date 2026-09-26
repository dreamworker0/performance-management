// 서비스 워커 강제 퍼지 (PURGE_VER을 바꾸면 재실행)
// 새로고침은 실제로 무언가를 지웠을 때만 한다 — 지울 것이 없는 첫 방문자까지 1초 뒤
// 새로고침하던 것을 2026-09-26 고쳤다(src/__tests__/lib/swPurge.test.ts).
// PURGE_VER 형식을 바꾸면 playwright.config.js 도 함께 고친다(그 값을 읽는다).
(function () {
    var PURGE_KEY = 'sw_purge_v';
    var PURGE_VER = '4';
    if (localStorage.getItem(PURGE_KEY) === PURGE_VER) return;
    var purged = [];
    if ('serviceWorker' in navigator) {
        purged.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
            regs.forEach(function (r) { r.unregister(); });
            return regs.length > 0;
        }));
    }
    if ('caches' in window) {
        purged.push(caches.keys().then(function (names) {
            names.forEach(function (n) { caches.delete(n); });
            return names.length > 0;
        }));
    }
    // IndexedDB 선별 삭제 — Firestore/Firebase 오프라인 캐시는 보존
    if (indexedDB && indexedDB.databases) {
        indexedDB.databases().then(function (dbs) {
            dbs.forEach(function (d) {
                if (d.name &&
                    d.name.indexOf('firestore') === -1 &&
                    d.name.indexOf('firebase') === -1) {
                    indexedDB.deleteDatabase(d.name);
                }
            });
        });
    }
    localStorage.setItem(PURGE_KEY, PURGE_VER);
    Promise.all(purged).then(function (results) {
        if (results.some(Boolean)) setTimeout(function () { location.reload(); }, 1000);
    }, function () { /* 조회 실패 — 새로고침하지 않는다 */ });
})();

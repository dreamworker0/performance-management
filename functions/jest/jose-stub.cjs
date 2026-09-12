/**
 * jose 스텁 — firebase-admin 14가 끌어오는 ESM 전용 패키지를 Jest가 못 읽는 문제 회피.
 *
 * firebase-admin 13은 jwks-rsa → jose@4.15.9(CJS·ESM 듀얼)를 썼고, 14는 jose@6.2.12
 * (`"type": "module"`, CJS 진입점 없음)를 쓴다. Node 22는 require(esm)을 하지만
 * Jest 30의 모듈 런타임은 Node 24.9 미만에서 그것을 하지 않는다 —
 * NODE_OPTIONS=--experimental-require-module 로도 풀리지 않는다(Jest가 Node 버전으로 판정).
 *
 * jose는 firebase-admin이 **Google 공개키로 ID 토큰 서명을 검증할 때만** 쓴다.
 * functions 테스트는 그 경로를 타지 않는다 — getAuth()·getFirestore()를 전부 모킹한다.
 * 그래서 스텁이 검증을 약화시키지 않는다.
 *
 * 다만 조용히 통과시키지는 않는다. 어떤 테스트가 실제로 jose를 쓰려 들면 즉시 던진다.
 * 그때는 이 스텁이 아니라 테스트 쪽을 고쳐야 한다는 신호다.
 */
const fail = () => {
  throw new Error(
    'jose 스텁이 호출됐다. functions 테스트가 실제 JWT 검증 경로를 타고 있다 — ' +
      'firebase-admin을 모킹하거나 이 스텁(jest/jose-stub.cjs)을 재검토할 것.',
  );
};

module.exports = new Proxy(
  {},
  {
    get: (_t, prop) => (prop === '__esModule' ? true : fail),
  },
);

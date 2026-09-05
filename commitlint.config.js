export default {
    extends: ['@commitlint/config-conventional'],
    rules: {
        // config-conventional 의 기본값은
        //   'subject-case': [2, 'never', ['sentence-case','start-case','pascal-case','upper-case']]
        // 인데, 이 규칙은 **영어 문장을 전제로 만들어졌다.** 제목이 한국어인 이 저장소에서는
        // 문장 형태를 전혀 검사하지 못하고, 제목 첫 낱말이 영문·숫자 고유명사일 때만
        // 우연히 걸린다.
        //
        // 2026-09-05 2차 감사 한 라운드에서만 네 번 막혔다 — 제목이 각각
        // `Cloud Run …`, `God Component …`, `CSP …`, `W8 …` 로 시작한 경우다. 넷 다
        // 고쳐야 할 문제가 아니라 그렇게 부르는 게 정확한 이름이었고, 매번 낱말 순서를
        // 비틀어 한국어를 앞으로 빼는 것으로만 통과시켰다. 즉 이 규칙은 커밋 품질을
        // 올린 적이 없고 제목을 부정확하게 만든 적만 있다.
        //
        // 나머지 config-conventional 규칙(type-enum·subject-empty·header-max-length 등)은
        // 그대로 둔다 — 절대 규칙 4가 요구하는 Conventional Commits 강제는 그쪽이 한다.
        'subject-case': [0],
    },
};

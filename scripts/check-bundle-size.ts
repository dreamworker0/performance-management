/**
 * 번들 크기 모니터링 스크립트
 * 빌드 후 dist/assets/ 내 JS/CSS 파일 크기를 합산하여 예산 초과 시 경고
 *
 * 사용법: node scripts/check-bundle-size.js (postbuild에서 자동 실행)
 */
import fs from 'fs';
import path from 'path';
import { gzipSync } from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist', 'assets');

// 예산 설정 (바이트)
const BUDGETS = {
    // JS 전체(code-split 청크 포함) — 총량 상한.
    //
    // 3000 → 3400KB (2026-09-05, 2차 감사 결정 1). 상향 시점 실측은 CI 빌드 2948.0KB로
    // **여유 1.7%**였다. 다음 중형 라이브러리 하나면 터지는 폭인데, 그 시점의 CI 실패는
    // "번들이 나빠졌다"가 아니라 "코드가 늘었다"만 알려준다.
    //
    // W6에서 총량 축소를 실제로 시도했고 **불가**로 결론 났다 — 1위 청크가 레거시 전용
    // Firestore SDK(527KB)이고, 그건 Firestore 경계를 걷어내야 사라진다(별도 라운드).
    // 즉 이 게이트를 좁게 유지해도 개발자가 할 수 있는 대응이 없다. 그런 게이트는
    // 무시되거나 매번 숫자만 올리게 된다.
    //
    // 총량은 "존재하는 코드량"이라 기능이 늘면 자연히 커진다. UX 를 지키는 진짜 게이트는
    // 아래 initialGzip 이고 **그건 조여 둔다**(180KB, 여유 6.3%). 총량은 폭주 감지용으로
    // 넉넉히, 초기 페이로드는 체감 회귀 감지용으로 빡빡하게 — 역할을 갈랐다.
    js: 3400 * 1024,
    css: 250 * 1024,  // CSS 전체: 250KB

    // 초기 페이로드(gzip): index.html이 직접 참조하는 스크립트·프리로드·스타일의 합.
    // 사용자가 첫 화면에서 실제로 내려받는 양이라 총량보다 체감에 직결된다.
    // 총량 예산만으로는 "청크를 더 쪼개도 총량은 그대로"라서 초기 로드가 무거워지는 변화를
    // 잡지 못했다.
    //
    // 기준선은 반드시 CI 빌드 실측으로 잡을 것 — 로컬에서 의존성이 하나라도 다르면
    // Rolldown의 청크 배치가 달라져 수치가 크게 어긋난다. 이 값을 처음 넣을 때 실제로
    // 그렇게 어긋난 값(134.8KB)에 맞췄다가 CI에서 false failure를 냈다.
    // 실측 2026-08-22 (CI, run 32546953578): 167.2KB.
    //
    // 여유 12.8KB는 의도적으로 좁게 잡았다. 이 게이트가 잡아야 하는 것은 "첫 화면에
    // 필요 없는 청크가 modulepreload에 올라오는" 변화이고, 그런 청크는 최소 12KB 이상이다
    // (예: react-query 12.3KB). 여유를 그보다 크게 두면 게이트가 침묵한다.
    // 의존성 상향으로 이 값을 넘기면 CI 실측으로 기준선을 다시 잡을 것.
    //
    // 2026-09-17: 174.3KB(여유 5.7KB)까지 차올랐던 것을 **144.4KB**로 내렸다.
    // 원인은 의존성이 아니라 manualChunks 규칙이었다 — '/react/' 조각이
    // node_modules/@sentry/react/ 에도 걸려 @sentry/react 가 react-vendor 로 들어갔고,
    // react-vendor 는 엔트리가 정적으로 의존하는 청크라 첫 화면 modulepreload 에 올라온다.
    // 늦게 초기화하려고 동적 import 해 둔 Sentry 가 부팅에 30KB 실려 오고 있었다.
    // 예산은 그대로 둔다 — 이 게이트가 잡아야 하는 것이 정확히 그 종류의 사고였고,
    // 실제로 잡아 줬다(여유가 5.7KB까지 좁아진 것이 신호였다).
    initialGzip: 180 * 1024,
};

const DIST_ROOT = path.resolve(__dirname, '..', 'dist');

/** index.html이 첫 화면에서 받아오는 자산 파일명 목록 (script src + modulepreload + stylesheet) */
function getInitialAssets(): string[] {
    const indexPath = path.join(DIST_ROOT, 'index.html');
    if (!fs.existsSync(indexPath)) return [];
    const html = fs.readFileSync(indexPath, 'utf8');
    const names = new Set<string>();
    for (const m of html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) {
        names.add(m[1]!);
    }
    return [...names];
}

interface FileInfo {
    name: string;
    size: number;
    sizeKB: string;
}

function getFileSizes(dir: string): { js: FileInfo[]; css: FileInfo[] } {
    const result: { js: FileInfo[]; css: FileInfo[] } = { js: [], css: [] };

    if (!fs.existsSync(dir)) {
        console.warn('⚠️  dist/assets 디렉터리가 없습니다. 먼저 빌드를 실행하세요.');
        process.exit(0);
    }

    const files = fs.readdirSync(dir);
    for (const file of files) {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) continue;

        const ext = path.extname(file).toLowerCase();
        const sizeKB = (stat.size / 1024).toFixed(1);

        if (ext === '.js') {
            result.js.push({ name: file, size: stat.size, sizeKB });
        } else if (ext === '.css') {
            result.css.push({ name: file, size: stat.size, sizeKB });
        }
    }

    return result;
}

/**
 * 예산 대비 결과를 한 줄로 낸다.
 *
 * 통과할 때도 **남은 여유를 함께 적는다**. 예전에는 예산 이내면 '✅ 이내'만 찍어서,
 * 여유가 1%대로 말라붙어도 CI 로그만 보고는 알 수 없었다 — 게이트가 터지는 순간까지
 * 침묵한다. 2026-09-05 실측에서 JS 총량 여유가 1.7%(51.9KB)뿐이었는데 그동안 아무
 * 신호도 없었다. 여유가 10% 미만이면 경고 표시를 붙여 미리 보이게 한다.
 * (경고는 표시만 — 통과·실패 판정은 바꾸지 않는다.)
 */
function reportBudget(label: string, actual: number, budget: number): boolean {
    const pct = (actual / budget) * 100;
    const left = budget - actual;
    if (actual > budget) {
        console.log(
            `   ⚠️  ${label} 예산 초과! (${formatSize(actual)} / ${formatSize(budget)}, ${pct.toFixed(1)}%)`,
        );
        return true;
    }
    const tight = pct >= 90;
    const mark = tight ? '🟡' : '✅';
    const note = tight ? '  ← 여유가 10% 미만입니다' : '';
    console.log(
        `   ${mark} ${label} 예산 이내 (${formatSize(actual)} / ${formatSize(budget)}, ` +
            `${pct.toFixed(1)}% 사용 · 여유 ${formatSize(left)})${note}`,
    );
    return false;
}

function formatSize(bytes: number): string {
    return (bytes / 1024).toFixed(1) + ' KB';
}

function main(): void {
    console.log('\n📦 번들 크기 리포트');
    console.log('─'.repeat(60));

    const files = getFileSizes(DIST_DIR);
    let hasWarning = false;

    // JS 리포트
    const jsTotal = files.js.reduce((sum, f) => sum + f.size, 0);
    console.log(`\n📄 JavaScript (${files.js.length}개 파일)`);
    files.js
        .sort((a, b) => b.size - a.size)
        .forEach(f => console.log(`   ${f.sizeKB.padStart(8)} KB  ${f.name}`));
    console.log(`   ${'─'.repeat(10)}`);
    console.log(`   ${formatSize(jsTotal).padStart(8)}     Total JS`);

    if (reportBudget('JS', jsTotal, BUDGETS.js)) hasWarning = true;

    // CSS 리포트
    const cssTotal = files.css.reduce((sum, f) => sum + f.size, 0);
    console.log(`\n🎨 CSS (${files.css.length}개 파일)`);
    files.css
        .sort((a, b) => b.size - a.size)
        .forEach(f => console.log(`   ${f.sizeKB.padStart(8)} KB  ${f.name}`));
    console.log(`   ${'─'.repeat(10)}`);
    console.log(`   ${formatSize(cssTotal).padStart(8)}     Total CSS`);

    if (reportBudget('CSS', cssTotal, BUDGETS.css)) hasWarning = true;

    // 초기 페이로드(gzip) — 사용자가 첫 화면에서 실제로 받는 양
    const initialAssets = getInitialAssets();
    if (initialAssets.length > 0) {
        console.log(`\n🚀 초기 페이로드 (${initialAssets.length}개, gzip 기준)`);
        let initialGzip = 0;
        const rows: { name: string; gz: number }[] = [];
        for (const name of initialAssets) {
            const p = path.join(DIST_DIR, name);
            if (!fs.existsSync(p)) continue;
            const gz = gzipSync(fs.readFileSync(p)).length;
            initialGzip += gz;
            rows.push({ name, gz });
        }
        rows.sort((a, b) => b.gz - a.gz)
            .forEach(r => console.log(`   ${formatSize(r.gz).padStart(8)}  ${r.name}`));
        console.log(`   ${'─'.repeat(10)}`);
        console.log(`   ${formatSize(initialGzip).padStart(8)}     Total (gzip)`);

        if (reportBudget('초기 페이로드', initialGzip, BUDGETS.initialGzip)) {
            console.log('      첫 화면에 필요 없는 청크가 modulepreload에 올라왔는지 확인하세요.');
            hasWarning = true;
        }
    }

    // 합계
    const total = jsTotal + cssTotal;
    console.log(`\n📊 총 번들 크기: ${formatSize(total)}`);
    console.log('─'.repeat(60));

    if (hasWarning) {
        console.log('⚠️  예산을 초과한 항목이 있습니다. 번들 최적화를 검토하세요.\n');
        // CI에서는 예산 초과를 실패로 처리한다(hard gate). postbuild로 모든 빌드에 붙어 있어
        // 로컬 빌드까지 막지 않도록 CI 환경(GitHub Actions는 CI=true)에서만 종료 코드 1을 낸다.
        if (process.env.CI) {
            console.error('❌ CI 번들 예산 초과 — 빌드를 실패 처리합니다.\n');
            process.exit(1);
        }
    } else {
        console.log('✅ 모든 번들 크기가 예산 이내입니다.\n');
    }
}

main();

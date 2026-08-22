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
    js: 3000 * 1024,  // JS 전체: 3000KB (code-split 청크 포함) — 총량 상한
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

    if (jsTotal > BUDGETS.js) {
        console.log(`   ⚠️  JS 예산 초과! (${formatSize(jsTotal)} / ${formatSize(BUDGETS.js)})`);
        hasWarning = true;
    } else {
        console.log(`   ✅ JS 예산 이내 (${formatSize(jsTotal)} / ${formatSize(BUDGETS.js)})`);
    }

    // CSS 리포트
    const cssTotal = files.css.reduce((sum, f) => sum + f.size, 0);
    console.log(`\n🎨 CSS (${files.css.length}개 파일)`);
    files.css
        .sort((a, b) => b.size - a.size)
        .forEach(f => console.log(`   ${f.sizeKB.padStart(8)} KB  ${f.name}`));
    console.log(`   ${'─'.repeat(10)}`);
    console.log(`   ${formatSize(cssTotal).padStart(8)}     Total CSS`);

    if (cssTotal > BUDGETS.css) {
        console.log(`   ⚠️  CSS 예산 초과! (${formatSize(cssTotal)} / ${formatSize(BUDGETS.css)})`);
        hasWarning = true;
    } else {
        console.log(`   ✅ CSS 예산 이내 (${formatSize(cssTotal)} / ${formatSize(BUDGETS.css)})`);
    }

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

        if (initialGzip > BUDGETS.initialGzip) {
            console.log(`   ⚠️  초기 페이로드 예산 초과! (${formatSize(initialGzip)} / ${formatSize(BUDGETS.initialGzip)})`);
            console.log('      첫 화면에 필요 없는 청크가 modulepreload에 올라왔는지 확인하세요.');
            hasWarning = true;
        } else {
            console.log(`   ✅ 초기 페이로드 예산 이내 (${formatSize(initialGzip)} / ${formatSize(BUDGETS.initialGzip)})`);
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

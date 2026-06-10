/* global require, __dirname */
const fs = require('fs');
const path = require('path');

function walk(dir) {
    let results = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
        file = path.join(dir, file);
        const stat = fs.statSync(file);
        if (stat && stat.isDirectory()) { 
            results = results.concat(walk(file));
        } else if (file.endsWith('.tsx')) { 
            results.push(file);
        }
    });
    return results;
}

const files = walk(path.join(__dirname, 'src'));

let changedFilesCount = 0;

files.forEach(file => {
    const original = fs.readFileSync(file, 'utf8');
    let content = original;

    // 1. flex-shrink-0 -> shrink-0, flex-shrink -> shrink
    // Must handle word boundaries safely
    content = content.replace(/(?<!\S)flex-shrink-0(?!\S)/g, 'shrink-0');
    content = content.replace(/(?<!\S)flex-shrink(?!\S)/g, 'shrink');

    // 3. outline-none -> outline-hidden
    content = content.replace(/(?<!\S)outline-none(?!\S)/g, 'outline-hidden');

    // 4. h-screen -> h-dvh, w-screen -> w-dvw, min-h-screen -> min-h-dvh, max-h-screen -> max-h-dvh
    content = content.replace(/(?<!\S)h-screen(?!\S)/g, 'h-dvh');
    content = content.replace(/(?<!\S)w-screen(?!\S)/g, 'w-dvw');
    content = content.replace(/(?<!\S)min-h-screen(?!\S)/g, 'min-h-dvh');
    content = content.replace(/(?<!\S)max-h-screen(?!\S)/g, 'max-h-dvh');

    // 5. Redundant transform
    content = content.replace(/(?<!\S)transform(?!\S)/g, '');
    // Clean up double spaces caused by removing transform
    content = content.replace(/  +/g, ' ');
    // Clean up trailing spaces in classes might happen, but usually fine.
    
    // 2. Calc function spacing [calc(100vh-180px)] -> [calc(100vh_-_180px)]
    // Use regex with replacer function for any calc() that is inside [calc(...)]
    content = content.replace(/calc\(([^)]+)\)/g, (match, inner) => {
        // Only modify if it looks like an arbitrary tailwind value using calc without spaces
        // If it's already got `_-_` or ` + ` it might be fine, but let's carefully replace `-` and `+` 
        // that don't have spaces or underscores around them.
        // Wait, standard CSS calc needs spaces like `100vh - 180px`. 
        // Tailwind v3 arbitrary values used `[calc(100vh-180px)]` or `[calc(100%-10px)]`. 
        // In Tailwind v4, we use `_` as space inside brackets, so `[calc(100vh_-_180px)]`.
        // If it's in an inline style, it should be `calc(100vh - 180px)` (already valid standard CSS).
        // Let's only do this replacement for strings that don't have spaces, 
        // which implies they are inside a tailwind arbitrary class string.
        if (!inner.includes(' ') && inner.match(/[A-Za-z0-9%](-|\+)[A-Za-z0-9]/)) {
            // It lacks spaces and has a + or - between alphanumerics or %.
            // e.g. 100vh-180px
            let newInner = inner.replace(/([A-Za-z0-9%])(-|\+)([A-Za-z0-9])/g, '$1_$2_$3');
            return `calc(${newInner})`;
        }
        return match;
    });

    if (content !== original) {
        fs.writeFileSync(file, content, 'utf8');
        changedFilesCount++;
    }
});

console.log(`Updated ${changedFilesCount} files.`);

/* global process */
import { build } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import fs from 'fs';

async function run() {
  const testFile = path.resolve('src/test-tailwind.tsx');
  fs.writeFileSync(testFile, `
    export function Test() {
      return (
        <div className="dark">
          <div className="dark:text-white"></div>
          <div className="text-gradient"></div>
          <div className="safe-bottom"></div>
          <div className="safe-top"></div>
          <div className="animate-slide-in"></div>
        </div>
      );
    }
  `);

  try {
    const result = await build({
      root: process.cwd(),
      plugins: [tailwindcss()],
      build: {
        write: false,
        lib: {
          entry: 'src/index.css',
          formats: ['es'],
        },
        rollupOptions: {
          external: [/^react/, /^react-dom/, /^react-router-dom/, /^zustand/, /^firebase/],
        }
      },
      logLevel: 'silent',
    });

    const output = Array.isArray(result) ? result[0] : result;
    const cssAsset = output.output.find(asset => asset.type === 'asset' && asset.fileName.endsWith('.css'));

    if (!cssAsset) {
      console.error('FAIL: No CSS asset generated');
      process.exit(1);
    }

    const css = typeof cssAsset.source === 'string' ? cssAsset.source : new TextDecoder().decode(cssAsset.source);
    
    const tests = [
      { name: 'dark variant', regex: /:is\(\.dark \*\)\\?:is\(\.dark:text-white\)/ },
      { name: 'dark class', regex: /\.dark\{/ },
      { name: 'text-gradient utility', regex: /\.text-gradient\{/ },
      { name: 'safe-bottom utility', regex: /\.safe-bottom\{/ },
      { name: 'safe-top utility', regex: /\.safe-top\{/ },
      { name: 'slide-in animation', regex: /\.animate-slide-in\{/ },
      { name: 'slide-in keyframes', regex: /@keyframes slideIn\{/ },
    ];

    let pass = true;
    for (const test of tests) {
      if (!test.regex.test(css)) {
        console.error(`FAIL: ${test.name} missing or incorrect format.`);
        pass = false;
      } else {
        console.log(`PASS: ${test.name}`);
      }
    }

    if (pass) {
      console.log('ALL PASS');
    }
  } catch (err) {
    console.error('FAIL: Error during build', err);
  } finally {
    fs.unlinkSync(testFile);
  }
}

run();

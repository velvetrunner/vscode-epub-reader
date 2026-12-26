import { cpSync } from 'node:fs';
import { build, context } from 'esbuild';

const production = process.argv.includes('--production');
const common = { bundle: true, minify: production, sourcemap: production ? false : 'linked', logLevel: 'info' };

// One extension bundle serves the desktop and the web extension host.
// platform "browser" makes any import of a Node.js module a build error.
const targets = [
  {
    ...common,
    entryPoints: ['src/extension/extension.ts'],
    outfile: 'dist/extension.js',
    platform: 'browser',
    format: 'cjs',
    target: 'es2023',
    external: ['vscode'],
  },
  {
    ...common,
    entryPoints: ['src/webview/main.ts', 'src/webview/main.css'],
    outdir: 'dist/webview',
    platform: 'browser',
    format: 'iife',
    target: 'es2023',
  },
];

cpSync('assets/fonts', 'dist/fonts', { recursive: true });

if (process.argv.includes('--watch')) {
  await Promise.all(targets.map(async t => (await context(t)).watch()));
} else {
  await Promise.all(targets.map(t => build(t)));
}

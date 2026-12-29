import { cpSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { build, context } from 'esbuild';

const production = process.argv.includes('--production');
const common = { bundle: true, minify: production, sourcemap: production ? false : 'linked', logLevel: 'info' };

/**
 * The MathML polyfills of the W3C change the document that they are loaded into. The book is in a frame without
 * scripts, so the module becomes a function that gets the document to work on. See docs/adr/0010-math.md.
 */
const scopedPolyfills = {
  name: 'scoped-mathml-polyfills',
  setup(build) {
    build.onLoad({ filter: /mathml-polyfills[\\/]allpolyfillsbundle-module\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const body = source.replace(/^export \{ _MathTransforms as default \};\s*$/m, 'return _MathTransforms;');
      if (body === source || /^(import|export)\b/m.test(body)) throw new Error('mathml-polyfills has changed: check the scoped build');
      return { contents: `export default function (document, window, getComputedStyle, requestAnimationFrame, queueMicrotask, ResizeObserver, HTMLElement, customElements) {\n${body}\n}`, loader: 'js' };
    });
  },
};

/** The styles for the MathML of Temml, only for the formulas that it made. The font and the numbers come from the reader. */
const temmlStyles = {
  name: 'temml-styles',
  setup(build) {
    build.onLoad({ filter: /temml[\\/]dist[\\/]Temml-STIX2\.css$/ }, async ({ path }) => {
      const css = (await readFile(path, 'utf8'))
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/@font-face\s*\{[^}]*\}/, '')
        .replace(/@-moz-document[\s\S]*?\n\}/, '')
        .replace(/font-family:[^;]*;/g, '')
        .replace(/\.tml-eqn::before\s*\{[^}]*\}\s*body\s*\{[^}]*\}/, '')
        .replace(/^(\s*)math(?![-\w])/gm, '$1math[data-reader-tex]')
        .replace(/^(\s*)(menclose|mfrac|mtable|msqrt|mover|mo)\b/gm, '$1math[data-reader-tex] $2')
        .replace(/^\s+|\n\s*(?=\n)/gm, '');
      if (/font-family|url\((?!"data:|%23)|tmlEqnNo/.test(css)) throw new Error('temml has changed: check its styles');
      return { contents: `${css}\nmath[data-reader-tex] mtd:has(> mtext > .tml-eqn, > .tml-tag) { text-align: -webkit-right; }`, loader: 'text' };
    });
  },
};

/** The audio packages can also read files in Node.js. The page has no such modules, and does not use that part. */
const noNode = {
  name: 'no-node',
  setup(build) {
    build.onResolve({ filter: /^node:/ }, ({ path }) => ({ path, namespace: 'no-node' }));
    build.onLoad({ filter: /.*/, namespace: 'no-node' }, () => ({ contents: 'module.exports = {}', loader: 'js' }));
  },
};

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
    plugins: [scopedPolyfills, temmlStyles],
    target: 'es2023',
  },
  {
    ...common,
    entryPoints: ['src/decoder/decoder.ts'],
    outfile: 'dist/webview/decoder.js',
    platform: 'browser',
    format: 'iife',
    globalName: 'readerDecoder',
    plugins: [noNode],
    target: 'es2023',
  },
];

cpSync('assets/fonts', 'dist/fonts', { recursive: true });

if (process.argv.includes('--watch')) {
  await Promise.all(targets.map(async t => (await context(t)).watch()));
} else {
  await Promise.all(targets.map(t => build(t)));
}

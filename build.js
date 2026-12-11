// Bundles the renderer (src/) into dist/bundle.js with esbuild and copies fonts.
// --release (npm run dist) leaves the test and automation harnesses out of the bundle: main.js
// only calls them under `if (__HARNESS__)`, and its imports of them resolve to empty stand-ins.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const release = process.argv.includes('--release');
const HARNESS = /^src\/(smoke|perf|trailer|stresslive)\.js$|^src\/harness\//;
const stubHarness = {
  name: 'stub-harness',
  setup(b) {
    const main = path.resolve('src/main.js');
    b.onResolve({ filter: /^\.\/(smoke|perf|trailer|stresslive)\.js$/ }, (a) => (a.importer === main ? { path: a.path, namespace: 'harness-stub' } : undefined));
    b.onLoad({ filter: /.*/, namespace: 'harness-stub' }, () => ({
      contents: 'export const runSmoke = null, runCrashTest = null, runPerf = null, runTrailer = null, recordFinale = null, runStress = null;',
    }));
  },
};

(async () => {
  const out = await esbuild.build({
    entryPoints: ['src/main.js'],
    bundle: true,
    outfile: 'dist/bundle.js',
    format: 'iife',
    target: 'chrome120',
    sourcemap: true,
    define: { __HARNESS__: String(!release) },
    plugins: release ? [stubHarness] : [],
    metafile: release,
    logLevel: 'warning',
  });
  if (release) {
    const { inputs } = out.metafile.outputs['dist/bundle.js'];
    const leaked = Object.keys(inputs).filter((f) => HARNESS.test(f) && inputs[f].bytesInOutput > 0);
    if (leaked.length) throw new Error('harness code in the release bundle: ' + leaked.join(', '));
  }

  // The simulation is also bundled as an ES module so the headless test can run it in Node.
  esbuild.buildSync({
    entryPoints: ['src/game/sim.js'],
    bundle: true,
    outfile: 'dist/sim.mjs',
    format: 'esm',
    platform: 'node',
    logLevel: 'warning',
  });
  // ...and with the engine harness's extras (big test world, theme regions) for test/bigmaptest.mjs
  esbuild.buildSync({
    entryPoints: ['src/harness/testkit.js'],
    bundle: true,
    outfile: 'dist/testkit.mjs',
    format: 'esm',
    platform: 'node',
    logLevel: 'warning',
  });

  // Rounded fonts (Fredoka for headings, Nunito for body text), bundled locally.
  const fontDir = path.join('dist', 'fonts');
  fs.mkdirSync(fontDir, { recursive: true });
  const fonts = [
    ['fredoka', [500, 600, 700]],
    ['nunito', [400, 600, 700, 800]],
  ];
  for (const [family, weights] of fonts) {
    for (const w of weights) {
      const file = `${family}-latin-${w}-normal.woff2`;
      fs.copyFileSync(path.join('node_modules', '@fontsource', family, 'files', file), path.join(fontDir, file));
    }
  }

  console.log(release ? 'build ok (release)' : 'build ok');
})().catch((e) => {
  if (!e.errors) console.error(e); // esbuild has already printed its own errors
  process.exit(1);
});

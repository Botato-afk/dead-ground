// Checks areas against the area contract (build step 5, docs/progression-design.md), without
// touching dist/: it bundles what it needs to a private temp file.
//
//   node scripts/check-area.mjs <areaKey> [...]      check these areas
//   node scripts/check-area.mjs --map <areaKey>      ...and print the area as ASCII
//
// The contract, per area:
//   - 72 x 72 cells; tier, theme, zombies, roles and 5+ objective templates
//   - a valid world: modules inside the area and apart, doorways open, slots on free cells and all
//     reachable on foot from every gateway
//   - the four gateways (the middle 12 cells of each edge, 4 deep) free of anything solid
//   - 3+ slots for every role it lists, inside the area
//   - every objective template makes an objective over 20 draws, inside the area, its text filled
//     in; templates with places vary between draws; boss and hunt zombies exist
//   - every module it places builds inside its footprint in all 8 orientations
import { build } from 'esbuild';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { rmSync } from 'fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const showMap = args.includes('--map');
const keys = args.filter((a) => !a.startsWith('--'));
if (!keys.length) {
  console.log('usage: node scripts/check-area.mjs [--map] <areaKey> [...]');
  process.exit(2);
}

const out = join(tmpdir(), `dg-check-area-${process.pid}-${Date.now()}.mjs`);
await build({
  stdin: {
    contents: `
      export { createWorld } from './src/game/mapgen.js';
      export { checkWorld, findSlots, gateRects, GATE } from './src/game/modules.js';
      export { MODULES } from './src/data/modules/index.js';
      export { AREAS } from './src/data/areas.js';
      export { makeObjective } from './src/game/run.js';
      export { mulberry32 } from './src/game/rng.js';
      export { ZOMBIES } from './src/data/zombies.js';`,
    resolveDir: ROOT,
    loader: 'js',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const L = await import(pathToFileURL(out).href);
rmSync(out, { force: true });
const { createWorld, checkWorld, findSlots, gateRects, MODULES, AREAS, makeObjective, mulberry32, ZOMBIES } = L;

let failed = 0;
const report = (name, problems) => {
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'PASS'} ${name}${problems.length ? '\n  - ' + problems.slice(0, 12).join('\n  - ') + (problems.length > 12 ? `\n  - ...and ${problems.length - 12} more` : '') : ''}`);
};

// an area on a test map with an empty strip on every side, each a neighbour (so all four gateways
// are kept clear of filler, as between real neighbours); the south strip holds the player spawn the
// world check walks from
const M = 8;
function testWorld(key) {
  const def = AREAS[key];
  const [w, d] = def.size;
  const strip = (k, size, spawn) => ({ key: k, name: k, tier: 1, size, slots: spawn ? [{ tags: ['spawn'], at: [size[0] / 2, size[1] / 2] }] : [] });
  const areas = [
    { area: key, at: [M, M] },
    { area: strip('probe', [w, M], true), at: [M, M + d] },
    { area: strip('probeN', [w, M]), at: [M, 0] },
    { area: strip('probeW', [M, d]), at: [0, M] },
    { area: strip('probeE', [M, d]), at: [M + w, M] },
  ];
  const neighbours = ['probe', 'probeN', 'probeW', 'probeE'].map((p) => [key, p]);
  return createWorld({ id: 901, size: [w + 2 * M, d + 2 * M], theme: def.theme, areas, neighbours }, { raw: true });
}

// reachability from each gateway: every slot of the area must be reachable from all four
function gatewayReach(world, def) {
  const { W, H, grid } = world;
  const bad = [];
  const rects = Object.fromEntries(Object.entries(gateRects(def.size)).map(([k, [x, z, w, d]]) => [k, [x + M, z + M, w, d]]));
  const cellsOf = (s) => Math.floor(s.z) * W + Math.floor(s.x);
  for (const [side, [x, z, w, d]] of Object.entries(rects)) {
    const seen = new Uint8Array(W * H), q = [];
    for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) if (grid[j * W + i] === 0 && !seen[j * W + i]) (seen[j * W + i] = 1), q.push(j * W + i);
    while (q.length) {
      const c = q.pop();
      for (const n of [c - 1, c + 1, c - W, c + W]) {
        if (n < 0 || n >= W * H || seen[n] || (grid[n] !== 0 && grid[n] !== 2)) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
    const lost = world.slots.filter((s) => !s.area.startsWith('probe') && !seen[cellsOf(s)]);
    if (lost.length) bad.push(`from the ${side} gateway, can't reach ${lost.slice(0, 4).map((s) => `${s.tags.join('/')} at ${s.x},${s.z}`).join('; ')}`);
  }
  return bad;
}

function checkModule(key) {
  const def = MODULES[key];
  const [w, d] = def.size;
  const S = Math.max(w, d) + 8;
  const bad = [];
  if (!def.name) bad.push('no name (objectives refer to it by name: "the barn")');
  for (let rot = 0; rot < 4; rot++) {
    for (const flip of [false, true]) {
      const area = { key: 'test', tier: 1, size: [S, S], modules: [{ m: key, at: [4, 4], rot, flip }], slots: [{ tags: ['spawn'], at: [2, 2] }] };
      const world = createWorld({ id: 900, size: [S, S], theme: AREAS[keys[0]].theme, areas: [{ area, at: [0, 0] }] }, { raw: true });
      const tag = `rot ${rot}${flip ? ' flipped' : ''}`;
      bad.push(...checkWorld(world).map((s) => `${tag}: ${s}`));
      const m = world.modules[0];
      const inRect = (x, z, x1 = x, z1 = z) => x >= m.x0 && z >= m.z0 && x1 <= m.x1 && z1 <= m.z1;
      for (const s of world.solids) if (!inRect(s.x, s.z, s.x + s.w, s.z + s.d)) bad.push(`${tag}: ${s.kind} at ${s.x},${s.z} outside the footprint`);
      for (const l of world.spots.loot) if (!inRect(l.px, l.pz, l.px + 1, l.pz + 1)) bad.push(`${tag}: ${l.kind} loot at ${l.px},${l.pz} outside the footprint`);
    }
  }
  return [...new Set(bad)];
}

const TAG_CH = { extract: 'X', boss: 'B', station: 'S', defend: 'F', souls: 'O', escort: 'E', dropoff: 'D', pickup: 'P', spawn: 's', perk: 'k', box: 'b', shop: 'u', forge: 'f' };
function ascii(world, def) {
  const { W, grid } = world;
  const [w, d] = def.size;
  const rows = [];
  const chAt = new Map();
  for (const s of world.solids) {
    const c = s.kind === 'tree' ? 'T' : s.kind === 'water' ? '~' : s.kind === 'bush' ? ',' : s.low ? '+' : '#';
    for (let j = s.z; j < s.z + s.d; j++) for (let i = s.x; i < s.x + s.w; i++) chAt.set(j * W + i, c);
  }
  for (const l of world.spots.loot) chAt.set(Math.floor(l.pz) * W + Math.floor(l.px), 'L');
  for (const s of world.slots) {
    if (s.area.startsWith('probe')) continue;
    const t = Object.keys(TAG_CH).find((k) => s.tags.includes(k));
    chAt.set(Math.floor(s.z) * W + Math.floor(s.x), t ? TAG_CH[t] : '?');
  }
  const gates = Object.values(gateRects(def.size));
  const inGate = (i, j) => gates.some(([x, z, gw, gd]) => i >= x && i < x + gw && j >= z && j < z + gd);
  for (let j = 0; j < d; j++) {
    let row = '';
    for (let i = 0; i < w; i++) {
      const k = (j + M) * W + i + M;
      row += chAt.get(k) || (grid[k] === 3 ? '~' : grid[k] ? '#' : inGate(i, j) ? '=' : '.');
    }
    rows.push(row);
  }
  console.log(`\n${def.name} (${def.key}), ${w}x${d}, area-local coordinates. Legend: # wall/building, + low solid, ~ water, T tree, , bush, L loot, = gateway,`);
  console.log(`  slots: ${Object.entries(TAG_CH).map(([t, c]) => `${c} ${t}`).join(', ')}, ? other tag`);
  console.log('     ' + Array.from({ length: Math.ceil(w / 10) }, (_, i) => String(i * 10).padEnd(10)).join(''));
  rows.forEach((r, j) => console.log(String(j).padStart(3) + '  ' + r));
}

const modulesSeen = new Set();
for (const key of keys) {
  const def = AREAS[key];
  if (!def) {
    report(`area ${key}`, [`no area '${key}' in AREAS`]);
    continue;
  }
  const meta = [];
  if (def.size[0] !== 72 || def.size[1] !== 72) meta.push(`size ${def.size} (must be 72 x 72)`);
  if (!(def.tier >= 1 && def.tier <= 4)) meta.push('tier must be 1-4');
  if (!def.theme) meta.push('no theme');
  if (!def.zombies || !def.zombies.length) meta.push('no zombie pool');
  for (const z of def.zombies || []) if (!ZOMBIES[z.type]) meta.push(`zombie pool: unknown type ${z.type}`);
  if (!def.roles || !def.roles.length) meta.push('no roles');
  if (!def.objectives || def.objectives.length < 5) meta.push(`${(def.objectives || []).length} objective templates (5+ needed)`);
  if (def.boss && !ZOMBIES[def.boss.zombie]) meta.push(`boss: unknown zombie ${def.boss.zombie}`);
  report(`${key}: definition`, meta);

  const world = testWorld(key);
  const a = world.areas.find((x) => x.key === key);
  report(`${key}: valid world (modules inside and apart, doorways open, slots free and reachable)`, checkWorld(world));
  report(`${key}: every slot reachable from all four gateways`, gatewayReach(world, def));

  const gateBad = [];
  for (const [side, [x, z, w, d]] of Object.entries(gateRects(def.size))) {
    let blocked = 0;
    for (let j = z + M; j < z + M + d; j++) for (let i = x + M; i < x + M + w; i++) if (world.grid[j * world.W + i] !== 0) blocked++;
    if (blocked) gateBad.push(`${side} gateway: ${blocked} blocked cells`);
  }
  report(`${key}: gateways clear`, gateBad);

  const roleBad = [];
  for (const r of def.roles || []) {
    const n = findSlots(world, { tag: r, area: key }).length;
    if (n < 3) roleBad.push(`role ${r}: ${n} slots`);
  }
  if (def.boss && !findSlots(world, { tag: def.boss.spot, area: key }).length) roleBad.push(`boss spot '${def.boss.spot}' has no slot`);
  report(`${key}: 3+ slots per role`, roleBad);

  const objBad = [];
  const g = { world, rng: mulberry32(1), players: [] };
  for (const t of def.objectives || []) {
    if (!t.id) objBad.push(`a template has no id: ${t.card || t.text}`);
    if (t.zombie && !ZOMBIES[t.zombie]) objBad.push(`${t.id}: unknown zombie ${t.zombie}`);
    const places = new Set();
    for (let k = 0; k < 20; k++) {
      const st = makeObjective(g, a, t);
      if (!st) {
        objBad.push(`${t.id}: can't be made (too few slots with its tags?)`);
        break;
      }
      const ps = [st.spot, st.from, st.to, ...(Array.isArray(st.spots) ? st.spots : [])].filter(Boolean);
      if (ps.some((s) => s.area !== key)) objBad.push(`${t.id}: a place outside the area`);
      if (/[{}]/.test(st.text + st.card)) objBad.push(`${t.id}: unfilled text: ${st.card} / ${st.text}`);
      places.add(ps.map((s) => s.x + ',' + s.z).join(' '));
    }
    if (t.type !== 'hunt' && t.type !== 'boss' && places.size < 2) objBad.push(`${t.id}: always goes to the same place`);
  }
  report(`${key}: objective templates`, [...new Set(objBad)]);

  for (const m of def.modules || []) {
    if (modulesSeen.has(m.m)) continue;
    modulesSeen.add(m.m);
    report(`${key}: module ${m.m} in all 8 orientations`, MODULES[m.m] ? checkModule(m.m) : [`no module '${m.m}'`]);
  }
  if (showMap) ascii(world, def);
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);

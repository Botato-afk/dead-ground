// Engine on a big map (build step 1 of docs/progression-design.md), on the game's 216 m map of nine
// areas: the path field stays near the players and as cheap as on a 128 m map, zombies beyond it
// still come, snapshots for guests are culled by distance and stay in budget, and themes are
// looked up and blended per area. Empty test maps stand in where a test needs open ground.
import {
  Game, getMap, createWorld, mulberry32, FlowField, FIELD_RANGE, FARM_ID, plainMap,
  cullSnapshot, expandSnapshot, outOfReach, CULL_R, themeWeights, themeAt, uniformTheme, BLEND,
} from '../dist/testkit.mjs';
import { CHARS, checker, done, idle, nearestZombie, pct, avg } from './helpers.mjs';

const check = checker('  ');
const DT = 1 / 60;
const BIG = 1; // the game's map
const botRng = mulberry32(99);

// map: an id, or a map definition (the empty test maps)
const game = (map, n = 4, seed = 5) => new Game({
  ...(typeof map === 'number' ? { mapId: map } : { map }), mode: 'sandbox', seed,
  players: CHARS.slice(0, n).map((skill, id) => ({ id, name: 'P' + id, skill })),
});
// a free cell near (x, z)
function openNear(w, x, z) {
  for (let r = 0; r < 20; r++) {
    for (let k = 0; k < 16; k++) {
      const cx = Math.floor(x + Math.cos(k) * r), cz = Math.floor(z + Math.sin(k) * r);
      let ok = cx > 2 && cz > 2 && cx < w.W - 3 && cz < w.H - 3;
      for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1; i++) if (w.grid[(cz + j) * w.W + cx + i] !== 0) ok = false;
      if (ok) return { x: cx + 0.5, z: cz + 0.5 };
    }
  }
  return { x, z };
}
function bot(g, p) {
  if (p.state !== 'alive') return idle(p);
  const [best, bd] = nearestZombie(g, p, 22);
  const inp = idle(p);
  if (best) Object.assign(inp, { ax: best.x, az: best.z, fire: true, mx: bd < 4 ? (p.x - best.x) / bd : 0, mz: bd < 4 ? (p.z - best.z) / bd : 0 });
  if (botRng() < 0.02) inp.acts.ability = true;
  return inp;
}
const run = (g, n, input = bot, each) => {
  for (let i = 0; i < n && !g.result; i++) {
    for (const p of g.players) {
      if (p.state === 'alive') p.hp = p.maxHp;
      const w = g.curWeapon(p);
      if (w) w.reserve = 999;
      g.setInput(p.id, input(g, p));
    }
    if (each) each(i);
    else g.update(DT);
    g.drainEvents();
  }
};

// ------------------------------------------------------------ the map
const map = getMap(BIG);
const world = createWorld(map);
check('the nine-area map builds', world.W >= 216 && world.H >= 216 && world.regions.length === 9, `${world.W} x ${world.H} m, ${world.solids.length} solids, ${world.spots.loot.length} containers`);
check('createWorld passes regions through (empty when a map has none)', createWorld(plainMap(64)).regions.length === 0);
// a map built from areas gets one region per area
const farm = createWorld(getMap(FARM_ID));
check('a map built from areas gets a region per area', farm.regions.length === farm.areas.length && farm.areas.length >= 2, `${farm.regions.length} regions, ${farm.areas.length} areas`);

// ------------------------------------------------------------ path field
{
  // the four players stand in the four corner areas: the worst case for a union of fields
  const g = game(BIG);
  const corners = [0, 2, 6, 8].map((i) => world.regions[i]);
  const spots = corners.map((r) => openNear(g.world, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2));
  g.players.forEach((p, i) => Object.assign(p, spots[i]));
  const f = new FlowField(g.world);
  f.begin(g.players, g.sgrid, FIELD_RANGE);
  let slices = 1;
  while (!f.run(3000)) slices++;
  const cells = f.dist.reduce((n, d) => n + (d < Infinity ? 1 : 0), 0);
  const ranged = f.dist.every((d) => d === Infinity || d <= FIELD_RANGE);
  // the old maps' biggest size (128 m) with one player, unbounded, is the budget to stay near
  const lab = game(plainMap(128), 1);
  const full = new FlowField(lab.world);
  full.begin(lab.players, lab.sgrid);
  let fullSlices = 1;
  while (!full.run(3000)) fullSlices++;
  const one = new FlowField(g.world);
  one.begin([g.players[0]], g.sgrid, FIELD_RANGE);
  let oneSlices = 1;
  while (!one.run(3000)) oneSlices++;
  check('the path field stops at its range', ranged, `range ${FIELD_RANGE}, ${cells} of ${g.world.W * g.world.H} cells reached by 4 spread players`);
  check('one player\'s field rebuilds faster than a whole 128 m map\'s', oneSlices <= fullSlices, `${oneSlices} slices vs ${fullSlices} for 128 m`);
  check('four players far apart stay within ~2x a whole 128 m map', slices <= fullSlices * 2.2, `${slices} slices`);
  const time = (fn) => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) fn();
    return (performance.now() - t0) / 20;
  };
  const ms = time(() => f.compute(g.players, g.sgrid, FIELD_RANGE)), fullMs = time(() => full.compute(lab.players, lab.sgrid));
  // (wall-clock is noisy on a busy machine; the slice counts above are the exact measure)
  check('a 4-player rebuild on the big map costs about what a 128 m map\'s did', ms < fullMs * 3.5, `${ms.toFixed(2)} ms vs ${fullMs.toFixed(2)} ms for 128 m unbounded`);
}

// ------------------------------------------------------------ zombies beyond the field, spawns
{
  // an empty 216 m map: 100 m of clear ground north to south, so nothing but the field steers it
  const g = game(plainMap(216), 1);
  g.setThreat(5);
  g.creep = 0;
  g.calmT = 1e9;
  const p = g.players[0];
  const strip = 108;
  Object.assign(p, openNear(g.world, strip, 112));
  run(g, 30, (g, p) => idle(p)); // the first field
  // a walker far outside the field walks straight at the player while it's out there
  const far = openNear(g.world, strip, 10);
  const z = g.spawnZombie('walker', far.x, far.z, false);
  z.speed = 4;
  z.hp = z.maxHp * 0.7;
  const d0 = Math.hypot(z.x - p.x, z.z - p.z);
  check('a zombie beyond the field has no field direction', g.field.dirAt(z.x, z.z) === null, `${d0.toFixed(0)} m away`);
  run(g, 60 * 2, (g, p) => idle(p));
  const d1 = Math.hypot(z.x - p.x, z.z - p.z);
  check('it heads straight for the player', d1 < d0 - 6, `${d0.toFixed(0)} m -> ${d1.toFixed(0)} m in 2 s`);
  // still outside after a few seconds: it climbs out near the player instead, as it was
  run(g, 60 * 3, (g, p) => idle(p));
  const d2 = Math.hypot(z.x - p.x, z.z - p.z);
  check('left behind, it regroups near the player', g.zombies.includes(z) && d2 <= 45 && z.hp === z.maxHp * 0.7, `${d2.toFixed(0)} m away after 5 s, same zombie and health`);
  run(g, 60 * 20, (g, p) => idle(p));
  const d3 = Math.hypot(z.x - p.x, z.z - p.z);
  check('then reaches the player along the field', !z.dead && d3 < 6, `${d3.toFixed(1)} m after 25 s`);
  g.zombies.length = 0;
  const spawned = [];
  for (let i = 0; i < 60; i++) if (g.spawnRegular()) spawned.push(g.zombies[g.zombies.length - 1]);
  const dists = spawned.map((q) => Math.hypot(q.x - p.x, q.z - p.z));
  check('spawns stay local on the big map', spawned.length > 40 && Math.max(...dists) <= 45, `${spawned.length} spawned, ${Math.min(...dists).toFixed(0)}-${Math.max(...dists).toFixed(0)} m away`);
}

// ------------------------------------------------------------ snapshot culling
{
  // two pairs far apart, a big crowd around both, round 14
  const g = game(BIG, 4, 11);
  const q0 = world.regions[0], q8 = world.regions[8];
  const a = openNear(g.world, q0.x0 + 40, q0.z0 + 40), b = openNear(g.world, q8.x0 + 36, q8.z0 + 36);
  g.players.forEach((p, i) => Object.assign(p, openNear(g.world, (i < 2 ? a : b).x + i, (i < 2 ? a : b).z)));
  // threat 14 with the spawn cap full (a roaming pack that never ends)
  g.setThreat(14);
  g.calmT = 0;
  g.pack = 1e9;
  run(g, 60 * 25); // let it fill up
  const ticks = [], sizes = [], fulls = [];
  let okCull = true, okExpand = true, okNear = true;
  run(g, 60 * 40, bot, (i) => {
    const t0 = performance.now();
    g.update(DT);
    ticks.push(performance.now() - t0);
    if (i % 3) return;
    const snap = g.snapshot();
    const wire = cullSnapshot(snap);
    sizes.push(JSON.stringify({ t: 'snap', s: wire }).length);
    fulls.push(JSON.stringify(snap).length);
    const near = (x, zz, r = CULL_R) => snap.P.some((p) => Math.hypot(p.x - x, p.z - zz) <= r);
    if (!wire.Z.every((z) => near(z[2], z[3])) || !wire.H.every((h) => near(h[2], h[3], CULL_R + h[4]))) okCull = false;
    if (snap.Z.filter((z) => near(z[2], z[3])).length !== wire.Z.length) okNear = false;
    const back = expandSnapshot(JSON.parse(JSON.stringify(wire)));
    if (JSON.stringify(back.C) !== JSON.stringify(snap.C)) okExpand = false;
  });
  check('guests are sent only what is near some player', okCull && okNear);
  check('containers come back exactly (full flags and search progress)', okExpand, `${g.containers.length} containers`);
  check('4-player tick stays cheap on the big map (threat 14, two groups)', pct(ticks, 0.99) < 6, `avg ${avg(ticks).toFixed(2)} ms, p99 ${pct(ticks, 0.99).toFixed(2)} ms, ${g.zombies.length} zombies`);
  check('culled snapshots stay in the 24 KB budget', pct(sizes, 0.99) < 24 * 1024, `p99 ${(pct(sizes, 0.99) / 1024).toFixed(1)} KB (unculled ${(pct(fulls, 0.99) / 1024).toFixed(1)} KB)`);
  const s = cullSnapshot(g.snapshot());
  const p0 = g.players[0];
  check('leaving reach reads as leaving, not dying', outOfReach(s, p0.x + CULL_R + 5, p0.z + 300) && !outOfReach(s, p0.x + 10, p0.z) && !outOfReach(g.snapshot(), 9999, 9999));
}

// ------------------------------------------------------------ theme regions
{
  // the Farmstead (south-west) and Downtown (south-middle): side by side, farm and city looks
  const farm = world.regions[6], city = world.regions[7], fort = world.regions[2];
  const th = (x, z) => themeWeights(world, x, z);
  const w = (x, z, theme) => (th(x, z).find((e) => e[0] === theme) || [0, 0])[1];
  const bx = farm.x1, mz = farm.z0 + 36;
  check('the two areas have their own looks', farm.theme !== city.theme);
  check('inside an area its theme is whole', w(36, mz, farm.theme) === 1 && themeAt(world, bx + 36, mz) === city.theme);
  check('on a border the two themes are even', Math.abs(w(bx, mz, farm.theme) - 0.5) < 1e-9 && Math.abs(w(bx, mz, city.theme) - 0.5) < 1e-9);
  check('the blend is over by BLEND / 2 either side', w(bx - BLEND / 2, mz, farm.theme) === 1 && w(bx + BLEND / 2, mz, city.theme) === 1 && w(bx - 1, mz, farm.theme) > 0.5);
  check('the map border doesn\'t fade an area', w(0.2, world.H - 0.2, farm.theme) === 1 && w(world.W - 0.2, 0.3, fort.theme) === 1);
  check('weights always sum to 1', [[bx, farm.z0], [3, farm.z0 + 3], [bx + 1, farm.z0 + 1], [115, 118]].every(([x, z]) => Math.abs(th(x, z).reduce((s, e) => s + e[1], 0) - 1) < 1e-9));
  check('a tile across a border is not uniform; one inside is', uniformTheme(world, bx - 8, mz, bx + 8, mz + 16) === null && uniformTheme(world, 16, farm.z0 + 16, 32, farm.z0 + 32) === farm.theme);
  const plain = createWorld(plainMap(64));
  check('a world without regions is its theme everywhere', themeAt(plain, 50, 50) === plain.theme && uniformTheme(plain, 0, 0, 16, 16) === plain.theme);
}

done();

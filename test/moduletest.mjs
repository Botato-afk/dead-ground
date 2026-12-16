// Module system: modules build inside their footprint with their slots on free cells in every
// orientation, the ported farm's areas offer 3+ slots per role, slot queries pick at random with
// filters, missing slots fail loudly, and a rearranged farm is still a valid, winnable world.
import { Game, MAPS, MODULES, AREAS, createWorld, checkWorld, findSlots, getMap, FARM_ID } from '../dist/testkit.mjs';
import { DT, check, done, tick, nearestZombie, makeGame } from './helpers.mjs';

const farm = getMap(FARM_ID); // the test farm: the game's Woods and Farmstead areas
const theme = farm.theme;

// ------------------------------------------------------------ every module, every orientation
// alone in an empty area, turned 0-3 quarter turns and mirrored
for (const [key, def] of Object.entries(MODULES)) {
  const [w, d] = def.size;
  const S = Math.max(w, d) + 8;
  let slots0 = null;
  const bad = [];
  for (let rot = 0; rot < 4; rot++) {
    for (const flip of [false, true]) {
      const area = { key: 'test', tier: 1, size: [S, S], modules: [{ m: key, at: [4, 4], rot, flip }], slots: [{ tags: ['spawn'], at: [2, 2] }] };
      const world = createWorld({ id: 900, size: [S, S], theme, areas: [{ area, at: [0, 0] }] }, { raw: true });
      const tag = `rot ${rot}${flip ? ' flipped' : ''}`;
      bad.push(...checkWorld(world).map((s) => `${tag}: ${s}`));
      const m = world.modules[0];
      const inRect = (x, z, x1 = x, z1 = z) => x >= m.x0 && z >= m.z0 && x1 <= m.x1 && z1 <= m.z1;
      for (const s of world.solids) if (!inRect(s.x, s.z, s.x + s.w, s.z + s.d)) bad.push(`${tag}: ${s.kind} at ${s.x},${s.z} outside the footprint`);
      for (const dc of world.decor) {
        const ok = dc.kind === 'trail' ? dc.points.every(([x, z]) => inRect(x, z)) : dc.kind === 'pond' ? inRect(dc.x - dc.rx, dc.z - dc.rz, dc.x + dc.rx, dc.z + dc.rz) : dc.w !== undefined ? inRect(dc.x, dc.z, dc.x + dc.w, dc.z + dc.d) : inRect(dc.x, dc.z);
        if (!ok) bad.push(`${tag}: ${dc.kind} decor at ${dc.x},${dc.z} outside the footprint`);
      }
      for (const l of world.spots.loot) if (!inRect(l.px, l.pz, l.px + 1, l.pz + 1)) bad.push(`${tag}: ${l.kind} loot at ${l.px},${l.pz} outside the footprint`);
      const slots = world.slots.filter((s) => s.module === key);
      if (slots.some((s) => !inRect(s.x, s.z))) bad.push(`${tag}: a slot is outside the footprint`);
      const sig = slots.map((s) => s.tags.join('/')).sort().join(' ');
      if (slots0 === null) slots0 = sig;
      else if (sig !== slots0) bad.push(`${tag}: slots changed (${sig})`);
    }
  }
  check(`module ${key}: builds inside ${w}x${d}, slots free and reachable, doorways open, all 8 orientations`, bad.length === 0, bad.slice(0, 4).join('; ') || `${slots0.split(' ').length} slots`);
}

// a quarter turn moves things where it should: the barn's south doorway faces west after one turn
{
  const area = { key: 'test', tier: 1, size: [40, 40], modules: [{ m: 'barn', at: [4, 4], rot: 1 }], slots: [{ tags: ['spawn'], at: [2, 2] }] };
  const w = createWorld({ id: 900, size: [40, 40], theme, areas: [{ area, at: [0, 0] }] }, { raw: true });
  const m = w.modules[0];
  const sides = m.doors.map((d) => d.side).join(',');
  const car = createWorld({ id: 901, size: [20, 20], theme, areas: [{ area: { key: 't', tier: 1, size: [20, 20], props: [['lootCar', 6, 6, true]], slots: [{ tags: ['spawn'], at: [2, 2] }] }, at: [0, 0] }] });
  check('a quarter turn swaps the footprint and turns the doorways', m.x1 - m.x0 === 17 && m.z1 - m.z0 === 22 && sides === 'w,s', `${m.x1 - m.x0}x${m.z1 - m.z0}, doorways ${sides}`);
  check('a loot car keeps its trunk on its west end', car.spots.loot[0].face === 'w' && car.spots.loot[0].x === 5.5, JSON.stringify(car.spots.loot[0]));
}

// ------------------------------------------------------------ the ported farm
{
  const world = createWorld(farm, { raw: true });
  const problems = checkWorld(world);
  check('farm: slots on free, reachable cells; modules inside their areas, apart, doorways open', problems.length === 0, problems.slice(0, 5).join('; ') || `${world.slots.length} slots, ${world.modules.length} modules`);
  for (const a of world.areas) {
    const counts = a.roles.map((r) => [r, findSlots(world, { tag: r, area: a.key }).length]);
    check(`farm area ${a.key}: 3+ slots for every role`, a.roles.length > 0 && counts.every(([, n]) => n >= 3), counts.map(([r, n]) => `${r} ${n}`).join(', '));
  }
  const regionsOk = world.regions.length === world.areas.length && world.regions.every((r, i) => r.x0 === world.areas[i].x0 && r.z1 === world.areas[i].z1 && r.theme && r.theme.ground);
  const covered = world.regions.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
  check('farm: one region per area, with its theme, covering the map', regionsOk && covered === world.W * world.H, `${world.regions.length} regions, ${covered} / ${world.W * world.H} cells`);
  const nb = world.areas.map((a) => `${a.key}->${a.neighbours.join('+')}`).join(' ');
  check('farm: neighbour graph from map data', nb === 'woods->farmstead farmstead->woods', nb);
  // named places: one slot each, so an objective naming one always means the same spot
  const single = ['radio', 'barn', 'helipad'].map((t) => findSlots(world, t).length);
  check('farm: named places (radio, barn, helipad) are one slot each, radio parts six', single.every((n) => n === 1) && findSlots(world, 'part').length === 6, `${single.join('/')} + ${findSlots(world, 'part').length} parts`);
  // its share of the nine-area map's economy (docs/progression-design.md); debris doors are gone
  const want = { perk: 1, box: 1, playerSpawn: 10, shops: 1, forges: 0 };
  const econ = Object.entries(want).every(([k, n]) => world.spots[k].length === n) && world.spots.loot.length >= 18 && world.doors === undefined;
  check('farm: its economy (1 perk, 1 box, 10 spawns, 1 Upgrade Machine), 18+ loot, no debris doors', econ, Object.keys(want).map((k) => `${k} ${world.spots[k].length}`).join(', ') + `, loot ${world.spots.loot.length}`);
}

// ------------------------------------------------------------ slot queries
{
  const players = [{ id: 0, name: 'Bot', skill: 'brick' }];
  // each game builds its own world, so slots are told apart by position
  const seen = new Map(), barn = new Map();
  const add = (m, s) => m.set(`${s.x},${s.z}`, s);
  let woodsOnly = true;
  for (let seed = 1; seed <= 30; seed++) {
    const g = new Game({ mapId: FARM_ID, mode: 'sandbox', seed, players });
    add(seen, g.pickSlot({ tag: 'pickup', area: 'farmstead' }));
    add(barn, g.pickSlot({ tag: 'pickup', module: 'barn' }));
    if (g.pickSlot({ tag: 'defend', area: 'woods' }).area !== 'woods') woodsOnly = false;
  }
  const barnOnly = [...barn.values()].every((s) => s.module === 'barn');
  check('slot queries: a random pick among the matches, filtered by area and module', seen.size >= 4 && [...seen.values()].every((s) => s.area === 'farmstead') && barnOnly && barn.size === 2 && woodsOnly, `${seen.size} farmstead pickups seen, ${barn.size} barn pickups`);
  const g = new Game({ mapId: FARM_ID, mode: 'sandbox', seed: 1, players });
  const used = new Set([findSlots(g.world, 'station')[0]]);
  const s = g.pickSlot('station', used);
  check('slot queries: picks skip slots already used', s && !used.has(s));
  let err = '';
  try {
    g.pickSlot({ tag: 'pickup', area: 'nowhere' });
  } catch (e) {
    err = e.message;
  }
  check('slot queries: no match throws instead of falling back to the spawn', /no slot matches/.test(err), err);
  const lost = makeGame({ seed: 1 });
  lost.story = { steps: [{ type: 'defend', spot: 'nowhere', radius: 4, time: 5, text: '' }] };
  err = '';
  try {
    lost.startStep(0);
  } catch (e) {
    err = e.message;
  }
  check('an objective naming a missing place fails when it starts', /tag 'nowhere'/.test(err), err);
}

// ------------------------------------------------------------ the farm, rearranged
// The same areas placed differently still make a valid world, and a run on it is still won.
function playRun(map, seed) {
  const g = new Game({ map, mode: 'run', seed, players: [{ id: 0, name: 'Bot', skill: 'brick' }] });
  const p = g.players[0];
  p.weapons[0] = g.makeWeapon('minigun', true);
  tick(g, {
    seconds: 1800,
    until: () => g.result,
    input: () => {
      p.invuln = 99;
      g.curWeapon(p).reserve = 999;
      const input = { mx: 0, mz: 0, ax: p.x + 1, az: p.z, fire: false, use: false, acts: {} };
      // votes: evac as soon as it's offered, else the first offer (sent 1-based, as the client does)
      if (g.run.vote) {
        const evac = g.run.vote.offers.findIndex((o) => o.slot === 'evac');
        input.acts.vote = 1 + Math.max(0, evac);
      }
      const o = g.objectiveView();
      // in a zone (a defend, the soul collector) it waits for zombies to come in: kills outside
      // the collector's circle don't count
      const [z] = nearestZombie(g, p, o.zone ? o.zone[2] : 25);
      if (z) Object.assign(input, { ax: z.x, az: z.z, fire: true });
      const goal = o.zone ? { x: o.zone[0], z: o.zone[1] } : o.mk.length ? { x: o.mk[0][0], z: o.mk[0][1] } : null;
      if (goal) {
        if (Math.hypot(goal.x - p.x, goal.z - p.z) > 1 && o.mk[0]?.[2] !== 2) [p.x, p.z] = [goal.x, goal.z];
        input.use = true;
      }
      return input;
    },
  });
  return g;
}
const layouts = {
  'farmstead north of the woods': { size: [72, 144], areas: [{ area: 'farmstead', at: [0, 0] }, { area: 'woods', at: [0, 72] }] },
  'side by side': { size: [144, 72], areas: [{ area: 'farmstead', at: [0, 0] }, { area: 'woods', at: [72, 0] }] },
};
for (const [name, layout] of Object.entries(layouts)) {
  const map = { ...farm, ...layout };
  const problems = checkWorld(createWorld(map, { raw: true }));
  const g = playRun(map, 7);
  check(`rearranged farm (${name}): valid world, run won`, problems.length === 0 && g.result === 'win', problems.slice(0, 3).join('; ') || `result=${g.result} step=${g.stepIdx} simT=${g.time.toFixed(0)}s`);
}

// every area in the registry is used by some map (nothing orphaned)
const used = new Set(MAPS.flatMap((m) => (m.areas || []).map((a) => a.area)));
check('every area is placed on a map', Object.keys(AREAS).every((k) => used.has(k)), [...used].join(', '));
done();

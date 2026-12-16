// Run budget: how long a run takes and how many skill points it hands out, measured with seeded
// headless bots playing whole runs on the map. Design targets (docs/progression-design.md):
//   a winning run takes 20-25 minutes, solo or co-op;
//   points (the starting skill is the first): 3 (the signature) around the 2nd objective; about
//   14-15 at the finale voting safe, 4-6 more voting risky; about 20 in overtime.
//
//   npm run budget             every scenario
//   npm run budget -- --quick  one seed per scenario
//
// Each run (team size x bot tier x route x seed) plays in its own child process, JOBS at a time, and
// saves its result in the OS temp folder under a key of the built sim and this script. A pass that
// gets cut short keeps what finished, and rerunning picks up where it stopped.
//
// The bots play the run as players do: they vote, walk to each objective along a path field (so
// run length includes the walking), hold E at stations, stand in zones, and pick their starting
// skill at the first level-up. Anything inside their kite range gets dealt with first, on the way
// too: they back off from it while shooting, so crowds slow them the way they slow a player. Two voting routes:
//   safe:  never the dangerous (right) offer or a boss hunt; of the rest, one with a skill point
//   risky: the dangerous offer, or a boss hunt when one is offered
// Both take the finale when it's first offered (the 5th objective), then play OVERTIME objectives
// past the final boss before evac.
// What's simplified: the bots are invulnerable (this measures the pace of a team that wins, and
// three tiers differ in aim and reaction time, so in how fast they kill), their reserve ammo is
// kept topped up, and they don't search containers: after each objective each bot finds one gun
// by the loot formula for the area (and takes a weapon cache's), keeping whichever is better.
// Upgrade Machine picks are worked out from the points each player earned, as if they spent half
// of them on the machine (the rest going on perks, the box and the forge).
import { mulberry32, botPick, FlowField, WEAPONS, lootLevel, lootLuck, rollRarity } from '../dist/testkit.mjs';
import { DT, CHARS, makeGame, nearestZombie, pct } from '../test/helpers.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir, cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';

const QUICK = process.argv.includes('--quick');
const JOBS = Math.max(1, Math.min(8, cpus().length - 2));
const SELF = fileURLToPath(import.meta.url);
const KEY = createHash('sha1').update(readFileSync(new URL('../dist/testkit.mjs', import.meta.url))).update(readFileSync(SELF)).digest('hex').slice(0, 10);
const CACHE = join(tmpdir(), 'dead-grounds-budget', KEY);
const SEEDS = QUICK ? [1] : [1, 2, 3];
const TIERS = {
  weak: { aim: 0.3, react: 0.6, kite: 2.0, cast: 0.4 },
  average: { aim: 0.15, react: 0.35, kite: 3.5, cast: 0.7 },
  strong: { aim: 0.06, react: 0.15, kite: 5.0, cast: 1 },
};
const ROUTES = ['safe', 'risky'];
const OVERTIME = 3; // overtime objectives played before evac
const MAX_SEC = 60 * 60;
const SHOP_COST = 1500, SHOP_STEP = 1000; // keep in step with src/game/sim.js
const seedOf = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

// machine picks a player could buy with `pts` points
function machinePicks(pts) {
  let n = 0;
  while (pts >= SHOP_COST + SHOP_STEP * n) pts -= SHOP_COST + SHOP_STEP * n++;
  return n;
}
// skill points a player has been given: allocated (the hub doesn't count) plus unspent
const pointsOf = (p) => p.web.size - 1 + p.webPts;

// ---------------------------------------------------------------- voting
function pickOffer(g, route, rng) {
  const offers = g.run.vote.offers;
  const at = (f) => offers.findIndex(f);
  const evac = at((o) => o.slot === 'evac');
  if (evac >= 0 && g.run.links >= OVERTIME) return evac;
  const finale = at((o) => o.slot === 'finale');
  if (finale >= 0) return finale;
  const hunt = (o) => o.step.type === 'boss';
  const choices = offers.map((o, i) => [o, i]).filter(([o]) => o.slot !== 'evac');
  if (route === 'risky') {
    const h = choices.find(([o]) => hunt(o)) || choices.find(([o]) => o.slot === 'right');
    if (h) return h[1];
  }
  let safe = choices.filter(([o]) => o.slot !== 'right' && !hunt(o));
  if (!safe.length) safe = choices; // an overtime hunt can be the only kind on offer
  const withPoint = safe.filter(([o]) => o.rewards.includes('point'));
  const pool = withPoint.length ? withPoint : safe;
  return pool[Math.floor(rng() * pool.length)][1];
}

// ---------------------------------------------------------------- where the objective wants the team
// { x, z, r, use }: walk until within r; hold E there if use. null: no place (fight where you are)
function goalFor(g, p) {
  const step = g.step;
  if (!step) return null;
  const o = g.objectiveView();
  if (o.zone) return { x: o.zone[0], z: o.zone[1], r: Math.max(1, o.zone[2] * 0.5), use: false };
  if (o.mk.length) {
    let best = null, bd = Infinity;
    for (const m of o.mk) {
      const d = Math.hypot(m[0] - p.x, m[1] - p.z);
      if (d < bd) [best, bd] = [m, d];
    }
    if (best[2] === 1) return { x: best[0], z: best[1], r: 0.7, use: true };
    if (best[2] === 0) return { x: best[0], z: best[1], r: 0.3, use: false };
    return { x: best[0], z: best[1], r: 7, use: false }; // a zombie to kill: close to firing range
  }
  // a boss still waiting to come out, or a hunt with nothing to hunt yet: go where it'll be
  const spot = step.spot && step.spot.x !== undefined ? step.spot : step.goto;
  if (spot) return { x: spot.x, z: spot.z, r: 6, use: false };
  if (step.area) {
    const a = g.world.areas.find((q) => q.key === step.area);
    if (a) return { x: (a.x0 + a.x1) / 2, z: (a.z0 + a.z1) / 2, r: 12, use: false };
  }
  return null;
}

// ---------------------------------------------------------------- guns
// a gun's worth to the bots: its tier, and its rarity a bit less
const gunScore = (w) => (WEAPONS[w.id] ? WEAPONS[w.id].tier || 1 : 1) + (w.rarity || 0) * 0.75;
function rearm(g, rng) {
  for (const p of g.players) {
    const cur = p.weapons[0];
    const tier = g.tierAt(p.x, p.z);
    const rarity = rollRarity(g.rng, lootLuck(tier, g.threat));
    const found = [g.makeWeapon(g.pickGun(rarity, lootLevel(tier, g.threat)), 0, rarity)];
    // a weapon cache at the bot's feet
    for (const k of g.pickups) if (k.kind === 'weapon' && Math.hypot(k.x - p.x, k.z - p.z) < 3) found.push(g.makeWeapon(k.wid, 0, k.rarity));
    const best = found.reduce((a, b) => (gunScore(b) > gunScore(a) ? b : a), cur);
    if (best !== cur) {
      p.weapons[0] = best;
      p.cur = 0;
    }
  }
  g.pickups = g.pickups.filter((k) => k.kind !== 'weapon');
  void rng;
}

// ---------------------------------------------------------------- the bot
function makeBot(g, tier, rng) {
  const gauss = () => Math.sqrt(-2 * Math.log(rng() || 1e-9)) * Math.cos(2 * Math.PI * rng());
  const st = new Map(); // per player: target, re-pick timer, aim offset, escape direction, progress check
  const { W, H, grid } = g.world;
  const open = (x, z) => {
    const cx = Math.floor(x), cz = Math.floor(z);
    return cx > 0 && cz > 0 && cx < W - 1 && cz < H - 1 && grid[cz * W + cx] === 0 && !(g.sgrid[cz * W + cx] > 0);
  };
  // path fields toward goals, one per goal cell, rebuilt when structures change it
  const fields = new Map();
  const fieldTo = (goal) => {
    const key = Math.floor(goal.x) + ',' + Math.floor(goal.z);
    let f = fields.get(key);
    if (!f || g.time - f.t > 4) {
      if (fields.size > 24) fields.clear();
      const ff = new FlowField(g.world);
      ff.compute([goal], g.sgrid);
      fields.set(key, (f = { ff, t: g.time }));
    }
    return f.ff;
  };
  // of 16 directions with open ground 1m and 2.5m out, the one ending farthest from the zombies near
  const escape = (p, zs) => {
    let best = null, bs = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      if (!open(p.x + dx, p.z + dz) || !open(p.x + dx * 2.5, p.z + dz * 2.5)) continue;
      const ex = p.x + dx * 2.5, ez = p.z + dz * 2.5;
      let sc = open(p.x + dx * 5, p.z + dz * 5) ? 0 : 0.05;
      for (const z of zs) sc += 1 / Math.max(0.25, (z.x - ex) ** 2 + (z.z - ez) ** 2);
      if (sc < bs) [best, bs] = [[dx, dz], sc];
    }
    return best;
  };
  return (p, prefer) => {
    let s = st.get(p.id);
    if (!s) st.set(p.id, (s = { t: null, rt: 0, off: 0, dir: null, chk: { x: p.x, z: p.z, t: g.time }, jig: 0, ja: 0, kiteT: 0, push: 0 }));
    const input = { mx: 0, mz: 0, ax: p.x + 1, az: p.z, fire: false, sprint: false, use: false, acts: {} };
    if (p.webPts > 0) {
      const id = botPick(p, prefer);
      if (id) input.acts.alloc = [id];
    }
    if (p.state !== 'alive') return input;
    s.rt -= DT;
    if (s.rt <= 0 || !s.t || s.t.dead) {
      [s.t] = nearestZombie(g, p, 14);
      s.rt = tier.react;
      s.off = gauss() * tier.aim;
    }
    if (s.t && !s.t.dead) {
      const a = Math.atan2(s.t.z - p.z, s.t.x - p.x) + s.off, d = Math.hypot(s.t.x - p.x, s.t.z - p.z);
      input.ax = p.x + Math.cos(a) * d;
      input.az = p.z + Math.sin(a) * d;
      input.fire = true;
    }
    let close = 0, crowd = 0;
    const near = [];
    for (const z of g.zombies) {
      const d = Math.hypot(z.x - p.x, z.z - p.z);
      if (d < 8) crowd++;
      if (d < 10) near.push(z);
      if (d < tier.kite) close++;
    }
    // the objective first: walk there along the path field, hold E on a station
    const goal = goalFor(g, p);
    const gd = goal ? Math.hypot(goal.x - p.x, goal.z - p.z) : 0;
    // zombies inside kite range come first, on the way too: a player doesn't walk through a crowd
    // (only a bot holding a station stays put). In a horde something is always close: after 4 s
    // of backing off on the way, the bot pushes on toward the objective for 3 s.
    const travelling = goal && gd > goal.r;
    if (s.push > 0) s.push -= DT;
    else if (travelling && close) {
      s.kiteT += DT;
      if (s.kiteT > 4) [s.kiteT, s.push] = [0, 3];
    } else s.kiteT = 0;
    if (close && s.push <= 0 && !(goal && goal.use && gd <= goal.r)) {
      if (!s.dir || s.rt === tier.react) s.dir = escape(p, near);
      if (s.dir) [input.mx, input.mz] = s.dir;
      s.chk = { x: p.x, z: p.z, t: g.time };
    } else if (goal && gd > goal.r) {
      s.dir = null;
      const dir = fieldTo(goal).dirAt(p.x, p.z);
      const [dx, dz] = dir ? [dir.x ?? dir[0], dir.z ?? dir[1]] : [(goal.x - p.x) / gd, (goal.z - p.z) / gd];
      [input.mx, input.mz] = [dx, dz];
      input.sprint = !input.fire;
      // stuck (on a prop corner, in a crowd): a second sideways
      if (g.time - s.chk.t > 4) {
        if (Math.hypot(p.x - s.chk.x, p.z - s.chk.z) < 1.5) {
          [s.jig, s.ja] = [1, rng() * Math.PI * 2];
          // boxed in by its own walls: a player would recycle them (new walls replace the oldest)
          for (const w of [...g.structs]) if (w.owner === p.id && w.kind === 'wall' && Math.hypot(w.x - p.x, w.z - p.z) < 4) g.destroyStruct(w, false);
        }
        s.chk = { x: p.x, z: p.z, t: g.time };
      }
      if (s.jig > 0) {
        s.jig -= DT;
        [input.mx, input.mz] = [Math.cos(s.ja), Math.sin(s.ja)];
      }
    } else {
      s.dir = null;
      if (goal && goal.use) input.use = true;
    }
    // a boss draining this bot (it heals while it drains): back off out of its 13 m reach, as a player would
    const drainer = g.zombies.find((z) => z.state === 'drain' && z.drainTgt === p);
    if (drainer) {
      const d = Math.hypot(p.x - drainer.x, p.z - drainer.z) || 1;
      const away = [(p.x - drainer.x) / d, (p.z - drainer.z) / d];
      const dir = open(p.x + away[0] * 1.5, p.z + away[1] * 1.5) ? away : escape(p, [drainer]);
      if (dir) [input.mx, input.mz] = dir;
      input.sprint = true;
    }
    // walls go up where the team holds, not on the way (a bot walling a corridor boxes the team in)
    const castOk = !(p.skill === 'brick' && travelling);
    if (castOk && p.skill && (p.charges ?? 0) > 0 && crowd >= 3 && rng() < tier.cast * 0.05) input.acts.ability = true;
    if (p.grenades > 0 && crowd >= 6 && rng() < 0.01) input.acts.grenade = true;
    for (const w of p.weapons) if (w) w.reserve = Math.max(w.reserve, 200);
    p.invuln = 99;
    return input;
  };
}

// ---------------------------------------------------------------- one run
// milestones: [name, seconds, points (median player), machine picks (median, half the points)]
function play({ name, players, tier, route, seed }) {
  const rng = mulberry32(seedOf(name));
  const prefer = Array.from({ length: players }, (_, i) => CHARS[(i + seed) % CHARS.length]);
  const game = makeGame({ mapId: 1, mode: 'run', seed: seed * 101 + players, chars: prefer.map(() => null), names: (i) => 'Bot' + i });
  const bot = makeBot(game, TIERS[tier], rng);
  const marks = [];
  let last = null; // the objective running before this tick (a finished one is gone after it)
  // XP each player gained in all (for fitting the curve: it's what a level costs that's tuned)
  const xpSum = game.players.map(() => 0);
  const gain = game.gainXp.bind(game);
  game.gainXp = (p, amount) => {
    if (p) xpSum[p.id] += amount;
    gain(p, amount);
  };
  const reward = game.players.map(() => 0); // skill points from vote rewards
  const mark = (what) => {
    const pts = game.players.map(pointsOf), picks = game.players.map((p) => machinePicks(p.earned / 2));
    marks.push({ what, t: game.time, pts: pct(pts, 0.5), picks: pct(picks, 0.5), threat: game.threat, obj: game.stepsDone, area: game.step ? game.step.area : game.run.area, type: what === 'objective' && last ? last.id || last.type : undefined, xp: pct(xpSum, 0.5), rp: pct(reward, 0.5) });
  };
  let phase = game.run.phase;
  const n = Math.round(MAX_SEC / DT);
  for (let i = 0; i < n && !game.result; i++) {
    if (game.run.vote) {
      const k = pickOffer(game, route, rng);
      if (game.run.vote.offers[k].rewards.includes('point')) for (const p of game.players) reward[p.id]++;
      for (const p of game.players) if (game.run.vote) game.vote(p, k), game.vote(p, k);
    }
    for (const p of game.players) game.setInput(p.id, bot(p, prefer[p.id]));
    last = game.step || last;
    game.update(DT);
    for (const e of game.drainEvents()) {
      if (e.k !== 'stepdone') continue;
      rearm(game, rng);
      mark('objective');
    }
    if (game.run.phase !== phase) {
      phase = game.run.phase;
      mark(phase); // finale (its vote won), overtime (the final boss down), evac
    }
  }
  mark(game.result || 'timeout');
  // a run that didn't finish: what it was stuck on, for a look
  const stuck = game.result ? undefined : {
    step: game.step && { id: game.step.id, type: game.step.type, area: game.step.area, waiting: !!game.ss.waiting },
    o: game.objectiveView(),
    vote: !!game.run.vote,
    players: game.players.map((p) => [Math.round(p.x), Math.round(p.z), p.state]),
    zombies: game.zombies.length,
  };
  return { name, result: game.result, time: game.time, final: game.run.final.zombie, marks, salvage: Math.floor(game.score.total), stuck };
}

// child process: play one run, save it, exit
const only = process.argv.find((x) => x.startsWith('--run='));
if (only) {
  const spec = JSON.parse(only.slice(6));
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(join(CACHE, spec.name + '.json'), JSON.stringify(play(spec)));
  process.exit(0);
}

// every run of the pass, with the ones already saved loaded and the rest played JOBS at a time
async function playAll(specs) {
  mkdirSync(CACHE, { recursive: true });
  const file = (sp) => join(CACHE, sp.name + '.json');
  const todo = specs.filter((sp) => !existsSync(file(sp)));
  console.log(`${specs.length} runs: ${specs.length - todo.length} saved, ${todo.length} to play, ${JOBS} at a time (${CACHE})`);
  let done = 0;
  const total = todo.length;
  const worker = async () => {
    for (let sp; (sp = todo.shift()); ) {
      const code = await new Promise((res) => fork(SELF, ['--run=' + JSON.stringify(sp)], { stdio: 'inherit' }).on('exit', res));
      if (code !== 0) throw new Error(`${sp.name} exited with ${code}`);
      process.stderr.write(`  ${++done}/${total} ${sp.name}\n`);
    }
  };
  await Promise.all(Array.from({ length: JOBS }, worker));
  return new Map(specs.map((sp) => [sp.name, JSON.parse(readFileSync(file(sp), 'utf8'))]));
}

const t0 = Date.now();
const mins = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const specs = [];
for (const players of [1, 4]) for (const tier of Object.keys(TIERS)) for (const route of ROUTES) for (const seed of SEEDS) {
  specs.push({ name: `run-${players}-${tier}-${route}-${seed}`, players, tier, route, seed });
}
const played = await playAll(specs);

// the milestones, each the median over seeds: points + machine picks @ minutes
const at = (r, f) => r.marks.find(f);
const MILESTONES = [
  ['obj 2', (r) => at(r, (m) => m.what === 'objective' && m.obj === 2)],
  ['finale', (r) => at(r, (m) => m.what === 'finale')],
  ['boss down', (r) => at(r, (m) => m.what === 'overtime')],
  [`+${OVERTIME} overtime, out`, (r) => at(r, (m) => m.what === 'win')],
];
console.log('\nPOINTS (+ machine picks, spending half the points earned) @ MINUTES, median over seeds');
console.log('targets: obj 2: 3 | finale: 14-15 safe, 4-6 more risky, at 20-25 min | overtime: ~20\n');
console.log('                       ' + MILESTONES.map(([n]) => n.padEnd(20)).join(''));
for (const players of [1, 4]) {
  for (const tier of Object.keys(TIERS)) {
    for (const route of ROUTES) {
      const runs = specs.filter((sp) => sp.players === players && sp.tier === tier && sp.route === route).map((sp) => played.get(sp.name));
      const cells = MILESTONES.map(([, f]) => {
        const ms = runs.map(f).filter(Boolean);
        if (!ms.length) return '-'.padEnd(20);
        const med = (k) => pct(ms.map((m) => m[k]), 0.5);
        return `${med('pts')} + ${med('picks')} @ ${mins(med('t'))}`.padEnd(20);
      });
      const fails = runs.filter((r) => r.result !== 'win').length;
      console.log(`${(players === 1 ? 'solo' : '4p') + ' ' + tier}`.padEnd(15) + route.padEnd(8) + cells.join('') + (fails ? `  ${fails} not won` : ''));
    }
  }
}
// XP gained and reward points at each milestone (medians): what the XP curve gets fitted to
console.log('\nXP GAINED / SKILL POINTS FROM VOTE REWARDS at each milestone (median over seeds)');
for (const players of [1, 4]) {
  for (const route of ROUTES) {
    const runs = specs.filter((sp) => sp.players === players && sp.route === route).map((sp) => played.get(sp.name));
    const cells = MILESTONES.map(([, f]) => {
      const ms = runs.map(f).filter(Boolean);
      return ms.length ? `${Math.round(pct(ms.map((m) => m.xp), 0.5))} xp / ${pct(ms.map((m) => m.rp), 0.5)}`.padEnd(20) : '-'.padEnd(20);
    });
    console.log(`${players === 1 ? 'solo' : '4p'} ${route}`.padEnd(23) + cells.join(''));
  }
}
// where the time goes: minutes per objective in the main run (median), and the threat at the finale
console.log('\nMINUTES PER OBJECTIVE before the finale, THREAT at the finale, SALVAGE at the end (medians)');
for (const players of [1, 4]) {
  for (const route of ROUTES) {
    const runs = specs.filter((sp) => sp.players === players && sp.route === route).map((sp) => played.get(sp.name));
    const per = runs.flatMap((r) => {
      const obj = r.marks.filter((m) => m.what === 'objective');
      const fin = r.marks.find((m) => m.what === 'finale');
      return obj.filter((m) => !fin || m.t <= fin.t).map((m, i, a) => (m.t - (i ? a[i - 1].t : 0)) / 60);
    });
    const th = runs.map((r) => (r.marks.find((m) => m.what === 'finale') || {}).threat).filter((v) => v !== undefined);
    console.log(`${players === 1 ? 'solo' : '4p'.padEnd(4)} ${route.padEnd(6)} ${pct(per, 0.5).toFixed(1)} min/objective  threat ${pct(th, 0.5).toFixed(1)}  salvage ${pct(runs.map((r) => r.salvage), 0.5)}`);
  }
}
// which objectives take the time: median minutes from the vote closing to done, by template
{
  const by = new Map();
  for (const r of played.values()) {
    const obj = r.marks.filter((m) => m.what === 'objective');
    obj.forEach((m, i) => {
      const k = m.type || '?';
      if (!by.has(k)) by.set(k, []);
      by.get(k).push((m.t - (i ? obj[i - 1].t : 0)) / 60);
    });
  }
  console.log('\nMINUTES BY OBJECTIVE (median, count)');
  console.log([...by].sort((a, b) => pct(b[1], 0.5) - pct(a[1], 0.5)).map(([k, v]) => `${k} ${pct(v, 0.5).toFixed(1)} (${v.length})`).join(' | '));
}
const timeouts = [...played.values()].filter((r) => r.result !== 'win');
if (timeouts.length) console.log(`\nnot won within ${MAX_SEC / 60} min: ${timeouts.map((r) => `${r.name} (${r.marks.at(-2)?.what} at obj ${r.marks.at(-1).obj})`).join(', ')}`);
console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)}s`);

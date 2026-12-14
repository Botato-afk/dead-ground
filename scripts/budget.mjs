// Point-budget pass: how many skill-web points a run hands out, measured with seeded headless bots.
// Design targets (docs/skill-web-design.md): mid-run 12, full run 24, long run 32.
//
//   npm run budget             every scenario
//   npm run budget -- --quick  one seed per scenario
//   --dump=file.json           also write every bot's XP and points by minute, for fitting a curve
//
// Each run (map x seed x tier x team size) plays in its own child process, JOBS at a time, and saves
// its result in the OS temp folder under a key of the built sim and this script. A pass that gets
// cut short keeps what finished, and rerunning picks up where it stopped.
//
// Bots play endless mode for 25 minutes, invulnerable: the targets are by stage of a run, and earlier
// measurements showed skill changes how long you live, not how fast you level. Three tiers differ in
// aim error and reaction time, so in how fast they kill. Each stage is a moment in the run, taken
// from the design doc's measured story lengths (STAGES below): a bot that steps onto objectives
// can't measure run length, since it skips the walking.
// Bots don't loot, so their reserve ammo is kept topped up (standing in for scavenging and wall
// guns); magazines and reloads are real. Co-op bots revive each other.
// Points = level-ups (one goes on the starting skill) + Upgrade Machine picks. The bots don't walk to
// the machine. Picks are worked out from the points each player earned, as if they spent all of
// them on the machine, or half of them (the rest going on doors, perks and guns).
import { MAPS, mulberry32, botPick } from '../dist/sim.mjs';
import { DT, CHARS, makeGame, nearestZombie, pct, avg } from '../test/helpers.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir, cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fork } from 'node:child_process';

const QUICK = process.argv.includes('--quick');
const JOBS = Math.max(1, Math.min(8, cpus().length - 2));
const SELF = fileURLToPath(import.meta.url);
const KEY = createHash('sha1').update(readFileSync(new URL('../dist/sim.mjs', import.meta.url))).update(readFileSync(SELF)).digest('hex').slice(0, 10);
const CACHE = join(tmpdir(), 'dead-grounds-budget', KEY);
const SEEDS = QUICK ? [1] : [1, 2];
const TIERS = {
  weak: { aim: 0.3, react: 0.6, kite: 2.0, cast: 0.4 },
  average: { aim: 0.15, react: 0.35, kite: 3.5, cast: 0.7 },
  strong: { aim: 0.06, react: 0.15, kite: 5.0, cast: 1 },
};
// minutes into a run: mid-run, full run (a story win), long run; and the design targets
const STAGES = { solo: [7.5, 15, 25], coop: [5, 10, 17] };
const TARGET = [12, 24, 32];
const SHOP_COST = 1500, SHOP_STEP = 1000; // keep in step with src/game/sim.js
const seedOf = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

// machine picks a player could buy with `pts` points
function machinePicks(pts) {
  let n = 0;
  while (pts >= SHOP_COST + SHOP_STEP * n) pts -= SHOP_COST + SHOP_STEP * n++;
  return n;
}

// a bot: aims at the nearest zombie (re-picked every `react` seconds, off by a Gaussian aim error),
// backs away from anything inside `kite`, casts into crowds, throws grenades at big ones
function makeBot(game, tier, rng) {
  const gauss = () => Math.sqrt(-2 * Math.log(rng() || 1e-9)) * Math.cos(2 * Math.PI * rng());
  const st = new Map(); // per player: target, re-pick timer, aim offset, escape direction
  const { W, H, grid } = game.world;
  const open = (x, z) => {
    const cx = Math.floor(x), cz = Math.floor(z);
    return cx > 0 && cz > 0 && cx < W - 1 && cz < H - 1 && grid[cz * W + cx] === 0 && !(game.sgrid[cz * W + cx] > 0);
  };
  // of 16 directions with open ground 1m and 2.5m out, the one whose end point is farthest from
  // the nearby zombies (sum of 1/d^2), with a nudge toward ground that stays open beyond it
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
    if (!s) st.set(p.id, (s = { t: null, rt: 0, off: 0, dir: null }));
    const input = { mx: 0, mz: 0, ax: p.x + 1, az: p.z, fire: false, sprint: false, use: false, acts: {} };
    if (p.webPts > 0) {
      const id = botPick(p, prefer);
      if (id) input.acts.alloc = [id];
    }
    if (p.state !== 'alive') return input;
    s.rt -= DT;
    if (s.rt <= 0 || !s.t || s.t.dead) {
      [s.t] = nearestZombie(game, p, 14);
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
    for (const z of game.zombies) {
      const d = Math.hypot(z.x - p.x, z.z - p.z);
      if (d < 8) crowd++;
      if (d < 10) near.push(z);
      if (d < tier.kite) close++;
    }
    // a downed ally close by and nothing on top of you: go and pick them up
    const down = !close && game.players.find((q) => q.state === 'down' && Math.hypot(q.x - p.x, q.z - p.z) < 12);
    if (down) {
      const d = Math.hypot(down.x - p.x, down.z - p.z);
      if (d > 1.2) [input.mx, input.mz] = [(down.x - p.x) / d, (down.z - p.z) / d];
      input.use = true;
    }
    // crowd inside kite range: step the walkable way that ends up farthest from it, re-picked on the
    // reaction timer (keeping the last pick between, so the bot doesn't jitter)
    if (close) {
      if (!s.dir || s.rt === tier.react) s.dir = escape(p, near);
      if (s.dir) [input.mx, input.mz] = s.dir;
    } else s.dir = null;
    if (p.skill && (p.charges ?? 0) > 0 && crowd >= 3 && rng() < tier.cast * 0.05) input.acts.ability = true;
    if (p.grenades > 0 && crowd >= 6 && rng() < 0.01) input.acts.grenade = true;
    for (const w of p.weapons) if (w) w.reserve = Math.max(w.reserve, 200);
    p.invuln = 99;
    return input;
  };
}

// one run; returns per-player [{ levelAt: [seconds of each level-up], earned, alive }] and the length
function play({ mapId, mode, players, tier, seed, maxSec }) {
  const name = `${mode}-${mapId}-${players}-${tier}-${seed}`;
  const rng = mulberry32(seedOf(name));
  const prefer = Array.from({ length: players }, (_, i) => CHARS[(i + mapId + seed) % CHARS.length]);
  const game = makeGame({ mapId, mode, seed: seed * 101 + mapId, chars: prefer.map(() => null), names: (i) => 'Bot' + i });
  const bot = makeBot(game, TIERS[tier], rng);
  const levelAt = game.players.map(() => []);
  const deadAt = game.players.map(() => null);
  const earnedAt = game.players.map(() => [0]); // points earned by each whole minute
  const xpAt = game.players.map(() => [0]); // XP gained (all of it, whatever the curve) by each minute
  const xpSum = game.players.map(() => 0);
  const gain = game.gainXp.bind(game);
  game.gainXp = (p, amount) => {
    if (p) xpSum[p.id] += amount;
    gain(p, amount);
  };
  const n = Math.round(maxSec / DT);
  for (let i = 0; i < n && !game.result; i++) {
    for (const p of game.players) game.setInput(p.id, bot(p, prefer[p.id]));
    game.update(DT);
    for (const e of game.drainEvents()) if (e.k === 'levelup') levelAt[e.p].push(game.time);
    for (const p of game.players) if (p.state === 'dead' && deadAt[p.id] === null) deadAt[p.id] = game.time;
    if ((i + 1) % 3600 === 0) for (const p of game.players) earnedAt[p.id].push(p.earned), xpAt[p.id].push(xpSum[p.id]);
  }
  return {
    name,
    time: game.time,
    result: game.result,
    players: game.players.map((p) => ({ levelAt: levelAt[p.id], earned: p.earned, earnedAt: earnedAt[p.id], xpAt: xpAt[p.id], deadAt: deadAt[p.id] ?? game.time })),
  };
}

// child process: play one run, save it, exit
const only = process.argv.find((x) => x.startsWith('--run='));
if (only) {
  const spec = JSON.parse(only.slice(6));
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

const f0 = (v) => v.toFixed(0), f1 = (v) => v.toFixed(1);
const mins = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const points = (pl, t = Infinity) => pl.levelAt.filter((x) => x <= t).length; // level-up points by time t
const t0 = Date.now();

// points earned by minute t (between whole-minute samples, the earlier one)
const earnedBy = (pl, t) => pl.earnedAt[Math.min(pl.earnedAt.length - 1, Math.floor(t))];

// ---------------------------------------------------------------- curve: points against time
const MARKS = [5, 10, 15, 20, 25];
console.log('CURVE (endless, 25 min): level-ups by minute ' + MARKS.join('/'));
const specs = [];
for (const tier of Object.keys(TIERS)) for (const players of [1, 4]) for (const m of MAPS.filter((m) => m.story)) for (const seed of SEEDS) {
  specs.push({ name: `endless-${m.id}-${players}-${tier}-${seed}`, mapId: m.id, mode: 'endless', players, tier, seed, maxSec: 1500 });
}
const played = await playAll(specs);
const runs = {};
for (const tier of Object.keys(TIERS)) {
  for (const players of [1, 4]) {
    const pls = specs.filter((sp) => sp.tier === tier && sp.players === players).flatMap((sp) => played.get(sp.name).players);
    runs[tier + players] = pls;
    const at = MARKS.map((t) => pct(pls.map((pl) => points(pl, t * 60)), 0.5));
    console.log(`${tier.padEnd(8)} ${players === 1 ? 'solo' : '4p  '}  ${at.map((v) => String(v).padStart(3)).join(' ')}   earned by 25 min: ${f0(avg(pls.map((pl) => pl.earned)))}`);
  }
}

// ---------------------------------------------------------------- against the targets
console.log('\nPOINTS AT EACH STAGE: level-ups + machine picks spending half (all) of the points earned');
console.log('                 ' + ['mid-run', 'full run', 'long run'].map((s, i) => `${s} (${TARGET[i]})`.padEnd(18)).join(''));
for (const tier of Object.keys(TIERS)) {
  for (const players of [1, 4]) {
    const pls = runs[tier + players], mode = players === 1 ? 'solo' : 'coop';
    const cells = STAGES[mode].map((t) => {
      const lv = pct(pls.map((pl) => points(pl, t * 60)), 0.5);
      const half = pct(pls.map((pl) => machinePicks(earnedBy(pl, t) / 2)), 0.5), all = pct(pls.map((pl) => machinePicks(earnedBy(pl, t))), 0.5);
      return `${lv + half} (${lv + all}) @${t}m`.padEnd(18);
    });
    console.log(`${tier.padEnd(8)} ${players === 1 ? 'solo' : '4p  '}   ${cells.join('')}`);
  }
}
const dump = process.argv.find((a) => a.startsWith('--dump='));
if (dump) {
  writeFileSync(dump.slice(7), JSON.stringify(Object.fromEntries(Object.entries(runs).map(([k, pls]) => [k, pls.map((pl) => ({ xp: pl.xpAt, earned: pl.earnedAt }))]))));
}
console.log(`\n${((Date.now() - t0) / 1000).toFixed(0)}s`);

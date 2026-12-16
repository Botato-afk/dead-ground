// Shared setup, stepping and PASS / FAIL reporting for the headless Node tests.
// Tests import the testkit bundle: the sim plus the test maps (it registers the test farm, FARM_ID)
import { Game, FARM_ID } from '../dist/testkit.mjs';

export { nearestZombie, pct, avg } from '../src/harness/util.mjs';

export const DT = 1 / 60;
export const CHARS = ['brick', 'sparks', 'doc', 'rook', 'volt', 'mags'];

let failures = 0;
// one `PASS text` / `FAIL text` line
export function result(ok, text) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${text}`);
}
// check(name, ok, info) prints `PASS name (info)`; gap is what goes before the bracket
export const checker = (gap = ' ') => (name, ok, info = '') => result(ok, `${name}${info ? `${gap}(${info})` : ''}`);
export const check = checker();
// the summary line, and a non-zero exit code if anything failed
export function done() {
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
}

// a Game with one player per char (ids 0..n-1), each starting with that skill already taken
// (null: a plain survivor who hasn't levelled up yet). points: spare web points, a number or one
// per player. names: a list or (i) => name, or none (the sim's default). quiet: round 5 with no
// waves coming. Tests play the sandbox (no objectives) on the test farm unless they ask otherwise.
// map: a map definition to play instead of mapId (the empty test maps, plainMap)
export function makeGame({ mapId = FARM_ID, map, mode = 'sandbox', seed, chars = ['brick'], points = 0, names, quiet = false } = {}) {
  const players = chars.map((skill, id) => ({
    id,
    name: typeof names === 'function' ? names(id) : names && names[id],
    skill,
    points: Array.isArray(points) ? points[id] : points,
  }));
  const g = new Game({ mapId, map, mode, seed, players });
  if (quiet) {
    // threat 5 (the old round 5), held there: no creep, and a calm that never ends (no spawns)
    g.setThreat(5);
    g.creep = 0;
    g.calmT = 1e9;
  }
  return g;
}

// a sandbox game (makeGame's options) playing a list of objective steps: the step machinery a run
// uses, scripted, so a test picks the steps (steps may be a function of the game, for its slots)
export function scripted(opts, steps) {
  const g = makeGame(opts);
  g.story = { steps: typeof steps === 'function' ? steps(g) : steps };
  g.startStep(0);
  return g;
}

export const idle = (p, extra = {}) => ({ mx: 0, mz: 0, ax: p.x + 5, az: p.z, fire: false, sprint: false, use: false, acts: {}, ...extra });

// Steps the sim: each tick sets every player's input(p, i), updates and drains the events. Runs for
// `ticks`, or while i < seconds / DT, and stops early once until() holds (checked before each tick).
// Cheats are opt-in: ammo refills the gun in hand (reserve 999), keepAlive tops up the living.
// before(i) runs at the start of a tick, onTick(i, events) at its end. Returns all the events.
export function tick(g, { ticks, seconds, input = (p) => idle(p), until, before, onTick, ammo = false, keepAlive = false } = {}) {
  const n = ticks ?? seconds / DT, events = [];
  for (let i = 0; i < n && !(until && until()); i++) {
    if (before) before(i);
    for (const p of g.players) {
      if (keepAlive && p.state === 'alive') p.hp = p.maxHp;
      if (ammo) {
        const w = g.curWeapon(p);
        if (w) w.reserve = 999;
      }
      g.setInput(p.id, input(p, i));
    }
    g.update(DT);
    const ev = g.drainEvents();
    if (onTick) onTick(i, ev);
    events.push(...ev);
  }
  return events;
}

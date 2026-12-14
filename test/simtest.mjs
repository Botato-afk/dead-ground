// Headless simulation test: bots play every map (story + endless) and we check
// that nothing throws, the story can be completed, and snapshots serialize.
import { MAPS, mulberry32, WEB, botPick } from '../dist/sim.mjs';
import { DT, CHARS, result, done, makeGame, tick, nearestZombie } from './helpers.mjs';

// The bots' random choices are seeded per scenario (from its name) so every run plays the same game.
let botRng = Math.random;
const seedOf = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

function bot(game, p, god) {
  const [best] = nearestZombie(game, p, 25);
  const input = { mx: 0, mz: 0, ax: p.x + 1, az: p.z, fire: false, use: false, acts: {} };
  if (best) {
    input.ax = best.x; input.az = best.z; input.fire = true;
  }
  if (god) {
    p.invuln = 99;
    const w = game.curWeapon(p);
    w.reserve = 999;
    // walk / teleport toward objective markers
    const o = game.objectiveView();
    let goal = null;
    if (o.zone) goal = { x: o.zone[0], z: o.zone[1] };
    else if (o.mk.length) goal = { x: o.mk[0][0], z: o.mk[0][1] };
    if (goal) {
      const d = Math.hypot(goal.x - p.x, goal.z - p.z);
      if (d > 1.0 && o.mk[0]?.[2] !== 2) { p.x = goal.x; p.z = goal.z; }
      input.use = true;
    }
  }
  if (botRng() < 0.01) input.acts.ability = true;
  if (botRng() < 0.005) input.acts.grenade = true;
  if (botRng() < 0.01) input.acts.melee = true;
  if (botRng() < 0.02) input.acts.usePress = true;
  if (botRng() < 0.003) input.acts.swap = true;
  // run votes: any offer, but evac as soon as it's there (sent 1-based, as the client does)
  if (game.run && game.run.vote) {
    const offers = game.run.vote.offers, evac = offers.findIndex((o) => o.slot === 'evac');
    input.acts.vote = 1 + (evac >= 0 ? evac : Math.floor(botRng() * offers.length));
  }
  // spend web points the way a player does: through the input, one card at a time
  if (p.webPts > 0) {
    const id = botPick(p, p.skill);
    if (id) input.acts.alloc = [id];
  }
  return input;
}

function run(name, opts, seconds, god, expectWin) {
  const chars = Array.from({ length: opts.players }, (_, i) => CHARS[(i + opts.charOffset) % CHARS.length]);
  botRng = mulberry32(seedOf(name));
  const t0 = Date.now();
  let game;
  try {
    game = makeGame({ mapId: opts.mapId, mode: opts.mode, seed: opts.seed || 1234, chars, names: (i) => 'Bot' + i });
    if (god) for (const p of game.players) { p.weapons[0] = game.makeWeapon('minigun', true); p.points = 1e6; }
    let maxBytes = 0, maxZ = 0;
    tick(game, {
      ticks: Math.round(seconds / DT),
      until: () => game.result,
      input: (p) => bot(game, p, god),
      onTick: (i) => {
        maxZ = Math.max(maxZ, game.zombies.length);
        if (i % 120 === 0) maxBytes = Math.max(maxBytes, JSON.stringify(game.snapshot()).length);
      },
    });
    const ok = expectWin ? game.result === 'win' : true;
    result(ok, `${name.padEnd(34)} result=${String(game.result).padEnd(5)} threat=${game.threat.toFixed(1).padStart(4)} step=${game.stepIdx} kills=${String(game.totalKills).padStart(4)} maxZ=${maxZ} snap=${(maxBytes / 1024).toFixed(1)}KB simT=${game.time.toFixed(0)}s real=${Date.now() - t0}ms`);
  } catch (err) {
    result(false, `${name} threw: ${err.stack}`);
  }
}

for (const m of MAPS.filter((m) => m.story)) {
  run(`map${m.id} story god solo`, { mapId: m.id, mode: 'story', players: 1, charOffset: m.id }, 1800, true, true);
  run(`map${m.id} story god 4p`, { mapId: m.id, mode: 'story', players: 4, charOffset: m.id }, 1800, true, true);
  run(`map${m.id} story normal 2p`, { mapId: m.id, mode: 'story', players: 2, charOffset: m.id }, 240, false, false);
  run(`map${m.id} endless god 3p`, { mapId: m.id, mode: 'endless', players: 3, charOffset: m.id }, 900, true, false);
}
// runs: every map built from areas, played start to evac
for (const m of MAPS.filter((m) => m.areas)) {
  run(`map${m.id} run god solo`, { mapId: m.id, mode: 'run', players: 1, charOffset: m.id }, 1800, true, true);
  run(`map${m.id} run god 4p`, { mapId: m.id, mode: 'run', players: 4, charOffset: m.id, seed: 99 }, 1800, true, true);
  run(`map${m.id} run normal 2p`, { mapId: m.id, mode: 'run', players: 2, charOffset: m.id }, 240, false, false);
}
// Solo "Second Wind": first down self-revives after 3s, second down ends the game.
{
  const g = makeGame({ mode: 'story', seed: 9, chars: ['doc'], unlockedMap: 1 });
  const p = g.players[0];
  g.hurtPlayer(p, 999);
  const downed = p.state === 'down' && !g.result;
  for (let i = 0; i < 60 * 3.5; i++) g.update(DT);
  const back = p.state === 'alive' && !g.result;
  p.invuln = 0;
  g.hurtPlayer(p, 999);
  g.update(DT);
  result(downed && back && g.result === 'lose', `solo second wind (downed=${downed} back=${back} result=${g.result})`);
}
// Loot containers: every map has plenty, they're reachable (doors opened), searching drops loot.
for (const m of MAPS) {
  const g = makeGame({ mapId: m.id, mode: m.story ? 'story' : 'run', seed: 3, unlockedMap: m.id });
  for (const d of g.world.doors) if (d.cost < 99999) g.openDoor(d.id);
  const sp = g.world.spots.playerSpawn[0];
  g.field.compute([sp], g.sgrid);
  const unreachable = g.containers.filter((c) => !Number.isFinite(g.field.distAt(c.x, c.z)));
  const p = g.players[0];
  let weapons = 0, rar = [0, 0, 0, 0, 0];
  const opened = new Set();
  for (const c of g.containers) {
    p.x = c.x; p.z = c.z;
    // a neighbouring container may get searched first
    tick(g, {
      ticks: 400,
      until: () => opened.has(c.id),
      input: () => {
        p.invuln = 99;
        return { mx: 0, mz: 0, ax: c.x + 1, az: c.z, use: true, acts: {} };
      },
      onTick: (i, ev) => {
        for (const e of ev) if (e.k === 'loot') opened.add(e.c);
      },
    });
  }
  for (const k of g.pickups) if (k.kind === 'weapon') { weapons++; rar[k.rarity]++; }
  const searched = opened.size;
  const ok = g.containers.length >= 15 && unreachable.length === 0 && searched === g.containers.length && weapons > 3;
  result(ok, `map${m.id} loot: containers=${g.containers.length} searched=${searched} unreachable=${unreachable.map((c) => c.kind + '@' + c.x + ',' + c.z).join(' ') || 0} weapons=${weapons} rarity=${rar.join('/')}`);
}

// The run flow: spawn with no skill, levels give web points, the first one picks a starting skill
// and two picks sent in one input both land (they queue up in acts.alloc)
{
  const g = makeGame({ mode: 'story', seed: 4, chars: [null], unlockedMap: 1 });
  const p = g.players[0];
  const neutral = p.skill === null && p.char === 'survivor' && p.maxCharges === 0 && p.webPts === 0;
  g.gainXp(p, 1000);
  const pts = p.webPts, ranks = p.rank - 1;
  const second = WEB.takeable(new Set(['hub', WEB.ROOT_ID.rook]), 'rook')[0];
  g.setInput(0, { mx: 0, mz: 0, ax: 0, az: 0, acts: { alloc: [WEB.ROOT_ID.rook] } });
  g.setInput(0, { mx: 0, mz: 0, ax: 0, az: 0, acts: { alloc: [second] } });
  g.update(DT);
  const s = g.snapshot().P[0];
  const ok = neutral && pts === ranks && ranks > 3 && p.skill === 'rook' && p.char === 'rook' && p.web.has(second) &&
    p.webPts === pts - 2 && p.charges === p.maxCharges && p.maxCharges === 1 && s.sk === 'rook' && s.wb.length === 2 && s.wp === pts - 2;
  result(ok, `run flow: ${ranks} levels -> ${pts} points, took rook + ${second}, ${p.webPts} left (neutral spawn=${neutral})`);
}
done();

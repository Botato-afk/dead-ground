// Headless simulation test: bots play runs on the map and the test farm, and a sandbox game, and we check
// that nothing throws, a run can be won, and snapshots serialize.
import { mulberry32, WEB, botPick, FARM_ID, xpForLevel } from '../dist/testkit.mjs';
import { DT, CHARS, result, done, makeGame, tick, nearestZombie } from './helpers.mjs';

// The bots' random choices are seeded per scenario (from its name) so every run plays the same game.
let botRng = Math.random;
const seedOf = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

function bot(game, p, god) {
  // at a soul collector only kills inside its circle count: wait for zombies to come in
  const souls = game.soulZone();
  let [best] = nearestZombie(game, p, 25);
  if (souls) {
    best = null;
    let bd = 25;
    for (const z of game.zombies) {
      const d = Math.hypot(z.x - p.x, z.z - p.z);
      if (!z.dead && d < bd && Math.hypot(z.x - souls.x, z.z - souls.z) < souls.r) [best, bd] = [z, d];
    }
  }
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

// runs, played start to evac: the game's map, and the two-area test farm
for (const [name, mapId] of [['map', 1], ['farm', FARM_ID]]) {
  run(`${name} run god solo`, { mapId, mode: 'run', players: 1, charOffset: 1 }, 1800, true, true);
  run(`${name} run god 4p`, { mapId, mode: 'run', players: 4, charOffset: 2, seed: 99 }, 1800, true, true);
  run(`${name} run normal 2p`, { mapId, mode: 'run', players: 2, charOffset: 3 }, 240, false, false);
}
// a long fight with no objectives: the sandbox, the threat creeping up for 15 minutes
run('map sandbox god 3p', { mapId: 1, mode: 'sandbox', players: 3, charOffset: 4 }, 900, true, false);
// Solo "Second Wind": first down self-revives after 3s, second down ends the game.
{
  const g = makeGame({ seed: 9, chars: ['doc'] });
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
// Loot containers: plenty, all reachable, searching drops loot (the game's map, and the test farm)
for (const m of [{ id: 1 }, { id: FARM_ID }]) {
  const g = makeGame({ mapId: m.id, seed: 3 });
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
  const g = makeGame({ seed: 4, chars: [null] });
  const p = g.players[0];
  const neutral = p.skill === null && p.char === 'survivor' && p.maxCharges === 0 && p.webPts === 0;
  // exactly four levels' worth (the curve is tuned: don't hard-code it)
  g.gainXp(p, [1, 2, 3, 4].reduce((n, r) => n + xpForLevel(r), 0));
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

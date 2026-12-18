// One check per built skill-web node: does it do what its text says? Every check's name starts
// with the node's name (test/webtest.mjs fails a built node that has none here).
import { DT, check, done, makeGame, idle, tick } from './helpers.mjs';
import { WEB, playerSpeed, DRONE } from '../dist/testkit.mjs';

// node name -> id, for the behaviour nodes (stat minors are covered by webtest's stat checks)
const BY_NAME = new Map([...WEB.NODES.values()].filter((n) => n.fx).map((n) => [n.name, n.id]));
const WAVE = 1.4; // quiet games sit at round 5: zombie-facing numbers are +40%

// a quiet round-5 game: player 0 has skill `lead` (Brick for game()), the rest the given skills
// (the others wait 12m off, out of the way of walls and turrets, until a check places them)
const game = (...others) => gameAs('brick', ...others);
function gameAs(lead, ...others) {
  const g = makeGame({ seed: 5, chars: [lead, ...others], names: (i) => 'P' + i, quiet: true });
  const [b, ...rest] = g.players;
  rest.forEach((q, i) => {
    q.x = b.x - 12 - i * 2;
    q.z = b.z;
  });
  return g;
}
// hand player p these nodes (by name), skipping the path to them
function give(g, p, ...names) {
  for (const nm of names) {
    if (!BY_NAME.has(nm)) throw new Error('no node ' + nm);
    p.web.add(BY_NAME.get(nm));
  }
  g.recomputeWeb(p);
  p.charges = p.maxCharges;
}
// one tick with player p using the ability aimed at angle ang (5m out unless `at` says where);
// returns the new structure or null
function cast(g, p, ang = 0, at = 5) {
  p.charges = Math.max(p.charges, 1);
  const id = g.nextId;
  tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { ax: q.x + Math.cos(ang) * at, az: q.z + Math.sin(ang) * at, acts: { ability: true } }) : idle(q)) });
  // the new one (casting can also remove an old one, so the count can stay the same)
  return g.structs.find((s) => s.id >= id && s.owner === p.id) || null;
}
const step = (g, seconds = DT) => tick(g, { seconds });
// percent of a small hit player p takes (healed back after)
// the share of a 20-damage hit p takes (a probe: I-frames and shield set aside, then put back)
function taken(g, p) {
  const hp = p.hp, sh = p.shield, iv = p.iframe;
  p.shield = 0;
  p.iframe = 0;
  g.hurtPlayer(p, 20);
  const out = hp - p.hp;
  p.hp = hp;
  p.shield = sh;
  p.iframe = iv;
  return Math.round((out / 20) * 10000) / 100;
}
// a zombie that stays put
function zed(g, type, x, z) {
  const zb = g.spawnZombie(type, x, z, false);
  zb.state = 'move';
  zb.speed = 0;
  zb.atkCd = 0;
  return zb;
}
const cellOf = (s, i) => s.cells[i];

// ---------------------------------------------------------------- Brick: signatures
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Steel Walls');
  const w = cast(g, b);
  check('Steel Walls: 600 HP, 5 segments, steel', w && w.cells.length === 5 && w.heavy && Math.abs(w.maxHp - 600 * WAVE) < 1e-6, w && `${w.cells.length} cells, ${w.maxHp}`);
}
{
  // four steel walls seal Brick in; a zombie outside hits the wall, never him
  const g = game();
  const b = g.players[0];
  give(g, b, 'Steel Walls');
  b.charges = 9;
  let built = 0;
  for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) if (cast(g, b, ang)) built++;
  const wall = g.structs[0];
  const z = g.spawnZombie('walker', wall.x + Math.sign(wall.x - b.x) * 1.2, wall.z, false);
  z.state = 'move';
  const hp0 = wall.hp;
  let hurt = 0;
  tick(g, { seconds: 4, keepAlive: true, until: () => !g.structs.includes(wall), onTick: (i, ev) => (hurt += ev.filter((e) => e.k === 'hurt').length) });
  check('Steel Walls: Brick can box himself in, and zombies outside hit the wall', built === 4 && hurt === 0 && (wall.hp < hp0 || !g.structs.includes(wall)), `walls ${built}/4, hits ${hurt}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Gatehouse');
  const w = cast(g, b);
  const [gx, gz] = cellOf(w, w.gate);
  const gated = g.sgrid[gz * g.world.W + gx] < 0 && w.cells.filter(([x, z]) => g.sgrid[z * g.world.W + x] > 0).length === w.cells.length - 1;
  // Brick walks east through the gate
  b.x = gx - 0.6;
  b.z = gz + 0.5;
  tick(g, { seconds: 0.6, input: (q) => idle(q, { mx: 1 }) });
  const through = b.x > gx + 1.3;
  // a zombie on the far side pushed straight at the gate stays out
  const zb = g.spawnZombie('walker', gx + 1.6, gz + 0.5, false);
  zb.state = 'move';
  b.x = gx - 3;
  let entered = false;
  tick(g, { seconds: 2, keepAlive: true, onTick: () => (entered ||= Math.floor(zb.x) === gx && Math.floor(zb.z) === gz) });
  check('Gatehouse: players walk through the gate, zombies don\'t', gated && through && !entered, `gate ${gated}, through ${through}, zombie in gate ${entered}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Rubble Field');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  g.damageStruct(w, 1e9);
  const rubble = g.hazards.find((h) => h.kind === 'rubble');
  const zb = zed(g, 'walker', cx + 0.5, cz + 0.5);
  step(g, 0.1);
  const slowed = zb.slowMul === 0.5;
  g.zombies.splice(g.zombies.indexOf(zb), 1);
  // build again on the rubble with one charge left: the spent charge comes back half done
  b.charges = 1;
  b.abilityCd = 0;
  const w2 = cast(g, b);
  const cd = g.abilityStats(b).cooldown;
  check('Rubble Field: rubble slows 50%, rebuilding on it clears it and gives back half a charge',
    rubble && slowed && w2 && !g.hazards.includes(rubble) && b.charges === 0 && Math.abs(b.abilityCd - cd / 2) < 0.05,
    `slow ${zb.slowMul}, cd ${b.abilityCd.toFixed(2)} of ${cd.toFixed(2)}`);
  check('Rubble Field: lasts 8s', rubble && rubble.t > 7.8 && rubble.t <= 8);
}

// ---------------------------------------------------------------- Brick: left lane (bodyguard)
{
  const g = game('volt', 'doc');
  const [b, near, far] = g.players;
  give(g, b, 'Cover');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  near.x = cx - 2;
  near.z = cz + 0.5;
  far.x = cx - 9;
  far.z = cz + 0.5;
  b.x = cx - 1;
  b.z = cz + 0.5;
  step(g);
  check('Cover: you and allies within 3m of your walls take 20% less damage', taken(g, near) === 80 && taken(g, b) === 80 && taken(g, far) === 100, `${taken(g, near)} ${taken(g, b)} ${taken(g, far)}`);
}
{
  const g = game('volt', 'doc');
  const [b, a, c] = g.players;
  give(g, b, 'Shoulder to Shoulder');
  a.x = b.x + 3;
  a.z = b.z;
  c.x = b.x;
  c.z = b.z + 3.5;
  step(g);
  const two = taken(g, b);
  c.z = b.z + 20;
  step(g);
  check('Shoulder to Shoulder: 5% less damage per ally within 4m', two === 90 && taken(g, b) === 95 && taken(g, a) === 100, `two allies ${two}, one ${taken(g, b)}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Hold Position');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  b.x = cx - 1;
  b.z = cz + 0.5;
  step(g, 0.5);
  const early = g.damageMult(b);
  step(g, 0.7);
  const still = g.damageMult(b), reload = b.aura.reload;
  tick(g, { ticks: 2, input: (q) => idle(q, { mx: -1 }) });
  check('Hold Position: still for 1s by your wall: +15% weapon damage and reload speed', early === 1 && Math.abs(still - 1.15) < 1e-9 && reload === 0.15 && g.damageMult(b) === 1, `${early} -> ${still}, moving ${g.damageMult(b)}`);
}
{
  const g = game('volt');
  const [b, a] = g.players;
  give(g, b, 'Sentry Duty');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  a.x = cx - 1.5;
  a.z = cz + 0.5;
  step(g);
  const gun = a.weapons[0];
  gun.mag = 0;
  g.startReload(a);
  const t = a.reloadT, base = g.wstat(a, gun).reload;
  check('Sentry Duty: allies by your walls reload 10% faster', Math.abs(t - base / 1.1) < 1e-9, `${t.toFixed(3)} vs ${base}`);
}
{
  // a long barrier of Brick's wall between him and a phantom: with Warded Walls it never blinks past
  const blinks = (warded) => {
    const g = game();
    const b = g.players[0];
    if (warded) give(g, b, 'Warded Walls');
    const bx = Math.floor(b.x), bz = Math.floor(b.z), cells = [];
    for (let z = bz - 14; z <= bz + 14; z++) if (g.cellFreeForStruct(bx + 3, z)) cells.push([bx + 3, z]);
    g.addStruct({ id: g.nextId++, kind: 'wall', owner: b.id, cells, x: bx + 3.5, z: bz, hp: 1e9, maxHp: 1e9, spikes: 0, life: Infinity, born: 0, lastHit: 0, gate: -1 });
    const ph = g.spawnZombie('phantom', bx + 14, b.z, false);
    ph.state = 'move';
    ph.specialCd = 0;
    let n = 0;
    tick(g, { seconds: 8, keepAlive: true, onTick: (i, ev) => (n += ev.filter((e) => e.k === 'blink' && e.x > bx + 3.5 && e.x2 < bx + 3).length) });
    return n;
  };
  const off = blinks(false), on = blinks(true);
  check('Warded Walls: phantoms can\'t blink past your walls', off > 0 && on === 0, `blinks past: ${off} without, ${on} with`);
  // spit that hits the wall
  const spat = (warded) => {
    const g = game();
    const b = g.players[0];
    if (warded) give(g, b, 'Warded Walls');
    const w = cast(g, b);
    const [cx, cz] = cellOf(w, 1);
    g.projs.push({ id: g.nextId++, kind: 'spit', owner: 'z', x: cx + 3, y: 1.2, z: cz + 0.5, vx: -12, vy: 0, vz: 0, g: 0, dmg: 14, life: 1.4, r: 0.3 });
    b.x = cx - 6;
    step(g, 0.5);
    return w.maxHp - w.hp;
  };
  check('Warded Walls: spit that hits them does no damage', spat(false) > 0 && spat(true) === 0, `${spat(false)} vs ${spat(true)}`);
}
{
  const field = (shelter) => {
    const g = game('doc');
    const [b, d] = g.players;
    if (shelter) give(g, b, 'Shelter');
    const w = cast(g, b);
    const [cx, cz] = cellOf(w, 1);
    d.x = cx - 1.5;
    d.z = cz + 0.5;
    cast(g, d);
    return g.hazards.find((h) => h.kind === 'heal');
  };
  const a = field(false), s = field(true);
  // (both fields have already ticked once)
  check('Shelter: Zones touching your walls last 50% longer and grow 25%', Math.abs(s.r / a.r - 1.25) < 1e-9 && Math.abs((s.t + DT) / (a.t + DT) - 1.5) < 1e-6, `r ${a.r}->${s.r}, t ${a.t.toFixed(2)}->${s.t.toFixed(2)}`);
}
{
  const g = game('volt', 'doc');
  const [b, near, far] = g.players;
  give(g, b, 'Rally Point');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  near.x = cx - 2;
  near.z = cz + 0.5;
  far.x = cx - 12;
  for (const q of [near, far]) {
    q.hp = 50;
    q.lastHurt = g.time;
  }
  step(g, 1);
  check('Rally Point: allies within 3m of your walls regenerate 1 HP/s', Math.abs(near.hp - far.hp - 1) < 0.05, `${near.hp.toFixed(2)} vs ${far.hp.toFixed(2)}`);
}
{
  const g = game('volt');
  const [b, a] = g.players;
  give(g, b, 'Last Line');
  a.x = b.x + 5;
  a.z = b.z;
  g.hurtPlayer(a, 9999);
  const wall = g.structs.find((s) => s.life !== Infinity);
  const saved = a.state === 'alive' && a.hp === 1 && a.invuln === 2 && wall && wall.owner === b.id && wall.cells.every(([x, z]) => Math.max(Math.abs(x - Math.floor(a.x)), Math.abs(z - Math.floor(a.z))) === 2);
  step(g, 6.1);
  const gone = !g.structs.includes(wall);
  a.invuln = 0;
  g.hurtPlayer(a, 9999);
  check('Last Line: an ally who would go down is walled in and immune, once per objective', saved && gone && a.state === 'down', `saved ${saved}, walls fall ${gone}, then ${a.state}`);
  g.setThreat(g.threat + 1); // a new encounter (endless, with no objectives, counts threat levels)
  b.invuln = 0;
  g.hurtPlayer(b, 9999);
  check('Last Line: covers you too', b.state === 'alive' && b.hp === 1);
}

// ---------------------------------------------------------------- Brick: right lane (spikes)
// zombie z swings at wall w once; returns the damage it took
function swing(g, w, type = 'walker') {
  const [cx, cz] = cellOf(w, 1);
  const zb = zed(g, type, cx + 1.6, cz + 0.5);
  const hp = zb.hp;
  g.hitStruct(zb, w, -1, 0);
  return { zb, dmg: hp - zb.hp };
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Spiked Barricades');
  const { dmg } = swing(g, cast(g, b));
  check('Spiked Barricades: zombies that hit your walls take 26 damage', Math.abs(dmg - 26 * WAVE) < 1e-9, `${dmg}`);
}
{
  const g = game('volt');
  const [b, a] = g.players;
  give(g, b, 'Kill Box');
  const { zb } = swing(g, cast(g, b), 'brute');
  const hp = zb.hp;
  g.damageZombie(zb, 100, a.id, 'ability');
  check('Kill Box: zombies attacking your walls take +20% damage from everyone', Math.abs(hp - zb.hp - 120) < 1e-9 && zb.ampAdd === 0.2, `${hp - zb.hp}`);
}
{
  const g = game('volt');
  const [b, a] = g.players;
  give(g, b, 'Spiked Barricades', 'Bloodied Stakes');
  const { zb } = swing(g, cast(g, b), 'brute');
  let hp = zb.hp;
  g.damageZombie(zb, 100, b.id, 'ability');
  const mine = hp - zb.hp;
  hp = zb.hp;
  g.damageZombie(zb, 100, a.id, 'ability');
  check('Bloodied Stakes: zombies hurt by your spikes take +10% damage from you', Math.abs(mine - 110) < 1e-9 && Math.abs(hp - zb.hp - 100) < 1e-9, `${mine} / ${hp - zb.hp}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Spiked Barricades', 'Splinters');
  const { zb } = swing(g, cast(g, b), 'brute');
  const slow = zb.slowMul;
  step(g, 1.1);
  check('Splinters: spikes slow attackers 20% for 1s', slow === 0.8 && zb.slowMul === 1, `${slow} then ${zb.slowMul}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Barbed Wire');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  const near = zed(g, 'walker', cx + 2.2, cz + 0.5), far = zed(g, 'walker', cx + 5, cz + 0.5);
  step(g);
  check('Barbed Wire: zombies within 1.5m of your walls are slowed 30%', near.slowMul === 0.7 && (far.slowMul ?? 1) === 1, `${near.slowMul} / ${far.slowMul}`);
}
{
  const g = game('sparks');
  const [b, s] = g.players;
  give(g, b, 'Fortified Position');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  const turret = (x) => {
    const t = { id: g.nextId++, kind: 'turret', owner: s.id, cells: [[x, cz + 3]], x: x + 0.5, z: cz + 3.5, hp: 400, maxHp: 400, life: 40, maxLife: 40, cd: 1, dmg: 0, rate: 1, range: 1 };
    g.addStruct(t);
    return t;
  };
  const near = turret(cx), far = turret(cx + 12);
  for (const t of [w, near, far]) g.damageStruct(t, 100);
  check('Fortified Position: Deployables within 5m of your walls take 30% less damage', Math.abs(w.maxHp - w.hp - 70) < 1e-9 && near.hp === 330 && far.hp === 300, `${w.maxHp - w.hp} ${400 - near.hp} ${400 - far.hp}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Splinter Burst');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  const near = zed(g, 'juggernaut', cx + 2.5, cz + 0.5), far = zed(g, 'walker', cx + 8, cz + 0.5);
  const h0 = near.hp, f0 = far.hp;
  g.damageStruct(w, 1e9);
  check('Splinter Burst: a broken wall deals 200 damage and a 40% slow for 2s nearby', Math.abs(h0 - near.hp - 200 * WAVE) < 1e-9 && near.slowMul === 0.6 && far.hp === f0, `${h0 - near.hp}, slow ${near.slowMul}`);
}

// ---------------------------------------------------------------- Brick: centre
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Busy Hands');
  const gun = b.weapons[0], mag = g.wstat(b, gun).mag;
  gun.mag = 0;
  gun.reserve = 100;
  cast(g, b);
  check('Busy Hands: building a wall reloads 25% of your magazine', gun.mag === Math.ceil(mag * 0.25) && gun.reserve === 100 - gun.mag, `${gun.mag}/${mag}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Footing');
  const w = cast(g, b);
  const [cx, cz] = cellOf(w, 1);
  b.x = cx - b.r - 0.05;
  b.z = cz + 0.5;
  step(g);
  const touching = taken(g, b);
  b.x = cx - 2;
  step(g);
  check('Footing: 5% less damage while touching a wall', touching === 95 && taken(g, b) === 100, `${touching}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Foreman');
  const w = cast(g, b);
  b.charges = 0;
  b.abilityCd = 15;
  const cd = g.abilityStats(b).cooldown;
  g.damageStruct(w, 1e9);
  check('Foreman: a broken wall gives back half a charge', Math.abs(b.abilityCd - (15 - cd / 2)) < 1e-9 && b.charges === 0, `${b.abilityCd.toFixed(2)}`);
  b.abilityCd = 5;
  const w2 = cast(g, b);
  b.charges = 0;
  b.abilityCd = 5;
  g.damageStruct(w2, 1e9);
  check('Foreman: a refund past a full recharge finishes the charge', b.charges === 1 && Math.abs(b.abilityCd - (5 - cd / 2 + cd)) < 1e-9, `${b.charges} charges, ${b.abilityCd.toFixed(2)}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Sandbag Ring');
  const w = cast(g, b);
  const px = Math.floor(b.x), pz = Math.floor(b.z);
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => w.cells.some(([x, z]) => Math.sign(x - px) === dx && Math.sign(z - pz) === dz));
  const corners = [[2, 2], [2, -2], [-2, 2], [-2, -2]].every(([dx, dz]) => !w.cells.some(([x, z]) => x === px + dx && z === pz + dz));
  check('Sandbag Ring: a ring of short walls around you, corners open', w && sides && corners && g.structs.length === 1, `${w && w.cells.length} cells`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Long Line');
  const w = cast(g, b, 0, 8);
  check('Long Line: one wall twice as long, at your crosshair', w && w.cells.length === 6 && Math.abs(w.x - (b.x + 8)) < 1e-9, w && `${w.cells.length} cells at +${(w.x - b.x).toFixed(1)}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Tremor');
  const wx = Math.floor(b.x + 2.2);
  const zb = zed(g, 'walker', wx + 1.6, b.z);
  const x0 = zb.x, z0 = zb.z;
  cast(g, b);
  const moved = Math.hypot(zb.x - x0, zb.z - z0);
  check('Tremor: placing a wall knocks zombies back 1.5m and stuns them for 1s', zb.x > x0 && Math.abs(moved - 1.5) < 0.01 && zb.stun > 0.9, `pushed ${moved.toFixed(2)}, stun ${zb.stun.toFixed(2)}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Groundwork');
  const w = cast(g, b);
  g.damageStruct(w, 100);
  const fresh = w.maxHp - w.hp;
  step(g, 5.1);
  const hp = w.hp;
  g.damageStruct(w, 100);
  check('Groundwork: walls placed in the last 5s take 25% less damage', Math.abs(fresh - 75) < 1e-9 && Math.abs(hp - w.hp - 100) < 1e-9, `${fresh} then ${hp - w.hp}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Fortress');
  b.charges = 9;
  let built = 0;
  for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -Math.PI / 4]) if (cast(g, b, ang)) built++;
  const standing = g.structs.filter((s) => s.kind === 'wall').length;
  const w = g.structs[0];
  g.damageStruct(w, 200);
  const hit = w.hp;
  step(g, 3.9);
  const before = w.hp;
  step(g, 1.1);
  const per = (w.hp - before) / w.maxHp;
  check('Fortress: +2 walls standing', g.abilityStats(b).maxWalls === 6 && standing === built && built === 6, `${standing} standing of ${built}`);
  check('Fortress: walls unhit for 4s regenerate 2% of their HP per second', before === hit && per > 0.015 && per < 0.025, `${(per * 100).toFixed(2)}% after 1.1s`);
}

// ---------------------------------------------------------------- Sparks: signatures
// a Sparks game with a turret already out, facing east; zombies go relative to the turret
function sparks(...nodes) {
  const g = gameAs('sparks', 'brick');
  const p = g.players[0];
  give(g, p, ...nodes);
  const t = cast(g, p, 0);
  return { g, p, ally: g.players[1], t };
}
// a sturdy zombie that stays put, its HP raised so a check can read damage off it
function dummy(g, x, z, type = 'walker') {
  const zb = zed(g, type, x, z);
  zb.hp = zb.maxHp = 1e6;
  return zb;
}
const lost = (zb) => 1e6 - zb.hp;
const shot = (g, t) => {
  t.cd = 0;
  step(g);
};
{
  const { g, t } = sparks('Explosive Rounds');
  const a = dummy(g, t.x + 4, t.z), b = dummy(g, t.x + 4.2, t.z + 1);
  shot(g, t);
  // the splash centres where the shot lands on a, falling off to half at its edge
  check('Explosive Rounds: shots splash nearby zombies for 40% damage', lost(b) >= t.dmg * 0.2 && lost(b) <= t.dmg * 0.4 && lost(a) > t.dmg * 1.2, `${lost(a).toFixed(1)} / ${lost(b).toFixed(1)}`);
}
{
  const { g, t } = sparks('Flame Sentry');
  const a = dummy(g, t.x + 3, t.z), b = dummy(g, t.x + 4, t.z + 0.9), far = dummy(g, t.x + 8, t.z);
  shot(g, t);
  // (a can already have taken one tick of burning on top)
  const hitBoth = Math.abs(lost(b) - t.dmg * 0.5) < 1e-6 && lost(a) - t.dmg * 0.5 < t.dmg * 0.5 * 2 * DT && a.burn > 0 && b.burnDps === t.dmg * 0.5 && lost(far) === 0;
  const ground = g.hazards.some((h) => h.kind === 'napalm' && h.pid === t.owner);
  check('Flame Sentry: a 6m cone that sets zombies burning and leaves burning ground', hitBoth && ground && t.range === 6, `${lost(a).toFixed(1)} ${lost(b).toFixed(1)} far ${lost(far)}`);
}
{
  const { g, t } = sparks('Rail Sentry');
  const zs = [3, 4.5, 6].map((d) => dummy(g, t.x + d, t.z));
  shot(g, t);
  const [a, b, c] = zs.map(lost);
  check('Rail Sentry: a 4× shot every 1.2s through every zombie in line', Math.abs(a - 4 * 28 * WAVE) < 1e-6 && Math.abs(b / a - 0.8) < 1e-9 && Math.abs(c / a - 0.64) < 1e-9 && Math.abs(t.cd - 1.2) < 1e-9, `${a.toFixed(1)} ${b.toFixed(1)} ${c.toFixed(1)}, every ${t.cd}s`);
}

// ---------------------------------------------------------------- Sparks: left lane
{
  const { g, p } = sparks('Spin Up');
  step(g);
  const on = p.aura.fireRate;
  step(g, 6.1);
  check('Spin Up: placing a turret gives +25% fire rate for 6s', on === 0.25 && p.aura.fireRate === 0, `${on} then ${p.aura.fireRate}`);
}
{
  const { g, p } = sparks('Hot Swap');
  step(g);
  const on = p.aura.reload;
  step(g, 6.1);
  check('Hot Swap: placing a turret gives +10% reload speed for 6s', on === 0.1 && p.aura.reload === 0, `${on} then ${p.aura.reload}`);
}
{
  const g = gameAs('sparks', 'brick', 'volt');
  const [p, near, far] = g.players;
  give(g, p, 'Ammo Feed');
  const gun = p.weapons[0], mag = g.wstat(p, gun).mag;
  gun.mag = 0;
  gun.reserve = 100;
  const t = cast(g, p, 0);
  near.x = t.x + 3;
  near.z = t.z;
  step(g);
  check('Ammo Feed: placing a turret tops up your magazine; allies within 4m of it reload 25% faster', gun.mag === mag && gun.reserve === 100 - mag && near.aura.reload === 0.25 && far.aura.reload === 0, `${gun.mag}/${mag}, ${near.aura.reload} / ${far.aura.reload}`);
}
{
  // the ally places nothing: the burst and the aura both come from p's turret
  const g = gameAs('sparks', 'brick');
  const [p, ally] = g.players;
  give(g, p, 'Field Repairs');
  // the turret goes down just in front of p; the ally stands off to the side, within 4m of it
  ally.x = p.x;
  ally.z = p.z + 2.5;
  const far = g.players.find((q) => q !== p && q !== ally);
  const t = cast(g, p, 0);
  const burst = [p.shield, ally.shield]; // (plus the one tick of aura the cast takes)
  // the aura: 3 a second, however many of your turrets are near
  p.x = ally.x = t.x + 1;
  p.z = t.z;
  ally.z = t.z + 2;
  cast(g, p, 0);
  p.shield = ally.shield = 0;
  step(g, 1);
  const aura = p.shield;
  step(g, 10);
  const capped = [p.shield, ally.shield];
  p.x = t.x + 8;
  p.shield = 0;
  step(g, 1);
  const away = p.shield;
  const hp = t.hp = t.maxHp / 2;
  step(g, 1);
  check('Field Repairs: placing a turret gives you and allies within 4m a 15 shield; within 4m you gain 3 a second up to 30',
    burst.every((b) => Math.abs(b - 15) < 0.1) && Math.abs(aura - 3) < 0.1 && capped[0] === 30 && capped[1] === 30 && away === 0 && t.hp === hp && (!far || far.shield === 0),
    `burst ${burst}, aura ${aura.toFixed(2)}/s, cap ${capped}, away ${away}`);
}
{
  const { g, p, t } = sparks('Bulwark Mode');
  t.cd = 99;
  p.x = t.x - 8;
  const zb = g.spawnZombie('walker', t.x + 4, t.z, false);
  zb.state = 'move';
  let hurt = 0;
  tick(g, { seconds: 4, keepAlive: true, onTick: (i, ev) => (hurt += ev.filter((e) => e.k === 'hurt').length) });
  const hit = t.maxHp - t.hp;
  const h0 = t.hp;
  g.damageStruct(t, 100);
  check('Bulwark Mode: zombies within 6m attack your turret instead', hit > 0 && hurt === 0, `turret lost ${hit.toFixed(0)}, player hits ${hurt}`);
  check('Bulwark Mode: and it takes 25% less damage', Math.abs(h0 - t.hp - 75) < 1e-9, `${h0 - t.hp}`);
}
{
  const { g, ally, t } = sparks('Shared Frame');
  const w = { id: g.nextId++, kind: 'wall', owner: ally.id, cells: [[Math.floor(t.x) + 2, Math.floor(t.z) + 2]], x: t.x + 2, z: t.z + 2, hp: 100, maxHp: 400, spikes: 0, life: Infinity, born: 0, lastHit: 0, gate: -1 };
  g.addStruct(w);
  step(g, 1);
  check('Shared Frame: turrets repair Deployables within 4m for 4% of their HP a second', Math.abs(w.hp - 116) < 0.5, `${w.hp.toFixed(1)}`);
}
{
  const { g, t } = sparks('Spite Circuits');
  const zb = dummy(g, t.x + 4, t.z);
  const full = g.turretBonus(t, zb);
  t.hp = t.maxHp * 0.4;
  check('Spite Circuits: turrets deal +20% damage below half HP', full === 1 && g.turretBonus(t, zb) === 1.2);
}
{
  const { g, t } = sparks('Death Rattle');
  const zb = dummy(g, t.x + 2, t.z);
  g.damageStruct(t, 1e9);
  const over = t.overload && g.structs.includes(t);
  g.damageStruct(t, 1e9);
  step(g, 2);
  const still = g.structs.includes(t), rate = 1 / t.cd;
  step(g, 3.1);
  check('Death Rattle: at 0 HP it overloads for 5s, can\'t be hurt, then explodes for 10× a shot', over && still && !g.structs.includes(t) && lost(zb) >= t.dmg * 10, `lost ${lost(zb).toFixed(0)} of ${(t.dmg * 10).toFixed(0)}+`);
}

// ---------------------------------------------------------------- Sparks: right lane
{
  const { g, p, t } = sparks('Shared Targeting');
  // far stands well off the line to near, so near can't take the bullet for it
  const near = dummy(g, t.x + 2, t.z), far = dummy(g, t.x + 6, t.z + 2.5);
  // aim for a tick, then let it fire (turrets read the crosshair from the tick before)
  const aim = (q) => (q === p ? idle(q, { ax: far.x, az: far.z }) : idle(q));
  t.cd = 99;
  tick(g, { ticks: 1, input: aim });
  t.cd = 0;
  tick(g, { ticks: 1, input: aim });
  check('Shared Targeting: turrets fire at the zombie you aim at', lost(far) > 0 && lost(near) === 0, `${lost(near)} / ${lost(far).toFixed(1)}`);
}
{
  const { g, p, t } = sparks('Recall');
  t.life = 30;
  p.charges = 0;
  p.abilityCd = 20;
  const cd = g.abilityStats(p).cooldown;
  tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { acts: { ability: true } }) : idle(q)) });
  check('Recall: Ability by your turret picks it up; its time left comes back as recharge', !g.structs.includes(t) && Math.abs(p.abilityCd - (20 - DT - cd * 0.75)) < 1e-6, `${p.abilityCd.toFixed(2)}`);
}
{
  const { g, p, ally, t } = sparks('Spotter');
  const zb = dummy(g, t.x + 4, t.z);
  shot(g, t);
  let h = zb.hp;
  g.damageZombie(zb, 100, p.id, 'ability');
  const mine = h - zb.hp;
  h = zb.hp;
  g.damageZombie(zb, 100, ally.id, 'ability');
  check('Spotter: zombies your turret has hit take +8% damage from you', Math.abs(mine - 108) < 1e-9 && Math.abs(h - zb.hp - 100) < 1e-9, `${mine} / ${h - zb.hp}`);
}
{
  const { g, t } = sparks('Shock Rounds');
  const zb = dummy(g, t.x + 4, t.z);
  let n = 0;
  for (let i = 0; i < 2000; i++) {
    zb.stun = 0;
    g.turretHit(t, zb);
    if (zb.stun === 0.5) n++;
  }
  check('Shock Rounds: turret hits have a 10% chance to stun for 0.5s', n > 160 && n < 240, `${n} of 2000`);
}
{
  const { g, ally, t } = sparks('Overwatch');
  ally.x = t.x + 6;
  ally.z = t.z;
  const near = dummy(g, t.x + 2, t.z - 1.5), biter = dummy(g, ally.x - 0.9, ally.z);
  biter.target = ally;
  near.target = ally;
  check('Overwatch: turrets shoot zombies attacking you or allies first, for +30% damage', g.turretTarget(t, null) === biter && g.turretBonus(t, biter) === 1.3 && g.turretBonus(t, near) === 1);
}
{
  const { g, t } = sparks('Stun Lock');
  const a = dummy(g, t.x + 4, t.z), b = dummy(g, t.x + 4, t.z + 1), c = dummy(g, t.x + 4, t.z - 1);
  a.stun = 1;
  g.slowZombie(b, 'test', 0.2, 1);
  check('Stun Lock: turrets deal +40% damage to stunned or slowed zombies', g.turretBonus(t, a) === 1.4 && g.turretBonus(t, b) === 1.4 && g.turretBonus(t, c) === 1);
}
{
  const { g, p, t } = sparks('Twin Feed');
  dummy(g, t.x + 4, t.z);
  shot(g, t);
  const one = t.cd;
  const t2 = cast(g, p, Math.PI / 2);
  shot(g, t);
  check('Twin Feed: turrets fire 10% faster while two are out', t2 && Math.abs(one - 1 / 3.2) < 1e-9 && Math.abs(t.cd - 1 / (3.2 * 1.1)) < 1e-9, `${one.toFixed(4)} -> ${t.cd.toFixed(4)}`);
}
{
  const { g, t } = sparks('Twin Barrels');
  const a = dummy(g, t.x + 3, t.z), b = dummy(g, t.x + 4, t.z + 2);
  shot(g, t);
  const one = sparks();
  const c = dummy(one.g, one.t.x + 3, one.t.z), d = dummy(one.g, one.t.x + 4, one.t.z + 2);
  shot(one.g, one.t);
  check('Twin Barrels: two shots at once, the second at the next closest zombie', lost(a) > 0 && lost(b) > 0 && lost(c) > 0 && lost(d) === 0, `${lost(a).toFixed(1)} ${lost(b).toFixed(1)} (one barrel: ${lost(c).toFixed(1)} ${lost(d)})`);
}

// ---------------------------------------------------------------- Sparks: centre
{
  const { g, p, t } = sparks('Salvage');
  t.life = 0.001;
  step(g);
  const scrap = g.pickups.find((k) => k.kind === 'scrap');
  const gun = p.weapons[0];
  gun.mag = 0;
  p.charges = 0;
  p.abilityCd = 20;
  const cd = g.abilityStats(p).cooldown;
  p.x = scrap.x;
  p.z = scrap.z;
  step(g);
  const grabbed = !g.pickups.includes(scrap) && gun.mag === g.wstat(p, gun).mag && Math.abs(p.abilityCd - (20 - DT - cd * 0.3)) < 1e-6;
  const t2 = cast(g, p, 0);
  g.damageStruct(t2, 1e9);
  check('Salvage: an expired or broken turret drops scrap: 30% of a charge and a full magazine', grabbed && g.pickups.some((k) => k.kind === 'scrap'), `cd ${p.abilityCd.toFixed(2)}`);
}
{
  const { g, p, t } = sparks('Drone Mode');
  const base = sparks().t;
  const moved = (f) => {
    const x = t.x, z = t.z;
    f();
    return Math.hypot(t.x - x, t.z - z);
  };
  // within 5m it holds still, turning around included (it used to whip round behind you)
  // (a sidestep: walk right into it and it moves out of your way)
  const still = moved(() => {
    p.z += 1.5;
    p.ang += Math.PI;
    step(g, 1);
  });
  check('Drone Mode: a drone that deals 30% less damage and holds still while you\'re within 5m', DRONE.leash === 5 && t.drone && !t.cells.length && still < 0.05 && Math.abs(t.dmg / base.dmg - 0.7) < 1e-9, `moved ${still.toFixed(2)}m`);
  // go further and it trails after you: easing in, not jumping, and settling within 5m
  p.x += 12;
  const first = moved(() => step(g, 0.1));
  step(g, 4);
  const away = Math.hypot(t.x - p.x, t.z - p.z);
  check('...and trails after you when you go further, easing in and settling within 5m', first < 0.5 && away <= DRONE.leash && away >= DRONE.settle - 0.5, `first 0.1s ${first.toFixed(2)}m, then ${away.toFixed(2)}m from you`);
  // it can be attacked: a zombie whose swing reaches it before you hits it
  // (just past the drone, on the far side from you)
  const zb = zed(g, 'walker', t.x + ((t.x - p.x) / away) * 0.6, t.z + ((t.z - p.z) / away) * 0.6);
  const h = t.hp;
  step(g, 0.5);
  check('...and zombies can attack it', t.hp < h && !zb.dead, `${h.toFixed(0)} → ${t.hp.toFixed(0)}`);
}
{
  // two drones cast from the same spot spread out, and stay apart while following you
  const { g, p, t } = sparks('Drone Mode');
  const t2 = cast(g, p, 0);
  step(g, 3);
  const apart = Math.hypot(t.x - t2.x, t.z - t2.z);
  p.x += 15;
  let closest = Infinity;
  for (let i = 0; i < 40; i++) {
    step(g, 0.1);
    closest = Math.min(closest, Math.hypot(t.x - t2.x, t.z - t2.z));
  }
  check('Drone Mode: drones push apart to about 4m, and keep apart while following', g.structs.includes(t) && g.structs.includes(t2) && apart > DRONE.gap - 0.5 && closest > DRONE.gap * 0.5, `${apart.toFixed(2)}m apart, closest ${closest.toFixed(2)}m on the move`);
}
{
  // Drone Mode with Bulwark Mode: zombies near the drone go for it, so it pulls them off you
  const { g, p, t } = sparks('Drone Mode', 'Bulwark Mode');
  step(g);
  const bx = t.x - p.x, bz = t.z - p.z, bl = Math.hypot(bx, bz);
  const zb = g.spawnZombie('walker', t.x + (bx / bl) * 4, t.z + (bz / bl) * 4, false);
  zb.state = 'move';
  const h = t.hp, hp = p.hp;
  step(g, 4);
  check('Drone Mode + Bulwark Mode: zombies near the drone attack it instead of you', t.hp < h && p.hp === hp, `drone ${h.toFixed(0)} → ${t.hp.toFixed(0)}, you ${hp} → ${p.hp}`);
}
{
  const { g, p, t } = sparks('Emplacement');
  const t2 = cast(g, p, Math.PI / 2);
  check('Emplacement: one turret, 3× as long (2 minutes), double HP', !g.structs.includes(t) && g.structs.includes(t2) && t.maxLife === 120 && Math.abs(t.maxHp - 400 * 2 * WAVE) < 1e-6, `${t.maxLife}s, ${t.maxHp} HP`);
}
{
  // the gap a turret leaves between shots, at an unmarked zombie and then at one you shot
  const { g, p, t } = sparks('Paint Marker');
  const zb = dummy(g, t.x + 2, t.z);
  const gap = () => {
    t.cd = 0;
    step(g);
    return t.cd + DT;
  };
  const plain = gap();
  g.damageZombie(zb, 1, p.id, 'bullet');
  const marked = gap();
  check('Paint Marker: turrets fire 15% faster at zombies you shot in the last 3s', Math.abs(plain / marked - 1.15) < 0.02, `${(plain / marked).toFixed(3)}×`);
}
{
  const { g, p, ally, t } = sparks('Target Painter');
  const zb = dummy(g, t.x + 4, t.z);
  shot(g, t);
  t.cd = 99;
  let h = zb.hp;
  g.damageZombie(zb, 100, p.id, 'ability');
  const mine = h - zb.hp;
  h = zb.hp;
  g.damageZombie(zb, 100, p.id, 'turret');
  const turretOwn = h - zb.hp;
  step(g, 3.1);
  h = zb.hp;
  g.damageZombie(zb, 100, p.id, 'ability');
  check('Target Painter: zombies your turret hits take +15% damage from you (not turrets) for 3s', Math.abs(mine - 115) < 1e-9 && Math.abs(turretOwn - 100) < 1e-9 && Math.abs(h - zb.hp - 100) < 1e-9, `${mine} / turret ${turretOwn} / later ${h - zb.hp}`);
}
{
  const { g, p, t } = sparks('Sentry Network');
  const t2 = cast(g, p, Math.PI / 2, 5);
  const t3 = cast(g, p, Math.PI, 5);
  const three = [t, t2, t3].every((s) => s && g.structs.includes(s));
  for (const s of [t, t2, t3]) s.cd = 1e9;
  // spread them out: t2 6m from t, t3 out of linking range of both
  Object.assign(t2, { x: t.x, z: t.z + 6 });
  Object.assign(t3, { x: t.x - 30, z: t.z });
  const mx = t.x, mz = t.z + 3;
  const zb = dummy(g, mx, mz);
  step(g, 1);
  check('Sentry Network: +1 turret, and turrets within 10m are linked by a damaging arc', three && Math.abs(lost(zb) - t.dmg) < t.dmg * 0.05, `arc dealt ${lost(zb).toFixed(1)} in 1s, a shot is ${t.dmg.toFixed(1)}`);
}

// ---------------------------------------------------------------- Electrical border
{
  const { g, p, t } = sparks('Tesla Coil');
  t.cd = 1e9;
  const a = dummy(g, t.x + 4, t.z), b = dummy(g, t.x + 6, t.z + 2), far = dummy(g, t.x + 14, t.z);
  g.damageZombie(a, 100, p.id, 'turret');
  check('Tesla Coil: an ability hit arcs to one more zombie within 5m for 50%', lost(a) === 100 && lost(b) === 50 && lost(far) === 0, `${lost(b)}`);
}
{
  const { g, p, t } = sparks('Charged Rounds');
  t.cd = 1e9;
  const zb = dummy(g, t.x + 4, t.z);
  const crits = (stunned) => {
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      zb.stun = stunned ? 1 : 0;
      const h = zb.hp;
      g.damageZombie(zb, 10, p.id, 'bullet');
      if (h - zb.hp > 15) n++;
    }
    return n;
  };
  const plain = crits(false), stunned = crits(true);
  check('Charged Rounds: +8% chance of double damage on stunned or slowed zombies', plain === 0 && stunned > 120 && stunned < 200, `${stunned} of 2000`);
}
{
  const { g, p, t } = sparks('Surge');
  const dmgs = [t.dmg];
  // each into a free cell (two out at once: the oldest goes as the next lands)
  for (const a of [Math.PI / 2, Math.PI, -Math.PI / 2, 0]) dmgs.push(cast(g, p, a).dmg);
  check('Surge: every fourth use deals double damage', dmgs[3] === dmgs[0] * 2 && dmgs[1] === dmgs[0] && dmgs[2] === dmgs[0] && dmgs[4] === dmgs[0], dmgs.map((d) => d.toFixed(1)).join(' '));
}

// ---------------------------------------------------------------- Volt: helpers
// a Volt game (player 1 a Brick ally, parked off); zombies go relative to the Volt, east of it is clear.
// Stuns read right after a cast have already ticked once (zombies update after abilities): + DT
function volt(...nodes) {
  const g = gameAs('volt', 'brick');
  const p = g.players[0];
  give(g, p, ...nodes);
  return { g, p, ally: g.players[1] };
}
const ZAP = 200 * WAVE; // a cast's first hit at round 5
// one tick of casting aimed at (x,z) (default 5m east); extra input (moving) merges in; returns the events
function zap(g, p, x = p.x + 5, z = p.z, extra = {}) {
  p.charges = Math.max(p.charges, 1);
  return tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { ax: x, az: z, acts: { ability: true }, ...extra }) : idle(q)) });
}
// pacing left and right on the spot: moving every tick, never stopping (sprinting after 1s)
const pace = (p) => (q, i) => (q === p ? idle(q, { mx: Math.floor(i / 12) % 2 ? 1 : -1 }) : idle(q));
const arcs = (ev) => ev.filter((e) => e.k === 'zap').map((e) => e.pts.length / 2 - 1);

// ---------------------------------------------------------------- Volt: signatures
{
  const { g, p } = volt('Overcharge');
  const zs = [];
  for (let i = 0; i < 5; i++) zs.push(dummy(g, p.x + 2 + i * 1.5, p.z), dummy(g, p.x + 2 + i * 1.5, p.z + 2));
  const two = (() => {
    const h = volt('Overcharge');
    const a = dummy(h.g, h.p.x + 3, h.p.z), b = dummy(h.g, h.p.x + 5, h.p.z + 1);
    zap(h.g, h.p);
    return [lost(a), lost(b)];
  })();
  const n = arcs(zap(g, p));
  check('Overcharge: two arcs, the second from a different zombie, each chaining once more', n.length === 2 && n[0] === 8 && n[1] === 8 && Math.abs(two[0] - ZAP * 1.85) < 1e-6 && Math.abs(two[1] - ZAP * 1.85) < 1e-6, `arcs ${n}, ${two.map((x) => x.toFixed(0))}`);
}
{
  const { g, p } = volt('Ball Lightning');
  zap(g, p);
  const orb = g.hazards.find((h) => h.kind === 'orb');
  orb.vx = orb.vz = 0;
  orb.x = p.x + 3;
  const near = dummy(g, orb.x + 2, orb.z), far = dummy(g, orb.x + 3.8, orb.z);
  step(g, 4.2);
  const zaps = Math.round(lost(far) / (ZAP * 0.1));
  check('Ball Lightning: an orb that zaps within 4m for 10% every 0.5s for 4s, then bursts for 60% within 3m', !g.hazards.includes(orb) && zaps >= 7 && zaps <= 9 && Math.abs(lost(near) - lost(far) - ZAP * 0.6) < 1e-6 && near.stun > 0 && far.stun === 0, `${zaps} zaps, burst ${(lost(near) - lost(far)).toFixed(0)}`);
}
{
  const { g, p } = volt('Static Field');
  const a = dummy(g, p.x + 3, p.z);
  zap(g, p);
  const f = g.hazards.find((h) => h.kind === 'static');
  const b = dummy(g, a.x, a.z + 0.8);
  step(g);
  const first = b.stun;
  b.stun = 0;
  step(g);
  check('Static Field: hits leave a 1.5m, 4s Zone that stuns each zombie entering it 0.5s, once', f && f.r === 1.5 && f.t > 3.9 && g.zoneAt(a.x, a.z) === f && Math.abs(first - 0.5) < 0.02 && b.stun === 0, `stun ${first}`);
}

// ---------------------------------------------------------------- Volt: left lane
{
  const { g, p } = volt('Flicker Step');
  const x0 = p.x;
  zap(g, p, undefined, undefined, { mx: -1 });
  const moved = x0 - p.x, step1 = playerSpeed(p, g.curWeapon(p).id) * DT;
  const x1 = p.x;
  zap(g, p);
  check('Flicker Step: casting blinks you 4m the way you move (not when still)', Math.abs(moved - 4 - step1) < 0.01 && p.x === x1, `${moved.toFixed(2)}m`);
}
{
  const { g, p } = volt('Flicker Step', 'Afterimage');
  zap(g, p, undefined, undefined, { mx: -1 });
  step(g);
  const during = taken(g, p);
  step(g, 2);
  check('Afterimage: 15% less damage taken for 2s after a blink', during === 85 && taken(g, p) === 100, `${during}`);
}
{
  const { g, p } = volt('Kinetic Charge');
  tick(g, { seconds: 0.5, input: pace(p) });
  const walking = g.rechargeRate(p);
  tick(g, { seconds: 0.7, input: pace(p) });
  const sprint = g.rechargeRate(p);
  step(g, 0.1);
  check('Kinetic Charge: charges recharge 40% faster while sprinting (moving 1s without stopping)', walking === 1 && sprint === 1.4 && g.rechargeRate(p) === 1, `${walking} ${sprint}`);
}
{
  const { g, p } = volt('Static Shoes');
  p.charges = 0;
  p.abilityCd = 5;
  tick(g, { seconds: 1, input: pace(p) });
  const cd = p.abilityCd;
  step(g, 0.1);
  check('Static Shoes: +10% recharge speed while moving', Math.abs(5 - cd - 1.1) < 0.02 && g.rechargeRate(p) === 1, `${(5 - cd).toFixed(3)}s rebuilt in 1s`);
}
{
  const { g, p } = volt('Slipstream');
  const zb = dummy(g, p.x, p.z + 1.2);
  tick(g, { seconds: 1.6, input: pace(p) });
  check('Slipstream: zombies you sprint past within 1.5m take 40 damage and slow 30% (once a second)', Math.abs(lost(zb) - 40 * WAVE) < 1e-6 && zb.slowMul === 0.7, `${lost(zb).toFixed(1)}`);
}
{
  const run = (relay) => {
    const { g, p } = relay ? volt('Arc Relay') : volt();
    const a = dummy(g, p.x + 2, p.z), b = dummy(g, p.x + 2 + 9, p.z);
    g.pickups.push({ id: g.nextId++, kind: 'supply', x: p.x + 6.5, z: p.z, t: 30, pid: p.id });
    zap(g, p);
    return lost(b);
  };
  const without = run(false), withIt = run(true);
  check('Arc Relay: with nothing in reach, arcs jump through a Deployable for free', without === 0 && Math.abs(withIt - ZAP * 0.85) < 1e-6, `${without} / ${withIt.toFixed(0)}`);
}
{
  const { g, p } = volt('Storm Front');
  const a = dummy(g, p.x + 3, p.z);
  zap(g, p, a.x, a.z, { mx: 0, mz: 1 });
  const moving = lost(a);
  step(g, 2);
  const h = a.hp;
  zap(g, p, a.x, a.z);
  check('Storm Front: +10% lightning damage while moving', Math.abs(moving - ZAP * 1.1) < 1e-6 && Math.abs(h - a.hp - ZAP) < 1e-6, `${moving.toFixed(0)}`);
}
{
  const { g, p } = volt('Thunderhead');
  const zb = dummy(g, p.x + 5, p.z);
  tick(g, { seconds: 1.4, input: pace(p) });
  const early = lost(zb);
  tick(g, { seconds: 0.2, input: pace(p) });
  const one = lost(zb);
  step(g, 2);
  check('Thunderhead: moving, a bolt hits the nearest zombie every 1.5s for 60 damage', early === 0 && Math.abs(one - 60 * WAVE) < 1e-6 && lost(zb) === one, `${one.toFixed(0)} (standing still after: ${lost(zb).toFixed(0)})`);
}

// ---------------------------------------------------------------- Volt: right lane
{
  const { g, p } = volt('Short Circuit');
  const a = zed(g, 'walker', p.x + 3, p.z), b = dummy(g, p.x + 4.2, p.z), c = zed(g, 'walker', p.x + 3, p.z + 2.5);
  g.damageZombie(a, 1e6, p.id, 'ability');
  g.damageZombie(c, 1e6, p.id, 'bullet');
  check('Short Circuit: a lightning kill bursts for 40 damage and a 0.5s stun within 2m', a.dead && Math.abs(lost(b) - 40 * WAVE) < 1e-6 && b.stun === 0.5, `${lost(b).toFixed(0)}`);
}
{
  const { g, p } = volt('Grounding');
  const a = dummy(g, p.x + 3, p.z);
  zap(g, p);
  step(g, 4);
  const weak = g.zdmg(a);
  step(g, 0.4);
  check('Grounding: stunned zombies deal 20% less damage for 3s after', weak === a.damage * 0.8 && g.zdmg(a) === a.damage, `${weak} of ${a.damage}`);
}
{
  const { g, p, ally } = volt('Arc Leap');
  ally.x = p.x + 1.5;
  ally.z = p.z + 0.8;
  const a = dummy(g, p.x + 4, p.z);
  zap(g, p, a.x, a.z);
  step(g);
  const fast = playerSpeed(ally, g.curWeapon(ally).id) / playerSpeed({ ...ally, spdBuff: 0 }, g.curWeapon(ally).id);
  step(g, 4);
  check('Arc Leap: allies near your lightning move 15% faster for 4s', Math.abs(fast - 1.15) < 1e-9 && ally.spdBuff === 0, `×${fast.toFixed(2)}`);
}
{
  const { g, p } = volt('Conductive');
  const a = dummy(g, p.x + 3, p.z), b = dummy(g, p.x + 3, p.z + 2.5);
  g.addZone({ id: g.nextId++, kind: 'napalm', x: a.x, z: a.z, r: 1, t: 5, dps: 0, pid: p.id });
  g.damageZombie(a, 100, p.id, 'ability');
  g.damageZombie(b, 100, p.id, 'ability');
  const lit = lost(a);
  g.damageZombie(a, 100, p.id, 'bullet');
  check('Conductive: +10% lightning damage to zombies in a Zone', Math.abs(lit - 110) < 1e-6 && Math.abs(lost(b) - 100) < 1e-6 && Math.abs(lost(a) - 210) < 1e-6);
}
{
  const { g, p } = volt('Magnetize');
  const a = dummy(g, p.x + 3, p.z), b = dummy(g, p.x + 3, p.z + 2.5);
  const d0 = Math.hypot(a.x - b.x, a.z - b.z);
  zap(g, p, a.x, a.z);
  check('Magnetize: zombies hit are pulled 1.5m toward the first target', Math.abs(d0 - Math.hypot(a.x - b.x, a.z - b.z) - 1.5) < 0.01, `${d0.toFixed(2)} -> ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)}`);
}
{
  const { g, p } = volt('Ionized Ground');
  const a = dummy(g, p.x + 3, p.z);
  const zone = { id: g.nextId++, kind: 'heal', x: a.x, z: a.z, r: 2, t: 6, heal: 0, pid: p.id };
  g.addZone(zone);
  zap(g, p, a.x, a.z);
  const stun = a.stun;
  const c = dummy(g, a.x + 0.5, a.z + 1);
  step(g);
  check('Ionized Ground: zombies in a Zone are stunned twice as long, and the Zone electrified', Math.abs(stun + DT - 2.6) < 1e-9 && zone.charged && Math.abs(c.stun - 0.5) < 0.02, `${stun}, entering ${c.stun.toFixed(2)}`);
}
{
  const { g, p } = volt('Arc Flash');
  const a = dummy(g, p.x + 3, p.z), b = dummy(g, p.x + 5, p.z + 1);
  zap(g, p, a.x, a.z);
  check('Arc Flash: the first zombie hit takes +30%', Math.abs(lost(a) - ZAP * 1.3) < 1e-6 && Math.abs(lost(b) - ZAP * 0.85) < 1e-6);
}
{
  const count = (sc) => {
    const { g, p } = sc ? volt('Superconductor') : volt();
    const zs = [];
    for (let i = 0; i < 5; i++) zs.push(dummy(g, p.x + 2 + i * 1.5, p.z), dummy(g, p.x + 2 + i * 1.5, p.z + 2));
    zap(g, p);
    return zs.filter((z) => lost(z) > 0).length;
  };
  const gap = (sc) => {
    const { g, p } = sc ? volt('Superconductor') : volt();
    dummy(g, p.x + 2, p.z);
    const b = dummy(g, p.x + 9, p.z);
    zap(g, p);
    return lost(b) > 0;
  };
  const [n7, nAll, g8, g6] = [count(false), count(true), gap(false), gap(true)];
  check('Superconductor: no chain limit, but each jump reaches only 6m', n7 === 7 && nAll === 10 && g8 && !g6, `${n7} -> ${nAll}; 7m jump ${g8} -> ${g6}`);
}
{
  const { g, p } = volt('Capacitor');
  const a = dummy(g, p.x + 3, p.z);
  p.charges = p.maxCharges;
  zap(g, p, a.x, a.z);
  const full = lost(a), stun = a.stun;
  a.stun = 0;
  zap(g, p, a.x, a.z);
  check('Capacitor: with all charges full, +35% damage and +0.5s stun', Math.abs(full - ZAP * 1.35) < 1e-6 && Math.abs(stun + DT - 1.8) < 1e-9 && Math.abs(lost(a) - full - ZAP) < 1e-6 && Math.abs(a.stun + DT - 1.3) < 1e-9, `${full.toFixed(0)}, ${stun}s`);
}
{
  const { g, p } = volt('Conductor');
  const a = dummy(g, p.x + 3, p.z), b = dummy(g, p.x + 3, p.z + 2);
  zap(g, p, a.x, a.z);
  const loaded = p.chargedShots, quiet = lost(a) + lost(b);
  const gun = p.weapons[0];
  gun.mag = 10;
  p.fireCd = 0;
  tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { ax: a.x, az: a.z, fire: true }) : idle(q)) });
  check('Conductor: a charge loads 6 shots; a hit arcs on for 40% of your lightning, half the stun', loaded === 6 && quiet === 0 && p.chargedShots === 5 && lost(a) > 0 && Math.abs(lost(b) - ZAP * 0.4) < 1e-6 && Math.abs(b.stun + DT - 0.65) < 1e-9, `arc ${lost(b).toFixed(0)}, stun ${b.stun}`);
}
{
  const { g, p } = volt('Skybolt');
  const near = dummy(g, p.x + 3, p.z), far = dummy(g, p.x + 8, p.z + 1);
  zap(g, p, far.x + 1, far.z);
  check('Skybolt: strikes the zombie nearest your crosshair first', Math.abs(lost(far) - ZAP) < 1e-6 && Math.abs(lost(near) - ZAP * 0.85) < 1e-6);
}
{
  const { g, p } = volt('Ion Trail');
  const a = dummy(g, p.x + 3, p.z);
  zap(g, p, a.x, a.z);
  step(g, 1.5);
  const after = a.slowMul;
  step(g, 2);
  check('Ion Trail: stunned zombies stay 20% slower for 2s after', after === 0.8 && (a.slowMul ?? 1) === 1, `${after} then ${a.slowMul}`);
}
{
  const { g, p, ally } = volt('Ionize');
  const a = dummy(g, p.x + 3, p.z);
  zap(g, p, a.x, a.z);
  let h = a.hp;
  g.damageZombie(a, 100, ally.id, 'ability');
  const stunned = h - a.hp;
  step(g, 1.5);
  h = a.hp;
  g.damageZombie(a, 100, ally.id, 'ability');
  check('Ionize: stunned zombies take +25% damage from everyone', Math.abs(stunned - 125) < 1e-6 && Math.abs(h - a.hp - 100) < 1e-6, `${stunned}`);
}
{
  const { g, p } = volt('Tempest');
  const a = dummy(g, p.x + 3, p.z), b = dummy(g, p.x + 5, p.z + 1);
  zap(g, p, a.x, a.z);
  const k = 0.85;
  check('Tempest: 3 charges, and arcs can hit a zombie twice', p.maxCharges === 3 && Math.abs(lost(a) - ZAP * (1 + k * k)) < 1e-6 && Math.abs(lost(b) - ZAP * (k + k ** 3)) < 1e-6, `${lost(a).toFixed(0)} ${lost(b).toFixed(0)}`);
}

// ---------------------------------------------------------------- Ordnance border
{
  const { g, p } = volt('Aftershock');
  const a = dummy(g, p.x + 3, p.z);
  zap(g, p, a.x, a.z);
  step(g, 1.1);
  const r = gameAs('rook', 'brick');
  give(r, r.players[0], 'Aftershock');
  tick(r, { ticks: 1, input: (q) => (q === r.players[0] ? idle(q, { acts: { ability: true } }) : idle(q)) });
  const shells = r.strikes.length, shell = r.strikes[0];
  step(r, 1.9);
  const after = r.strikes.filter((s) => s.after);
  const pulses = after.length === 6 && after.every((s) => Math.abs(s.dmg - shell.dmg * 0.3) < 1e-9 && Math.abs(s.r - shell.r * 0.7) < 1e-9);
  check('Aftershock: 1s on, a pulse for 30%: where the lightning first hit, or each Strike shell', Math.abs(lost(a) - ZAP * 1.3) < 1e-6 && shells === 6 && pulses, `${lost(a).toFixed(0)}, ${after.length} pulses`);
}
{
  const { g, p } = volt('Concussive');
  const a = dummy(g, p.x + 3, p.z);
  g.explode(a.x, a.z, 2, 10, { pid: p.id });
  const h = volt();
  const b = dummy(h.g, h.p.x + 3, h.p.z);
  h.g.explode(b.x, b.z, 2, 10, { pid: h.p.id });
  check('Concussive: your explosions stun for 0.4s', a.stun === 0.4 && !b.stun);
}
{
  const { g, p } = volt('Cluster Grenades');
  g.projs.push({ id: g.nextId++, kind: 'frag', owner: 'p', pid: p.id, x: p.x + 4, y: 0.15, z: p.z, vx: 0, vy: 0, vz: 0, g: 0, dmg: 100, splash: 4, life: 0.001, fuse: true, r: 0.2 });
  step(g);
  const bombs = g.strikes.filter((s) => s.pid === p.id);
  const ok = bombs.length === 3 && bombs.every((s) => s.dmg === 30 && s.r === 2 && Math.abs(Math.hypot(s.x - p.x - 4, s.z - p.z) - 2) < 1e-6);
  step(g, 0.5);
  check('Cluster Grenades: 3 bomblets 2m out, each 30% of the grenade within 2m, 0.4s on', ok && !g.strikes.length, `${bombs.length} bomblets`);
}

// ---------------------------------------------------------------- Rook: helpers
// a Rook game (player 1 the given skill, parked off); east of the Rook is clear
function rook(nodes = [], ally = 'brick') {
  const g = gameAs('rook', ally);
  const p = g.players[0];
  give(g, p, ...nodes);
  return { g, p, ally: g.players[1] };
}
const SHELL = 240 * WAVE; // one shell at round 5
// one tick of calling a strike aimed at (x,z); returns the shells it queued and the tick's events
function strike(g, p, x = p.x + 5, z = p.z) {
  p.charges = Math.max(p.charges, 1);
  const n0 = g.strikes.length;
  const ev = tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { ax: x, az: z, acts: { ability: true } }) : idle(q)) });
  return { shells: g.strikes.slice(n0), ev };
}
// one of p's shells landing at (x,z) on the next tick (blast radius r)
function shell(g, p, x, z, r = 3.3) {
  g.strikes.push({ t: 0, x, z, r, dmg: SHELL, pid: p.id, ab: true });
  step(g);
}
const landed = (g, shells) => () => !shells.some((s) => g.strikes.includes(s));

// ---------------------------------------------------------------- Rook: signatures
{
  const { g, p } = rook(['Napalm']);
  const { shells } = strike(g, p);
  step(g, 2.4);
  const zones = g.hazards.filter((h) => h.kind === 'napalm');
  check('Napalm: 8 shells, each leaving 2m burning ground for 4s at 15% damage a second', shells.length === 8 && zones.length === 8 && zones.every((h) => h.r === 2 && Math.abs(h.dps - SHELL * 0.15) < 1e-9), `${shells.length} shells, ${zones.length} zones`);
}
{
  const { g, p } = rook(['Precision Strike']);
  const tx = p.x + 6, tz = p.z + 1;
  const full = p.charges === 3 && p.maxCharges === 3;
  const { shells } = strike(g, p, tx, tz);
  const s = shells[0];
  check('Precision Strike: 3 charges, each one shell on the target 0.3s after the call, 3× damage', full && shells.length === 1 && Math.hypot(s.x - tx, s.z - tz) < 1e-9 && Math.abs(s.dmg - SHELL * 3) < 1e-9 && Math.abs(s.r - 3.3) < 1e-9 && s.t <= 0.3 + 1e-9 && s.t > 0.3 - 2 * DT, `${shells.length} shell, ${s.dmg}, r ${s.r}, lands in ${s.t.toFixed(2)}s, ${p.maxCharges} charges`);
  check('...with a 9s recharge per charge', g.abilityStats(p).cooldown === 9 && p.charges === 2, `${g.abilityStats(p).cooldown}s, ${p.charges} left`);
}
{
  // taken for real (allocate), a big node's new charge slots arrive full, as a minor's do
  const { g, p } = rook();
  const id = BY_NAME.get('Precision Strike');
  p.web.add(WEB.ADJ.get(id).find((n) => WEB.NODES.get(n).kind !== 'S'));
  g.recomputeWeb(p);
  p.charges = 1;
  p.webPts = 1;
  const took = g.allocate(p, id);
  check('a big node\'s new charges arrive full when you take it', took && p.maxCharges === 3 && p.charges === 3, `took ${took}, ${p.charges}/${p.maxCharges}`);
}
{
  // two quick Precision shots on one spot: the second gets Fire Mission's bonus
  const { g, p } = rook(['Precision Strike', 'Fire Mission']);
  const zb = dummy(g, p.x + 6, p.z);
  strike(g, p, zb.x, zb.z);
  step(g, 0.5);
  const first = zb.maxHp - zb.hp;
  strike(g, p, zb.x, zb.z);
  step(g, 0.5);
  const second = zb.maxHp - zb.hp - first;
  check('Precision Strike + Fire Mission: a quick second shot on the same spot gets +15%', Math.abs(second / first - 1.15) < 0.01, `${first.toFixed(0)} then ${second.toFixed(0)}`);
}
{
  const { g, p } = rook(['Creeping Barrage']);
  const { shells } = strike(g, p, p.x + 8, p.z);
  const xs = shells.map((s) => s.x - p.x), ts = shells.map((s) => s.t);
  const line = shells.every((s) => Math.abs(s.z - p.z) < 1e-9) && Math.abs(xs[0] - 2) < 1e-6 && Math.abs(xs[5] - 8) < 1e-6 && xs.every((x, i) => !i || x > xs[i - 1]);
  check('Creeping Barrage: shells walk from 2m ahead to the target over 3s', line && Math.abs(ts[5] - ts[0] - 3) < 1e-9, `${xs.map((x) => x.toFixed(1))} over ${(ts[5] - ts[0]).toFixed(2)}s`);
}

// ---------------------------------------------------------------- Rook: left lane
{
  const { g, p } = rook(['Shell Shock']);
  const a = dummy(g, p.x + 4, p.z);
  shell(g, p, a.x, a.z);
  check('Shell Shock: zombies that survive a shell are slowed 40% for 3s', a.slowMul === 0.6 && a.slows.shellShock.t <= 3, `${a.slowMul}`);
}
{
  const { g, p } = rook(['Concussion']);
  const a = dummy(g, p.x + 4, p.z);
  shell(g, p, a.x, a.z);
  check('Concussion: shells stun for 0.6s', a.stun > 0.6 - DT - 1e-9 && a.stun <= 0.6, `${a.stun}`);
}
{
  const { g, p } = rook(['Fire Mission']);
  const a = dummy(g, p.x + 3, p.z), b = dummy(g, p.x + 5.5, p.z), c = dummy(g, p.x + 8.6, p.z);
  shell(g, p, a.x, a.z, 0.5);
  shell(g, p, b.x, b.z, 0.5);
  step(g, 2.1);
  shell(g, p, c.x, c.z, 0.5);
  check('Fire Mission: +15% for a shell within 3m of one that landed in the last 2s', Math.abs(lost(a) - SHELL) < 1e-6 && Math.abs(lost(b) - SHELL * 1.15) < 1e-6 && Math.abs(lost(c) - SHELL) < 1e-6, `${lost(a).toFixed(0)} ${lost(b).toFixed(0)} ${lost(c).toFixed(0)}`);
}
{
  const { g, p } = rook(['Bunker Buster']);
  // the juggernaut is the miniboss
  const ar = dummy(g, p.x + 3, p.z, 'armored'), mini = dummy(g, p.x + 6, p.z, 'juggernaut'), w = dummy(g, p.x + 3, p.z + 2.5);
  shell(g, p, ar.x, ar.z, 0.5);
  shell(g, p, mini.x, mini.z, 0.5);
  shell(g, p, w.x, w.z, 0.5);
  check('Bunker Buster: double damage to armored zombies and minibosses', Math.abs(lost(ar) - SHELL * 2) < 1e-6 && Math.abs(lost(mini) - SHELL * 2) < 1e-6 && Math.abs(lost(w) - SHELL) < 1e-6, `${lost(ar).toFixed(0)} ${lost(mini).toFixed(0)} ${lost(w).toFixed(0)}`);
}
{
  const { g, p } = rook(['Incendiary']);
  const zone = { id: g.nextId++, kind: 'heal', x: p.x + 4, z: p.z, r: 2, t: 6, heal: 0, pid: p.id };
  g.addZone(zone);
  const a = dummy(g, p.x + 4.5, p.z), out = dummy(g, p.x + 8, p.z);
  shell(g, p, zone.x, zone.z, 0.3);
  step(g);
  check('Incendiary: a shell in a Zone sets it ablaze, burning zombies inside for 20 a second', zone.ablaze && a.burn > 0 && Math.abs(a.burnDps - 20 * WAVE) < 1e-9 && !(out.burn > 0), `${a.burnDps}`);
}
{
  const { g, p } = rook(['Shell Fragments']);
  const near = dummy(g, p.x + 6, p.z), far = dummy(g, p.x + 8.5, p.z);
  shell(g, p, p.x + 2, p.z, 0.5);
  check('Shell Fragments: shrapnel hits zombies up to 5m away for 20', Math.abs(lost(near) - 20 * WAVE) < 1e-6 && lost(far) === 0, `${lost(near).toFixed(1)} / ${lost(far)}`);
}
{
  const { g, p } = rook(['Gunship']);
  const a = dummy(g, p.x + 6, p.z);
  strike(g, p, p.x - 10, p.z);
  const on = p.gunshipT > 7.9;
  step(g, 9);
  const shots = lost(a) / (25 * WAVE);
  check('Gunship: 8s of a shot every 0.3s at the nearest zombie within 12m, for 25', on && Math.abs(shots - Math.round(shots)) < 1e-6 && shots >= 26 && shots <= 28 && !(p.gunshipT > 0), `${shots.toFixed(2)} shots`);
}

// ---------------------------------------------------------------- Rook: right lane
{
  const { g, p } = rook(['Suppressive Fire']);
  const fire = (on) => (q) => (q === p ? idle(q, { fire: on }) : idle(q));
  tick(g, { seconds: 1.5, input: fire(true), ammo: true });
  const early = p.aura.fireRate;
  tick(g, { seconds: 0.6, input: fire(true), ammo: true });
  const held = p.aura.fireRate;
  tick(g, { ticks: 2, input: fire(false) });
  check('Suppressive Fire: holding the trigger 2s gives +20% fire rate until you let go', early === 0 && held === 0.2 && p.aura.fireRate === 0, `${early} ${held} ${p.aura.fireRate}`);
}
{
  const { g, p } = rook(['Resupply Run']);
  p.grenades = 0;
  strike(g, p, p.x - 10, p.z);
  const one = p.grenades;
  p.grenades = g.maxGrenades(p);
  strike(g, p, p.x - 10, p.z);
  check('Resupply Run: each Airstrike gives a grenade, up to your max', one === 1 && p.grenades === g.maxGrenades(p));
}
{
  const { g, p } = rook(['Steady Aim']);
  const a = dummy(g, p.x + 4, p.z);
  const crits = (moving) => {
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      p.moving = moving;
      const h = a.hp;
      g.damageZombie(a, 10, p.id, 'bullet');
      if (h - a.hp > 15) n++;
    }
    return n;
  };
  const still = crits(false), moving = crits(true);
  check('Steady Aim: +10% crit chance while standing still', still > 150 && still < 250 && moving === 0, `${still} / ${moving} of 2000`);
}
{
  const { g, p } = rook(['Trigger Discipline']);
  const a = dummy(g, p.x + 4, p.z);
  const w = p.weapons[0];
  const reload = () => {
    w.mag = 0;
    w.reserve = 100;
    p.reloadT = 0;
    g.startReload(p);
    return p.reloadMax;
  };
  a.hp = 1;
  g.damageZombie(a, 10, p.id, 'bullet');
  const fresh = reload();
  step(g, 3.1);
  const later = reload();
  check('Trigger Discipline: reloads within 3s of a kill are 15% faster', a.dead && Math.abs(later / fresh - 1.15) < 1e-9, `${fresh.toFixed(3)} vs ${later.toFixed(3)}`);
}
{
  const { g, p } = rook(['Tracer Rounds']);
  const a = dummy(g, p.x + 6, p.z), b = dummy(g, p.x + 7, p.z + 2);
  g.damageZombie(a, 1, p.id, 'bullet');
  const { shells } = strike(g, p, p.x + 5, p.z);
  const follow = shells.filter((s) => s.follow);
  a.x += 1.5;
  const sh = follow[0];
  tick(g, { seconds: 2, until: landed(g, shells) });
  check('Tracer Rounds: your next Airstrike sends a shell after each marked zombie near the target', follow.length === 1 && sh.follow === a && !a.traced[p.id] && sh.x === a.x && sh.z === a.z, `${follow.length} followed`);
}
{
  const { g, p, ally } = rook(['Coordinated Fire'], 'sparks');
  ally.x = p.x + 1;
  ally.z = p.z + 2;
  const t = cast(g, ally, 0);
  const zb = dummy(g, t.x + 3, t.z);
  strike(g, p, t.x + 30, t.z);
  const far = !(t.hasteUntil > g.time);
  strike(g, p, t.x, t.z);
  t.cd = 0;
  step(g);
  check('Coordinated Fire: turrets inside your strike area fire 50% faster for 5s', far && t.hasteUntil > g.time && Math.abs(t.cd - 1 / (3.2 * 1.5)) < 1e-9, `cd ${t.cd.toFixed(4)}`);
}
{
  const { g, p } = rook(['Headhunter']);
  const a = dummy(g, p.x + 4, p.z);
  p.mods.crit = 1;
  p.charges = 0;
  p.abilityCd = 20;
  g.damageZombie(a, 10, p.id, 'bullet');
  check('Headhunter: a critical hit takes 0.2s off the Airstrike recharge', Math.abs(p.abilityCd - 19.8) < 1e-9, `${p.abilityCd}`);
}
{
  const { g, p } = rook(['Marksman']);
  const a = dummy(g, p.x + 4, p.z);
  p.mods.crit = 1;
  g.damageZombie(a, 10, p.id, 'bullet');
  check('Marksman: critical hits deal 3× and slow zombies 30% for 2s', Math.abs(lost(a) - 30) < 1e-9 && a.slowMul === 0.7 && a.slows.marksman.t === 2, `${lost(a)}`);
}

// ---------------------------------------------------------------- Rook: centre
{
  const { g, p } = rook(['Veteran']);
  p.charges = 0;
  p.abilityCd = 20;
  const a = dummy(g, p.x + 4, p.z), b = dummy(g, p.x + 4, p.z + 2);
  a.hp = b.hp = 1;
  g.damageZombie(a, 10, p.id, 'bullet');
  const gun = p.abilityCd;
  g.damageZombie(b, 10, p.id, 'explosive');
  check('Veteran: weapon kills take 0.4s off the Airstrike recharge', Math.abs(gun - 19.6) < 1e-9 && p.abilityCd === gun, `${gun} then ${p.abilityCd}`);
}
{
  const { g, p } = rook(['Danger Close']);
  const a = dummy(g, p.x + 2, p.z);
  const { shells } = strike(g, p, p.x - 10, p.z);
  const ring = shells.every((s) => Math.abs(Math.hypot(s.x - p.x, s.z - p.z) - 3.5) < 1e-9 && s.t <= 0.15);
  tick(g, { seconds: 0.5 });
  check('Danger Close: a ring of shells 3.5m around you at once, throwing zombies 3m away', shells.length === 6 && ring && Math.abs(a.x - p.x - 5) < 0.05 && lost(a) > 0, `thrown to ${(a.x - p.x).toFixed(2)}m`);
}
{
  // a shell that would land 2.5m from a zombie steers onto it; one with none within 3m stays put
  const { g, p } = rook(['Forward Observer']);
  const zb = dummy(g, p.x + 8, p.z + 2.5);
  g.strikes.push({ t: 0, x: p.x + 8, z: p.z, r: 1, dmg: SHELL, pid: p.id, ab: true, spot: 3 });
  const far = { t: 0, x: p.x + 8, z: p.z - 8, r: 1, dmg: SHELL, pid: p.id, ab: true, spot: 3 };
  g.strikes.push(far);
  step(g);
  // and the strike itself marks its shells, landing as soon as a normal barrage's
  const { shells } = strike(g, p, p.x + 6, p.z);
  const first = Math.min(...shells.map((s) => s.t));
  check('Forward Observer: shells steer onto the nearest zombie within 3m, with no delay', lost(zb) === SHELL && Math.abs(far.z - (p.z - 8)) < 1e-9 && shells.every((s) => s.spot === 3) && first <= 1 + 1e-9, `hit ${lost(zb).toFixed(0)}, first shell in ${first.toFixed(2)}s`);
}
{
  const { g, p } = rook(['Danger Pay']);
  strike(g, p, p.x - 10, p.z);
  step(g);
  const on = p.aura.weaponDmg;
  step(g, 5);
  check('Danger Pay: +10% weapon damage for 5s after calling a strike', on === 0.1 && p.aura.weaponDmg === 0, `${on}`);
}
{
  const { g, p, ally } = rook(['Covering Fire']);
  ally.x = p.x + 5;
  ally.z = p.z + 2;
  const { shells } = strike(g, p, p.x - 10, p.z);
  step(g);
  const during = [p.aura.weaponDmg, ally.aura.weaponDmg];
  tick(g, { seconds: 3, until: landed(g, shells) });
  step(g, 0.1);
  check('Covering Fire: you and allies within 10m get +20% weapon damage until the shells land', during[0] === 0.2 && during[1] === 0.2 && ally.aura.weaponDmg === 0, `${during} then ${ally.aura.weaponDmg}`);
}
{
  const { p } = rook(['Air Superiority']);
  check('Air Superiority: Airstrike gets a second charge', p.maxCharges === 2);
}

// ---------------------------------------------------------------- Munitions border
{
  const { g, p } = rook(['Hot Brass']);
  const w = p.weapons[0];
  const reload = (mag) => {
    w.mag = mag;
    w.reserve = 100;
    p.reloadT = 0;
    g.startReload(p);
    tick(g, { seconds: 5, until: () => p.reloadT <= 0 });
    step(g);
    return p.aura.fireRate;
  };
  const part = reload(2);
  const empty = reload(0);
  step(g, 4);
  check('Hot Brass: reloading an empty magazine gives +20% fire rate for 4s', part === 0 && empty === 0.2 && p.aura.fireRate === 0, `${part} / ${empty}`);
}
{
  const { g, p } = rook(['Ammo Discipline']);
  const w = p.weapons[0];
  w.mag = 20;
  for (let i = 0; i < 8; i++) g.fireWeapon(p, w);
  check('Ammo Discipline: every fourth shot costs no ammo', w.mag === 14, `${20 - w.mag} used for 8 shots`);
}

// ---------------------------------------------------------------- Mags: helpers
// a Mags game; the others (Brick unless given) are parked off. East of the Mags is clear
function mags(nodes = [], ...others) {
  const g = gameAs('mags', ...(others.length ? others : ['brick']));
  const p = g.players[0];
  give(g, p, ...nodes);
  return { g, p, ally: g.players[1] };
}
// one tick of dropping supplies aimed at (x,z); returns what landed (bags, crates)
function drop(g, p, x = p.x + 5, z = p.z) {
  p.charges = Math.max(p.charges, 1);
  const id = g.nextId;
  tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { ax: x, az: z, acts: { ability: true } }) : idle(q)) });
  return g.pickups.filter((k) => k.id >= id);
}
// stand q on pickup k for a tick
function grab(g, q, k) {
  q.x = k.x;
  q.z = k.z;
  step(g);
}
const dry = (q) => q.weapons.forEach((w) => w && ((w.reserve = 0), (w.mag = 0)));
const fullReserve = (g, q) => q.weapons.every((w) => !w || w.reserve === g.wstat(q, w).reserve);

// ---------------------------------------------------------------- Mags: signatures
{
  const { g, p, ally } = mags(['Mag Refill']);
  const [k] = drop(g, p);
  dry(ally);
  grab(g, ally, k);
  const w = ally.weapons[0];
  check('Mag Refill: bags also refill magazines', w.mag === g.wstat(ally, w).mag && fullReserve(g, ally), `${w.mag}`);
}
{
  const { g, p, ally } = mags(['Special Rounds']);
  const [k] = drop(g, p);
  grab(g, ally, k);
  const zb = dummy(g, ally.x + 3, ally.z);
  g.damageZombie(zb, 10, ally.id, 'bullet');
  check('Special Rounds: a bag gives 12s of rounds that burn zombies 12 a second for 3s', !g.pickups.includes(k) && Math.abs(ally.buffs.special - g.time - 12) < 0.05 && zb.burn === 3 && Math.abs(zb.burnDps - 12 * WAVE) < 1e-9, `${zb.burnDps}`);
}
{
  const { g, p, ally } = mags(['Field Rations']);
  const [k] = drop(g, p);
  ally.hp = 50;
  ally.lastHurt = g.time; // no natural regen during the check
  grab(g, ally, k);
  check('Field Rations: bags also heal 35 HP and give a 25 shield', ally.hp === 85 && ally.shield === 25, `${ally.hp} HP, ${ally.shield} shield`);
}

// ---------------------------------------------------------------- Mags: left lane
{
  const { g, p } = mags(['Grenade Crate']);
  const bags = drop(g, p);
  check('Grenade Crate: bags hold one more grenade', bags.length === 3 && bags.every((k) => k.grenades === 2));
}
{
  const { g, p } = mags(['Stockpile']);
  const bags = drop(g, p);
  const before = p.abilityCd, cd = g.abilityStats(p).cooldown;
  bags.forEach((k) => (k.t = 0.001));
  step(g);
  check('Stockpile: unclaimed bags give back 40% of the recharge between them', Math.abs(before - DT - p.abilityCd - cd * 0.4) < 1e-6, `${(before - p.abilityCd).toFixed(2)}s back`);
}
{
  const { g, p } = mags(['Spare Pins']);
  const thrown = () => {
    p.grenades = 2;
    g.throwGrenade(p);
    return g.projs[g.projs.length - 1].dmg;
  };
  drop(g, p);
  const soon = thrown();
  step(g, 5.1);
  const late = thrown();
  check('Spare Pins: grenades within 5s of a drop deal +25%', Math.abs(soon / late - 1.25) < 1e-9, `${soon} / ${late}`);
}
{
  const { g, p } = mags(['Cook Off']);
  const [k] = drop(g, p);
  const zb = dummy(g, k.x, k.z);
  k.t = 0.001;
  step(g);
  check('Cook Off: bags that expire unopened explode for 150', Math.abs(lost(zb) - 150 * WAVE) < 1e-6, `${lost(zb).toFixed(0)}`);
}
{
  const { g, p, ally } = mags(['Feed the Guns'], 'sparks');
  ally.x = p.x + 1;
  ally.z = p.z + 2;
  const t = cast(g, ally, 0);
  const w = { id: g.nextId++, kind: 'wall', owner: ally.id, cells: [[Math.floor(p.x) - 2, Math.floor(p.z) + 1]], x: p.x - 2, z: p.z + 1, hp: 100, maxHp: 400, spikes: 0, life: Infinity, born: 0, lastHit: 0, gate: -1 };
  g.addStruct(w);
  const life = t.life;
  drop(g, p);
  check('Feed the Guns: a drop gives turrets within 5m +10s and walls 100 HP', Math.abs(t.life - (life - DT + 10)) < 1e-6 && w.hp === 200, `${(t.life - life).toFixed(2)}s, wall ${w.hp}`);
}
{
  const { g, p, ally } = mags(['Armory']);
  const crates = [1, 2, 3].map(() => drop(g, p).filter((k) => k.kind === 'crate').length);
  const crate = g.pickups.find((k) => k.kind === 'crate');
  const own = ally.weapons[ally.cur];
  grab(g, ally, crate);
  const lent = ally.weapons[ally.cur].id;
  step(g, 20.1);
  check('Armory: every third drop has a crate that lends a launcher for 20s', crates.join() === '0,0,1' && lent === 'gl' && ally.weapons[ally.cur] === own, `${crates}, ${lent}`);
}

// ---------------------------------------------------------------- Mags: right lane
{
  const { g, p, ally } = mags(['Fair Share']);
  const [k] = drop(g, p);
  ally.x = p.x - 3;
  ally.z = p.z;
  dry(ally);
  dry(p);
  grab(g, p, k);
  const w = ally.weapons[0], max = g.wstat(ally, w).reserve;
  check('Fair Share: allies within 8m get half the ammo you pick up', fullReserve(g, p) && w.reserve === Math.ceil(max * 0.5), `${w.reserve} of ${max}`);
}
{
  const { g, p } = mags(['Bait Bag']);
  const [k] = drop(g, p);
  p.x -= 10;
  // open ground (k.x + 5 overlaps a wall cell on this map)
  const zb = g.spawnZombie('walker', k.x + 3, k.z + 1.5, false);
  zb.state = 'move';
  zb.hp = zb.maxHp = 1e6;
  tick(g, { seconds: 4 });
  const near = Math.hypot(zb.x - k.x, zb.z - k.z);
  const h = zb.hp;
  g.damageZombie(zb, 100, p.id, 'ability');
  check('Bait Bag: bags pull zombies in, and zombies near them take +20%', near < 1.5 && Math.abs(h - zb.hp - 120) < 1e-6, `${near.toFixed(2)}m from the bag, ${(h - zb.hp).toFixed(0)}`);
}
{
  const { g, p, ally } = mags(['Rationing']);
  const [k] = drop(g, p);
  ally.hp = 50;
  ally.lastHurt = g.time; // no natural regen during the check
  grab(g, ally, k);
  check('Rationing: allies who grab your bag heal 10 HP', ally.hp === 60 && !g.pickups.includes(k), `${ally.hp}`);
}
{
  const { g, p } = mags(['Runner']);
  drop(g, p);
  step(g);
  const fast = p.spdBuff;
  step(g, 4);
  check('Runner: +10% move speed for 4s after a drop', fast === 0.1 && p.spdBuff === 0, `${fast}`);
}
{
  const { g, p, ally } = mags(['Dead Drop']);
  const [k] = drop(g, p);
  g.hurtPlayer(ally, 1e4);
  const down = ally.state;
  grab(g, ally, k);
  check('Dead Drop: a downed ally on your bag gets back up with 30 HP', down === 'down' && ally.state === 'alive' && ally.hp === 30, `${down} -> ${ally.state}, ${ally.hp}`);
}
{
  const { g, p, ally } = mags(['Strike Package'], 'sparks');
  const [k] = drop(g, p);
  ally.charges = 0;
  ally.abilityCd = 20;
  grab(g, ally, k);
  check('Strike Package: grabbing your bag takes 4s off the ability recharge', Math.abs(ally.abilityCd - (20 - DT - 4)) < 1e-6, `${ally.abilityCd.toFixed(2)}`);
}
{
  const { g, p } = mags(['Thrifty']);
  const [k] = drop(g, p);
  const before = p.abilityCd, cd = g.abilityStats(p).cooldown;
  grab(g, p, k);
  check('Thrifty: grabbing your own bag gives back 10% of the recharge', Math.abs(before - DT - p.abilityCd - cd * 0.1) < 1e-6, `${(before - p.abilityCd).toFixed(2)}s`);
}
{
  const { g, p, ally } = mags(['Supply Chain']);
  ally.weapons.forEach((w) => w && (w.reserve = g.wstat(ally, w).reserve)); // full, so the bag stays put
  ally.grenades = g.maxGrenades(ally);
  const bags = drop(g, p);
  check('Supply Chain: every drop also puts a bag at each ally\'s feet', bags.length === 4 && bags.some((k) => Math.hypot(k.x - ally.x, k.z - ally.z) < 1e-9));
}

// ---------------------------------------------------------------- Mags: centre
{
  const { g, p, ally } = mags(["Quartermaster's Cut"]);
  const [k] = drop(g, p);
  dry(ally);
  const pts = p.points;
  grab(g, ally, k);
  step(g);
  check('Quartermaster\'s Cut: an ally grabbing your bag earns you 50 and gives them +10% damage for 10s', p.points - pts === 50 && ally.aura.weaponDmg === 0.1, `+${p.points - pts}, ${ally.aura.weaponDmg}`);
}
{
  const { g, p } = mags(['Air Drop']);
  const near = drop(g, p, p.x + 20, p.z);
  const far = drop(g, p, p.x + 50, p.z);
  const cen = (ks) => ks.reduce((a, k) => a + k.x - p.x, 0) / ks.length;
  check('Air Drop: bags land around your crosshair, up to 30m away', near.length === 3 && Math.abs(cen(near) - 20) < 2 && Math.abs(cen(far) - 30) < 2, `${cen(near).toFixed(1)}m / ${cen(far).toFixed(1)}m`);
}
{
  const { g, p, ally } = mags(['Pack Mule']);
  ally.x = p.x + 4;
  ally.z = p.z;
  dry(ally);
  const bags = drop(g, p);
  const full = fullReserve(g, ally);
  dry(ally);
  step(g, 1);
  const w = ally.weapons[0], max = g.wstat(ally, w).reserve;
  check('Pack Mule: no bags; Ability restocks everyone within 8m, and 3% reserve a second within 5m', bags.length === 0 && full && Math.abs(w.reserve - max * 0.03) <= 1, `${w.reserve} of ${max} in 1s`);
}
{
  const { g, p, ally } = mags(['Cheer']);
  ally.x = p.x + 4;
  step(g);
  check('Cheer: allies within 6m of you reload 5% faster', ally.aura.reload === 0.05 && p.aura.reload === 0);
}
{
  const { g, p, ally } = mags(['Morale']);
  ally.x = p.x + 4;
  step(g);
  check('Morale: allies within 6m get +10% reload speed and fire rate', ally.aura.reload === 0.1 && ally.aura.fireRate === 0.1 && p.aura.fireRate === 0);
}
{
  const { g, p, ally } = mags(['Bulk Order']);
  const [k] = drop(g, p);
  dry(ally);
  dry(p);
  grab(g, ally, k);
  const stays = g.pickups.includes(k);
  grab(g, ally, k);
  const once = fullReserve(g, ally);
  grab(g, p, k);
  check('Bulk Order: every player can grab each bag once', stays && once && fullReserve(g, p) && !g.pickups.includes(k));
}

// ---------------------------------------------------------------- Logistics border
{
  const { g, p, ally } = mags(['Care Package']);
  const [k] = drop(g, p);
  ally.hp = 50;
  ally.lastHurt = g.time; // no natural regen during the check
  grab(g, ally, k);
  const bagHeal = ally.hp;
  const zone = { id: g.nextId++, kind: 'heal', x: ally.x + 1, z: ally.z, r: 2, t: 6, heal: 0, pid: p.id };
  g.addZone(zone);
  step(g, 1);
  check('Care Package: your bags and Zones also give 15% ammo and 15 HP (a Zone once each)', bagHeal === 65 && ally.hp === 80, `${bagHeal}, then ${ally.hp}`);
}
{
  const { g, p, ally } = mags(['Field Kit']);
  g.hurtPlayer(ally, 1e4);
  g.revivePlayer(ally, p);
  check('Field Kit: reviving an ally gives you both a 25 shield', ally.shield === 25 && p.shield === 25);
}
{
  const { g, p, ally } = mags(['Field Dressing']);
  ally.x = p.x + 5;
  ally.hp = 50;
  ally.lastHurt = g.time; // no natural regen during the check
  drop(g, p, p.x - 5, p.z);
  check('Field Dressing: using your ability heals allies within 10m 10% of their health', ally.hp === 50 + ally.maxHp * 0.1, `${ally.hp}`);
}

// ---------------------------------------------------------------- Doc: helpers
// a Doc game; the others (Brick unless given) are parked 12m west. Around the Doc is clear ground
function doc(nodes = [], ...others) {
  const g = gameAs('doc', ...(others.length ? others : ['brick']));
  const p = g.players[0];
  give(g, p, ...nodes);
  return { g, p, ally: g.players[1] };
}
// one tick of casting aimed at (x,z); returns the field it left
function field(g, p, x = p.x + 5, z = p.z) {
  p.charges = Math.max(p.charges, 1);
  const id = g.nextId;
  tick(g, { ticks: 1, input: (q) => (q === p ? idle(q, { ax: x, az: z, acts: { ability: true } }) : idle(q)) });
  return g.hazards.find((h) => h.kind === 'heal' && h.id >= id);
}
// set q's health with natural regeneration held off
const hurtTo = (g, q, hp) => {
  q.hp = hp;
  q.lastHurt = g.time;
};
const close = (a, b, eps = 0.3) => Math.abs(a - b) <= eps;
// hold E for s seconds as player p
const holdE = (g, p, s) => tick(g, { seconds: s, input: (q) => (q === p ? idle(q, { use: true }) : idle(q)) });

// ---------------------------------------------------------------- Doc: signatures
{
  const { g, p, ally } = doc(['Sanctuary']);
  ally.x = p.x + 2;
  ally.z = p.z;
  hurtTo(g, ally, 20);
  field(g, p);
  check('Sanctuary: the cast heals 85 and makes everyone in range invulnerable for 1.5s', close(ally.hp, 105) && close(ally.invuln, 1.5, 0.05), `${ally.hp.toFixed(1)} HP, ${ally.invuln.toFixed(2)}s`);
}
{
  const { g, p, ally } = doc(['Overflow']);
  ally.x = p.x + 2;
  ally.z = p.z;
  hurtTo(g, ally, ally.maxHp - 40);
  field(g, p);
  const spill = ally.shield;
  field(g, p);
  check('Overflow: healing beyond full becomes a shield, up to 50', close(spill, 30) && ally.shield === 50, `${spill.toFixed(1)}, then ${ally.shield}`);
}
{
  const { g, p, ally } = doc(['Adrenaline']);
  ally.x = p.x + 2;
  ally.z = p.z;
  field(g, p);
  step(g);
  const on = [ally.spdBuff, ally.aura.fireRate];
  ally.x += 20;
  step(g, 5.1);
  check('Adrenaline: anyone your heals reach gets +20% move speed and fire rate for 5s', on.join() === '0.2,0.2' && ally.spdBuff === 0, `${on}`);
}

// ---------------------------------------------------------------- Doc: left lane
{
  const { g, p, ally } = doc(['Triage']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  hurtTo(g, ally, ally.maxHp * 0.2);
  step(g, 1);
  check('Triage: heals are 50% stronger below 40% health', close(ally.hp - ally.maxHp * 0.2, 15), `+${(ally.hp - ally.maxHp * 0.2).toFixed(1)} in 1s`);
}
{
  const { g, p, ally } = doc(['Leech Field']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  hurtTo(g, ally, 50);
  const zb = dummy(g, h.x - 3, h.z);
  g.killZombie(zb, p, 'bullet');
  check('Leech Field: a zombie dying in your field heals everyone inside 5', ally.hp === 55, `${ally.hp}`);
}
{
  const { g, p, ally } = doc(['Bedside Manner']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  hurtTo(g, ally, ally.maxHp * 0.2);
  hurtTo(g, p, p.maxHp * 0.2);
  step(g);
  check('Bedside Manner: healing an ally below 30% health gives them a 15 shield', ally.shield === 15 && p.shield === 0);
}
{
  const { g, p, ally } = doc(['Stim Pack']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  hurtTo(g, ally, 50);
  ally.burnT = 3;
  ally.burnDps = 30;
  g.hazards.push({ id: g.nextId++, kind: 'acid', x: ally.x, z: ally.z, r: 1.5, t: 5, dps: 40 });
  step(g, 1);
  check('Stim Pack: your field puts out burning and blocks acid and fire pools', ally.burnT === 0 && close(ally.hp, 60), `${ally.hp.toFixed(1)}`);
}
{
  const { g, p } = doc(['Combat Medic']);
  field(g, p);
  const w = { id: g.nextId++, kind: 'wall', owner: -1, cells: [[Math.floor(p.x) - 2, Math.floor(p.z) + 1]], x: p.x - 2, z: p.z + 1, hp: 100, maxHp: 400, spikes: 0, life: Infinity, born: 0, lastHit: 0, gate: -1 };
  g.addStruct(w);
  step(g, 1);
  check('Combat Medic: Deployables in your field are repaired 20 HP/s', close(w.hp, 120), `${w.hp.toFixed(1)}`);
}
{
  const { g, p, ally } = doc(['Quick Fix']);
  field(g, p);
  ally.x = p.x + 1.5;
  ally.z = p.z;
  g.hurtPlayer(ally, 1e4);
  holdE(g, p, 1);
  // Doc's own 2x revive, then 25% faster in the field: 1s of a 4s revive
  check('Quick Fix: reviving someone inside your field is 25% faster', close(ally.revive, 0.625, 0.02), `${ally.revive.toFixed(3)}`);
}
{
  const { g, p } = doc(['Grand Field']);
  const h = field(g, p);
  check('Grand Field: field radius +40% and twice the duration', close(h.r, 7, 1e-9) && close(h.t, 14, 0.05), `${h.r}m, ${h.t.toFixed(2)}s`);
}

// ---------------------------------------------------------------- Doc: right lane
{
  const { g, p } = doc(['Self-Care']);
  field(g, p);
  hurtTo(g, p, 50);
  step(g, 1);
  check('Self-Care: 30% more healing to yourself, plus 2 HP/s in your own field', close(p.hp, 65), `${p.hp.toFixed(1)}`);
}
{
  const { g, p } = doc(['Antiseptic']);
  const h = field(g, p);
  const zb = dummy(g, h.x, h.z + 3);
  step(g, 1);
  check('Antiseptic: field damage doubled, zombies inside slowed 25%', close(lost(zb), 36 * WAVE, 1) && zb.slowMul === 0.75, `${lost(zb).toFixed(1)}, ${zb.slowMul}`);
}
{
  const { g, p } = doc(['Sterile Zone']);
  const h = field(g, p);
  const inside = dummy(g, h.x, h.z + 3), outside = dummy(g, h.x, h.z + 8);
  check('Sterile Zone: zombies inside your field deal 10% less damage', g.zdmg(inside) === inside.damage * 0.9 && g.zdmg(outside) === outside.damage);
}
{
  const { g, p, ally } = doc(['House Call']);
  ally.x = p.x + 6;
  ally.z = p.z;
  g.hurtPlayer(ally, 1e4);
  const t = g.findInteract(p);
  check('House Call: revive downed allies from up to 8m away', !!t && t.text === 'Hold [E] to revive ' + ally.name, t ? t.text : 'nothing');
}
{
  const { g, p, ally } = doc(['Shared Remedy']);
  g.hazards.push({ id: g.nextId++, kind: 'napalm', x: ally.x, z: ally.z, r: 2, t: 5, dps: 0, pid: ally.id });
  hurtTo(g, ally, 50);
  step(g, 1);
  check('Shared Remedy: anyone in another Zone heals at half your field\'s rate', close(ally.hp, 55), `${ally.hp.toFixed(1)}`);
}
{
  const { g, p, ally } = doc(['Lingering Care']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  step(g, 0.5);
  ally.x += 20;
  hurtTo(g, ally, 50);
  step(g, 1);
  const after1 = ally.hp;
  hurtTo(g, ally, after1); // natural regen would start at 3.5s
  step(g, 3);
  check('Lingering Care: 3 HP/s in your field and for 3s after leaving', close(after1, 53) && close(ally.hp - after1, 6), `+${(after1 - 50).toFixed(1)}, then +${(ally.hp - after1).toFixed(1)}`);
}
{
  const { g, p, ally } = doc(['Lifeline']);
  ally.x = p.x + 8;
  ally.z = p.z;
  hurtTo(g, ally, 50);
  step(g, 1);
  const snapLt = g.snapshot().P.find((s) => s.id === p.id).lt;
  check('Lifeline: the most hurt ally within 12m regenerates 4 HP/s and takes 15% less damage', close(ally.hp, 54) && ally.aura.dmgTaken === 0.15 && snapLt === ally.id, `${ally.hp.toFixed(1)}, ${ally.aura.dmgTaken}`);
}

// ---------------------------------------------------------------- Doc: centre
{
  const { g, p, ally } = doc(['Field Surgeon']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  g.hurtPlayer(ally, 1e4);
  step(g, 2.8);
  const still = ally.state;
  step(g, 0.3);
  check('Field Surgeon: downed allies in your field get up on their own after 3s', still === 'down' && ally.state === 'alive');
}
{
  const { g, p } = doc(['Thrown Field']);
  const near = field(g, p, p.x + 10, p.z);
  const far = field(g, p, p.x + 40, p.z);
  check('Thrown Field: the field lands at your crosshair, up to 15m away', close(near.x - p.x, 10, 0.5) && close(far.x - p.x, 15, 0.5), `${(near.x - p.x).toFixed(1)}, ${(far.x - p.x).toFixed(1)}`);
}
{
  const { g, p } = doc(['Field Aura']);
  const h = field(g, p);
  p.x += 3;
  step(g);
  check('Field Aura: the field moves with you', h.x === p.x && h.z === p.z);
}
{
  const { g, p, ally } = doc(['Steady Hands']);
  ally.x = p.x + 1.5;
  ally.z = p.z;
  g.hurtPlayer(ally, 1e4);
  holdE(g, p, 1);
  check('Steady Hands: revives are 15% faster', close(ally.revive, 0.575, 0.02), `${ally.revive.toFixed(3)}`);
}
{
  const { g, p, ally } = doc(['Second Wind']);
  g.hurtPlayer(ally, 1e4);
  g.revivePlayer(ally, p);
  const hp = ally.hp;
  step(g);
  check('Second Wind: allies you revive come back at full health with +30% speed', hp === ally.maxHp && ally.spdBuff === 0.3);
}
{
  const { g, p, ally } = doc(['Miracle']);
  const h = field(g, p);
  ally.x = h.x + 2;
  ally.z = h.z;
  g.hurtPlayer(ally, 1e4);
  const first = ally.state;
  ally.invuln = 0;
  g.hurtPlayer(ally, 1e4);
  check('Miracle: once per objective, an ally going down in your field is revived on the spot', first === 'alive' && ally.state === 'down', `${first}, then ${ally.state}`);
}

// ---------------------------------------------------------------- Engineering border
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Shock Plating');
  const { zb, dmg } = swing(g, cast(g, b), 'brute');
  check('Shock Plating: zombies that hit your Deployables take 15 damage and a 30% slow for 1s', Math.abs(dmg - 15 * WAVE) < 1e-9 && zb.slowMul === 0.7, `${dmg}, slow ${zb.slowMul}`);
}
{
  const g = game();
  const b = g.players[0];
  give(g, b, 'Scrap Recovery');
  const w = cast(g, b);
  b.grenades = 0;
  b.charges = 0;
  b.abilityCd = 10;
  const cd = g.abilityStats(b).cooldown;
  g.damageStruct(w, 1e9);
  check('Scrap Recovery: a broken Deployable gives a grenade and 20% of a charge', b.grenades === 1 && Math.abs(b.abilityCd - (10 - cd * 0.2)) < 1e-9, `${b.grenades} grenades, cd ${b.abilityCd.toFixed(2)}`);
}

// ---------------------------------------------------------------- Fortitude border
{
  const g = game('volt', 'doc');
  const [b, near, far] = g.players;
  give(g, b, 'Hold the Line');
  near.x = b.x + 5;
  near.z = b.z;
  far.x = b.x + 9;
  far.z = b.z;
  step(g);
  check('Hold the Line: you and allies within 6m of you take 8% less damage', taken(g, near) === 92 && taken(g, b) === 92 && taken(g, far) === 100, `${taken(g, near)} ${taken(g, b)} ${taken(g, far)}`);
}
{
  const g = game('volt');
  const [, a] = g.players;
  give(g, a, 'Last Stand');
  g.hurtPlayer(a, 9999);
  step(g, 3.5);
  const once = a.state === 'alive';
  a.invuln = 0;
  g.hurtPlayer(a, 9999);
  check('Last Stand: get back up on your own, once per run', once && a.state === 'down' && !a.selfRevive, `then ${a.state}`);
}

done();

// Focused checks for individual mechanics (forge levels, weapons, upgrades, downs).
import { DT, check, done, makeGame, idle, tick, scripted } from './helpers.mjs';
import { FARM_ID, findSlots, THREAT, TEAM_XP, HIT_IFRAMES, AMMO_DROP } from '../dist/testkit.mjs';

// FARM: the test farm (most checks); ZONE: the game's map (its forges, every kind of container)
const FARM = FARM_ID, ZONE = 1;
// a quiet game: no waves, one or two players standing at the spawn
const quiet = (mapId = FARM, n = 1) => makeGame({ mapId, seed: 5, chars: ['volt', 'doc'].slice(0, n), names: (i) => 'P' + i, quiet: true });
// play `seconds` with input(p, i) for every player (idle by default); returns the events
const run = (g, seconds, input) => tick(g, { seconds, input });

// 1) the map's machines: 2 forges and 3 Upgrade Machines (docs/progression-design.md)
{
  const { forges, shops } = quiet(ZONE).world.spots;
  check('the map has 2 forges and 3 Upgrade Machines', forges.length === 2 && shops.length === 3, `${forges.length} forges, ${shops.length} machines`);
}

// 2) forge XX needs kills with the forged gun
{
  const g = quiet(ZONE);
  const p = g.players[0];
  const fs = g.world.spots.forge;
  p.x = fs.x;
  p.z = fs.z;
  p.points = 1e6;
  p.weapons[0] = g.makeWeapon('smg', 1);
  const use = (q) => idle(q, { acts: { usePress: true } });
  run(g, 0.1, use);
  check('forge XX locked before kills', p.weapons[0].forged === 1 && /0\/100/.test(p.prompt), p.prompt);
  for (let i = 0; i < 100; i++) {
    const z = g.spawnZombie('walker', p.x + 3, p.z, false);
    g.damageZombie(z, 1e6, p.id, 'bullet');
  }
  const before = p.points;
  const gun = p.weapons[0];
  run(g, 0.05, use);
  check('forge XX costs 10000', before - p.points === 10000, `${before - p.points}`);
  check('gun goes into the forge, loaner pistol in hand', !p.weapons.includes(gun) && p.weapons[0].id === 'pistol' && g.forgeJob.w === gun);
  run(g, 4.5, use);
  check('still forging at 4.5 s', g.forgeJob && g.forgeJob.t > 0 && !p.weapons.includes(gun), p.prompt);
  run(g, 0.6);
  run(g, 0.05, use);
  check('forge XX taken after 5 s', p.weapons.includes(gun) && p.weapons[p.cur] === gun && gun.forged === 2 && !g.forgeJob && g.wstat(p, gun).name.endsWith(' XX'));
}

// 2b) forge damage is a fixed multiplier (X x1.5, XX x2 of the unforged gun, any round), and
// bosses take only half the bonus
{
  const g = quiet(ZONE);
  const p = g.players[0];
  const dmg = (lvl, rarity = 0) => g.wstat(p, g.makeWeapon('ar', lvl, rarity)).damage;
  const x = dmg(1) / dmg(0), xx = dmg(2) / dmg(0), xxLeg = dmg(2, 4) / dmg(0, 4);
  check('forge multipliers fixed', Math.abs(x - 1.5) < 1e-9 && Math.abs(xx - 2) < 1e-9 && Math.abs(xxLeg - 2) < 1e-9, `X ${x.toFixed(2)}, XX ${xx.toFixed(2)}`);
  p.weapons[0] = g.makeWeapon('ar', 2);
  p.cur = 0;
  const hit = (type) => {
    const z = g.spawnZombie(type, p.x + 3, p.z, false);
    z.hp = 1e7;
    g.damageZombie(z, 1000, p.id, 'bullet');
    return 1e7 - z.hp;
  };
  const boss = hit('harvester'), walker = hit('walker');
  check('bosses take half the forge bonus', walker === 1000 && Math.abs(boss - (1000 * (1 + (xx - 1) * 0.5)) / xx) < 1e-6, `boss ${boss.toFixed(1)}`);
}

// 2d) Storm Caller: 350 damage, 3 shots per reload at every forge level and rarity, one every 1.5 s
{
  const g = quiet(FARM);
  const p = g.players[0];
  const st = (lvl, r) => g.wstat(p, g.makeWeapon('tesla', lvl, r));
  const mags = [st(0, 0), st(1, 4), st(2, 4)].map((s) => s.mag);
  // minimum rarity Epic, so a "common" one comes out Epic (x1.42)
  check('storm caller stats', g.makeWeapon('tesla').rarity === 3 && Math.round(st(0, 0).damage) === 497 && Math.abs(1 / st(0, 0).rate - 1.5) < 1e-9 && mags.every((m) => m === 3), `mags ${mags}`);
}

// 2c) runners stay faster than walkers but never outrun a walking player
{
  const g = quiet(FARM);
  g.setThreat(40);
  const runner = g.spawnZombie('runner', 10, 10, false), walker = g.spawnZombie('walker', 10, 12, false);
  check('runner speed capped', runner.speed > walker.speed && runner.speed <= 5.4 * 0.9 + 1e-9, `runner ${runner.speed.toFixed(2)}, walker ${walker.speed.toFixed(2)}`);
}

// 3) grenade launcher lands near the cursor
{
  const g = quiet(FARM);
  const p = g.players[0];
  p.weapons[0] = g.makeWeapon('gl');
  const tx = p.x + 9, tz = p.z + 4;
  const ev = run(g, 1.5, (q, i) => idle(q, { ax: tx, az: tz, fire: i < 2 }));
  const boom = ev.find((e) => e.k === 'boom');
  check('launcher lobs to cursor', boom && Math.hypot(boom.x - tx, boom.z - tz) < 1.5, boom ? `landed ${Math.hypot(boom.x - tx, boom.z - tz).toFixed(2)} from cursor` : 'no boom');
}

// 4) plasma ray pierces with its own hit effect and no explosion
{
  const g = quiet(FARM);
  const p = g.players[0];
  p.weapons[0] = g.makeWeapon('raygun');
  const zs = [3, 4.5, 6].map((d) => g.spawnZombie('armored', p.x + d, p.z, false));
  for (const z of zs) z.speed = 0;
  const ev = run(g, 0.6, (q, i) => idle(q, { ax: q.x + 10, az: q.z, fire: i === 0 }));
  const hits = ev.filter((e) => e.k === 'rayhit').length;
  check('ray pierces 3 with rayhit, no boom', hits === 3 && !ev.some((e) => e.k === 'boom'), `rayhits=${hits}`);
}

// 5) downed players don't bleed out: they crawl, and can hold E to give up
{
  const g = quiet(FARM, 2);
  const [a, b] = g.players;
  g.hurtPlayer(a, 9999);
  run(g, 120);
  check('no bleed-out: still down after 2 minutes', a.state === 'down');
  const x0 = a.x, walk = 5.4; // a walking player's pace with a pistol
  run(g, 1, (p) => idle(p, p === a ? { mx: 1 } : {}));
  const crawled = a.x - x0;
  check('downed players crawl at a quarter of walking pace', crawled > walk * 0.15 && crawled < walk * 0.3, `${crawled.toFixed(2)} m in 1 s`);
  run(g, 1.5, (p) => idle(p, p === a ? { use: true } : {}));
  check('holding E for less than 2 s does not give up', a.state === 'down' && a.giveUp > 1);
  run(g, 0.6, (p) => idle(p, p === a ? { use: true } : {}));
  check('holding E for 2 s gives up', a.state === 'dead' && !g.result);
  run(g, 59);
  check('a player who gave up waits', a.state === 'dead');
  b.x = 30;
  b.z = 30;
  run(g, 1.2);
  check('...and respawns within 60 s, next to the living, with a gun and full reserve', a.state === 'alive' && Math.hypot(a.x - b.x, a.z - b.z) > 1 && Math.hypot(a.x - b.x, a.z - b.z) < 13 && !!a.weapons[0] && a.weapons[0].reserve > 0, `${a.weapons[0]?.id} at ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(1)} m`);
  check('respawn keeps max health from levels, drops perks', a.maxHp === a.baseMaxHp && !Object.keys(a.perks).length);
  // the respawn gun stays at Rare or below, whatever the threat
  g.setThreat(60);
  const rars = Array.from({ length: 200 }, () => g.respawnGun().rarity);
  check('respawn guns are never Epic or Legendary', Math.max(...rars) <= 2 && rars.some((r) => r === 2), `max ${Math.max(...rars)}`);
  // an objective done brings the dead back at once
  const s = scripted({ seed: 5, chars: ['volt', 'doc'], names: (i) => 'P' + i }, [{ type: 'survive', time: 999, text: 'wait' }, { type: 'survive', time: 999, text: 'wait' }]);
  const [c] = s.players;
  s.hurtPlayer(c, 9999);
  s.giveUpPlayer(c);
  s.completeStep();
  check('an objective done respawns the dead', c.state === 'alive');
}

// 6) the upgrade machine sells skill points, and the price rises
{
  const g = quiet(FARM);
  const p = g.players[0];
  const s = g.world.spots.boonshop;
  p.x = s.x;
  p.z = s.z;
  p.points = 10000;
  const pts0 = p.webPts;
  const buy = () => run(g, DT, (q) => idle(q, { acts: { usePress: true } }));
  buy();
  check('machine sells a skill point', p.webPts === pts0 + 1 && p.points === 8500, `points=${p.points} web points ${pts0} -> ${p.webPts}`);
  buy();
  check('second purchase costs more', p.webPts === pts0 + 2 && p.points === 6000, `points=${p.points}`);
}

// 7) walkers can hit a player who keeps moving past them
{
  const g = quiet(FARM);
  const p = g.players[0];
  const z = g.spawnZombie('walker', p.x + 1.5, p.z, false);
  let hurt = 0;
  tick(g, {
    seconds: 10,
    input: (q, i) => {
      q.hp = q.maxHp;
      q.invuln = 0;
      // strafe back and forth through the zombie's reach at walking pace
      return idle(q, { mz: Math.sin(i / 40) > 0 ? 1 : -1 });
    },
    onTick: (i, ev) => {
      hurt += ev.filter((e) => e.k === 'hurt').length;
      if (Math.hypot(z.x - p.x, z.z - p.z) > 3) {
        z.x = p.x + 1.5;
        z.z = p.z;
      }
    },
  });
  check('walker hits a moving player', hurt >= 3, `hits=${hurt}`);
}

// 8) skill-web stats the sim applies (each node gets its own check when its sector is built;
// these cover the shared plumbing: shields, damage taken, Last Stand, thorns, ability damage)
{
  const g = quiet(FARM, 2);
  const [a, b] = g.players;
  a.mods.shield = 50;
  run(g, 1);
  a.shield = 50;
  g.hurtPlayer(a, 30);
  check('shield absorbs damage first', a.hp === a.maxHp && a.shield === 20);
  a.shield = 0;
  a.iframe = 0; // (the hit above gave half a second of I-frames)
  a.mods.dmgTaken = 0.25;
  g.hurtPlayer(a, 40);
  check('damage taken bonuses cut hits', a.maxHp - a.hp === 30, `took ${a.maxHp - a.hp} of 40`);
  a.mods.dmgTaken = 0.9;
  a.hp = a.maxHp;
  a.iframe = 0;
  g.hurtPlayer(a, 40);
  check('damage taken never drops below half', a.maxHp - a.hp === 20, `took ${a.maxHp - a.hp} of 40`);
  a.mods.dmgTaken = 0;
  a.hp = a.maxHp;
  // I-frames: half a second after a hit nothing hurts you, and you blink (the snapshot's iv)
  run(g, 1);
  g.hurtPlayer(a, 10);
  g.hurtPlayer(a, 10);
  const blink = g.snapshot().P.find((q) => q.id === a.id).iv === 1;
  check('a hit gives I-frames: a second hit right after does nothing', a.maxHp - a.hp === 10 && blink && a.iframe === HIT_IFRAMES, `took ${a.maxHp - a.hp}, iv ${blink}`);
  run(g, HIT_IFRAMES + 0.05);
  g.hurtPlayer(a, 10);
  check('...and they last half a second', a.maxHp - a.hp === 20 && g.snapshot().P.find((q) => q.id === a.id).iv === 1, `took ${a.maxHp - a.hp}`);
  // a drain's steady ticks neither wait for I-frames nor give them
  a.hp = a.maxHp;
  a.iframe = 0;
  g.hurtPlayer(a, 5);
  g.hurtPlayer(a, 5, null, true);
  g.hurtPlayer(a, 5, null, true);
  check('...but a steady drain goes through them', a.maxHp - a.hp === 15, `took ${a.maxHp - a.hp}`);
  a.hp = a.maxHp;
  a.iframe = 0;
  b.fx.add('lastStand');
  g.hurtPlayer(b, 9999);
  run(g, 3.5);
  const once = b.state === 'alive';
  b.invuln = 0;
  g.hurtPlayer(b, 9999);
  check('Last Stand self-revives once per run', once && b.state === 'down' && !b.selfRevive, `then ${b.state}`);
  a.mods.thorns = 15;
  a.shield = 0;
  const z = g.spawnZombie('walker', a.x + 1, a.z, false);
  const hp0 = z.hp;
  run(g, 2);
  check('thorns hurt attackers', z.dead || z.hp < hp0);
  // ability damage scales Volt's chain lightning
  const dmgWith = (bonus) => {
    const g2 = quiet(FARM);
    const p = g2.players[0];
    p.mods.abilityDmg = bonus;
    const t = g2.spawnZombie('juggernaut', p.x + 4, p.z, false);
    t.speed = 0;
    const before = t.hp;
    run(g2, 0.1, (q, i) => idle(q, { ax: t.x, az: t.z, acts: i === 0 ? { ability: true } : {} }));
    return before - t.hp;
  };
  const d0 = dmgWith(0), d2 = dmgWith(0.5);
  check('ability damage bonus boosts the skill', Math.abs(d2 / d0 - 1.5) < 0.01, `${Math.round(d0)} -> ${Math.round(d2)}`);
}

// 9) Mags drops bags around himself; each bag goes to one player who would gain something from it
{
  const g = makeGame({ seed: 5, chars: ['mags', 'brick'], names: 'MA', quiet: true });
  const [m, a] = g.players;
  a.x = m.x + 20; // ally is away when the bags drop
  run(g, 0.05, (q) => idle(q, { acts: q === m ? { ability: true } : {} }));
  const bags = g.pickups.filter((k) => k.kind === 'supply');
  const gaps = bags.map((k) => Math.hypot(k.x - m.x, k.z - m.z));
  check('Supply Drop leaves three bags around Mags', bags.length === 3 && gaps.every((d) => d > 1.3), gaps.map((d) => d.toFixed(2)).join(' '));
  // a player with nothing to gain walks over a bag without using it
  a.grenades = g.maxGrenades(a);
  a.x = bags[0].x;
  a.z = bags[0].z;
  run(g, 0.05);
  check('full ammo leaves the bag', g.pickups.includes(bags[0]));
  const w = a.weapons[0];
  const max = g.wstat(a, w).reserve;
  w.reserve = 0;
  a.grenades = 0;
  run(g, 0.05);
  check('ally restocks and the bag is used up', w.reserve === max && a.grenades === 1 && !g.pickups.includes(bags[0]), `reserve ${w.reserve}/${max}`);
  // full on ammo but short a grenade: the bag still has something for you
  a.x = bags[1].x;
  a.z = bags[1].z;
  a.grenades = 0;
  run(g, 0.05);
  check('short only on grenades still takes a bag', a.grenades === 1 && !g.pickups.includes(bags[1]), `grenades ${a.grenades}`);
  check('Mags carries +25% reserve', g.wstat(m, m.weapons[0]).reserve === Math.round(g.wstat(a, a.weapons[0]).reserve * 1.25));
}

// 9b) the Upgrade Machines are well away from the forges
{
  const { forges, shops } = quiet(ZONE).world.spots;
  const near = Math.min(...forges.flatMap((f) => shops.map((s) => Math.hypot(f.x - s.x, f.z - s.z))));
  check('machines apart', near > 15, `closest ${near.toFixed(0)} m`);
}

// 9c) Brick builds a wall in each direction; a zombie with a wall between it and him hits the wall
// (a sealed box needs Steel Walls' 5-cell walls: that check is in test/nodetest.mjs)
{
  const g = makeGame({ seed: 5, names: 'B', quiet: true });
  const b = g.players[0];
  b.charges = 9;
  let built = 0;
  for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const n = g.structs.length;
    run(g, DT, (q) => idle(q, { ax: q.x + Math.cos(ang) * 5, az: q.z + Math.sin(ang) * 5, acts: { ability: true } }));
    if (g.structs.length > n) built++;
  }
  check('Brick builds a wall in each direction', built === 4, `walls ${built}/4`);
  const wall = g.structs[0];
  // Brick stands right behind the wall, the zombie just outside it (not overlapping its cells)
  const side = Math.sign(wall.x - b.x), cellX = wall.cells[1][0];
  b.x = side > 0 ? cellX - 0.45 : cellX + 1.45;
  b.z = wall.cells[1][1] + 0.5;
  const z = g.spawnZombie('walker', side > 0 ? cellX + 1.5 : cellX - 0.5, b.z, false);
  z.state = 'move';
  const hp0 = wall.hp;
  let hurt = 0;
  tick(g, {
    seconds: 4,
    until: () => !g.structs.includes(wall),
    input: (q) => {
      q.hp = q.maxHp;
      return idle(q);
    },
    onTick: (i, ev) => (hurt += ev.filter((e) => e.k === 'hurt').length),
  });
  check('zombie damages the wall instead of the player', hurt === 0 && (wall.hp < hp0 || !g.structs.includes(wall)), `hits=${hurt} wall ${Math.round(wall.hp)}/${hp0} z@${Math.hypot(z.x - b.x, z.z - b.z).toFixed(2)}`);
}

// 10) weapon swaps: number keys pick a slot, and two quick swap presses in one tick cancel out
{
  const g = quiet(FARM);
  const p = g.players[0];
  p.weapons[1] = g.makeWeapon('smg');
  const press = (acts) => run(g, DT, (q) => idle(q, { acts }));
  press({ slot: 2 });
  const a = p.cur;
  press({ slot: 2 });
  const b = p.cur;
  g.setInput(p.id, idle(p, { acts: { swap: 1 } }));
  g.setInput(p.id, idle(p, { acts: { swap: 1 } }));
  run(g, DT);
  const c = p.cur;
  press({ swap: 1 });
  check('slot keys and swap presses', a === 1 && b === 1 && c === 1 && p.cur === 0, `${a}${b}${c}${p.cur}`);
}

// 11) Burners set you on fire instead of exploding when they die
{
  const g = quiet(FARM);
  const p = g.players[0];
  const z = g.spawnZombie('burner', p.x + 1.2, p.z, false);
  z.state = 'move';
  tick(g, { seconds: 3, until: () => p.burnT > 0 });
  const lit = p.burnT > 0;
  p.invuln = 0;
  g.removeZombie(z);
  const hp = p.hp;
  run(g, 1);
  check('burner hit sets you on fire', lit && p.hp < hp, `hp ${Math.round(hp)} -> ${Math.round(p.hp)}`);
  const z2 = g.spawnZombie('burner', p.x + 6, p.z, false);
  g.damageZombie(z2, 1e6, p.id, 'bullet');
  check('dead burner does not explode', !g.drainEvents().some((e) => e.k === 'boom'));
}

// 12) every level up: +5 max health and one skill point
{
  const g = quiet(FARM);
  const p = g.players[0];
  const hp0 = p.maxHp, r0 = p.rank, pts0 = p.webPts;
  g.gainXp(p, 5000);
  const n = p.rank - r0;
  check('level ups add 5 max health each', n > 0 && p.maxHp === hp0 + 5 * n, `+${n} levels, ${hp0} -> ${p.maxHp}`);
  check('level ups give a skill point each', p.webPts === pts0 + n, `${pts0} -> ${p.webPts}`);
}

// 13) rarity floors: minigun / storm caller Epic+, plasma ray / launcher Rare+
{
  const g = quiet(FARM);
  const guns = (r) => g.gunsFor(r);
  check('rarity floors', !guns(1).some((w) => ['gl', 'raygun', 'minigun', 'tesla'].includes(w)) && guns(2).includes('gl') && !guns(2).includes('tesla') && guns(3).includes('minigun') && guns(3).includes('tesla'));
}

// 14) objective steps (the old Downtown story on the map's Downtown and Subway: a brute after the
// calm, timed substations, souls, horde defend, a boss gated to threat 6)
{
  const g = scripted({ mapId: ZONE, seed: 5, chars: ['volt'], names: 'P' }, (g) => {
    const [subA, subB] = findSlots(g.world, 'substation');
    return [
      { type: 'boss', zombie: 'brute', spot: 'plaza', afterCalm: true, drop: { item: 'keycard', label: 'Keycard' }, text: 'A Brute has the keycard.' },
      { type: 'activate', spots: [subA, subB], hold: 5, timeLimit: 40, label: 'Restore power', text: 'Restore power at both substations.' },
      { type: 'souls', spot: 'subway', radius: 7, count: 15, text: 'Feed the bio-lock.' },
      { type: 'defend', spot: 'subway', radius: 6, time: 45, horde: true, text: 'Hold the subway entrance.' },
      { type: 'boss', zombie: 'abomination', spot: 'plaza', threat: 6, text: 'Kill the Abomination.' },
      { type: 'extract', spot: { tag: 'extract', area: 'subway' }, radius: 4, text: 'Get to the bunker.' },
    ];
  });
  const p = g.players[0];
  check('an after-calm step waits for the calm', g.ss.waiting && g.calmT > 0 && !g.zombies.some((z) => z.type === 'brute'));
  check('nothing spawns during the calm', (run(g, g.calmT - 0.5), g.zombies.length === 0));
  run(g, 0.6);
  check('the after-calm step starts when the calm ends', !g.ss.waiting && g.zombies.some((z) => z.type === 'brute'));
  // finishing a step: a threat step up, and a new calm
  const t = g.threat;
  for (const z of [...g.zombies]) if (z.type === 'brute') g.damageZombie(z, 1e9, p.id, 'bullet');
  run(g, DT);
  const drop = g.pickups.find((k) => k.kind === 'item');
  p.x = drop.x;
  p.z = drop.z;
  run(g, 0.1);
  check('finishing a step raises the threat a step and starts a calm', g.stepIdx === 1 && g.threat - t > THREAT.step - 0.01 && g.calmT > 14, `step ${g.stepIdx}, threat ${t.toFixed(2)} -> ${g.threat.toFixed(2)}`);
  check('the calm holds off new spawns', (() => { const n = g.zombies.length; run(g, 5); return g.zombies.length <= n; })());
  // timed sequence: one station done, the other left too long -> both reset
  g.ss.stations[0].prog = 1;
  run(g, DT);
  check('timed sequence starts its clock', g.ss.left > 39);
  g.ss.left = 0.01;
  run(g, 0.05);
  check('timed sequence resets when it runs out', g.ss.stations.every((st) => !st.done && st.prog === 0) && g.ss.left === undefined);
  for (const st of g.ss.stations) st.prog = 1;
  run(g, DT);
  // souls: kills inside the zone count, kills outside don't
  check('souls step started', g.step.type === 'souls');
  const zone = g.ss.zone;
  // a turret between the two: it skips the zombie outside the circle for the one inside
  const out = g.spawnZombie('walker', zone.x + zone.r + 2, zone.z, false), inn = g.spawnZombie('walker', zone.x - 2, zone.z, false);
  const tur = { kind: 'turret', owner: p.id, x: zone.x + zone.r, z: zone.z, range: 12 };
  check('turrets only aim inside a soul collector\'s circle', g.turretTarget(tur, null) === inn, `out ${g.turretTarget(tur, inn) === out}`);
  out.dead = inn.dead = true;
  g.zombies = g.zombies.filter((z) => !z.dead);
  const far = g.spawnZombie('walker', zone.x + zone.r + 5, zone.z, false);
  g.damageZombie(far, 1e9, p.id, 'bullet');
  for (let i = 0; i < 15; i++) g.damageZombie(g.spawnZombie('walker', zone.x + 1, zone.z, false), 1e9, p.id, 'bullet');
  check('souls count only near the collector', g.ss.got === 15, `got ${g.ss.got}`);
  run(g, DT);
  // horde: the spawn cap fills all the way while it lasts
  check('horde step active', g.step.horde === true);
  for (const z of [...g.zombies]) g.removeZombie(z);
  g.calmT = 0;
  g.pack = 0;
  run(g, DT);
  const hordeCap = g.maxAlive;
  check('a horde lifts the spawn cap above the ambient level', hordeCap > g.spawnCap(0.75) && hordeCap === g.spawnCap(1), `cap ${hordeCap} vs ambient ${g.spawnCap(0.75)}`);
  run(g, 5);
  check('a horde keeps zombies coming', g.zombies.length > 0, `zombies ${g.zombies.length}`);
  g.ss.left = 0;
  run(g, DT);
  g.setThreat(Math.min(g.threat, 5.5));
  g.creep = 0;
  run(g, DT);
  check('a threat-gated boss waits for threat 6', g.ss.waiting && !g.zombies.some((z) => z.type === 'abomination'), `threat ${g.threat.toFixed(2)}`);
  g.setThreat(6);
  g.calmT = 0;
  run(g, DT);
  check('a threat-gated boss arrives at threat 6', g.zombies.some((z) => z.type === 'abomination'));
}

// 15) containers can be searched from every open side (walls still block)
{
  let open = 0, bad = [];
  for (const m of [ZONE]) {
    const g = quiet(m);
    const p = g.players[0];
    const { W, grid } = g.world;
    for (const c of g.containers) {
      if (!c.box) continue;
      const [x0, z0, x1, z1] = c.box;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      for (const [x, z] of [[mx, z0 - 0.75], [mx, z1 + 0.75], [x0 - 0.75, mz], [x1 + 0.75, mz]]) {
        if (grid[Math.floor(z) * W + Math.floor(x)] !== 0) continue; // a wall or prop is there
        open++;
        p.x = x;
        p.z = z;
        if (g.lootReach(p, c) === Infinity) bad.push(`map${m} ${c.kind}@${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
  }
  check('containers searchable from every open side', open > 100 && !bad.length, `${open} sides, unreachable: ${bad.slice(0, 5).join(' ')}`);
  // and not through a wall: a player on the far side of a building wall can't reach in
  const g = quiet(FARM);
  const { W, grid } = g.world;
  let through = 0;
  for (const c of g.containers) {
    if (!c.box) continue;
    const [x0, z0, x1, z1] = c.box;
    for (const [wx, wz, px, pz] of [[x0 - 0.5, z0 + 0.5, x0 - 1.5, z0 + 0.5], [x1 + 0.5, z0 + 0.5, x1 + 1.5, z0 + 0.5], [x0 + 0.5, z0 - 0.5, x0 + 0.5, z0 - 1.5], [x0 + 0.5, z1 + 0.5, x0 + 0.5, z1 + 1.5]]) {
      const v = grid[Math.floor(wz) * W + Math.floor(wx)];
      if (v !== 1 && v !== 2) continue; // only real walls
      g.players[0].x = px;
      g.players[0].z = pz;
      if (g.lootReach(g.players[0], c) !== Infinity) through++;
    }
  }
  check('containers not searchable through walls', through === 0, `through=${through}`);
}

// 16) new story steps: escort only moves with company, deliver drops with a downed carrier, hunt counts one type
{
  // two players, so one going down doesn't end the game
  const story = (mapId) => {
    // two placeholder steps: the test swaps in the one it checks, and there's a step after it
    const wait = { type: 'survive', time: 999, text: 'wait' };
    const g = scripted({ mapId, seed: 5, chars: ['volt', 'doc'], names: 'PQ' }, [wait, { ...wait }]);
    g.players[1].x = 3;
    g.players[1].z = 3;
    for (const z of [...g.zombies]) g.removeZombie(z);
    return g;
  };
  const setStep = (g, step) => {
    g.story.steps.splice(g.stepIdx, 1, step);
    g.step = step;
    g.beginStep();
  };
  // escort
  let g = story(ZONE); // Downtown's plaza to the Subway
  let p = g.players[0];
  setStep(g, { type: 'escort', from: 'plaza', to: 'subway', speed: 1.6, radius: 4.5, text: 'e' });
  p.x = 5;
  p.z = 5;
  const start = { ...g.ss.pos };
  run(g, 2);
  check('escort drone waits without players', g.ss.pos.x === start.x && g.ss.pos.z === start.z);
  let n = 0;
  while (g.step.type === 'escort' && n++ < 4000) {
    p.x = g.ss.pos.x;
    p.z = g.ss.pos.z + 1;
    p.invuln = 99;
    run(g, 0.1);
  }
  check('escort drone reaches the destination', g.step.type !== 'escort', `${n} ticks`);
  // deliver
  g = story(FARM);
  p = g.players[0];
  setStep(g, { type: 'deliver', item: 'fuel', label: 'Fuel Can', from: 'barn', to: 'radio', radius: 3, text: 'd' });
  const fuel = () => g.pickups.find((k) => k.item === 'fuel');
  const can = fuel();
  p.x = can.x;
  p.z = can.z;
  run(g, 0.1);
  check('deliver: item picked up', g.ss.carrier === p.id);
  p.state = 'down';
  run(g, DT);
  check('deliver: item dropped when the carrier goes down', g.ss.carrier === -1 && !!fuel());
  p.state = 'alive';
  const drop = fuel();
  const at = g.stepIdx;
  p.x = drop.x;
  p.z = drop.z;
  run(g, 0.1);
  p.x = g.ss.zone.x;
  p.z = g.ss.zone.z;
  run(g, 0.1);
  check('deliver: done in the zone', g.stepIdx > at);
  // hunt
  g = story(FARM);
  p = g.players[0];
  setStep(g, { type: 'hunt', zombie: 'runner', count: 3, text: 'h' });
  g.damageZombie(g.spawnZombie('walker', p.x + 3, p.z, false), 1e9, p.id, 'bullet');
  for (let i = 0; i < 2; i++) g.damageZombie(g.spawnZombie('runner', p.x + 3, p.z, false), 1e9, p.id, 'bullet');
  check('hunt counts only its type', g.ss.got === 2, `got ${g.ss.got}`);
  g.damageZombie(g.spawnZombie('runner', p.x + 3, p.z, false), 1e9, p.id, 'bullet');
  run(g, DT);
  check('hunt completes', g.step.type !== 'hunt');
}

// 17) grenades cap at 3 plus web bonuses; Doc's field: one radius, and its burn grows with the round
{
  const g = quiet(FARM);
  const p = g.players[0];
  check('grenades cap at 3', g.maxGrenades(p) === 3);
  p.mods.maxGrenades = 1;
  g.addGrenades(p, 9);
  check('grenade bonuses raise the cap', p.grenades === 4 && g.maxGrenades(p) === 4, `${p.grenades}`);
  const burnAt = (wave) => {
    const d = makeGame({ seed: 5, chars: ['doc'], names: 'D', quiet: true });
    d.setThreat(wave);
    const q = d.players[0];
    d.useAbility(q);
    return d.hazards.find((h) => h.kind === 'heal');
  };
  const z1 = burnAt(1), z11 = burnAt(11);
  check('Healing Field: one 5 m radius', z1.r === 5, `r=${z1.r}`);
  check('Healing Field burn grows 10% a round', Math.abs(z11.dmg / z1.dmg - 2) < 1e-9, `${z1.dmg} -> ${z11.dmg}`);
}

// 17b) zombies boxed into a corner pocket by walls smash out instead of standing still
// (the flow field used to send them diagonally between two wall corners they can't fit through)
{
  const g = makeGame({ seed: 5, names: 'B', quiet: true });
  const b = g.players[0];
  // find open floor well away from the player: an L of two walls, a zombie in its inside corner
  const { W, grid } = g.world;
  let spot = null;
  for (let z = 4; z < g.world.H - 4 && !spot; z++) for (let x = 4; x < W - 4 && !spot; x++) {
    if (Math.hypot(x - b.x, z - b.z) < 12) continue;
    let open = true;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (grid[(z + dz) * W + x + dx]) open = false;
    if (open) spot = { x, z };
  }
  const wall = (cells) => {
    const s = { id: g.nextId++, kind: 'wall', owner: b.id, cells, x: cells[1][0] + 0.5, z: cells[1][1] + 0.5, hp: 300, maxHp: 300, spikes: 0, life: Infinity };
    g.addStruct(s);
    return s;
  };
  const east = wall([[spot.x + 1, spot.z - 2], [spot.x + 1, spot.z - 1], [spot.x + 1, spot.z]]);
  const south = wall([[spot.x - 2, spot.z + 1], [spot.x - 1, spot.z + 1], [spot.x, spot.z + 1]]);
  // the player sits past the gap between the two wall ends (down and to the right)
  b.x = spot.x + 6.5;
  b.z = spot.z + 6.5;
  const zed = g.spawnZombie('walker', spot.x + 0.5, spot.z + 0.5, false);
  zed.state = 'move';
  const x0 = zed.x, z0 = zed.z;
  tick(g, { seconds: 8, until: () => east.hp < 300 || south.hp < 300 || Math.hypot(zed.x - x0, zed.z - z0) > 1.5, keepAlive: true });
  check('a zombie in a wall corner gets out', east.hp < 300 || south.hp < 300 || Math.hypot(zed.x - x0, zed.z - z0) > 1.5, `walls ${Math.round(east.hp)}/${Math.round(south.hp)} moved ${Math.hypot(zed.x - x0, zed.z - z0).toFixed(2)}`);
}

// 18) zombie damage grows with the threat (bosses keep theirs)
{
  const g = quiet(FARM);
  g.setThreat(1);
  const a = g.spawnZombie('walker', 10, 10, false);
  g.setThreat(11);
  const b = g.spawnZombie('walker', 10, 10, false);
  g.setThreat(60);
  const c = g.spawnZombie('walker', 10, 10, false);
  const boss = g.spawnZombie('harvester', 10, 10, false);
  check('zombie damage scales with threat', Math.abs(b.damage / a.damage - 1.4) < 1e-9 && c.damage === a.damage * 2 && boss.damage === boss.def.damage);
}

// co-op XP: a teammate's kill gives full XP within 12m of it, fading to a quarter by 48m; a kill's
// XP is first divided by 1 + TEAM_XP.split per player past the first
{
  const g = makeGame({ seed: 4, chars: ['brick', 'volt'], quiet: true });
  const [a, b] = g.players;
  const zb = g.spawnZombie('walker', b.x + 5, b.z, false);
  const at = (d) => {
    b.x = zb.x - d;
    b.z = zb.z;
    return g.teamXp(100, b, zb);
  };
  const shares = [5, 12, 30, 48, 60].map(at);
  b.xp = 0;
  b.x = zb.x - 5;
  const rank = b.rank;
  g.killZombie(zb, a, 'bullet');
  const got = b.xp + (b.rank > rank ? 1e6 : 0);
  const want = Math.round(zb.def.points / 5 / (1 + TEAM_XP.split));
  check('co-op XP: full within 12m of a teammate\'s kill, a quarter beyond 48m, split for the team', shares.join() === '100,100,63,25,25' && got === want, `${shares}, got ${got} of ${want}`);
}

{
  // dropped magazines: likelier the emptier the killer's gun; they refill whoever needs one
  const g = quiet(FARM, 2);
  const [a, b] = g.players;
  b.x = a.x + 8;
  const w = g.curWeapon(a), ws = g.wstat(a, w);
  const full = g.magChance(a);
  w.mag = 0;
  w.reserve = 0;
  const empty = g.magChance(a);
  w.reserve = Math.floor((ws.mag + ws.reserve) / 2);
  const half = g.magChance(a);
  check('a kill drops a magazine 2% of the time with a full gun, 15% empty', Math.abs(full - AMMO_DROP.min) < 1e-9 && Math.abs(empty - AMMO_DROP.max) < 1e-9 && Math.abs(half - (AMMO_DROP.min + AMMO_DROP.max) / 2) < 0.01, `${full} ${half.toFixed(3)} ${empty}`);
  // kills with an empty gun: some drop one
  w.mag = w.reserve = 0;
  let drops = 0;
  for (let i = 0; i < 400; i++) {
    const n = g.pickups.length;
    g.killZombie(g.spawnZombie('walker', a.x + 30, a.z + 30, false), a, 'bullet');
    if (g.pickups.length > n && g.pickups[g.pickups.length - 1].kind === 'mag') drops++;
  }
  check('...and kills do drop them about that often', drops > 400 * 0.08 && drops < 400 * 0.24, `${drops} of 400`);
  g.pickups = [];
  g.zombies = [];
  // b's gun is full: a magazine at b's feet waits; at a's it's taken
  g.pickups.push({ id: g.nextId++, kind: 'mag', x: b.x, z: b.z, t: AMMO_DROP.life });
  run(g, 0.1);
  const waited = g.pickups.length === 1;
  w.mag = 0;
  w.reserve = 3;
  g.pickups.push({ id: g.nextId++, kind: 'mag', x: a.x, z: a.z, t: AMMO_DROP.life });
  run(g, 0.1);
  check('a magazine waits for someone short of ammo, then refills the magazine and adds one to reserve', waited && g.pickups.every((k) => k.x !== a.x) && w.mag === ws.mag && w.reserve === 3 + ws.mag, `${w.mag}/${w.reserve}`);
  run(g, AMMO_DROP.life);
  check('...and an untaken one is gone after 20s', !g.pickups.some((k) => k.kind === 'mag'));
}

done();

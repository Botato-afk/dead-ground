// Run mode (src/game/run.js): objectives drawn from area templates, the team vote, rewards, the
// finale, overtime and evac. Most checks play the test farm (Farmstead + Woods & Graveyard); the
// last ones, the game's nine-area map.
import { RUN, THREAT, OBJ, AREA_XP, REWARDS, makeObjective, areaAt, cullSnapshot, FARM_ID, SCORE, WEAPONS, LOOT, lootLevel, gunWeight, threatScale } from '../dist/testkit.mjs';
import { check, done, makeGame, tick, idle } from './helpers.mjs';

const runGame = (n = 1, seed = 7, mapId = FARM_ID) => makeGame({ mapId, mode: 'run', seed, chars: ['volt', 'doc', 'brick', 'rook'].slice(0, n), names: (i) => 'P' + i });
const inside = (a, s) => s.x >= a.x0 && s.x < a.x1 && s.z >= a.z0 && s.z < a.z1;
// every place a step uses
const placesOf = (st) => [st.spot, st.from, st.to, st.goto, ...(Array.isArray(st.spots) ? st.spots : [])].filter(Boolean);
// vote for offer i as every player, then let the vote resolve
const voteAll = (g, i) => {
  for (const p of g.players) g.vote(p, i);
  tick(g, { ticks: 1 });
};
const offerSlots = (g) => g.run.vote.offers.map((o) => o.slot).join(',');
// finish whatever objective is running
const finish = (g) => {
  g.completeStep();
  g.drainEvents();
};

// ------------------------------------------------------------ the start
{
  const g = runGame(1);
  const [p] = g.players;
  const start = areaAt(g.world, p.x, p.z);
  check('a run starts in a tier 1 area', !!start && start.tier === 1 && g.run.area === start.key, start && start.name);
  check('the first vote opens at once, with three offers', !!g.run.vote && offerSlots(g) === 'left,middle,right', offerSlots(g));
  const [left, middle, right] = g.run.vote.offers;
  check('left is where the team is, middle next door', left.area === start.key && middle.area !== start.key && start.neighbours.includes(middle.area), `${left.area} / ${middle.area}`);
  check('right is somewhere else (the farm has no dangerous areas: its most dangerous other)', right.area !== start.key, right.area);
  check('the right offer always includes a skill point', right.rewards.includes('point') && right.rewards.length === 2);
  check('every offer shows two different featured rewards', g.run.vote.offers.every((o) => o.rewards.length === 2 && o.rewards[0] !== o.rewards[1] && o.rewards.every((r) => r in REWARDS)));
  check('no objective is running during the vote', !g.step && g.objectiveView().text.startsWith('Vote'));
  check('the final boss is drawn from the areas (the Harvester, the farm\'s only one)', g.run.final.zombie === 'harvester' && g.run.final.area === 'farmstead');
  const snap = g.snapshot();
  check('the snapshot carries the vote, also to guests', !!snap.V && snap.V.o.length === 3 && !!cullSnapshot(snap).V && snap.rn.ph === 'main');
}

// ------------------------------------------------------------ objectives from the area templates
{
  const g = runGame(1);
  let ok = true, why = '';
  const variety = {};
  for (const a of g.world.areas) {
    check(`${a.name} offers at least 5 objectives`, a.objectives.length >= 5, `${a.objectives.length}`);
    for (const t of a.objectives) {
      for (let k = 0; k < 20; k++) {
        const st = makeObjective(g, a, t);
        if (!st) {
          ok = false;
          why = `${a.key}/${t.id} can't be made`;
          continue;
        }
        const ps = placesOf(st);
        if (!ps.every((s) => inside(a, s))) {
          ok = false;
          why = `${a.key}/${t.id} goes outside its area`;
        }
        if (/[{}]/.test(st.text + st.card)) {
          ok = false;
          why = `${a.key}/${t.id}: ${st.text}`;
        }
        (variety[a.key + '/' + t.id] ||= new Set()).add(ps.map((s) => s.x + ',' + s.z).join(' '));
      }
    }
  }
  check('every template makes an objective inside its own area, with its places named', ok, why);
  const fixed = Object.entries(variety).filter(([k, v]) => !k.endsWith('/runners') && v.size < 2).map(([k]) => k);
  check('objectives with places go somewhere different between runs', !fixed.length, fixed.join(', ') || `${Object.keys(variety).length} templates`);
}

// ------------------------------------------------------------ the vote
{
  const g = runGame(1);
  const [p] = g.players;
  const middle = g.run.vote.offers[1];
  g.vote(p, 1);
  tick(g, { ticks: 1 });
  check('solo: your vote is the pick, at once', !g.run.vote && g.step && g.step.area === middle.area && g.run.area === middle.area, g.step && g.step.card);
}
{
  const g = runGame(4);
  const P = g.players;
  [0, 1, 1, 2].forEach((i, k) => g.vote(P[k], i));
  const pickArea = g.run.vote.offers[1].area;
  tick(g, { ticks: 1 });
  check('co-op: the most votes wins', !g.run.vote && g.run.offer.slot === 'middle' && g.step.area === pickArea);
}
{
  const g = runGame(4);
  const P = g.players;
  g.vote(P[0], 2);
  g.vote(P[0], 0); // changed their mind
  tick(g, { seconds: 3 });
  check('the vote waits for everyone, and a later vote replaces an earlier one', !!g.run.vote && g.run.vote.votes[P[0].id] === 0);
  check('...an offer that doesn\'t exist is ignored', !g.vote(P[1], 7) && !(P[1].id in g.run.vote.votes));
  tick(g, { seconds: RUN.vote });
  check('time runs out: the votes cast so far decide', !g.run.vote && g.run.offer.slot === 'left');
}
{
  const g = runGame(2);
  tick(g, { seconds: RUN.vote + 0.1 });
  check('nobody votes: the left offer', !g.run.vote && g.run.offer.slot === 'left');
}
{
  const picks = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const g = runGame(2, seed);
    g.vote(g.players[0], 0);
    g.vote(g.players[1], 2);
    tick(g, { ticks: 1 });
    picks.add(g.run.offer.slot);
  }
  check('a tie is drawn among the tied offers', picks.has('left') && picks.has('right') && !picks.has('middle'), [...picks].join(','));
}
{
  // a vote sent through the input, as a guest's is (1-based: acts drop falsy values)
  const g = runGame(1);
  const [p] = g.players;
  tick(g, { ticks: 1, input: (q) => idle(q, { acts: { vote: 1 } }) });
  check('a vote arrives through the input', !g.run.vote && g.run.offer.slot === 'left');
}

// ------------------------------------------------------------ finishing an objective
{
  const g = runGame(2);
  const [p, q] = g.players;
  voteAll(g, 0);
  g.run.offer.rewards = ['point', 'supplies'];
  const tier = g.world.areas.find((a) => a.key === g.step.area).tier;
  const pts = p.points, xp = p.xp + p.rank * 1e6, wp = q.webPts, t = g.threat;
  p.weapons[0].reserve = 0;
  p.hp = 20;
  finish(g);
  check('an objective done gives points and XP', p.points - pts === RUN.points(tier) && p.xp + p.rank * 1e6 > xp, `+${p.points - pts}`);
  check('...its featured rewards (a skill point each, supplies)', q.webPts === wp + 1 && p.weapons[0].reserve > 0 && p.hp === p.maxHp);
  check('...a threat step and a calm', g.threat - t > THREAT.step - 0.01 && g.calmT > 14);
  check('...and the next vote', !!g.run.vote && g.run.n === 1 && !g.step);
  check('the objective just done isn\'t offered again in the same place', g.run.vote.offers.every((o) => o.area + ':' + o.step.id !== g.run.last));
}
{
  // the other two rewards
  const g = runGame(1);
  const [p] = g.players;
  voteAll(g, 0);
  g.run.offer.rewards = ['weapons', 'perk'];
  const guns = g.pickups.filter((k) => k.kind === 'weapon').length;
  finish(g);
  check('a weapon cache drops a gun at each survivor\'s feet, Uncommon or better', g.pickups.filter((k) => k.kind === 'weapon' && k.rarity >= 1 && Math.hypot(k.x - p.x, k.z - p.z) < 0.1).length === guns + 1);
  check('a free perk', Object.keys(p.perks).length === 1);
}
{
  // a hunt counts kills in its own area only
  const g = runGame(1);
  const [p] = g.players;
  const [home, other] = g.world.areas;
  g.run.vote = null;
  g.run.offer = { slot: 'left', area: home.key, rewards: [] };
  g.startRunStep(makeObjective(g, home, home.objectives.find((t) => t.type === 'hunt')));
  const at = (a) => ({ x: (a.x0 + a.x1) / 2, z: (a.z0 + a.z1) / 2 });
  const kill = (a) => g.damageZombie(g.spawnZombie('runner', at(a).x, at(a).z, false), 1e9, p.id, 'bullet');
  kill(other);
  kill(home);
  check('a run\'s hunt counts only kills in its area', g.ss.got === 1, `${g.ss.got}`);
  Object.assign(p, g.world.slots.find((s) => s.area === other.key));
  const o = g.objectiveView();
  check('...and sends a team that is elsewhere to the area', o.mk.length === 1 && o.prog.includes(home.name), o.prog);
}

// ------------------------------------------------------------ the finale, overtime and evac
{
  const g = runGame(1, 11);
  const seen = [];
  const before = RUN.finaleFrom - 1, forced = RUN.finaleForced - 1; // objectives done when it's offered / forced
  for (let k = 0; k < forced; k++) {
    seen.push(offerSlots(g));
    voteAll(g, 0);
    finish(g);
  }
  check(`the finale isn't offered for the first ${before} objectives`, seen.slice(0, before).every((s) => s === 'left,middle,right'), seen.slice(0, before).join(' | '));
  check('...then is a fourth option', seen.slice(before).every((s) => s === 'left,middle,right,finale'), seen.slice(before).join(' | '));
  check(`after ${forced} objectives the finale is forced`, !g.run.vote && g.run.phase === 'finale' && g.step.type === 'boss' && g.step.zombie === 'harvester');
  check('the finale is in the final boss\'s home area', g.step.area === 'farmstead');
  finish(g);
  check('the final boss down opens evac: overtime, with evac on every vote', g.run.phase === 'overtime' && offerSlots(g) === 'left,middle,right,evac', offerSlots(g));
  check('overtime starts with no Salvage multiplier', g.snapshot().rn.om === 1);
  voteAll(g, 0);
  finish(g);
  check('each overtime objective raises the multiplier', g.snapshot().rn.om === RUN.mult[1] && g.run.links === 1);
  voteAll(g, 1);
  finish(g);
  // the third link is a hunt of one of the other bosses (the farm has none of its own: a brute)
  const third = g.run.vote.offers.filter((o) => o.slot !== 'evac');
  check('every third overtime objective is a boss hunt', third.every((o) => o.step.type === 'boss' && o.step.zombie !== 'harvester'), third.map((o) => o.step.zombie).join(','));
  voteAll(g, g.run.vote.offers.length - 1);
  check('evac is an extraction at the helipad', g.run.phase === 'evac' && g.step.type === 'extract' && g.step.spot.tags.includes('extract'));
  finish(g);
  check('reaching evac wins the run', g.result === 'win');
}
{
  // choosing the finale early
  const g = runGame(1, 3);
  for (let k = 0; k < RUN.finaleFrom - 1; k++) {
    voteAll(g, 0);
    finish(g);
  }
  voteAll(g, 3);
  check(`the finale can be chosen from objective ${RUN.finaleFrom}`, g.run.phase === 'finale' && g.step.zombie === 'harvester');
  check('the boss waits for the calm to end', g.ss.waiting && !g.zombies.some((z) => z.type === 'harvester'));
  tick(g, { seconds: 16, keepAlive: true });
  check('...then tears out', g.zombies.some((z) => z.type === 'harvester'));
}

// ------------------------------------------------------------ the game's nine-area map
{
  const area = (g, key) => g.world.areas.find((a) => a.key === key);
  const starts = new Set();
  let ok = true, bad = '';
  for (let seed = 1; seed <= 12; seed++) {
    const g = runGame(1, seed, 1);
    const here = g.run.area;
    starts.add(here);
    const by = Object.fromEntries(g.run.vote.offers.map((o) => [o.slot, o]));
    const fine = area(g, here).tier === 1 && by.left.area === here && area(g, here).neighbours.includes(by.middle.area) && area(g, by.right.area).tier >= RUN.danger;
    if (!fine) [ok, bad] = [false, `seed ${seed}: start ${here}, offers ${g.run.vote.offers.map((o) => o.slot + ' ' + o.area).join(', ')}`];
  }
  check('on the map: runs start in a tier 1 area; left stays, middle goes next door, right goes somewhere dangerous', ok, bad || [...starts].join(', '));
  check('...and both outskirts get to be the start', starts.size === 2, [...starts].join(', '));
}

// ------------------------------------------------------------ objective lengths: the text says the numbers
{
  const g = runGame(1, 5, 1);
  const bad = [];
  let n = 0;
  for (const a of g.world.areas) {
    for (const t of a.objectives || []) {
      const st = makeObjective(g, a, t);
      if (!st) continue;
      n++;
      const words = st.card + ' ' + st.text;
      if (/[{}]|undefined/.test(words)) bad.push(`${a.key}/${t.id}: ${words}`);
      for (const k of ['count', 'time', 'timeLimit']) {
        // scaled, the template's own number must be gone from the text (a text needn't name it at all)
        if (st[k] !== undefined && st[k] !== t[k] && new RegExp('\\b' + t[k] + '\\b').test(words)) bad.push(`${a.key}/${t.id}: says ${k} ${t[k]}, is ${st[k]}: "${words}"`);
      }
    }
  }
  check('no objective text states a number its length scaling changed', n > 40 && bad.length === 0, bad.slice(0, 3).join('; ') || `${n} objectives`);
  const hold = makeObjective(g, g.world.areas.find((q) => q.key === 'farmstead'), { id: 't', type: 'defend', spot: 'defend', radius: 6, time: 40, text: 'Hold for {time} seconds.' });
  check('defend timers scale by OBJ.time, to the nearest 5 s', hold.time === Math.round((40 * OBJ.time) / 5) * 5 && hold.text === `Hold for ${hold.time} seconds.`, hold.text);
}

// ------------------------------------------------------------ XP: the dangerous areas are where you level
{
  const g = runGame(1, 6, 1);
  const [p] = g.players;
  const xpAt = (x, z) => {
    const before = p.xp + p.rank * 1e6;
    g.damageZombie(g.spawnZombie('walker', x, z, false), 1e9, p.id, 'bullet');
    return p.xp + p.rank * 1e6 - before;
  };
  p.xp = 0;
  const safe = xpAt(36, 180), gz = xpAt(108, 108);
  check('a kill at Ground Zero gives AREA_XP[4] times a Farmstead kill\'s XP', g.tierAt(108, 108) === 4 && Math.abs(gz / safe - AREA_XP[4]) < 0.15, `${safe} xp vs ${gz} xp`);
}

// ------------------------------------------------------------ loot: anything anywhere, rarer the safer
{
  const guns = Object.keys(WEAPONS).filter((w) => w !== 'pistol');
  check('every gun can drop in the safest area at threat 1', guns.every((w) => gunWeight(w, lootLevel(1, 1)) > 0));
  const a = gunWeight('minigun', lootLevel(1, 1)) / (WEAPONS.minigun.boxWeight || 1), b = gunWeight('minigun', lootLevel(4, 12)) / (WEAPONS.minigun.boxWeight || 1);
  check('a tier 4 gun is rare in the outskirts and common at Ground Zero late', Math.abs(a - LOOT.step ** (4 - 1.25)) < 1e-9 && b === 1, `${a.toFixed(3)} vs ${b}`);
  const g = runGame(1, 2, 1);
  check('the danger tier is read from the area a container is in', g.tierAt(108, 108) === 4 && g.tierAt(36, 180) === 1);
  // drawn guns: tier 4 shows up far more at L 7 than at L 1.25 (Epic rolls, where all of them can come)
  const share = (L) => {
    let n = 0;
    for (let i = 0; i < 2000; i++) if (WEAPONS[g.pickGun(3, L)].tier === 4) n++;
    return n / 2000;
  };
  const low = share(lootLevel(1, 1)), high = share(lootLevel(4, 12));
  check('drawn guns follow the formula', low > 0 && high > low * 2.5, `tier 4 guns: ${(low * 100).toFixed(0)}% in the outskirts, ${(high * 100).toFixed(0)}% at Ground Zero late`);
}

// ------------------------------------------------------------ Salvage, the run's score
{
  const g = runGame(1, 9);
  const [p] = g.players;
  const ts = threatScale(g.threat);
  const z = g.spawnZombie('walker', p.x + 3, p.z, false);
  g.damageZombie(z, 1e9, p.id, 'bullet');
  check('a kill scores its points / 20, times the threat', Math.abs(g.score.parts.kills.s - 60 * SCORE.kill * ts) < 1e-9, g.score.parts.kills.s.toFixed(2));
  voteAll(g, 0);
  const tier = area(g, g.step.area).tier, th = g.threat;
  finish(g);
  check('an objective scores 60 x its area\'s tier, times the threat', Math.abs(g.score.parts.objectives.s - SCORE.objective * tier * threatScale(th)) < 1e-9);
  const ev = (g.drainEvents(), g.spawnZombie('brute', p.x + 3, p.z, false));
  g.damageZombie(ev, 1e9, p.id, 'bullet');
  const pops = g.drainEvents().filter((e) => e.k === 'score');
  check('a boss kill is called out on the HUD', g.score.parts.bosses.n === 1 && pops.length === 1 && pops[0].why === 'Brute', JSON.stringify(pops));
  const before = g.score.parts.kills.s;
  g.run.links = 2; // two overtime links done
  g.damageZombie(g.spawnZombie('walker', p.x + 3, p.z, false), 1e9, p.id, 'bullet');
  check('overtime multiplies what is earned', Math.abs(g.score.parts.kills.s - before - 60 * SCORE.kill * threatScale(g.threat) * RUN.mult[2]) < 1e-9);
  const sc = g.snapshot().SC;
  check('the snapshot carries the total and each part', sc[0] === Math.floor(g.score.total) && sc.length === 9 && sc[1] === g.score.parts.kills.n, JSON.stringify(sc));
  function area(g, key) {
    return g.world.areas.find((a) => a.key === key);
  }
}

done();

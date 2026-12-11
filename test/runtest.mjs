// Run mode (src/game/run.js): objectives drawn from area templates, the team vote, rewards, the
// finale, overtime and evac. Map 1 (Farmstead + Woods & Graveyard) is the only map built from areas.
import { RUN, REWARDS, makeObjective, areaAt, cullSnapshot } from '../dist/sim.mjs';
import { check, done, makeGame, tick, idle } from './helpers.mjs';

const runGame = (n = 1, seed = 7) => makeGame({ mapId: 1, mode: 'run', seed, chars: ['volt', 'doc', 'brick', 'rook'].slice(0, n), names: (i) => 'P' + i });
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
  check('...a threat step and a calm', g.threat - t > 0.99 && g.calmT > 14);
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
  for (let k = 0; k < 8; k++) {
    seen.push(offerSlots(g));
    voteAll(g, 0);
    finish(g);
  }
  check('the finale isn\'t offered for the first 4 objectives', seen.slice(0, 4).every((s) => s === 'left,middle,right'), seen.slice(0, 4).join(' | '));
  check('...then is a fourth option', seen.slice(4).every((s) => s === 'left,middle,right,finale'), seen.slice(4).join(' | '));
  check('after 8 objectives the finale is forced', !g.run.vote && g.run.phase === 'finale' && g.step.type === 'boss' && g.step.zombie === 'harvester');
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
  for (let k = 0; k < 4; k++) {
    voteAll(g, 0);
    finish(g);
  }
  voteAll(g, 3);
  check('the finale can be chosen from the 5th objective', g.run.phase === 'finale' && g.step.zombie === 'harvester');
  check('the boss waits for the calm to end', g.ss.waiting && !g.zombies.some((z) => z.type === 'harvester'));
  tick(g, { seconds: 16, keepAlive: true });
  check('...then tears out', g.zombies.some((z) => z.type === 'harvester'));
}

done();

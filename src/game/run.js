// Run mode: one map of areas, played objective by objective (docs/progression-design.md).
//
// A run starts in a random tier 1 area with a vote. Each vote offers three objectives:
//   left    in the area the team is in
//   middle  in a neighbouring area
//   right   in one of the most dangerous areas (richer rewards)
// From the 5th objective on, the finale (the run's final boss, in its home area) is a fourth
// option, and the 9th objective is the finale whatever anyone wants. Killing the final boss opens
// evac: every vote after that offers evac beside more objectives (overtime), each of which raises a
// Salvage multiplier. Reaching evac wins.
//
// Objectives are area templates (src/data/areas.js) turned into story steps here, with their places
// drawn from the area's tagged slots, so the same objective goes somewhere different each run. The
// sim runs the steps exactly as it runs story steps.
import { ZOMBIES, PERKS } from '../data/zombies.js';
import { MODULES } from '../data/modules/index.js';
import { rollRarity, lootLevel, lootLuck } from '../data/weapons.js';
import { findSlots } from './modules.js';
import { threatScale } from '../data/skills.js';

export const RUN = {
  vote: 10, // seconds to vote; if nobody votes, the left offer
  finaleFrom: 7, // the finale is offered from the 7th objective on...
  finaleForced: 10, // ...and is the only choice for the 10th
  huntChance: 0.15, // a vote offers a hunt of a boss in its home area this often
  danger: 3, // areas this dangerous are "the most dangerous areas" (right offers)
  mult: [1, 1.25, 1.5, 2, 2.5, 3], // Salvage multiplier by overtime links done (provisional)
  points: (tier) => 250 + 100 * (tier - 1),
  xp: (tier) => 100 + 250 * (tier - 1), // per objective: the dangerous areas are where the levels are
};

// How long objectives run: the templates' numbers (src/data/areas*) times these, and their texts
// say the result ({count}, {time}, {limit}). Tuned with npm run budget toward about 2 minutes an
// objective, walking there included.
export const OBJ = {
  defend: 2, // defend timers: the templates' 30-60 s become 60-120 s (playtests found longer relentless)
  overtime: 0.1, // ...and 10% longer for each overtime objective (the first after the finale is +10%)
  limit: 3.5, // time limits (timed station repairs)
  hunt: 3, // kills for a hunt...
  souls: 2, // ...and for a soul collector (only kills inside its circle count)...
  countTeam: 0.35, // ...plus this share for each player past the first
  collect: 2.5, // items to collect (no more than the area has places for)
  // seconds held on each station, solo, plus holdTeam for each player past the first: a team splits
  // up across the stations, so a station's hold grows with the team and the whole step takes about
  // as long either way (a playtest found 3 stations x 24s alone a slog). A time limit between
  // stations grows like a defend timer, plus the extra hold.
  hold: 1.6,
  holdTeam: 0.8,
  escort: 0.6, // escort speed
  trips: 3, // loads a delivery hauls, each from its own pickup (fewer if the area has fewer)
};

// featured rewards: two per offer, on top of points and XP. Bargains come with the economy rethink.
export const REWARDS = {
  point: 'Skill point',
  weapons: 'Weapon cache',
  perk: 'Free perk',
  supplies: 'Supplies',
};

const areaOf = (g, key) => g.world.areas.find((a) => a.key === key);

// the area holding a point (null outside every area)
export function areaAt(world, x, z) {
  return world.areas.find((a) => x >= a.x0 && x < a.x1 && z >= a.z0 && z < a.z1) || null;
}

// where the team is: the area under the living players' middle, else the last objective's
function currentArea(g) {
  const alive = g.players.filter((p) => p.state === 'alive');
  if (alive.length) {
    const x = alive.reduce((s, p) => s + p.x, 0) / alive.length, z = alive.reduce((s, p) => s + p.z, 0) / alive.length;
    const a = areaAt(g.world, x, z);
    if (a) return a;
  }
  return areaOf(g, g.run.area) || g.world.areas[0];
}

// ------------------------------------------------------------------ objectives
// how the objective names a slot: its module's name, or its area's
function placeName(g, s) {
  const m = s.module && g.world.modules.find((q) => q.id === s.module && q.area === s.area);
  const name = m && MODULES[m.key] && MODULES[m.key].name;
  return name || (areaOf(g, s.area) || {}).name || 'the area';
}

// A story step for template t in area a, its places drawn from the area's slots; null if the area
// can't host it (too few slots with the tags it needs).
// "a", "a and b", "a, b and c"
const listOf = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1));

// a template's numbers times OBJ (a boss step's count is how many bosses: left alone)
// ot: which overtime objective this is (1 for the first after the finale), 0 before
function lengthen(step, t, players, ot = 0) {
  const r5 = (v) => Math.round(v / 5) * 5;
  if (t.type === 'defend' || t.type === 'survive') step.time = r5(t.time * OBJ.defend * (1 + OBJ.overtime * ot));
  else if (t.type === 'hunt' || t.type === 'souls') step.count = Math.round(t.count * OBJ[t.type] * (1 + OBJ.countTeam * (players - 1)));
  else if (t.type === 'collect') step.count = Math.round(t.count * OBJ.collect);
  else if (t.type === 'escort') step.speed = +(t.speed * OBJ.escort).toFixed(2);
  else if (t.type === 'activate') {
    step.hold = Math.round(t.hold * (OBJ.hold + OBJ.holdTeam * (players - 1)));
    if (t.timeLimit) step.timeLimit = r5(t.timeLimit * OBJ.limit + (step.hold - t.hold) * t.spots.length);
  }
}

export function makeObjective(g, a, t) {
  const rng = g.rng;
  const slots = (tag) => findSlots(g.world, { tag, area: a.key });
  const pick = (tag, not = []) => {
    // a place of its own: not one already used, and not on top of one
    const c = slots(tag).filter((s) => not.every((n) => Math.hypot(n.x - s.x, n.z - s.z) > 6));
    return c.length ? c[rng.int(0, c.length - 1)] : null;
  };
  const step = { ...t, area: a.key };
  lengthen(step, t, g.players.length, g.run && g.run.phase === 'overtime' ? g.run.links + 1 : 0);
  if (t.type === 'collect') {
    const all = slots(t.spots);
    if (all.length < t.count) return null;
    step.count = Math.min(step.count, all.length);
    step.spots = rng.shuffle([...all]).slice(0, step.count);
  } else if (t.type === 'activate') {
    const chosen = [];
    for (const tag of t.spots) {
      const s = pick(tag, chosen);
      if (!s) return null;
      chosen.push(s);
    }
    step.spots = chosen;
  } else if (t.type === 'deliver') {
    // the drop-off, then a pickup for each trip, all apart from each other
    step.to = pick(t.to);
    if (!step.to) return null;
    step.froms = [];
    for (let i = 0; i < OBJ.trips; i++) {
      const f = pick(t.from, [step.to, ...step.froms]);
      if (!f) break;
      step.froms.push(f);
    }
    if (!step.froms.length) return null;
    step.from = step.froms[0];
    step.trips = step.froms.length;
  } else if (t.type === 'escort') {
    // a start and an end a player can walk between: the drone follows the walking route
    step.from = pick(t.from);
    if (!step.from) return null;
    const ends = rng.shuffle(slots(t.to).filter((s) => Math.hypot(s.x - step.from.x, s.z - step.from.z) > 6));
    step.to = ends.find((s) => g.gridPath(step.from, s));
    if (!step.to) return null;
  } else if (t.spot) {
    step.spot = pick(t.spot);
    if (!step.spot) return null;
  } else if (t.type === 'hunt') {
    // where to send a team that isn't in the area yet
    const here = g.world.slots.filter((s) => s.area === a.key);
    if (!here.length) return null;
    step.goto = here[rng.int(0, here.length - 1)];
  }
  const place = step.spot || (Array.isArray(step.spots) && step.spots[0]) || step.from;
  const fill = (s) =>
    s
      .replaceAll('{place}', place ? placeName(g, place) : a.name)
      .replaceAll('{from}', step.from ? placeName(g, step.from) : '')
      .replaceAll('{to}', step.to ? placeName(g, step.to) : '')
      .replaceAll('{area}', a.name)
      .replaceAll('{boss}', t.zombie ? ZOMBIES[t.zombie].name : '')
      .replaceAll('{places}', Array.isArray(step.spots) ? listOf(step.spots.map((s) => placeName(g, s))) : '')
      .replaceAll('{trips}', step.trips)
      .replaceAll('{count}', step.count)
      .replaceAll('{time}', step.time)
      .replaceAll('{limit}', step.timeLimit);
  step.card = fill(t.card || t.text);
  step.text = fill(t.text);
  return step;
}

// a boss fight in area a: at its boss slot, else somewhere it can be defended or reached
function bossTemplate(g, a, zombie, finale) {
  const spot = [a.boss && a.boss.zombie === zombie && a.boss.spot, 'boss', 'defend', 'pickup'].find((t) => t && findSlots(g.world, { tag: t, area: a.key }).length);
  if (!spot) return null;
  return finale
    ? { id: 'finale', type: 'boss', zombie, spot, afterCalm: true, card: 'Finale: kill {boss}', text: '{boss} is waiting at {place}. Kill it, and the way out opens.' }
    : { id: 'hunt-' + zombie, type: 'boss', zombie, spot, afterCalm: true, card: 'Hunt {boss}', text: '{boss} is loose in {area}. Hunt it down at {place}.' };
}

// two different featured rewards; rich offers (right, hunts) always include a skill point
function drawRewards(g, rich) {
  const pool = g.rng.shuffle(Object.keys(REWARDS).filter((k) => !rich || k !== 'point'));
  return rich ? ['point', pool[0]] : pool.slice(0, 2);
}

// bosses other than the final one: the areas' own, else the map's miniboss, else a brute
function otherBosses(g) {
  const own = g.world.areas.map((a) => a.boss && a.boss.zombie).filter((z) => z && z !== g.run.final.zombie);
  return own.length ? [...new Set(own)] : [g.map.miniboss || 'brute'];
}

// an offer in area a, unlike the ones already in this vote and the objective just done there
function offerIn(g, a, taken, rich) {
  const run = g.run, rng = g.rng;
  // overtime: every third link is a hunt of one of the other bosses
  if (run.phase === 'overtime' && run.links % 3 === 2) {
    const t = bossTemplate(g, a, rng.pick(otherBosses(g)), false);
    const step = t && makeObjective(g, a, t);
    if (step) return { area: a.key, step, rewards: drawRewards(g, true) };
  }
  // now and then, a boss other than the final one in its home area
  if (a.boss && a.boss.zombie !== run.final.zombie && rng() < RUN.huntChance) {
    const t = bossTemplate(g, a, a.boss.zombie, false);
    const step = t && makeObjective(g, a, t);
    if (step) return { area: a.key, step, rewards: drawRewards(g, true) };
  }
  const fresh = (t) => !taken.some((o) => o.area === a.key && o.step.id === t.id) && run.last !== a.key + ':' + t.id;
  for (const t of rng.shuffle(a.objectives.filter(fresh))) {
    const step = makeObjective(g, a, t);
    if (step) return { area: a.key, step, rewards: drawRewards(g, rich) };
  }
  return null;
}

function finaleOffer(g) {
  const { final } = g.run;
  const a = areaOf(g, final.area);
  return { slot: 'finale', area: a.key, step: makeObjective(g, a, bossTemplate(g, a, final.zombie, true)), rewards: [] };
}

// evac: at the final boss's home if it has a way out, else the nearest one. A way out marked
// { only: boss } (Ground Zero's elevator) opens only when that boss was the final one.
function evacOffer(g) {
  const { final } = g.run;
  const all = findSlots(g.world, 'extract').filter((s) => !s.only || s.only === final.zombie);
  const a = areaOf(g, final.area);
  const cx = (a.x0 + a.x1) / 2, cz = (a.z0 + a.z1) / 2;
  const home = all.filter((s) => s.area === final.area);
  const s = home[0] || [...all].sort((p, q) => Math.hypot(p.x - cx, p.z - cz) - Math.hypot(q.x - cx, q.z - cz))[0];
  const step = { id: 'evac', type: 'extract', spot: s, radius: 4, area: s.area };
  step.card = 'Evacuate at ' + placeName(g, s);
  step.text = 'The way out is open. Get everyone to ' + placeName(g, s) + '!';
  return { slot: 'evac', area: s.area, step, rewards: [] };
}

// what this vote offers
export function makeOffers(g) {
  const run = g.run, rng = g.rng, areas = g.world.areas;
  if (run.phase === 'main' && run.n + 1 >= RUN.finaleForced) return [finaleOffer(g)];
  const offers = [];
  const add = (slot, a, rich) => {
    const o = a && offerIn(g, a, offers, rich);
    if (o) offers.push({ slot, ...o });
  };
  const cur = currentArea(g);
  const others = areas.filter((a) => a !== cur);
  add('left', cur);
  const near = cur.neighbours.map((k) => areaOf(g, k)).filter(Boolean);
  add('middle', near.length ? rng.pick(near) : others.length ? rng.pick(others) : cur);
  // the most dangerous areas; a map without any (the farm) uses its most dangerous others
  const danger = others.filter((a) => a.tier >= RUN.danger);
  const top = Math.max(0, ...others.map((a) => a.tier));
  const far = danger.length ? danger : others.filter((a) => a.tier === top);
  add('right', far.length ? rng.pick(far) : cur, true);
  if (run.phase === 'main' && run.n + 1 >= RUN.finaleFrom) offers.push(finaleOffer(g));
  if (run.phase === 'overtime') offers.push(evacOffer(g));
  return offers;
}

// ------------------------------------------------------------------ run flow
// set up a run: the start area, the final boss, and the first vote
export function startRun(g) {
  const { world, rng } = g;
  const low = Math.min(...world.areas.map((a) => a.tier));
  const starts = world.areas.filter((a) => a.tier === low && findSlots(world, { tag: 'spawn', area: a.key }).length);
  const start = starts.length ? rng.pick(starts) : world.areas[0];
  const spawns = findSlots(world, { tag: 'spawn', area: start.key });
  if (spawns.length) g.players.forEach((p, i) => Object.assign(p, { x: spawns[i % spawns.length].x, z: spawns[i % spawns.length].z }));
  // the final boss: one of the areas' own, fought in its home area
  const homes = world.areas.filter((a) => a.boss && bossTemplate(g, a, a.boss.zombie, true));
  const home = homes.length ? rng.pick(homes) : start;
  const final = { zombie: home.boss ? home.boss.zombie : g.map.boss, area: home.key };
  g.run = { area: start.key, n: 0, links: 0, phase: 'main', final, vote: null, offer: null, last: '' };
  openVote(g);
}

function openVote(g) {
  const offers = makeOffers(g);
  if (offers.length === 1) {
    // nothing to choose: the forced finale
    g.emit({ k: 'msg', s: 'No more running', sub: offers[0].step.text });
    return beginOffer(g, offers[0]);
  }
  g.run.vote = { offers, votes: {}, sure: {}, t: RUN.vote };
  g.emit({ k: 'vote' });
}

// player p wants offer i (0-based): the first press picks it, a second press of the same offer
// confirms it. A different offer replaces the pick (and takes back a confirmation).
export function castVote(g, p, i) {
  const v = g.run && g.run.vote;
  if (!v || !(i >= 0 && i < v.offers.length)) return false;
  if (v.votes[p.id] === i) v.sure[p.id] = true;
  else {
    v.votes[p.id] = i;
    delete v.sure[p.id];
  }
  return true;
}

export function updateRun(g, dt) {
  const v = g.run.vote;
  if (!v) return;
  v.t -= dt;
  // it ends early once everyone has confirmed; when time runs out, picks count confirmed or not
  const all = g.players.length > 0 && g.players.every((p) => v.sure[p.id]);
  if (all || v.t <= 0) beginOffer(g, v.offers[winner(g, v)]);
}

// the most votes wins; a tie is drawn among the tied; nobody voting means the left offer
function winner(g, v) {
  const n = v.offers.map(() => 0);
  for (const i of Object.values(v.votes)) n[i]++;
  const best = Math.max(...n);
  if (!best) return 0;
  const tied = n.map((c, i) => (c === best ? i : -1)).filter((i) => i >= 0);
  return tied.length > 1 ? g.rng.pick(tied) : tied[0];
}

function beginOffer(g, offer) {
  const run = g.run;
  run.vote = null;
  run.offer = offer;
  run.area = offer.area;
  if (offer.slot === 'finale') run.phase = 'finale';
  if (offer.slot === 'evac') run.phase = 'evac';
  g.emit({ k: 'msg', s: offer.step.card, sub: (areaOf(g, offer.area) || {}).name || '' });
  g.startRunStep(offer.step);
}

// the current objective is done: rewards, then evac's win, or the next vote
export function runStepDone(g) {
  const run = g.run, offer = run.offer, step = g.step;
  const a = areaOf(g, step.area);
  const tier = a ? a.tier : 1;
  g.stepsDone++;
  for (const p of g.players) {
    g.givePoints(p, RUN.points(tier));
    g.gainXp(p, RUN.xp(tier));
  }
  for (const r of offer.rewards) giveReward(g, r, tier);
  g.emit({ k: 'stepdone', i: g.stepIdx });
  if (run.phase !== 'evac') addScore(g, 'objectives', SCORE.objective * tier, 'Objective');
  if (run.phase === 'evac') {
    addScore(g, 'win', SCORE.win, 'Escaped');
    g.result = 'win';
    g.emit({ k: 'end', r: 'win' });
    return;
  }
  run.last = step.area + ':' + step.id;
  if (run.phase === 'finale') {
    run.phase = 'overtime';
    g.emit({ k: 'msg', s: 'The way out is open', sub: 'Evacuate now, or stay and push your luck' });
  } else if (run.phase === 'overtime') {
    run.links++;
    g.emit({ k: 'mult', m: salvageMult(run) }); // called out on the HUD
  }
  else run.n++;
  g.objectiveDone();
  g.step = null;
  g.ss = null;
  openVote(g);
}

export const salvageMult = (run) => RUN.mult[Math.min(run.links, RUN.mult.length - 1)];

// ------------------------------------------------------------------ Salvage, the run's score
// One team score, banked by every player as Salvage at the end (provisional; the economy gets
// rethought later). Kills by the zombie's points, bosses and minibosses by theirs, objectives by
// their area's tier, and getting out; each times the threat when it's earned (+10% a level) and
// the overtime multiplier.
export const SCORE = { kill: 1 / 20, boss: 1 / 5, objective: 60, win: 500 };
export const SCORE_PARTS = ['kills', 'objectives', 'bosses', 'win'];

export const newScore = () => ({ total: 0, parts: Object.fromEntries(SCORE_PARTS.map((k) => [k, { n: 0, s: 0 }])) });

// add `base` Salvage to `part`, scaled; anything but a kill pops up on the HUD (`why` labels it)
export function addScore(g, part, base, why) {
  const v = base * threatScale(g.threat) * (g.run ? salvageMult(g.run) : 1);
  const p = g.score.parts[part];
  p.n++;
  p.s += v;
  g.score.total += v;
  if (why) g.emit({ k: 'score', n: Math.round(v), why });
  return v;
}

// for the snapshot: the total, then each part's count and Salvage, in SCORE_PARTS order
export const scoreView = (g) => [Math.floor(g.score.total), ...SCORE_PARTS.flatMap((k) => [g.score.parts[k].n, Math.floor(g.score.parts[k].s)])];

function giveReward(g, kind, tier) {
  const live = g.players.filter((p) => p.state !== 'dead');
  if (kind === 'point') {
    for (const p of g.players) p.webPts++;
    g.emit({ k: 'note', p: -1, s: 'Everyone gets a skill point' });
  } else if (kind === 'weapons') {
    // a gun at each survivor's feet, rarer for harder areas and higher threat (at least Uncommon)
    for (const p of g.players.filter((q) => q.state === 'alive')) {
      const rarity = rollRarity(g.rng, lootLuck(tier, g.threat), 1);
      const wid = g.pickGun(rarity, lootLevel(tier, g.threat));
      g.pickups.push({ id: g.nextId++, x: p.x, z: p.z, fx: p.x, fz: p.z, kind: 'weapon', wid, rarity, t: 150 });
    }
    g.emit({ k: 'note', p: -1, s: 'A weapon cache drops for everyone' });
  } else if (kind === 'perk') {
    for (const p of live) {
      const left = Object.keys(PERKS).filter((k) => !p.perks[k]);
      if (left.length) g.givePerk(p, g.rng.pick(left));
    }
    g.emit({ k: 'note', p: -1, s: 'Everyone gets a free perk' });
  } else if (kind === 'supplies') {
    for (const p of live) {
      for (const w of p.weapons) if (w) g.refill(p, w);
      g.addGrenades(p, 9);
      if (p.state === 'alive') p.hp = p.maxHp;
    }
    g.emit({ k: 'note', p: -1, s: 'Supplies: ammo, grenades and health topped up' });
  }
}

// ------------------------------------------------------------------ views
// the vote as the snapshot carries it: offers [slot, area, tier, card, rewards], votes [id, offer,
// confirmed], seconds left
export function voteView(g) {
  const v = g.run && g.run.vote;
  if (!v) return null;
  return {
    o: v.offers.map((o) => {
      const a = areaOf(g, o.area) || {};
      return [o.slot, a.name || '', a.tier || 1, o.step.card, o.rewards.join(',')];
    }),
    v: Object.entries(v.votes).map(([id, i]) => [+id, i, v.sure[id] ? 1 : 0]),
    t: Math.max(0, Math.ceil(v.t)),
  };
}

// run state for the HUD and the end screen: phase, objectives done, overtime links, Salvage
// multiplier, final boss
export function runView(g) {
  const run = g.run;
  return { ph: run.phase, n: run.n, ot: run.links, om: salvageMult(run), fb: ZOMBIES[run.final.zombie].name, fz: run.final.zombie };
}

export const areaName = (g, key) => (areaOf(g, key) || {}).name || '';

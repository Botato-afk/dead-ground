// Authoritative game simulation. Runs on the host (or in solo play) and produces
// snapshots that the renderer / remote clients consume. No DOM or three.js here.
import { WEAPONS, weaponStats, FORGE, FORGE2, FORGE_DMG, FORGE_BOSS, RARITY, rollRarity, lootLevel, lootLuck, gunWeight } from '../data/weapons.js';
import { ZOMBIES, POWERUPS, PERKS } from '../data/zombies.js';
import { MAPS, getMap } from '../data/maps.js';
import { SKILLS, xpForLevel, threatScale } from '../data/skills.js';
import { NODES, ROOT_ID, NODE_INDEX, blockReason, modsFor } from '../data/web.js';
import { CONTAINERS, RESTOCK_CHANCE } from '../data/loot.js';
import { createWorld } from './mapgen.js';
import { findSlots, queryLabel, checkWorld } from './modules.js';
import { startRun, updateRun, castVote, runStepDone, voteView, runView, areaAt, areaName, newScore, addScore, scoreView, SCORE } from './run.js';
import { FlowField } from './flowfield.js';
import { mulberry32 } from './rng.js';
import { moveCircle, cellBlocked, bulletBlocked, circleBlocked, rayGrid, hasLOS, rayCircle, wallCells, clearPath, aimClamp, lobVelocity } from './physics.js';

export { MAPS, getMap, createWorld, mulberry32, findSlots, checkWorld };
export { MODULES } from '../data/modules/index.js';
export { AREAS } from '../data/areas.js';
export { RUN, REWARDS, OBJ, makeObjective, areaAt, SCORE, SCORE_PARTS } from './run.js';
export { WEAPONS, LOOT, lootLevel, lootLuck, gunWeight, rollRarity } from '../data/weapons.js';
export { threatScale } from '../data/skills.js';
export * as WEB from '../data/web.js';
export { SKILLS, SKILL_IDS, xpForLevel, XP_CURVE } from '../data/skills.js';
export { quickPickOffer, laneOf, botPick, autoAllocate } from './webfx.js'; // level-up cards (client and bots)
export { cullSnapshot, expandSnapshot, outOfReach, CULL_R } from './netsnap.js'; // what guests are sent
export const ZTYPES = Object.keys(ZOMBIES);
export const WIDS = Object.keys(WEAPONS);
const PLAYER_R = 0.4;
const BASE_SPEED = 5.4;
// regular zombies never outrun a walking player, however late the round (screamer buffs aside)
const ZOMBIE_SPEED_CAP = BASE_SPEED * 0.9;
// weapon stats with a player's reserve-ammo bonus: stats object -> (multiplier -> stats)
const WSTAT_CACHE = new WeakMap();
const STATE_CODE = { alive: 0, down: 1, dead: 2 };
// after a hit a player can't be hurt again for this long (and blinks): a few zombies at once wear
// you down instead of shredding you in a blink
export const HIT_IFRAMES = 0.5;
// Field Repairs (Sparks): a shield for you and allies near your turrets
export const FIELD_REPAIRS = { r: 4, burst: 15, rate: 3, cap: 30 };
// a finished objective blasts away the zombies within r of the team (bosses and mini-bosses stay),
// so the vote and the calm after it start quiet. No points, XP or Salvage for them.
export const KABOOM = { r: 30 };
// Precision Strike (Rook signature): charges held, damage of a shell times dmg, seconds from the
// call to the hit (the barrage takes 1), and the recharge of each charge
// Forward Observer: how far a shell steers to land on a zombie
export const SPOTTER_R = 3;
export const PRECISION = { charges: 3, dmg: 3, delay: 0.3, recharge: 9 };
// Drone Mode: a drone holds still while its owner stays within leash, and trails after them once
// they go further, settling back at settle. Drones keep gap apart (and owner from you), pushed apart
// softly rather than snapped. speed is its top speed as a multiple of its owner's.
export const DRONE = { leash: 5, settle: 3.5, gap: 4, owner: 2, speed: 1.35, accel: 6 };
// a kill can drop a magazine: min chance with the killer's gun full, rising to max as it runs dry
// (magazine plus reserve, of their most). It refills the magazine of whoever picks it up and adds
// one to their reserve, and lies there for life seconds.
export const AMMO_DROP = { min: 0.02, max: 0.15, life: 20 };
// co-op XP for a teammate's kill: the base share far away, all of it within full metres. A kill's
// XP is first divided by 1 + split per player past the first: a team kills more (objectives ask
// for more kills, more zombies come), and a run should level about as fast solo as in co-op.
export const TEAM_XP = { base: 0.25, full: 12, fade: 48, split: 0.3 };
// kill XP by the danger tier of the area the kill is in (index = tier): the dangerous areas are
// where you level, so voting for them pays (on maps without areas, tier 1)
export const AREA_XP = [1, 1, 1.1, 1.8, 2.2];
// Threat: how dangerous the run is right now (docs/progression-design.md). It rises a step with
// every objective done and creeps up over time, so waiting around isn't free. It replaces rounds:
// zombies come continuously, objectives with a horde push harder, a roaming pack turns up every so
// often, and after each objective there's a short calm before the spawning picks up again.
//   creep        threat per minute (endless has no objectives, so it creeps faster)
//   calm         seconds without spawns after an objective (firstCalm at the start of a run)
//   ambient      share of the spawn cap filled while nothing is pushing (hordes and packs fill it all)
//   roam / pack  seconds between roaming packs, and a pack's size as a share of an old round's count
//   respawn      seconds a player who gave up waits, at most (an objective done brings them back sooner)
//   giveUp       seconds a downed player holds E to give up
export const THREAT = {
  start: 1, step: 0.75, creep: 0.25,
  calm: 15, firstCalm: 8, ambient: 0.75, roam: [75, 120], pack: 0.35,
  respawn: 60, giveUp: 2,
};
// downed players crawl at this share of their walking speed
export const CRAWL = 0.25;
// A slot query nothing matches throws in dev builds and tests; a release build logs it and falls back to
// the first player spawn instead of crashing a run.
const STRICT_SLOTS = typeof __HARNESS__ === 'undefined' || __HARNESS__;
const FIELD_SLICE = 3000; // path-field cells expanded per tick (a full rebuild takes a few ticks)
// How far (in path cost, about metres) the zombies' path field reaches from the living players.
// A rebuild then touches about as many cells as a whole 128 m map did, whatever the map size.
// Zombies beyond it walk straight at their target; spawns are within 42. One left outside it for
// LOST_TIME seconds (players outran it, as they can) climbs back out of the ground near them.
export const FIELD_RANGE = 56;
const LOST_TIME = 4;
// upgrade machine: price of the nth purchase (per player) is SHOP_COST + n * SHOP_STEP
const SHOP_COST = 1500, SHOP_STEP = 1000;
const NO_ARMOR = new Set(['explosive', 'gunblast', 'ability', 'chain']);
// damage kinds that count as kills with the gun in hand (for the second forge level)
const GUN_KILLS = new Set(['bullet', 'fire', 'burn', 'chain', 'gunblast']);
// your lightning: Volt's ability hits and arcs (Short Circuit, Conductive)
const LIGHTNING = new Set(['ability', 'arc']);
// the Zone tag: healing field, napalm / burning ground, static field
const ZONE_KINDS = new Set(['heal', 'napalm', 'static']);
const ZSTATE = { rise: 0, move: 1, attack: 2, windup: 3, charge: 4, leap: 5, stun: 6, drain: 2 };
const BOX_COST = 950;
const BOX_MOVES = [4, 8]; // the mystery box moves after this many uses (random, inclusive)
const ZOMBIE_COUNT = 1.62; // zombies per round, relative to the base formula
const MAX_GRENADES = 3; // grenade cap before web bonuses (Grenade Belt, Deep Pockets)
const NO_MODS = Object.freeze({});
const NO_FX = new Set();
// Timed zombie effects from the skill web, one entry per source: { [source]: { amt, t } }.
// Counts every entry down and returns them combined (slows: the strongest; marks: the sum),
// so the same source refreshes instead of stacking with itself.
function tickEffects(fx, dt, combine) {
  let out = 0, any = false;
  for (const k in fx) {
    const e = fx[k];
    e.t -= dt;
    if (e.t <= 0) delete fx[k];
    else {
      out = any ? combine(out, e.amt) : e.amt;
      any = true;
    }
  }
  return out;
}
// distance from (x,z) to the nearest cell of structure s (0 when inside it)
function cellDist(s, x, z) {
  // a drone has no cell: it counts as one cell's worth of space around where it hovers
  if (!s.cells.length) return Math.max(0, Math.hypot(s.x - x, s.z - z) - 0.5);
  let best = Infinity;
  for (const [cx, cz] of s.cells) {
    const dx = Math.max(cx - x, 0, x - cx - 1), dz = Math.max(cz - z, 0, z - cz - 1);
    const d = Math.hypot(dx, dz);
    if (d < best) best = d;
  }
  return best;
}
// Sandbag Ring (Brick sidegrade): the cells of the ring Barricade builds around grid cell (cx,cz)
export function sandbagCells(cx, cz) {
  const out = [];
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      // four short sides two cells out, corners left open so nobody is sealed in
      if (Math.max(Math.abs(dx), Math.abs(dz)) === 2 && !(Math.abs(dx) === 2 && Math.abs(dz) === 2)) out.push([cx + dx, cz + dz]);
    }
  }
  return out;
}
const NO_AURA = Object.freeze({ dmgTaken: 0, reload: 0, regen: 0, weaponDmg: 0, fireRate: 0 });
// distance from (px,pz) to the segment (ax,az)-(bx,bz)
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
// held web nodes as indices (the hub is implied), for the snapshot
const webWire = (web) => [...web].filter((id) => id !== 'hub').map((id) => NODE_INDEX.get(id));
const BOSS_CD = {
  charge: 7, slam: 4, throw: 5, volley: 5.5, summon: 15, teleport: 7, shockwave: 9, leap: 6,
  sweep: 3.5, hook: 7, bile: 8, devour: 14, barrage: 9, rally: 12, eggs: 11, mirror: 13, drain: 10,
};
const BOSS_WINDUP = { slam: 0.8, charge: 0.9, summon: 1.0, sweep: 0.75, hook: 0.55, bile: 0.7, devour: 1.0, barrage: 0.9, rally: 0.6, eggs: 0.8, mirror: 0.5, drain: 0.4 };

const LOOT_REACH = 1.15, LOOT_REACH_GROUND = 1.9; // from a container's edge / from loot lying on the ground
const KNIFE_DMG = 130; // knife hit at round 1, before damage bonuses
const LEVEL_HP = 5; // max health gained per level up
const TELEPORT_MIN = 5.5; // closest a teleporting zombie or boss lands to its target
const dist2 = (ax, az, bx, bz) => (ax - bx) * (ax - bx) + (az - bz) * (az - bz);
const r2 = (v) => Math.round(v * 100) / 100; // snapshot rounding
// what hurt a player, for telemetry: a zombie's type (a boss by name), or a label
const srcName = (s) => (!s ? '' : typeof s === 'string' ? s : s.def ? (s.boss || s.mini ? s.def.name : s.type) : 'other');
// a rising zombie can't be hit until it is mostly out of the ground (rise time left <= 0.8 s)
const canHit = (z) => !(z.state === 'rise' && z.t > 0.8);
const angDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

// Folds one input's press actions into a pending set. Swap presses add up (each one toggles);
// skill-web picks (alloc: node ids) queue up so two quick picks in one send both land;
// a later slot replaces an earlier one, and a slot press cancels queued swaps.
export function mergeActs(into, acts) {
  if (!acts) return;
  for (const k in acts) {
    const v = acts[k];
    if (!v) continue;
    if (k === 'swap') into.swap = (into.swap | 0) + (v | 0 || 1);
    else if (k === 'alloc') into.alloc = (into.alloc || []).concat(Array.isArray(v) ? v : [v]).slice(0, 8);
    else into[k] = v;
  }
  if (acts.slot && !acts.swap) delete into.swap;
}

// weapon slot (0/1) a player ends on after this tick's slot/swap presses
export function swapTarget(cur, acts) {
  let w = acts.slot ? acts.slot - 1 : cur;
  if ((acts.swap | 0) % 2) w = 1 - w;
  return w;
}

// Shared with clients for local movement prediction.
export function playerSpeed(p, weaponId) {
  const w = WEAPONS[weaponId];
  let s = BASE_SPEED * (w && w.moveMult ? w.moveMult : 1);
  if (p.perks && p.perks.swift) s *= 1.15;
  const mods = p.mods || NO_MODS;
  if (mods.moveSpeed) s *= 1 + mods.moveSpeed;
  if (p.spdBuff) s *= 1 + p.spdBuff; // Arc Leap
  return s;
}

export function stepMovement(world, sgrid, p, input, dt, speed) {
  let mx = input.mx || 0, mz = input.mz || 0;
  const l = Math.hypot(mx, mz);
  if (l > 1) {
    mx /= l;
    mz /= l;
  }
  moveCircle(world, sgrid, p, mx * speed * dt, mz * speed * dt, PLAYER_R);
  p.moving = l > 0.1;
}

export class Game {
  // map: a map definition to play instead of map `mapId` (tests build variants of a map).
  // mode: 'run' (the game: src/game/run.js), or 'sandbox' for tests and harnesses: no objectives,
  // no bosses but the ones a test spawns, the threat wherever the test puts it.
  constructor({ mapId = 1, map, mode = 'run', seed = 1, players }) {
    if (mode !== 'run' && mode !== 'sandbox') throw new Error(`unknown mode '${mode}'`);
    this.map = map || getMap(mapId);
    this.tele = null; // telemetry callback (type, data), see tlog
    this.mode = mode;
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.world = createWorld(this.map);
    const { W, H } = this.world;
    this.sgrid = new Int32Array(W * H);
    this.field = new FlowField(this.world);
    this.fieldT = 0;
    this.time = 0;
    this.nextId = 1;
    this.players = [];
    this.zombies = [];
    this.projs = [];
    this.structs = [];
    this.pickups = [];
    this.hazards = [];
    this.strikes = [];
    this.events = [];
    this.weaponPool = Object.keys(WEAPONS).filter((w) => w !== 'pistol'); // anything can drop anywhere (see LOOT)
    this.threat = THREAT.start;
    this.threatStep = Math.floor(this.threat); // the last whole level reached (onThreatStep)
    this.creep = THREAT.creep;
    this.calmT = THREAT.firstCalm;
    this.objN = 0; // objectives done, what "once per objective" counts
    this.spawnT = 0;
    this.roamT = THREAT.roam[1];
    this.pack = 0; // zombies left in a roaming pack
    this.maxAlive = 24;
    this.powerupsThisStep = 0;
    this.instakill = 0;
    this.double = 0;
    this.result = null;
    this.stepsDone = 0;
    this.totalKills = 0;
    this.score = newScore(); // Salvage, the run's score (run.js)
    this.forgeJob = null; // gun in a forge: { pid, w, t, at } (t counts down; 0 = ready to collect; at: which forge)
    this.box = { spot: 0, state: 'idle', t: 0, user: -1, wid: '', rarity: 0, uses: 0, movesAt: this.rng.int(...BOX_MOVES) };
    if (this.world.spots.box.length) this.box.spot = this.rng.int(0, this.world.spots.box.length - 1);
    players.forEach((pp, i) => this.addPlayer(pp, i));
    this.containers = this.world.spots.loot.map((s, i) => ({ id: i, x: s.x, z: s.z, box: s.box, kind: s.kind, full: true, prog: 0 }));
    // a run (src/game/run.js) builds its objective steps as it goes
    if (mode === 'run' && !this.world.areas.length) throw new Error(`${this.map.name} has no areas to run`);
    this.story = mode === 'run' ? { steps: [] } : null;
    this.run = null;
    this.stepIdx = -1;
    this.step = null;
    this.ss = null;
    if (mode === 'run') startRun(this);
    this.emit({ k: 'msg', s: this.map.name, sub: mode === 'run' ? 'Vote for your first objective' : 'Sandbox' });
  }

  get n() {
    return Math.max(1, this.players.length);
  }

  emit(e) {
    this.events.push(e);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ------------------------------------------------------------ players
  addPlayer(pp, i = this.players.length) {
    const sp = this.world.spots.playerSpawn[i % this.world.spots.playerSpawn.length];
    const p = {
      id: pp.id,
      name: pp.name || 'Player',
      // look only: 'survivor' until the first level-up picks a starting skill
      char: 'survivor',
      x: sp.x,
      z: sp.z,
      ang: -Math.PI / 2,
      r: PLAYER_R,
      ally: true, // walks through Gatehouse gates
      aura: NO_AURA, // web bonuses from where you stand, worked out each tick (updateAuras)
      baseMaxHp: 100,
      hp: 0,
      maxHp: 0,
      state: 'alive',
      bleed: 0,
      revive: 0,
      weapons: [this.makeWeapon('pistol'), null],
      cur: 0,
      reloadT: 0,
      fireCd: 0,
      meleeCd: 0,
      abilityCd: 0,
      shield: 0,
      shopBuys: 0,
      charges: 0,
      maxCharges: 0,
      grenades: 2,
      perks: {},
      points: 500,
      earned: 0,
      kills: 0,
      downs: 0,
      revives: 0,
      moving: false,
      lastHurt: -10,
      invuln: 0,
      iframe: 0, // hit I-frames (HIT_IFRAMES), apart from invuln so steady drains and burns go on
      tp: 1,
      burnT: 0,
      burnDps: 0,
      prompt: '',
      promptProg: -1,
      input: { mx: 0, mz: 0, ax: sp.x, az: sp.z - 5, fire: false, use: false },
      acts: {},
      interact: null,
      emptyT: 0,
      xp: 0,
      rank: 1,
      // skill web: the starting skill (null until picked), the nodes held, unspent points,
      // the summed stat bonuses and the set of behaviours those nodes switch on
      skill: null,
      web: new Set(['hub']),
      webPts: 0,
      mods: {},
      fx: new Set(),
    };
    p.maxHp = p.baseMaxHp;
    p.hp = p.maxHp;
    this.players.push(p);
    // tests and harnesses can start a player with a skill (and spare points) already in hand
    if (pp.skill && ROOT_ID[pp.skill]) {
      p.webPts += 1 + (pp.points | 0);
      this.allocate(p, ROOT_ID[pp.skill]);
    }
    return p;
  }

  removePlayer(id) {
    const i = this.players.findIndex((p) => p.id === id);
    if (i >= 0) {
      const p = this.players[i];
      this.players.splice(i, 1);
      for (const s of [...this.structs]) if (s.owner === id) this.destroyStruct(s, false);
      this.emit({ k: 'msg', s: p.name + ' left the game' });
    }
  }

  // guns that can come in `rarity` (some only exist at Rare / Epic and up)
  gunsFor(rarity) {
    return this.weaponPool.filter((w) => (WEAPONS[w].minRarity || 0) <= rarity);
  }

  // a gun of `rarity` drawn by the loot formula at loot level L (weapons.js LOOT); skip(w) leaves
  // guns out while any others remain
  pickGun(rarity, L, skip) {
    let pool = this.gunsFor(rarity);
    if (skip && pool.some((w) => !skip(w))) pool = pool.filter((w) => !skip(w));
    return pool.length ? this.rng.weighted(pool, (w) => gunWeight(w, L)) : 'pistol';
  }

  // the danger tier of the area at (x, z): 1 where there are no areas (test maps)
  tierAt(x, z) {
    const a = this.world.areas.length ? areaAt(this.world, x, z) : null;
    return (a && a.tier) || 1;
  }

  makeWeapon(id, forged = 0, rarity = 0) {
    forged = +forged || 0; // forge level 0 / 1 / 2 (booleans accepted); indexes the forge tables
    rarity = Math.max(rarity, WEAPONS[id].minRarity || 0);
    const st = weaponStats(id, forged, rarity);
    return { id, forged, rarity, mag: st.mag, reserve: st.reserve };
  }

  // weapon stats for a specific player (rarity + forge + level-up bonuses)
  // (called every frame, so reserve-boosted variants are cached per stats object and multiplier)
  wstat(p, w) {
    const st = weaponStats(w.id, w.forged, w.rarity || 0);
    const mult = 1 + (p.mods.reserve || 0);
    if (mult === 1) return st;
    let byMult = WSTAT_CACHE.get(st);
    if (!byMult) WSTAT_CACHE.set(st, (byMult = new Map()));
    let out = byMult.get(mult);
    if (!out) byMult.set(mult, (out = { ...st, reserve: Math.round(st.reserve * mult) }));
    return out;
  }

  maxGrenades(p) {
    return MAX_GRENADES + ((p && p.mods.maxGrenades) || 0);
  }

  addGrenades(p, n) {
    p.grenades = Math.min(this.maxGrenades(p), p.grenades + n);
  }

  playerById(id) {
    return this.players.find((q) => q.id === id);
  }

  setInput(pid, input) {
    const p = this.playerById(pid);
    if (!p) return;
    mergeActs(p.acts, input.acts);
    p.input = input;
  }

  // ------------------------------------------------------------ XP / level ups
  // Co-op XP: what teammate q gets for zombie z, worth xp, killed by someone else (or by nothing, a
  // barrel say). Fighting together pays: full XP within TEAM_XP.full of the kill (about half a
  // screen's height), fading to the base share by TEAM_XP.fade (about two screens' width), so
  // drifting off to one side of a skirmish still counts.
  // Measure with `npm run budget` against the 12 / 24 / 32 point targets.
  teamXp(xp, q, z) {
    const { base, full, fade } = TEAM_XP;
    const d = Math.hypot(q.x - z.x, q.z - z.z);
    const share = d <= full ? 1 : d >= fade ? base : 1 - ((1 - base) * (d - full)) / (fade - full);
    return Math.round(xp * share);
  }

  gainXp(p, amount) {
    if (!p) return;
    p.xp += amount;
    while (p.xp >= xpForLevel(p.rank)) {
      p.xp -= xpForLevel(p.rank);
      p.rank++;
      // every level makes you a little tougher
      p.baseMaxHp += LEVEL_HP;
      p.maxHp += LEVEL_HP;
      p.hp += LEVEL_HP;
      // and gives one skill-web point (the first one picks your starting skill)
      p.webPts++;
      this.emit({ k: 'levelup', p: p.id, r: p.rank, x: p.x, z: p.z });
    }
  }

  // ------------------------------------------------------------ skill web
  // Spend a point on node `id`. The rules (sector walls, pick-one groups, connection, built
  // or not) live in web.js so the client can show the same answers. Returns true if taken.
  allocate(p, id) {
    if (typeof id !== 'string' || blockReason(p.web, p.skill, p.webPts, id)) return false;
    const node = NODES.get(id);
    p.webPts--;
    p.web.add(id);
    p.webWire = null; // the snapshot's copy is rebuilt on next send
    if (node.root) {
      p.skill = node.root;
      p.char = node.root;
    }
    const before = p.mods, chargesBefore = p.maxCharges;
    this.recomputeWeb(p);
    // one-off effects of a stat changing
    const hp = (p.mods.maxHp || 0) - (before.maxHp || 0);
    if (hp) {
      p.baseMaxHp += hp;
      p.maxHp += hp;
      p.hp += hp;
    }
    // (from a minor's +charges or a big node's: Tempest, Air Superiority, Precision Strike)
    const extra = p.maxCharges - chargesBefore;
    if (node.root) {
      p.charges = p.maxCharges;
      p.abilityCd = 0;
    } else if (extra > 0) {
      // a new charge slot arrives full
      p.charges = Math.min(p.maxCharges, p.charges + extra);
    }
    this.emit({ k: 'node', p: p.id, id, x: p.x, z: p.z });
    if (this.tele) this.tlog('pick', { p: p.id, id, name: node.name, left: p.webPts });
    return true;
  }

  // Sum every held node's stat bonuses (plus the starting skill's built-in passive) and collect
  // the behaviours they switch on. Called whenever the web changes.
  recomputeWeb(p) {
    const mods = modsFor(p.skill, p.web);
    p.mods = mods;
    p.fx = new Set();
    for (const id of p.web) {
      const fx = NODES.get(id).fx;
      if (fx) p.fx.add(fx);
    }
    const extra = (p.fx.has('tempest') || p.fx.has('airSuperiority') ? 1 : 0) + (p.fx.has('precisionStrike') ? PRECISION.charges - 1 : 0);
    p.maxCharges = p.skill ? SKILLS[p.skill].base.charges + (mods.charges || 0) + extra : 0;
  }

  // the starting skill's numbers after web bonuses (wave scaling is applied where they are used)
  abilityStats(p) {
    const st = { ...SKILLS[p.skill].base };
    // Brick's wall shape nodes (only a Brick run can hold them)
    if (p.fx.has('steelWalls')) Object.assign(st, { wallHp: 600, length: 5, steel: true });
    if (p.fx.has('spikedBarricades')) st.spikes = 26;
    if (p.fx.has('longLine')) st.length *= 2;
    if (p.fx.has('fortress')) st.maxWalls += 2;
    // Sparks' turret nodes
    if (p.fx.has('explosiveRounds')) st.explosive = true;
    if (p.fx.has('flameSentry')) Object.assign(st, { flame: true, range: 6 });
    if (p.fx.has('railSentry')) Object.assign(st, { rail: true, rate: 1 / 1.2, damage: st.damage * 4 });
    if (p.fx.has('droneMode')) Object.assign(st, { drone: true, damage: st.damage * 0.7 });
    if (p.fx.has('emplacement')) st.maxTurrets = 1;
    if (p.fx.has('sentryNetwork')) st.maxTurrets += 1;
    // Rook's strike nodes
    if (p.fx.has('napalm')) Object.assign(st, { shells: st.shells + 2, napalm: true });
    // Mags' bag nodes
    if (p.fx.has('magRefill')) st.mags = true;
    if (p.fx.has('fieldRations')) Object.assign(st, { heal: 35, shield: 25 });
    if (p.fx.has('grenadeCrate')) st.grenades += 1;
    // Precision Strike: a quick-fire cannon, one fast heavy shell per charge
    if (p.fx.has('precisionStrike')) Object.assign(st, { shells: 1, damage: st.damage * PRECISION.dmg, spread: 0, delay: PRECISION.delay, cooldown: PRECISION.recharge });
    // Doc's field nodes
    if (p.fx.has('sanctuary')) Object.assign(st, { heal: 85, invuln: 1.5 });
    if (p.fx.has('grandField')) Object.assign(st, { radius: st.radius * 1.4, zone: st.zone * 2 });
    if (p.fx.has('antiseptic')) st.zoneDamage *= 2;
    if (p.fx.has('fieldAura')) st.follow = true;
    if (p.fx.has('thrownField')) st.thrown = true;
    // written as p.mods.x throughout so test/webtest.mjs can find every stat the sim reads
    st.cooldown /= 1 + (p.mods.recharge || 0);
    const dmg = 1 + (p.mods.abilityDmg || 0), hp = 1 + (p.mods.structHp || 0), area = 1 + (p.mods.area || 0), heal = 1 + (p.mods.healing || 0);
    if (st.damage) st.damage *= dmg;
    if (st.zoneDamage) st.zoneDamage *= dmg;
    if (st.wallHp) st.wallHp *= hp;
    if (st.hp) st.hp *= hp;
    if (st.spikes) st.spikes *= 1 + (p.mods.spikeDmg || 0);
    if (st.duration) st.duration += p.mods.duration || 0; // turret life
    if (st.zone) st.zone += p.mods.duration || 0; // healing field
    if (st.life) st.life += p.mods.duration || 0; // supply bags
    if (st.radius) st.radius *= area;
    if (st.spread) st.spread *= area;
    if (st.range) st.range *= 1 + (p.mods.range || 0);
    if (p.fx.has('emplacement')) {
      st.duration *= 3;
      st.hp *= 2;
    }
    if (st.chains) st.chains += p.mods.chains || 0;
    if (st.stun) st.stun += p.mods.stun || 0;
    if (st.shells) st.shells += p.mods.shells || 0;
    if (st.heal) st.heal *= heal;
    if (st.zoneHeal) st.zoneHeal *= heal;
    return st;
  }

  // Web bonuses that depend on where players stand, worked out once a tick: Cover, Sentry Duty and
  // Rally Point (near a Brick's walls), Hold the Line (near its holder), Shoulder to Shoulder (allies
  // nearby), Footing (touching a wall) and Hold Position (standing still by your own wall).
  updateAuras(dt) {
    const ps = this.players;
    for (const q of ps) {
      const moved = Math.hypot(q.x - (q.lastX ?? q.x), q.z - (q.lastZ ?? q.z));
      q.lastX = q.x;
      q.lastZ = q.z;
      q.stillT = moved < 0.01 ? (q.stillT || 0) + dt : 0;
      q.moveT = moved >= 0.01 ? (q.moveT || 0) + dt : 0; // sprinting: moving for 1s without stopping
      // Arc Leap, Runner, Adrenaline, Second Wind: speed the client predicts too (sent as sb)
      const b = q.buffs;
      q.spdBuff = b ? (b.arcLeap > this.time ? 0.15 : 0) + (b.runner > this.time ? 0.1 : 0) + (b.adrenaline > this.time ? 0.2 : 0) + (b.secondWind > this.time ? 0.3 : 0) : 0;
      if (q.state !== 'alive') {
        q.aura = NO_AURA;
        continue;
      }
      const a = { dmgTaken: 0, reload: 0, regen: 0, weaponDmg: 0, fireRate: 0 };
      for (const o of ps) {
        const d = Math.hypot(o.x - q.x, o.z - q.z);
        if (o !== q && o.state === 'alive' && d <= 4 && q.fx.has('shoulderToShoulder')) a.dmgTaken += 0.05;
        if (!o.fx.size) continue;
        if (o.fx.has('holdTheLine') && o.state === 'alive' && d <= 6) a.dmgTaken += 0.08;
        if (o.fx.has('lifeline') && o.tether === q.id && o.state === 'alive') a.dmgTaken += 0.15;
        if (o.fx.has('ammoFeed') && this.nearTurret(o, q.x, q.z, 4)) a.reload += 0.25;
        if (o.fx.has('coveringFire') && o.coverUntil > this.time && o.state === 'alive' && d <= 10) a.weaponDmg += 0.2;
        if (o !== q && o.state === 'alive' && d <= 6) {
          if (o.fx.has('cheer')) a.reload += 0.05;
          if (o.fx.has('morale')) {
            a.reload += 0.1;
            a.fireRate += 0.1;
          }
        }
        if (!(o.fx.has('cover') || o.fx.has('sentryDuty') || o.fx.has('rallyPoint')) || !this.nearWall(o, q.x, q.z, 3)) continue;
        if (o.fx.has('cover')) a.dmgTaken += 0.2;
        if (o.fx.has('sentryDuty')) a.reload += 0.1;
        if (o.fx.has('rallyPoint')) a.regen += 1;
      }
      if (q.fx.has('footing') && this.structs.some((s) => s.kind === 'wall' && cellDist(s, q.x, q.z) <= q.r + 0.15)) a.dmgTaken += 0.05;
      if (q.fx.has('holdPosition') && q.stillT >= 1 && this.nearWall(q, q.x, q.z, 3)) {
        a.weaponDmg += 0.15;
        a.reload += 0.15;
      }
      // short buffs from placing a turret (Spin Up, Hot Swap)
      if (q.buffs) {
        if (q.buffs.spinUp > this.time) a.fireRate += 0.25;
        if (q.buffs.hotSwap > this.time) a.reload += 0.1;
      }
      if (q.fx.has('afterimage') && this.time - (q.blinkT ?? -9) < 2) a.dmgTaken += 0.15;
      if (q.fx.has('suppressiveFire') && q.fireHeld >= 2) a.fireRate += 0.2;
      if (q.buffs) {
        if (q.buffs.hotBrass > this.time) a.fireRate += 0.2;
        if (q.buffs.dangerPay > this.time) a.weaponDmg += 0.1;
        if (q.buffs.qmCut > this.time) a.weaponDmg += 0.1;
        if (q.buffs.adrenaline > this.time) a.fireRate += 0.2;
        if (q.buffs.linger > this.time) a.regen += 3; // Lingering Care
      }
      if (a.regen && q.hp < q.maxHp) q.hp = Math.min(q.maxHp, q.hp + a.regen * dt);
      q.aura = a;
    }
  }

  // is (x,z) within r of one of player o's turrets?
  nearTurret(o, x, z, r) {
    for (const s of this.structs) if (s.kind === 'turret' && s.owner === o.id && dist2(s.x, s.z, x, z) <= r * r) return true;
    return false;
  }

  // is (x,z) within r of one of player o's walls?
  nearWall(o, x, z, r) {
    for (const s of this.structs) if (s.kind === 'wall' && s.owner === o.id && cellDist(s, x, z) <= r) return true;
    return false;
  }

  // Give back `frac` of a charge: the recharge running now jumps ahead by that share of a full one,
  // finishing charges as it goes (Foreman, Rubble Field, Scrap Recovery).
  refundCharge(p, frac) {
    if (!p.skill || p.charges >= p.maxCharges) return;
    const cd = this.abilityStats(p).cooldown;
    if (p.abilityCd <= 0) p.abilityCd = cd;
    p.abilityMax = cd;
    p.abilityCd -= frac * cd;
    while (p.abilityCd <= 0 && p.charges < p.maxCharges) {
      p.charges++;
      p.abilityCd += cd;
    }
    if (p.charges >= p.maxCharges) p.abilityCd = 0;
  }

  // ------------------------------------------------------------ main loop
  update(dt) {
    if (this.result) return;
    this.time += dt;
    if (this.instakill > 0) this.instakill -= dt;
    if (this.double > 0) this.double -= dt;
    this.updateAuras(dt);
    for (const p of this.players) this.updatePlayer(p, dt);
    // the zombies' path field is rebuilt 4 times a second, a slice per tick (the first one at once)
    this.fieldT -= dt;
    if (this.fieldT <= 0 && !this.field.busy) {
      this.fieldT = 0.25;
      const src = this.players.filter((p) => p.state === 'alive');
      if (src.length) this.field.begin(src, this.sgrid, FIELD_RANGE);
    }
    this.field.run(this.field.ready ? FIELD_SLICE : Infinity);
    this.updateThreat(dt);
    this.updateSpawns(dt);
    this.updateZombies(dt);
    this.updateProjectiles(dt);
    this.updateStructs(dt);
    this.updateHazards(dt);
    this.updateStrikes(dt);
    this.updatePickups(dt);
    this.updateBox(dt);
    this.updateForge(dt);
    if (this.run) updateRun(this, dt);
    if (this.story) this.updateStory(dt);
    if (this.players.length && !this.players.some((p) => p.state === 'alive' || p.selfRevive)) {
      this.result = 'lose';
      this.emit({ k: 'end', r: 'lose' });
    }
  }

  // ------------------------------------------------------------ downed and dead
  // a downed player drags themselves along (zombies ignore downed players)
  crawl(p, input, dt) {
    if (input.px !== undefined) {
      if (Number.isFinite(input.px) && Number.isFinite(input.pz) && (input.tp === undefined || input.tp === p.tp)) {
        p.x = Math.max(1, Math.min(this.world.W - 1, input.px));
        p.z = Math.max(1, Math.min(this.world.H - 1, input.pz));
      }
    } else {
      stepMovement(this.world, this.sgrid, p, input, dt, playerSpeed(p, this.curWeapon(p).id) * CRAWL);
    }
    if (Number.isFinite(input.ax) && Number.isFinite(input.az)) p.ang = Math.atan2(input.az - p.z, input.ax - p.x);
  }

  giveUpPlayer(p) {
    p.state = 'dead';
    p.deadAt = this.time;
    p.giveUp = 0;
    p.revive = 0;
    this.emit({ k: 'msg', s: p.name + ' gave up', sub: 'Back when this objective is done, or within ' + THREAT.respawn + 's' });
  }

  // back in the fight, between the living players, with a gun that fits the threat
  respawnPlayer(p) {
    const alive = this.players.filter((q) => q.state === 'alive');
    if (!alive.length) return false;
    const cx = alive.reduce((a, q) => a + q.x, 0) / alive.length, cz = alive.reduce((a, q) => a + q.z, 0) / alive.length;
    let at = null;
    // a ring around the team's middle, a step out so nobody lands on a teammate
    for (let r = 1.5; r <= 12 && !at; r += 1.5) {
      for (let k = 0; k < 12; k++) {
        const x = cx + Math.cos((k / 12) * Math.PI * 2) * r, z = cz + Math.sin((k / 12) * Math.PI * 2) * r;
        if (!circleBlocked(this.world, this.sgrid, x, z, PLAYER_R + 0.1, true)) {
          at = { x, z };
          break;
        }
      }
    }
    at = at || { x: alive[0].x, z: alive[0].z };
    p.state = 'alive';
    p.x = at.x;
    p.z = at.z;
    p.tp++;
    // perks went when they went down; max health from levels and the web stays
    p.hp = p.maxHp = p.baseMaxHp;
    const w = this.respawnGun();
    w.reserve = this.wstat(p, w).reserve;
    p.weapons = [w, null];
    p.cur = 0;
    p.reloadT = 0;
    p.invuln = 3;
    p.revive = 0;
    p.giveUp = 0;
    this.emit({ k: 'msg', s: p.name + ' has respawned' });
    return true;
  }

  // a random gun for a respawn, from the loot formula anchored to the outskirts (tier 1): rarity grows
  // with the threat but stops at Rare, so dying never rerolls you into a better gun than you'd find
  respawnGun() {
    const rarity = Math.min(2, rollRarity(this.rng, this.threat * 0.1));
    return this.makeWeapon(this.pickGun(rarity, lootLevel(1, this.threat)), 0, rarity);
  }

  // ------------------------------------------------------------ player update
  updatePlayer(p, dt) {
    const input = p.input;
    const acts = p.acts;
    p.acts = {};
    if (Array.isArray(acts.alloc)) for (const id of acts.alloc.slice(0, 8)) this.allocate(p, id);
    if (acts.vote) this.vote(p, (acts.vote | 0) - 1); // sent 1-based (acts drop falsy values)
    if (p.state === 'dead') {
      if (this.time - p.deadAt >= THREAT.respawn) this.respawnPlayer(p);
      return;
    }
    if (p.state === 'down') {
      if (p.selfRevive) {
        p.bleed -= dt;
        if (p.bleed <= 0) {
          p.selfRevive = false;
          this.revivePlayer(p, null);
          p.invuln = 3;
          this.explode(p.x, p.z, 4, 400, { pid: p.id });
        }
        return;
      }
      // no bleed-out: crawl, wait for a teammate, or hold E to give up
      this.crawl(p, input, dt);
      p.giveUp = input.use ? (p.giveUp || 0) + dt : 0;
      if (p.giveUp >= THREAT.giveUp) this.giveUpPlayer(p);
      return;
    }
    if (p.burnT > 0 && this.inField(p.x, p.z, (fx) => fx.has('stimPack'))) p.burnT = 0; // Stim Pack puts it out
    if (p.burnT > 0) {
      p.burnT -= dt;
      this.dotPlayer(p, p.burnDps * dt);
    }
    if (input.px !== undefined) {
      // after a server-side move (respawn, hook) ignore positions predicted before the client saw it
      if (Number.isFinite(input.px) && Number.isFinite(input.pz) && (input.tp === undefined || input.tp === p.tp)) {
        p.x = Math.max(1, Math.min(this.world.W - 1, input.px));
        p.z = Math.max(1, Math.min(this.world.H - 1, input.pz));
      }
      p.moving = !!input.moving;
    } else {
      stepMovement(this.world, this.sgrid, p, input, dt, playerSpeed(p, this.curWeapon(p).id));
    }
    if (Number.isFinite(input.ax) && Number.isFinite(input.az)) p.ang = Math.atan2(input.az - p.z, input.ax - p.x);

    p.fireCd -= dt;
    p.meleeCd -= dt;
    p.emptyT -= dt;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.iframe > 0) p.iframe -= dt;
    this.updateAbilityCooldown(p, dt);
    if (p.loan && this.time >= p.loan.until) this.endLoan(p); // Armory's launcher goes back
    if (p.fx.size) this.updateMotion(p, dt);
    // Second Breath: each +0.2 starts regeneration ~0.6s sooner and makes it 20% faster
    const regen = p.mods.regen || 0;
    if (this.time - p.lastHurt > Math.max(1, 3.5 - regen * 3) && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + 30 * (1 + regen) * dt);
    const shieldMax = p.mods.shield || 0;
    if (p.shield < shieldMax && this.time - p.lastHurt > 5) p.shield = Math.min(shieldMax, p.shield + 20 * dt);

    const w = this.curWeapon(p);
    const ws = this.wstat(p, w);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        const need = ws.mag - w.mag;
        const take = Math.min(need, w.reserve);
        w.mag += take;
        w.reserve -= take;
        if (p.hotReload && p.fx.has('hotBrass')) (p.buffs || (p.buffs = {})).hotBrass = this.time + 4;
        p.hotReload = false;
      }
    }
    const want = swapTarget(p.cur, acts);
    if (want !== p.cur && p.weapons[want]) {
      p.cur = want;
      p.reloadT = 0;
      p.fireCd = 0.35;
      this.emit({ k: 'sfx', s: 'swap', x: p.x, z: p.z, p: p.id });
    }
    if (acts.reload) this.startReload(p);
    if (acts.melee) this.doMelee(p);
    if (acts.grenade) this.throwGrenade(p);
    if (acts.ability) this.useAbility(p);

    this.updateInteract(p, acts.usePress, input.use, dt);

    const cw = this.curWeapon(p);
    p.fireHeld = input.fire ? (p.fireHeld || 0) + dt : 0; // Suppressive Fire
    if (input.fire && p.fireCd <= 0 && p.reloadT <= 0) {
      if (cw.mag > 0) {
        this.fireWeapon(p, cw);
      } else if (cw.reserve > 0) {
        this.startReload(p);
      } else if (p.emptyT <= 0) {
        p.emptyT = 0.4;
        this.emit({ k: 'sfx', s: 'empty', x: p.x, z: p.z, p: p.id });
      }
    }
  }

  curWeapon(p) {
    return p.weapons[p.cur] || p.weapons[0];
  }

  startReload(p) {
    const w = this.curWeapon(p);
    const ws = this.wstat(p, w);
    if (p.reloadT > 0 || w.mag >= ws.mag || w.reserve <= 0) return;
    let t = ws.reload;
    if (p.perks.quick) t *= 0.5;
    const quick = p.fx.has('triggerDiscipline') && this.time - (p.lastKill ?? -9) < 3 ? 0.15 : 0; // Trigger Discipline
    t /= 1 + (p.mods.reload || 0) + p.aura.reload + quick;
    p.hotReload = w.mag === 0; // Hot Brass: an empty magazine
    p.reloadT = t;
    p.reloadMax = t;
    this.emit({ k: 'sfx', s: 'reload', x: p.x, z: p.z, p: p.id });
  }

  // ------------------------------------------------------------ weapons
  damageMult(p) {
    return 1 + (p.mods.weaponDmg || 0) + p.aura.weaponDmg;
  }

  fireWeapon(p, w) {
    // Conductor: this shot is charged
    if (p.chargedShots > 0) {
      p.chargedShots--;
      this.charging = { p, used: false };
    }
    this.fireShot(p, w);
    this.charging = null;
  }

  fireShot(p, w) {
    const ws = this.wstat(p, w);
    let rate = ws.rate;
    if (p.perks.rapid) rate *= 1.33;
    rate *= 1 + (p.mods.fireRate || 0) + p.aura.fireRate;
    p.fireCd = 1 / rate;
    if (!(p.fx.has('ammoDiscipline') && (p.shotN = (p.shotN || 0) + 1) % 4 === 0)) w.mag -= 1; // Ammo Discipline: every fourth is free
    const dmg = ws.damage * this.damageMult(p);
    const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
    const ox = p.x + ca * 0.6, oz = p.z + sa * 0.6;
    const wi = WIDS.indexOf(w.id);
    this.emit({ k: 'fire', p: p.id, w: wi, x: ox, z: oz, a: p.ang, f: w.forged || 0 });
    if (ws.type === 'hitscan' || ws.type === 'pellets') {
      const count = ws.pellets || 1;
      const spreadMult = p.moving ? 1.3 : 1;
      for (let i = 0; i < count; i++) {
        const a = p.ang + (this.rng() - 0.5) * 2 * ws.spread * spreadMult;
        const dx = Math.cos(a), dz = Math.sin(a);
        const end = this.hitscan(p.id, ox, oz, dx, dz, ws.range, dmg, ws.pierce || 1, 'bullet');
        this.emit({ k: 't', x: ox, z: oz, x2: ox + dx * end, z2: oz + dz * end, w: wi, f: w.forged || 0 });
      }
    } else if (ws.type === 'projectile' && ws.lob) {
      // arc the shell onto the cursor (clamped to range); it bursts where it lands
      const { dx, dz, dd } = aimClamp(ox, oz, p.input.ax, p.input.az, 2, ws.range);
      const T = 0.35 + dd * 0.025, g = 24;
      this.projs.push({
        id: this.nextId++, kind: ws.proj, owner: 'p', pid: p.id, x: ox, y: 1.1, z: oz,
        ...lobVelocity(dx, dz, T, g, 1.1), g, land: true,
        dmg, splash: ws.splash, life: T + 0.3, r: 0.25, forged: w.forged, chg: this.charging,
      });
    } else if (ws.type === 'projectile') {
      const a = p.ang + (this.rng() - 0.5) * 2 * ws.spread;
      this.projs.push({
        id: this.nextId++, kind: ws.proj, owner: 'p', pid: p.id, x: ox, y: 1.1, z: oz,
        vx: Math.cos(a) * ws.projSpeed, vy: 0, vz: Math.sin(a) * ws.projSpeed, g: 0,
        dmg, splash: ws.splash, life: ws.range / ws.projSpeed, r: 0.25, forged: w.forged, pierce: ws.pierce || 1, chg: this.charging,
      });
    } else if (ws.type === 'flame') {
      const range = ws.range;
      for (const z of this.zombies) {
        if (!canHit(z)) continue;
        const d = Math.hypot(z.x - p.x, z.z - p.z);
        if (d > range + z.r) continue;
        const za = Math.atan2(z.z - p.z, z.x - p.x);
        if (Math.abs(angDiff(za, p.ang)) > ws.spread + 0.15) continue;
        if (!hasLOS(this.world, p.x, p.z, z.x, z.z)) continue;
        this.damageZombie(z, dmg, p.id, 'fire');
        z.burn = 3;
        z.burnDps = ws.burn * FORGE_DMG[w.forged];
        z.burnBy = p.id;
      }
    } else if (ws.type === 'chain') {
      this.chainLightning(p.id, ox, oz, p.ang, dmg, ws.chain, 0.5, ws.range, 'chain', w.forged);
    }
  }

  // Returns distance travelled by the bullet (for tracer length).
  hitscan(pid, ox, oz, dx, dz, range, dmg, pierce, kind) {
    const wallT = rayGrid(this.world, ox, oz, dx, dz, range);
    const hits = [];
    for (const z of this.zombies) {
      if (!canHit(z)) continue;
      const t = rayCircle(ox, oz, dx, dz, z.x, z.z, z.r + 0.08);
      if (t >= 0 && t <= wallT) hits.push([t, z]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    let end = wallT;
    let d = dmg;
    for (let i = 0; i < hits.length && i < pierce; i++) {
      const [t, z] = hits[i];
      this.damageZombie(z, d, pid, kind);
      this.emit({ k: 'h', x: ox + dx * t, z: oz + dz * t });
      d *= 0.8;
      end = t;
    }
    if (hits.length < pierce) end = wallT;
    return end;
  }

  // opt: start (first zombie, skipping the search), skip (a zombie it never hits), exclude (a zombie
  // it can't start on), sky (Skybolt: start at the zombie nearest (ox,oz), within 3m).
  // Returns { first, hit }. The Volt nodes only shape Volt's own lightning (kind 'ability').
  chainLightning(pid, ox, oz, ang, dmg, chains, stun, range, kind = 'ability', forged = 0, opt = {}) {
    const p = this.playerById(pid);
    const fx = p && kind === 'ability' ? p.fx : NO_FX;
    let best = opt.start || null, bestD = Infinity;
    for (const z of opt.start ? [] : this.zombies) {
      if (!canHit(z) || z === opt.exclude || z === opt.skip) continue;
      const d = Math.hypot(z.x - ox, z.z - oz);
      if (opt.sky) {
        if (d < 3 && d < bestD) [best, bestD] = [z, d];
        continue;
      }
      if (d > range) continue;
      const za = Math.atan2(z.z - oz, z.x - ox);
      if (Math.abs(angDiff(za, ang)) > 0.7) continue;
      const score = d + Math.abs(angDiff(za, ang)) * 6;
      if (score < bestD && hasLOS(this.world, ox, oz, z.x, z.z)) {
        bestD = score;
        best = z;
      }
    }
    const pts = [ox, oz];
    if (!best) {
      if (opt.sky) pts.push(ox + 0.01, oz);
      else if (!opt.start) pts.push(ox + Math.cos(ang) * 6, oz + Math.sin(ang) * 6);
      if (pts.length > 2) this.emit({ k: 'zap', pts, f: forged });
      return { first: null, hit: [] };
    }
    // Superconductor: no chain limit, shorter jumps; Tempest: a zombie can be hit twice (not in a row)
    const superC = fx.has('superconductor');
    const jump = superC ? 6 : 8, limit = superC ? 60 : chains, times = fx.has('tempest') ? 2 : 1;
    const hits = new Map(opt.skip ? [[opt.skip, 99]] : []);
    const order = [], used = new Set();
    let cur = best, d = dmg;
    for (let i = 0; i < limit && cur; i++) {
      hits.set(cur, (hits.get(cur) || 0) + 1);
      order.push(cur);
      pts.push(cur.x, cur.z);
      let s = stun;
      // Ionized Ground: a zombie standing in a Zone is stunned twice as long, and the Zone is electrified
      const zone = fx.has('ionizedGround') ? this.zoneAt(cur.x, cur.z) : null;
      if (zone) {
        s *= 2;
        zone.charged = true;
        zone.hit = zone.hit || new Set();
      }
      this.stunZombie(cur, s, kind === 'ability' ? p : null);
      if (fx.has('staticField')) this.addZone({ id: this.nextId++, kind: 'static', x: cur.x, z: cur.z, r: 1.5, t: 4, pid, hit: new Set([cur.id]) });
      const cx = cur.x, cz = cur.z, prev = cur;
      this.damageZombie(cur, i === 0 && fx.has('arcFlash') ? d * 1.3 : d, pid, kind);
      d *= 0.85;
      const ok = (z) => z !== prev && (hits.get(z) || 0) < times;
      let next = this.nextArc(cx, cz, jump, ok);
      // Arc Relay: nothing in reach, so jump through a Deployable for free
      if (!next && fx.has('arcRelay')) {
        const dep = this.deployableNear(cx, cz, jump, used);
        if (dep) {
          used.add(dep);
          next = this.nextArc(dep.x, dep.z, jump, ok);
          if (next) {
            pts.push(dep.x, dep.z);
            i--;
          }
        }
      }
      cur = next;
    }
    this.emit({ k: 'zap', pts, f: forged });
    // Arc Leap: allies near the lightning's path get a burst of speed
    if (fx.has('arcLeap')) {
      for (const q of this.players) {
        if (q === p || q.state !== 'alive') continue;
        for (let i = 0; i + 3 < pts.length; i += 2) {
          if (segDist(q.x, q.z, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= 1.5) {
            (q.buffs || (q.buffs = {})).arcLeap = this.time + 4;
            break;
          }
        }
      }
    }
    // Magnetize: everything it hit is dragged toward the first zombie
    if (fx.has('magnetize')) {
      for (const z of new Set(order)) {
        if (z === best || z.dead || z.boss || z.mini) continue;
        const dx = best.x - z.x, dz = best.z - z.z, dd = Math.hypot(dx, dz);
        const m = Math.min(1.5, dd - z.r - best.r);
        if (m > 0) moveCircle(this.world, this.sgrid, z, (dx / dd) * m, (dz / dd) * m, z.cr);
      }
    }
    return { first: best, hit: order };
  }

  voltCast(p, st, scale, ax, az) {
    let dmg = st.damage * scale, stun = st.stun;
    if (p.fx.has('stormFront') && p.moving) dmg *= 1.1;
    // Capacitor: every charge full
    if (p.fx.has('capacitor') && p.charges >= p.maxCharges) {
      dmg *= 1.35;
      stun += 0.5;
    }
    this.emit({ k: 'sfx', s: 'zap', x: p.x, z: p.z });
    if (p.fx.has('flickerStep')) this.blink(p, 4);
    // Conductor: load the gun instead
    if (p.fx.has('conductor')) {
      p.chargedShots = (p.chargedShots || 0) + 6;
      p.chargeHit = { dmg: dmg * 0.4, stun: stun * 0.5 };
      this.emit({ k: 'float', x: p.x, z: p.z, s: 'Charged ×' + p.chargedShots, p: p.id });
      return;
    }
    // Skybolt: from the sky at the crosshair
    let ox = p.x, oz = p.z;
    const sky = p.fx.has('skybolt');
    if (sky) {
      const { dx, dz } = aimClamp(p.x, p.z, ax, az, 0, 18);
      ox += dx;
      oz += dz;
    }
    if (p.fx.has('ballLightning')) {
      const a = sky ? p.ang : Math.atan2(az - p.z, ax - p.x);
      this.hazards.push({ id: this.nextId++, kind: 'orb', x: ox, z: oz, vx: Math.cos(a) * 3, vz: Math.sin(a) * 3, r: 4, t: 4, zapT: 0, dmg, stun, pid: p.id });
      return;
    }
    const chains = st.chains + (p.fx.has('overcharge') ? 1 : 0);
    const a = this.chainLightning(p.id, ox, oz, p.ang, dmg, chains, stun, 16, 'ability', 0, { sky });
    // Overcharge: a second arc, starting from a different zombie
    if (p.fx.has('overcharge')) this.chainLightning(p.id, ox, oz, p.ang, dmg, chains, stun, 16, 'ability', 0, { sky, exclude: a.first });
    // Aftershock (Ordnance border): a pulse where the lightning first landed
    if (a.first && p.fx.has('aftershock')) this.strikes.push({ t: 1, x: a.first.x, z: a.first.z, r: 2.5, dmg: dmg * 0.3, pid: p.id, after: true });
  }

  // Flicker Step: a short hop the way you're moving (stopping at walls)
  blink(p, dist) {
    const mx = p.input.mx || 0, mz = p.input.mz || 0, l = Math.hypot(mx, mz);
    if (l < 0.1) return;
    const x0 = p.x, z0 = p.z;
    for (let i = 0; i < 8; i++) moveCircle(this.world, this.sgrid, p, ((mx / l) * dist) / 8, ((mz / l) * dist) / 8, PLAYER_R);
    p.blinkT = this.time;
    p.tp++;
    this.emit({ k: 'zap', pts: [x0, z0, p.x, p.z], f: 0 });
  }

  // nearest zombie to (x,z) within r, in sight, that ok() accepts
  nextArc(x, z, r, ok) {
    let best = null, bd = r * r;
    for (const n of this.zombies) {
      if (!canHit(n) || !ok(n)) continue;
      const d = dist2(n.x, n.z, x, z);
      if (d < bd && hasLOS(this.world, x, z, n.x, n.z)) [best, bd] = [n, d];
    }
    return best;
  }

  // Arc Relay: the nearest unused Deployable (walls, turrets, supply bags; anyone's) within r
  deployableNear(x, z, r, used) {
    let best = null, bd = r * r;
    const look = (o) => {
      if (used.has(o)) return;
      const d = dist2(o.x, o.z, x, z);
      if (d < bd) [best, bd] = [o, d];
    };
    for (const st of this.structs) if (!st.drone) look(st);
    for (const k of this.pickups) if (k.kind === 'supply') look(k);
    return best;
  }

  // the Zone (if any) that (x,z) stands in
  zoneAt(x, z) {
    return this.hazards.find((h) => ZONE_KINDS.has(h.kind) && dist2(h.x, h.z, x, z) < h.r * h.r) || null;
  }

  // a stun from player p (or no one): Grounding, Ion Trail and Ionize ride on it
  stunZombie(z, t, p) {
    z.stun = Math.max(z.stun || 0, t);
    if (!p) return;
    if (p.fx.has('grounding')) z.grounded = Math.max(z.grounded || 0, this.time + t + 3);
    if (p.fx.has('ionTrail')) this.slowZombie(z, 'ionTrail', 0.2, t + 2);
    if (p.fx.has('ionize')) this.markZombie(z, 'ionize', 0.25, t);
  }

  // a zombie's hit on a player: Grounding takes 20% off for 3s after one of its stuns
  zdmg(z, base = z.damage) {
    if (z.grounded > this.time) base *= 0.8;
    if (this.inField(z.x, z.z, (fx) => fx.has('sterileZone'))) base *= 0.9;
    return base;
  }

  explode(x, z, radius, dmg, src) {
    // src: {pid} for player explosions, {enemy:true} for zombie explosions
    this.emit(src.small ? { k: 'boom', x, z, r: radius, s: 1 } : { k: 'boom', x, z, r: radius });
    if (src.enemy) {
      for (const p of this.players) {
        if (p.state !== 'alive') continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < radius + p.r) this.hurtPlayer(p, dmg * (1 - (0.5 * d) / (radius + p.r)), src.by || 'explosion');
      }
      for (const s of [...this.structs]) {
        if (Math.hypot(s.x - x, s.z - z) < radius + 1) this.damageStruct(s, dmg * 2);
      }
    } else {
      const o = this.playerById(src.pid);
      const conc = o && o.fx.has('concussive') ? o : null; // Concussive: your explosions stun
      for (const zb of [...this.zombies]) {
        const d = Math.hypot(zb.x - x, zb.z - z);
        if (d >= radius + zb.r) continue;
        if (conc) this.stunZombie(zb, 0.4, conc);
        const sh = src.shell, sfx = sh ? sh.fx : NO_FX;
        if (sfx.has('concussion')) this.stunZombie(zb, 0.6, sh);
        // Bunker Buster: armored zombies and minibosses
        const m = sfx.has('bunkerBuster') && (zb.def.armor || zb.mini) ? 2 : 1;
        this.damageZombie(zb, dmg * m * (1 - (0.5 * d) / (radius + zb.r)), src.pid, src.kind || 'explosive');
        if (zb.dead || !sh) continue;
        if (sfx.has('shellShock')) this.slowZombie(zb, 'shellShock', 0.4, 3);
        // Danger Close: thrown 3m away from you
        if (src.knock && !zb.boss && !src.knock.hit.has(zb)) {
          src.knock.hit.add(zb);
          const kx = zb.x - src.knock.x, kz = zb.z - src.knock.z, kd = Math.hypot(kx, kz) || 1;
          for (let i = 0; i < 6; i++) moveCircle(this.world, this.sgrid, zb, (kx / kd) * 0.5, (kz / kd) * 0.5, zb.cr);
        }
      }
    }
  }

  damageZombie(z, amount, pid, kind) {
    if (z.dead) return;
    let dmg = amount;
    const p = pid != null ? this.playerById(pid) : null;
    let crit = false;
    let critChance = p ? p.mods.crit || 0 : 0;
    // Charged Rounds: better odds against stunned or slowed zombies
    if (p && p.fx.has('chargedRounds') && (z.stun > 0 || (z.slowMul ?? 1) < 1)) critChance += 0.08;
    if (p && p.fx.has('steadyAim') && !p.moving) critChance += 0.1;
    if (critChance && (kind === 'bullet' || kind === 'melee') && this.rng() < critChance) {
      crit = true;
      if (p.fx.has('marksman')) {
        dmg *= 3;
        this.slowZombie(z, 'marksman', 0.3, 2);
      } else dmg *= 2;
      if (p.fx.has('headhunter')) this.refundCharge(p, 0.2 / this.abilityStats(p).cooldown);
    }
    // a turret shot: Spite Circuits, Overwatch and Stun Lock bonuses (they add together)
    if (kind === 'turret' && this.firing) dmg *= this.turretBonus(this.firing, z);
    if (z.def.armor && !NO_ARMOR.has(kind)) dmg *= 1 - z.def.armor;
    if (z.rally > 0) dmg *= 0.6;
    if (z.ampAdd) dmg *= 1 + z.ampAdd; // marks from every source add together
    if (p && LIGHTNING.has(kind) && p.fx.has('conductive') && this.zoneAt(z.x, z.z)) dmg *= 1.1;
    // marks that only count for one player (Bloodied Stakes, Spotter, Target Painter): not on turret shots or arcs
    if (p && z.own && z.own[p.id] && kind !== 'turret' && kind !== 'arc') {
      let add = 0;
      const m = z.own[p.id];
      for (const k in m) if (m[k].until > this.time) add += m[k].amt;
      dmg *= 1 + add;
    }
    if ((z.boss || z.mini) && p && GUN_KILLS.has(kind)) dmg *= FORGE_BOSS[this.curWeapon(p).forged];
    if (this.instakill > 0 && !z.boss && !z.mini) dmg = Math.max(dmg, z.hp + 1);
    z.hp -= dmg;
    z.hurtT = 0.12;
    if (kind !== 'fire' && kind !== 'burn' && kind !== 'spikes' && kind !== 'zone' && kind !== 'turret') this.emit({ k: 'dmg', x: z.x, z: z.z, d: Math.round(dmg), c: crit ? 1 : 0 });
    if (p && (kind === 'bullet' || kind === 'melee')) {
      this.givePoints(p, 10);
      (z.shotBy || (z.shotBy = {}))[p.id] = this.time + 3; // Paint Marker
      // Special Rounds: incendiary bullets
      if (kind === 'bullet' && p.buffs && p.buffs.special > this.time) {
        z.burn = Math.max(z.burn || 0, 3);
        z.burnDps = 12 * threatScale(this.threat);
        z.burnBy = p.id;
      }
      if (kind === 'bullet' && p.fx.has('tracerRounds')) (z.traced || (z.traced = {}))[p.id] = this.time + 4;
    }
    if (kind === 'turret' && this.firing) this.turretHit(this.firing, z);
    // Conductor: a charged shot's first hit arcs on to 2 more zombies
    const chg = this.charging;
    if (chg && !chg.used && p === chg.p && GUN_KILLS.has(kind)) {
      chg.used = true;
      const n = this.nextArc(z.x, z.z, 8, (q) => q !== z);
      if (n) this.chainLightning(p.id, z.x, z.z, 0, p.chargeHit.dmg, 2, p.chargeHit.stun, 0, 'ability', 0, { start: n, skip: z });
    }
    // Tesla Coil: an ability hit (turret shot, chain lightning) jumps to one more zombie
    if (p && (kind === 'turret' || kind === 'ability') && p.fx.has('teslaCoil')) this.teslaArc(p, z, amount);
    if (z.hp <= 0) this.killZombie(z, p, kind);
  }

  // a mark that only player pid's attacks (not turrets) use: +amt damage for t seconds
  ownMark(z, pid, name, amt, t) {
    const own = z.own || (z.own = {});
    (own[pid] || (own[pid] = {}))[name] = { amt, until: this.time + t };
  }

  teslaArc(p, z, amount) {
    let best = null, bd = 25;
    for (const n of this.zombies) {
      if (n === z || n.dead || !canHit(n)) continue;
      const d = dist2(n.x, n.z, z.x, z.z);
      if (d < bd) [best, bd] = [n, d];
    }
    if (!best) return;
    this.emit({ k: 'zap', pts: [z.x, z.z, best.x, best.z], f: 0 });
    this.damageZombie(best, amount * 0.5, p.id, 'arc');
  }

  // Skill-web status effects on zombies. `src` names the effect (and its owner, when two players
  // could both apply it); re-applying the same source refreshes it. Slows: the strongest one
  // applies. Marks (extra damage taken): every source adds together.
  slowZombie(z, src, amt, t) {
    const fx = z.slows || (z.slows = {});
    const e = fx[src];
    if (e) {
      e.amt = Math.max(e.amt, amt);
      e.t = Math.max(e.t, t);
    } else fx[src] = { amt, t };
    z.slowMul = Math.min(z.slowMul ?? 1, 1 - amt);
  }

  markZombie(z, src, amt, t) {
    const fx = z.amps || (z.amps = {});
    const fresh = !fx[src];
    fx[src] = { amt, t: Math.max(t, fx[src] ? fx[src].t : 0) };
    if (fresh) z.ampAdd = (z.ampAdd || 0) + amt;
  }

  givePoints(p, n) {
    let amt = this.double > 0 ? n * 2 : n;
    if (p.mods.pointGain) amt = Math.round(amt * (1 + p.mods.pointGain));
    p.points += amt;
    p.earned += amt;
    this.emit({ k: 'pts', p: p.id, n: amt });
  }

  killZombie(z, p, kind) {
    if (z.dead) return;
    this.removeZombie(z);
    this.totalKills++;
    // Leech Field: a kill inside the field heals everyone in it
    for (const h of this.hazards) {
      if (h.kind !== 'heal' || dist2(z.x, z.z, h.x, h.z) >= h.r * h.r) continue;
      const o = this.playerById(h.pid);
      if (!o || !o.fx.has('leechField')) continue;
      for (const q of this.players) if (q.state === 'alive' && dist2(q.x, q.z, h.x, h.z) < h.r * h.r) this.docHeal(o, q, 5);
    }
    if (p) {
      p.kills++;
      p.lastKill = this.time;
      if (GUN_KILLS.has(kind) && p.fx.has('veteran')) this.refundCharge(p, 0.4 / this.abilityStats(p).cooldown);
      const cw = this.curWeapon(p);
      if (cw.forged === 1 && GUN_KILLS.has(kind)) cw.fkills = (cw.fkills || 0) + 1;
      this.givePoints(p, kind === 'melee' ? 130 : z.def.points);
      if (p.mods.killHeal && p.state === 'alive') p.hp = Math.min(p.maxHp, p.hp + p.mods.killHeal);
    }
    this.emit({ k: 'die', id: z.id, x: z.x, z: z.z, ty: ZTYPES.indexOf(z.type), a: z.ang });
    if (p && this.rng() < this.magChance(p)) {
      this.pickups.push({ id: this.nextId++, kind: 'mag', x: z.x, z: z.z, t: AMMO_DROP.life });
      if (this.tele) this.tlog('magDrop', { p: p.id });
    }
    // Short Circuit: killed by your lightning, it bursts (the burst isn't lightning, so no chain reaction)
    if (p && LIGHTNING.has(kind) && p.fx.has('shortCircuit')) {
      this.emit({ k: 'boom', x: z.x, z: z.z, r: 2, s: 1 });
      for (const n of [...this.zombies]) {
        if (!canHit(n) || dist2(n.x, n.z, z.x, z.z) > (2 + n.r) * (2 + n.r)) continue;
        this.stunZombie(n, 0.5, p);
        this.damageZombie(n, 40 * threatScale(this.threat), p.id, 'shock');
      }
    }
    // soul steps: kills near the collector feed it
    const ss = this.ss;
    if (this.step && this.step.type === 'souls' && !ss.waiting && ss.got < ss.need && dist2(z.x, z.z, ss.zone.x, ss.zone.z) < ss.zone.r * ss.zone.r) {
      ss.got++;
      this.emit({ k: 'soul', x: z.x, z: z.z, x2: ss.zone.x, z2: ss.zone.z });
    }
    // a run's hunt only counts kills in its area
    if (this.step && this.step.type === 'hunt' && !ss.waiting && z.type === this.step.zombie && ss.got < ss.need && (!this.run || (areaAt(this.world, z.x, z.z) || {}).key === this.step.area)) ss.got++;
    if (kind === 'devour') return;
    // Salvage: bosses and minibosses are called out, kills just add up
    if (z.boss || z.mini) addScore(this, 'bosses', z.def.points * SCORE.boss, z.def.name);
    else addScore(this, 'kills', z.def.points * SCORE.kill);
    // XP: killer gets full, teammates a share (bosses: everyone gets full, undivided), more in
    // dangerous areas
    const tierXp = AREA_XP[this.tierAt(z.x, z.z)] || 1;
    const xp = Math.round((z.def.points / 5) * tierXp / (z.boss || z.mini ? 1 : 1 + TEAM_XP.split * (this.players.length - 1)));
    for (const q of this.players) {
      if (q === p || z.boss || z.mini) this.gainXp(q, xp);
      else this.gainXp(q, this.teamXp(xp, q, z));
    }
    if (z.def.explode) this.explode(z.x, z.z, z.def.explode.radius, z.def.explode.damage * z.dm, { enemy: true, by: srcName(z) });
    if (z.boss || z.mini) {
      this.lastBossPos = { x: z.x, z: z.z };
      for (const q of this.players) if (q !== p) this.givePoints(q, z.boss ? 1000 : 400);
      this.spawnPowerup(z.x + 1, z.z, 'maxammo');
      this.emit({ k: 'msg', s: z.def.name + ' defeated!' });
    } else if (this.powerupsThisStep < 4 && this.rng() < 0.03) {
      this.powerupsThisStep++;
      this.spawnPowerup(z.x, z.z, this.rng.pick(Object.keys(POWERUPS)));
    }
  }

  // ------------------------------------------------------------ melee & grenades
  doMelee(p) {
    if (p.meleeCd > 0) return;
    p.meleeCd = 0.55;
    this.emit({ k: 'melee', p: p.id, x: p.x, z: p.z, a: p.ang });
    let hits = 0;
    const sorted = this.zombies
      .map((z) => [Math.hypot(z.x - p.x, z.z - p.z), z])
      .filter(([d, z]) => d < 1.9 + z.r && Math.abs(angDiff(Math.atan2(z.z - p.z, z.x - p.x), p.ang)) < 1.0)
      .sort((a, b) => a[0] - b[0]);
    for (const [, z] of sorted) {
      if (hits >= 2) break;
      hits++;
      const zx = z.x, zz = z.z;
      this.damageZombie(z, KNIFE_DMG * this.damageMult(p) * (1 + 0.05 * (this.threat - 1)), p.id, 'melee');
      this.emit({ k: 'h', x: zx, z: zz });
    }
  }

  throwGrenade(p) {
    if (p.grenades <= 0) return;
    p.grenades--;
    const { dx, dz, dd } = aimClamp(p.x, p.z, p.input.ax, p.input.az, 3, 15);
    const T = 0.55 + dd * 0.035, g = 22;
    this.projs.push({
      id: this.nextId++, kind: 'frag', owner: 'p', pid: p.id, x: p.x, y: 1.2, z: p.z,
      ...lobVelocity(dx, dz, T, g, 1.2), g,
      dmg: (200 + 50 * this.threat) * (1 + (p.mods.grenadeDmg || 0)) * (p.fx.has('sparePins') && this.time - (p.lastDrop ?? -9) < 5 ? 1.25 : 1), splash: 4, life: 1.7, fuse: true, r: 0.2,
    });
    this.emit({ k: 'sfx', s: 'throw', x: p.x, z: p.z });
  }

  // ------------------------------------------------------------ abilities
  // Every skill holds charges (1 = a plain cooldown). abilityCd counts down the charge being
  // rebuilt; when it lands, the next missing charge starts.
  updateAbilityCooldown(p, dt) {
    if (p.charges < p.maxCharges && p.abilityCd <= 0) {
      // a charge went missing (spent, or a new slot) with no recharge running
      p.abilityMax = this.abilityStats(p).cooldown;
      p.abilityCd = p.abilityMax;
    }
    if (p.abilityCd > 0) {
      p.abilityCd -= dt * this.rechargeRate(p);
      if (p.abilityCd <= 0) {
        p.abilityCd = 0;
        if (p.charges < p.maxCharges) p.charges++;
      }
    }
  }

  // nodes that work while you move: Thunderhead (moving), Slipstream (sprinting); and Rook's gunship
  updateMotion(p, dt) {
    const scale = threatScale(this.threat);
    // Lifeline: tethered to the most hurt ally within 12m (lowest share of health)
    if (p.fx.has('lifeline')) {
      let best = null, bf = Infinity;
      for (const q of this.players) {
        if (q === p || q.state !== 'alive' || dist2(q.x, q.z, p.x, p.z) > 144) continue;
        const f = q.hp / q.maxHp;
        if (f < bf) [best, bf] = [q, f];
      }
      p.tether = best && p.state === 'alive' ? best.id : -1;
      if (p.tether >= 0) this.docHeal(p, best, 4 * dt);
    }
    // Shared Remedy: anyone standing in another Zone heals at half the field's rate
    if (p.fx.has('sharedRemedy')) {
      const rate = this.abilityStats(p).zoneHeal / 2;
      for (const q of this.players) {
        if (q.state !== 'alive') continue;
        const inZone = this.hazards.some((h) => ZONE_KINDS.has(h.kind) && !(h.kind === 'heal' && h.pid === p.id) && dist2(q.x, q.z, h.x, h.z) < h.r * h.r);
        if (inZone) this.docHeal(p, q, rate * dt);
      }
    }
    // Pack Mule: you and allies within 5m regain 3% reserve a second
    if (p.fx.has('packMule') && p.state === 'alive') {
      for (const q of this.players) {
        if (q.state !== 'alive' || dist2(q.x, q.z, p.x, p.z) > 25) continue;
        for (const w of q.weapons) {
          if (!w) continue;
          const max = this.wstat(q, w).reserve;
          w.mule = (w.mule || 0) + max * 0.03 * dt;
          const n = Math.floor(w.mule);
          w.mule -= n;
          w.reserve = Math.min(max, w.reserve + n);
        }
      }
    }
    if (p.gunshipT > 0) {
      // circles 3m out, shooting the nearest zombie within 12m of you (from above: walls don't block it)
      p.gunshipT -= dt;
      p.gunshipA = (p.gunshipA || 0) + dt * 1.2;
      p.gunCd -= dt;
      if (p.gunCd <= 0) {
        let best = null, bd = 144;
        for (const z of this.zombies) {
          const d = dist2(z.x, z.z, p.x, p.z);
          if (d < bd && canHit(z)) [best, bd] = [z, d];
        }
        p.gunCd = best ? 0.3 : 0;
        if (best) {
          const gx = p.x + Math.cos(p.gunshipA) * 3, gz = p.z + Math.sin(p.gunshipA) * 3;
          this.emit({ k: 't', x: gx, z: gz, x2: best.x, z2: best.z, w: -1 });
          this.damageZombie(best, 25 * scale, p.id, 'gunship');
        }
      }
    }
    if (p.fx.has('thunderhead') && p.moving) {
      p.thunderT = (p.thunderT ?? 1.5) - dt;
      if (p.thunderT <= 0) {
        const z = this.nextArc(p.x, p.z, 10, () => true);
        if (z) {
          p.thunderT += 1.5;
          this.emit({ k: 'zap', pts: [z.x + 0.4, z.z - 3, z.x, z.z], f: 0 });
          this.damageZombie(z, 60 * scale, p.id, 'ability');
        } else p.thunderT = 0; // fires as soon as something comes in range
      }
    }
    if (p.fx.has('slipstream') && p.moveT >= 1) {
      for (const z of [...this.zombies]) {
        if (!canHit(z) || dist2(z.x, z.z, p.x, p.z) > (1.5 + z.r) * (1.5 + z.r)) continue;
        const seen = z.slip || (z.slip = {});
        if (seen[p.id] > this.time) continue;
        seen[p.id] = this.time + 1;
        this.slowZombie(z, 'slipstream', 0.3, 1);
        this.damageZombie(z, 40 * scale, p.id, 'arc');
      }
    }
  }

  // how fast charges rebuild right now (Kinetic Charge while sprinting, Static Shoes while moving)
  rechargeRate(p) {
    let r = 1;
    if (p.fx.has('kineticCharge') && p.moveT >= 1) r += 0.4;
    if (p.fx.has('staticShoes') && p.moving) r += 0.1;
    return r;
  }

  useAbility(p) {
    if (!p.skill) return;
    // Recall: Ability beside one of your turrets picks it up, its time left coming back as recharge
    if (p.fx.has('recall')) {
      const t = this.structs.find((s) => s.kind === 'turret' && s.owner === p.id && !s.drone && !s.overload && dist2(s.x, s.z, p.x, p.z) <= 4);
      if (t) {
        this.destroyStruct(t, false);
        this.refundCharge(p, t.life / t.maxLife);
        this.emit({ k: 'sfx', s: 'build', x: t.x, z: t.z });
        this.emit({ k: 'float', x: t.x, z: t.z, s: 'Recalled', p: p.id });
        return;
      }
    }
    if (p.charges <= 0) return this.emit({ k: 'sfx', s: 'nope', p: p.id, x: p.x, z: p.z });
    const st = this.abilityStats(p);
    const scale = threatScale(this.threat);
    const ax = p.input.ax, az = p.input.az;
    // Surge: every fourth use hits twice as hard
    const surge = p.fx.has('surge') && (p.surgeN || 0) % 4 === 3;
    if (surge) {
      if (st.damage) st.damage *= 2;
      if (st.zoneDamage) st.zoneDamage *= 2;
    }
    let ok = true;
    if (p.skill === 'brick') ok = this.placeWall(p, st, scale);
    else if (p.skill === 'sparks') ok = this.placeTurret(p, st, scale);
    else if (p.skill === 'doc') this.healField(p, st, scale);
    else if (p.skill === 'mags') this.supplyDrop(p, st);
    else if (p.skill === 'rook') this.airstrike(p, st, scale, ax, az);
    else if (p.skill === 'volt') this.voltCast(p, st, scale, ax, az);
    if (!ok) return;
    // Field Dressing (Field border): allies within 10m regain 10% health
    if (p.fx.has('fieldDressing')) {
      for (const q of this.players) if (q !== p && q.state === 'alive' && dist2(q.x, q.z, p.x, p.z) <= 100) q.hp = Math.min(q.maxHp, q.hp + q.maxHp * 0.1);
    }
    if (p.fx.has('surge')) {
      p.surgeN = (p.surgeN || 0) + 1;
      if (surge) this.emit({ k: 'float', x: p.x, z: p.z, s: 'SURGE', p: p.id });
    }
    p.charges--;
    if (p.abilityCd <= 0) {
      p.abilityCd = st.cooldown;
      p.abilityMax = st.cooldown;
    }
    // a cast that earned part of its charge back (Rubble Field), now the charge is spent
    if (p.castRefund) {
      this.refundCharge(p, p.castRefund);
      p.castRefund = 0;
    }
  }

  cellFreeForStruct(cx, cz) {
    const { W, H } = this.world;
    if (cx < 1 || cz < 1 || cx >= W - 1 || cz >= H - 1) return false;
    if (cellBlocked(this.world, this.sgrid, cx, cz)) return false;
    const x = cx + 0.5, z = cz + 0.5;
    for (const p of this.players) if (p.state !== 'dead' && Math.abs(p.x - x) < 0.5 + p.r && Math.abs(p.z - z) < 0.5 + p.r) return false;
    for (const zb of this.zombies) if (Math.abs(zb.x - x) < 0.5 + zb.r && Math.abs(zb.z - z) < 0.5 + zb.r) return false;
    return true;
  }

  placeWall(p, st, scale) {
    const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
    let cx = p.x + ca * 2.2, cz = p.z + sa * 2.2, horizontal = Math.abs(sa) > Math.abs(ca), cells;
    if (p.fx.has('sandbagRing')) {
      cx = p.x;
      cz = p.z;
      cells = sandbagCells(Math.floor(p.x), Math.floor(p.z));
    } else {
      if (p.fx.has('longLine')) {
        // Long Line: at the crosshair (up to 14m), still square to where you aim
        const t = aimClamp(p.x, p.z, p.input.ax, p.input.az, 2.2, 14);
        cx = p.x + t.dx;
        cz = p.z + t.dz;
      }
      cells = wallCells(cx, cz, horizontal, st.length);
    }
    cells = cells.filter(([x, z]) => this.cellFreeForStruct(x, z));
    if (cells.length < 2) {
      this.emit({ k: 'sfx', s: 'nope', p: p.id, x: p.x, z: p.z });
      return false;
    }
    const s = {
      id: this.nextId++, kind: 'wall', owner: p.id, cells, x: cx, z: cz, horizontal,
      hp: st.wallHp * scale, maxHp: st.wallHp * scale, spikes: st.spikes, heavy: !!st.steel, life: Infinity,
      born: this.time, lastHit: this.time,
      // Gatehouse: the middle cell lets players through (stored as -id in sgrid)
      gate: p.fx.has('gatehouse') ? Math.floor(cells.length / 2) : -1,
    };
    this.addStruct(s);
    // over the limit: the oldest wall crumbles (Last Line's short-lived walls don't count)
    const mine = this.structs.filter((w) => w.kind === 'wall' && w.owner === p.id && w.life === Infinity);
    for (let i = 0; i < mine.length - st.maxWalls; i++) this.destroyStruct(mine[i]);
    this.emit({ k: 'sfx', s: 'build', x: cx, z: cz });
    // Rubble Field: building over your rubble clears it and gives back half a charge
    const rubble = this.hazards.filter((h) => h.kind === 'rubble' && h.pid === p.id && cells.some(([x, z]) => dist2(x + 0.5, z + 0.5, h.x, h.z) < h.r * h.r));
    if (rubble.length) {
      for (const h of rubble) this.hazards.splice(this.hazards.indexOf(h), 1);
      p.castRefund = 0.5;
    }
    // Busy Hands: a quarter of the magazine, from reserve
    if (p.fx.has('busyHands')) {
      const w = this.curWeapon(p), ws = this.wstat(p, w);
      const add = Math.min(w.reserve, ws.mag - w.mag, Math.ceil(ws.mag * 0.25));
      if (add > 0) {
        w.mag += add;
        w.reserve -= add;
      }
    }
    // Tremor: zombies beside the new wall are thrown back from it and stunned
    if (p.fx.has('tremor')) {
      for (const z of this.zombies) {
        if (z.dead || z.boss || z.mini || cellDist(s, z.x, z.z) > 1.5 + z.r) continue;
        let near = s.cells[0], nd = Infinity;
        for (const c of s.cells) {
          const d = dist2(c[0] + 0.5, c[1] + 0.5, z.x, z.z);
          if (d < nd) [near, nd] = [c, d];
        }
        const dx = z.x - near[0] - 0.5, dz = z.z - near[1] - 0.5, l = Math.hypot(dx, dz) || 1;
        moveCircle(this.world, this.sgrid, z, (dx / l) * 1.5, (dz / l) * 1.5, z.cr);
        z.stun = Math.max(z.stun || 0, 1);
      }
    }
    return true;
  }

  placeTurret(p, st, scale) {
    const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
    let cell = null;
    // Drone Mode: no cell, it takes off from just in front of you
    if (st.drone) cell = [Math.floor(p.x + ca * 2), Math.floor(p.z + sa * 2)];
    else for (const d of [1.4, 1.0, 2.0, 0.6]) {
      const cx = Math.floor(p.x + ca * d), cz = Math.floor(p.z + sa * d);
      if (this.cellFreeForStruct(cx, cz)) {
        cell = [cx, cz];
        break;
      }
    }
    if (!cell) {
      this.emit({ k: 'sfx', s: 'nope', p: p.id, x: p.x, z: p.z });
      return false;
    }
    const mine = this.structs.filter((s) => s.kind === 'turret' && s.owner === p.id);
    // over the limit: the oldest goes, and counts as expired
    for (let i = 0; i <= mine.length - st.maxTurrets; i++) this.turretExpired(mine[i]);
    const s = {
      id: this.nextId++, kind: 'turret', owner: p.id, cells: st.drone ? [] : [cell], x: st.drone ? p.x + ca * 2 : cell[0] + 0.5, z: st.drone ? p.z + sa * 2 : cell[1] + 0.5,
      hp: st.hp * scale, maxHp: st.hp * scale, life: st.duration, maxLife: st.duration, cd: 0.5, ang: p.ang,
      dmg: st.damage * scale, rate: st.rate, range: st.range, explosive: st.explosive, heavy: !!st.explosive,
      flame: !!st.flame, rail: !!st.rail, drone: !!st.drone, born: this.time, lastHit: this.time,
    };
    this.addStruct(s);
    this.emit({ k: 'sfx', s: 'build', x: s.x, z: s.z });
    const b = p.buffs || (p.buffs = {});
    if (p.fx.has('fieldRepairs')) {
      const { r, burst, cap } = FIELD_REPAIRS;
      for (const q of this.players) if (q.state === 'alive' && dist2(q.x, q.z, s.x, s.z) <= r * r) q.shield = Math.max(q.shield, Math.min(cap, q.shield + burst));
    }
    if (p.fx.has('spinUp')) b.spinUp = this.time + 6;
    if (p.fx.has('hotSwap')) b.hotSwap = this.time + 6;
    // Ammo Feed: top up the magazine from reserve
    if (p.fx.has('ammoFeed')) {
      const w = this.curWeapon(p), ws = this.wstat(p, w);
      const add = Math.min(w.reserve, ws.mag - w.mag);
      if (add > 0) {
        w.mag += add;
        w.reserve -= add;
      }
    }
    return true;
  }

  // a turret ran out of time or was replaced (Salvage drops scrap)
  turretExpired(s) {
    this.destroyStruct(s, false);
    this.dropScrap(s);
  }

  dropScrap(s) {
    const o = this.playerById(s.owner);
    if (!o || !o.fx.has('salvage')) return;
    this.pickups.push({ id: this.nextId++, kind: 'scrap', x: s.x, z: s.z, t: 15, pid: o.id });
  }

  // per-zombie damage bonuses on a turret's shot (they add together)
  turretBonus(s, z) {
    const o = this.playerById(s.owner);
    if (!o) return 1;
    let m = 1;
    if (o.fx.has('spiteCircuits') && s.hp < s.maxHp / 2) m += 0.2;
    if (o.fx.has('overwatch') && this.attackingPlayer(z)) m += 0.3;
    if (o.fx.has('stunLock') && (z.stun > 0 || (z.slowMul ?? 1) < 1)) m += 0.4;
    return m;
  }

  // what a turret's hit does besides damage (Shock Rounds, Target Painter, Spotter)
  turretHit(s, z) {
    const o = this.playerById(s.owner);
    if (!o) return;
    if (o.fx.has('shockRounds') && this.rng() < 0.1) z.stun = Math.max(z.stun || 0, 0.5);
    if (o.fx.has('targetPainter')) this.ownMark(z, o.id, 'targetPainter', 0.15, 3);
    if (o.fx.has('spotter')) this.ownMark(z, o.id, 'spotter', 0.08, Infinity);
  }

  // is zombie z in melee reach of the player it's after?
  attackingPlayer(z) {
    const t = z.target;
    return !!t && t.state === 'alive' && Math.hypot(t.x - z.x, t.z - z.z) < z.r + t.r + 1.2;
  }

  // who turret s shoots: Shared Targeting (the owner's crosshair) first, then zombies attacking a
  // player (Overwatch), then ones the owner shot lately (Paint Marker), then the closest
  turretTarget(s, skip) {
    const o = this.playerById(s.owner);
    const fx = o ? o.fx : NO_FX, r2 = s.range * s.range;
    // while a soul collector wants kills, turrets only aim at zombies inside its circle (the kills
    // that count), so they don't thin the crowd before it gets there
    const sz = this.soulZone();
    const inZone = (z) => !sz || dist2(z.x, z.z, sz.x, sz.z) < sz.r * sz.r;
    const ok = (z) => z !== skip && canHit(z) && inZone(z) && dist2(z.x, z.z, s.x, s.z) < r2 && hasLOS(this.world, s.x, s.z, z.x, z.z);
    if (o && fx.has('sharedTargeting') && !skip) {
      let best = null, bd = 1.5 * 1.5;
      for (const z of this.zombies) {
        const d = dist2(z.x, z.z, o.input.ax, o.input.az);
        if (d < bd && ok(z)) [best, bd] = [z, d];
      }
      if (best) return best;
    }
    let best = null, bp = -1, bd = Infinity;
    for (const z of this.zombies) {
      if (z === skip || !canHit(z) || !inZone(z)) continue;
      const d = dist2(z.x, z.z, s.x, s.z);
      if (d >= r2) continue;
      const pri = fx.has('overwatch') && this.attackingPlayer(z) ? 2 : 0;
      if (pri < bp || (pri === bp && d >= bd)) continue;
      if (!hasLOS(this.world, s.x, s.z, z.x, z.z)) continue;
      [best, bp, bd] = [z, pri, d];
    }
    return best;
  }

  // the soul collector's circle while it still wants kills, else null
  soulZone() {
    const ss = this.ss;
    return this.step && this.step.type === 'souls' && ss && ss.zone && !ss.waiting && ss.got < ss.need ? ss.zone : null;
  }

  // Flame Sentry: a burst at every zombie in the cone, setting them alight; burning ground once a second
  turretFlame(s, target) {
    for (const z of this.zombies) {
      if (!canHit(z) || Math.hypot(z.x - s.x, z.z - s.z) > s.range + z.r) continue;
      if (Math.abs(angDiff(Math.atan2(z.z - s.z, z.x - s.x), s.ang)) > 0.35) continue;
      if (!hasLOS(this.world, s.x, s.z, z.x, z.z)) continue;
      this.damageZombie(z, s.dmg * 0.5, s.owner, 'turret');
      z.burn = 3;
      z.burnDps = s.dmg * 0.5;
      z.burnBy = s.owner;
    }
    this.emit({ k: 'tflame', x: s.x, z: s.z, a: s.ang, r: s.range });
    if (this.time >= (s.groundAt || 0)) {
      s.groundAt = this.time + 1;
      this.addZone({ id: this.nextId++, kind: 'napalm', x: target.x, z: target.z, r: 1.2, t: 3, dps: s.dmg * 0.5, pid: s.owner });
    }
  }

  // one turret shot at z (a rail pierces every zombie in line)
  turretShot(s, z) {
    const a = Math.atan2(z.z - s.z, z.x - s.x), ca = Math.cos(a), sa = Math.sin(a);
    const ox = s.x + ca * 0.5, oz = s.z + sa * 0.5;
    const end = this.hitscan(s.owner, ox, oz, ca, sa, s.range, s.dmg, s.rail ? 99 : 1, 'turret');
    this.emit({ k: 't', x: ox, z: oz, x2: ox + ca * end, z2: oz + sa * end, w: s.rail ? -2 : -1 });
    if (s.explosive) this.explode(ox + ca * end, oz + sa * end, 1.3, s.dmg * 0.4, { pid: s.owner, small: true });
  }

  // one radius for the instant pulse and the lingering field; the field's burn is zombie-facing,
  // so it grows with the wave, the healing doesn't
  healField(p, st, scale) {
    // Thrown Field: the cast and the field land at the crosshair
    let cx = p.x, cz = p.z;
    if (st.thrown) {
      const { dx, dz } = aimClamp(p.x, p.z, p.input.ax, p.input.az, 0, 15);
      cx += dx;
      cz += dz;
    }
    for (const q of this.players) {
      const d = Math.hypot(q.x - cx, q.z - cz);
      if (d > st.radius) continue;
      if (q.state === 'alive') {
        this.docHeal(p, q, st.heal);
        if (st.invuln) q.invuln = Math.max(q.invuln, st.invuln);
      } else if (q.state === 'down' && st.revive) {
        this.revivePlayer(q, p);
      }
    }
    this.addZone({ id: this.nextId++, kind: 'heal', x: cx, z: cz, r: st.radius, t: st.zone, heal: st.zoneHeal, dmg: st.zoneDamage * scale, pid: p.id, follow: st.follow });
    this.emit({ k: 'heal', x: cx, z: cz, r: st.radius });
  }

  // healing from Doc o's skill (cast, field, Leech Field, Lifeline, Shared Remedy) reaching player q
  docHeal(o, q, amt) {
    if (q.state !== 'alive' || amt <= 0) return;
    const fx = o.fx;
    if (fx.has('selfcare') && q === o) amt *= 1.3;
    if (fx.has('triage') && q.hp < q.maxHp * 0.4) amt *= 1.5;
    if (fx.has('bedsideManner') && q !== o && q.hp < q.maxHp * 0.3) q.shield = Math.max(q.shield, 15);
    if (fx.has('adrenaline')) (q.buffs || (q.buffs = {})).adrenaline = this.time + 5;
    const over = q.hp + amt - q.maxHp;
    q.hp = Math.min(q.maxHp, q.hp + amt);
    // Overflow: the spill becomes a shield, up to 50 (a bigger shield from elsewhere is kept)
    if (over > 0 && fx.has('overflow')) q.shield = Math.max(q.shield, Math.min(50, q.shield + over));
  }

  // is (x,z) inside a healing field whose Doc's nodes pass has(fx)?
  inField(x, z, has) {
    for (const h of this.hazards) {
      if (h.kind !== 'heal' || dist2(x, z, h.x, h.z) >= h.r * h.r) continue;
      const o = this.playerById(h.pid);
      if (o && has(o.fx)) return true;
    }
    return false;
  }

  // Miracle (Doc capstone): once per wave, an ally who would go down inside the field is revived on the spot
  miracle(q) {
    const h = this.hazards.find((h) => {
      if (h.kind !== 'heal' || h.pid === q.id || dist2(q.x, q.z, h.x, h.z) >= h.r * h.r) return false;
      const o = this.playerById(h.pid);
      return o && o.fx.has('miracle') && o.miracleAt !== this.encounter;
    });
    if (!h) return false;
    const o = this.playerById(h.pid);
    o.miracleAt = this.encounter;
    this.revivePlayer(q, o);
    this.emit({ k: 'msg', s: 'MIRACLE', sub: o.name + ' saved ' + q.name });
    return true;
  }

  // Mags: toss a supply bag toward the cursor (a second one lands at her feet at level 4+)
  // bags land in a ring around Mags (never under him), aimed side first
  supplyDrop(p, st) {
    const fx = p.fx, buffs = p.buffs || (p.buffs = {});
    p.drops = (p.drops || 0) + 1;
    p.lastDrop = this.time; // Spare Pins
    if (fx.has('runner')) buffs.runner = this.time + 4;
    this.emit({ k: 'sfx', s: 'throw', x: p.x, z: p.z });
    // Pack Mule: no bags, a restock for everyone close
    if (fx.has('packMule')) {
      for (const q of this.players) {
        if (q.state !== 'alive' || dist2(q.x, q.z, p.x, p.z) > 64) continue;
        this.restock(q, 1, st.mags);
        if (st.grenades) this.addGrenades(q, st.grenades);
      }
      this.emit({ k: 'heal', x: p.x, z: p.z, r: 8, c: '#ffd65a' });
      return;
    }
    // Air Drop: around the crosshair instead
    let cx = p.x, cz = p.z;
    if (fx.has('airDrop')) {
      const { dx, dz } = aimClamp(p.x, p.z, p.input.ax, p.input.az, 0, 30);
      cx += dx;
      cz += dz;
    }
    const others = fx.has('supplyChain') ? this.players.filter((q) => q !== p && q.state !== 'dead') : [];
    const bag = {
      kind: 'supply', t: st.life, restock: Math.min(1, st.restock), grenades: st.grenades, mags: st.mags, heal: st.heal, shield: st.shield,
      pid: p.id, of: st.bags + others.length, bait: fx.has('baitBag'),
    };
    const put = (x, z) => {
      this.pickups.push({ id: this.nextId++, ...bag, x, z });
      this.emit({ k: 'heal', x, z, r: 1.2, c: '#ffd65a' });
    };
    for (let i = 0; i < st.bags; i++) {
      const base = p.ang + (i * Math.PI * 2) / st.bags;
      let x = cx + Math.cos(base) * 1.2, z = cz + Math.sin(base) * 1.2;
      for (const off of [0, 0.6, -0.6, 1.2, -1.2]) {
        const bx = cx + Math.cos(base + off) * 1.9, bz = cz + Math.sin(base + off) * 1.9;
        if (!circleBlocked(this.world, this.sgrid, bx, bz, 0.4)) {
          x = bx;
          z = bz;
          break;
        }
      }
      put(x, z);
    }
    // Supply Chain: one more at each ally's feet, wherever they are
    for (const q of others) put(q.x, q.z);
    // Armory: every third drop brings a launcher crate, a step out the way you face (not at your feet)
    if (fx.has('armory') && p.drops % 3 === 0) {
      let x = cx, z = cz;
      for (const d of [2.6, 1.9, 3.2]) {
        const bx = cx + Math.cos(p.ang) * d, bz = cz + Math.sin(p.ang) * d;
        if (!circleBlocked(this.world, this.sgrid, bx, bz, 0.5)) {
          [x, z] = [bx, bz];
          break;
        }
      }
      this.pickups.push({ id: this.nextId++, kind: 'crate', x, z, t: st.life, pid: p.id });
    }
    // Feed the Guns: Deployables near the drop get topped up
    if (fx.has('feedTheGuns')) {
      for (const t of this.structs) {
        if (cellDist(t, cx, cz) > 5) continue;
        if (t.kind === 'turret') {
          t.life += 10;
          t.maxLife = Math.max(t.maxLife, t.life);
        } else if (t.kind === 'wall') t.hp = Math.min(t.maxHp, t.hp + 100);
      }
    }
  }

  // Armory's crate: the gun in hand becomes a launcher for 20s (yours comes back after)
  lendLauncher(q) {
    if (q.loan) {
      q.loan.until = this.time + 20;
      return;
    }
    q.loan = { slot: q.cur, w: q.weapons[q.cur], until: this.time + 20 };
    const gl = this.makeWeapon('gl', 0, 2);
    gl.reserve = this.wstat(q, gl).reserve;
    q.weapons[q.cur] = q.loan.gl = gl;
    q.reloadT = 0;
    this.emit({ k: 'float', x: q.x, z: q.z, s: 'Launcher!', p: q.id });
  }

  endLoan(q) {
    const { slot, w, gl } = q.loan;
    if (q.weapons[slot] === gl) q.weapons[slot] = w;
    q.reloadT = 0;
    q.loan = null;
  }

  // ammo picked up: Fair Share hands half of it to allies within 8m
  pickupAmmo(q, frac, mags) {
    this.restock(q, frac, mags);
    if (!q.fx.has('fairShare')) return;
    for (const a of this.players) if (a !== q && a.state === 'alive' && dist2(a.x, a.z, q.x, q.z) <= 64) this.restock(a, frac / 2);
  }

  // Would player p gain anything from bag k? Each thing a bag can carry adds a reason here
  // (web nodes that make bags heal, revive or refund recharge extend this).
  bagUseful(p, k) {
    const o = this.playerById(k.pid), fx = o ? o.fx : NO_FX;
    if (k.takenBy && k.takenBy.has(p.id)) return false; // Bulk Order: once each
    if (p.state === 'down') return fx.has('deadDrop');
    if (p.state !== 'alive') return false;
    if (p.weapons.some((w) => w && (w.reserve < this.wstat(p, w).reserve || (k.mags && w.mag < this.wstat(p, w).mag)))) return true;
    if (k.grenades && p.grenades < this.maxGrenades(p)) return true;
    const heals = k.heal || fx.has('carePackage') || (fx.has('rationing') && p !== o);
    if (heals && p.hp < p.maxHp) return true;
    if (k.shield && p.shield < k.shield) return true;
    if (fx.has('specialRounds') && !(p.buffs && p.buffs.special > this.time)) return true;
    if (fx.has('strikePackage') && p.skill && p.charges < p.maxCharges) return true;
    return fx.has('thrifty') && p === o && p.charges < p.maxCharges;
  }

  // a bag goes to the first living player on it who would gain something from it
  grabSupply(k) {
    const o = this.playerById(k.pid);
    for (const p of this.players) {
      if (dist2(p.x, p.z, k.x, k.z) > 1.3 * 1.3 || !this.bagUseful(p, k)) continue;
      this.takeBag(p, k, o);
      k.grabbed = true;
      if (o && o.fx.has('bulkOrder')) {
        // Bulk Order: it stays until everyone has had one
        (k.takenBy || (k.takenBy = new Set())).add(p.id);
        if (!this.players.every((q) => k.takenBy.has(q.id))) continue;
      }
      this.pickups.splice(this.pickups.indexOf(k), 1);
      return;
    }
  }

  // player p takes bag k (dropped by o)
  takeBag(p, k, o) {
    const fx = o ? o.fx : NO_FX;
    this.emit({ k: 'sfx', s: 'pickup', x: k.x, z: k.z });
    if (p.state === 'down') {
      // Dead Drop: back on your feet
      this.revivePlayer(p, o);
      p.hp = 30;
      return;
    }
    this.pickupAmmo(p, k.restock, k.mags);
    if (k.grenades) this.addGrenades(p, k.grenades);
    if (k.heal) p.hp = Math.min(p.maxHp, p.hp + k.heal);
    if (k.shield) p.shield = Math.max(p.shield, k.shield);
    const b = p.buffs || (p.buffs = {});
    if (fx.has('specialRounds')) b.special = this.time + 12;
    if (fx.has('carePackage')) this.care(p);
    if (o && p !== o) {
      if (fx.has('rationing')) p.hp = Math.min(p.maxHp, p.hp + 10);
      if (fx.has('quartermastersCut')) {
        this.givePoints(o, 50);
        b.qmCut = this.time + 10;
      }
    }
    if (fx.has('strikePackage') && p.skill) this.refundCharge(p, 4 / this.abilityStats(p).cooldown);
    if (fx.has('thrifty') && p === o) this.refundCharge(p, 0.1);
    this.emit({ k: 'float', x: k.x, z: k.z, s: '+Supplies', p: p.id });
  }

  // Care Package: 15% ammo and 15 HP
  care(q) {
    this.restock(q, 0.15);
    q.hp = Math.min(q.maxHp, q.hp + 15);
  }

  // a bag ran out of time: Stockpile (if nobody took it), Cook Off (if unopened)
  bagExpired(k) {
    const o = this.playerById(k.pid);
    if (!o || k.grabbed) return;
    if (o.fx.has('stockpile')) this.refundCharge(o, 0.4 / (k.of || 1));
    if (o.fx.has('cookOff')) this.explode(k.x, k.z, 3, 150 * threatScale(this.threat), { pid: o.id });
  }

  // add `frac` of each weapon's max reserve (and optionally top up magazines)
  restock(q, frac, mags) {
    for (const w of q.weapons) {
      if (!w) continue;
      const ws = this.wstat(q, w);
      w.reserve = Math.min(ws.reserve, w.reserve + Math.ceil(ws.reserve * frac));
      if (mags) w.mag = ws.mag;
    }
  }

  // fill one weapon's magazine and reserve
  refill(p, w) {
    const st = this.wstat(p, w);
    w.mag = st.mag;
    w.reserve = st.reserve;
  }

  airstrike(p, st, scale, ax, az) {
    const fx = p.fx;
    // Forward Observer: each shell steers onto the nearest zombie near where it lands (shellLand)
    const props = { dmg: st.damage * scale, r: st.radius, pid: p.id, napalm: st.napalm, ab: true, ...(fx.has('forwardObserver') ? { spot: SPOTTER_R } : {}) };
    const n0 = this.strikes.length;
    let tx = p.x, tz = p.z, area = st.spread + st.radius;
    if (fx.has('dangerClose')) {
      // Danger Close: no aiming, a ring of blasts around you at once that throws zombies off
      const ring = 3.5, knock = { x: p.x, z: p.z, hit: new Set() }; // each zombie is thrown once per cast
      area = ring + st.radius;
      for (let i = 0; i < st.shells; i++) {
        const a = (i / st.shells) * Math.PI * 2;
        this.strikes.push({ t: 0.15, x: p.x + Math.cos(a) * ring, z: p.z + Math.sin(a) * ring, ...props, knock });
      }
    } else {
      const { dx, dz } = aimClamp(p.x, p.z, ax, az, 0, 28);
      tx = p.x + dx;
      tz = p.z + dz;
      const t0 = st.delay ?? 1;
      if (fx.has('creepingBarrage')) {
        // Creeping Barrage: a line from 2m in front of you to the target, walked over 3s
        const d = Math.hypot(dx, dz) || 1, sx = p.x + (dx / d) * 2, sz = p.z + (dz / d) * 2;
        for (let i = 0; i < st.shells; i++) {
          const f = st.shells > 1 ? i / (st.shells - 1) : 1;
          this.strikes.push({ t: t0 - 0.5 + 3 * f, x: sx + (tx - sx) * f, z: sz + (tz - sz) * f, ...props });
        }
      } else this.scheduleStrikes(tx, tz, st.spread, st.shells, t0, 0.16, props);
      // Tracer Rounds: one shell for each zombie you marked near the target (it follows it)
      if (fx.has('tracerRounds')) {
        const marked = this.zombies.filter((z) => z.traced && z.traced[p.id] > this.time && dist2(z.x, z.z, tx, tz) <= 64).sort((a, b) => dist2(a.x, a.z, tx, tz) - dist2(b.x, b.z, tx, tz));
        const mine = this.strikes.slice(n0);
        marked.slice(0, mine.length).forEach((z, i) => {
          mine[i].follow = z;
          delete z.traced[p.id];
        });
      }
    }
    this.emit({ k: 'strike', x: tx, z: tz, r: area });
    const last = Math.max(...this.strikes.slice(n0).map((s) => s.t));
    if (fx.has('coveringFire')) p.coverUntil = this.time + last;
    if (fx.has('dangerPay')) (p.buffs || (p.buffs = {})).dangerPay = this.time + 5;
    if (fx.has('resupplyRun')) this.addGrenades(p, 1);
    if (fx.has('gunship')) {
      p.gunshipT = 8;
      p.gunCd = 0;
    }
    // Coordinated Fire: turrets (anyone's) under the strike fire faster for a while
    if (fx.has('coordinatedFire')) for (const t of this.structs) if (t.kind === 'turret' && dist2(t.x, t.z, tx, tz) <= area * area) t.hasteUntil = this.time + 5;
  }

  // one of your Strike shells lands
  shellLand(s) {
    const o = this.playerById(s.pid);
    const fx = o ? o.fx : NO_FX, scale = threatScale(this.threat);
    if (s.follow && !s.follow.dead) [s.x, s.z] = [s.follow.x, s.follow.z];
    else if (s.spot) {
      // Forward Observer: onto the nearest zombie within reach, rather than empty ground
      let best = null, bd = s.spot * s.spot;
      for (const z of this.zombies) {
        if (z.dead) continue;
        const d = dist2(z.x, z.z, s.x, s.z);
        if (d < bd) [best, bd] = [z, d];
      }
      if (best) [s.x, s.z] = [best.x, best.z];
    }
    let dmg = s.dmg;
    // Fire Mission: close to where another of your shells landed lately
    if (o) {
      const recent = (o.shellPts || []).filter((q) => q.t > this.time - 2);
      if (fx.has('fireMission') && recent.some((q) => dist2(q.x, q.z, s.x, s.z) <= 9)) dmg *= 1.15;
      recent.push({ x: s.x, z: s.z, t: this.time });
      o.shellPts = recent;
    }
    // Incendiary: a Zone it lands in catches fire (checked before this shell's own napalm)
    const zone = fx.has('incendiary') ? this.zoneAt(s.x, s.z) : null;
    if (zone) zone.ablaze = { pid: s.pid, dps: 20 * scale };
    this.explode(s.x, s.z, s.r, dmg, { pid: s.pid, shell: o, knock: s.knock });
    if (fx.has('shellFragments')) {
      for (const z of [...this.zombies]) {
        if (!canHit(z) || dist2(z.x, z.z, s.x, s.z) > 25 || !hasLOS(this.world, s.x, s.z, z.x, z.z)) continue;
        this.damageZombie(z, 20 * scale, s.pid, 'shrapnel');
      }
    }
  }

  // queue `count` delayed blasts scattered evenly over a disc around (cx,cz); props go on each one
  scheduleStrikes(cx, cz, spread, count, t0, tStep, props) {
    for (let i = 0; i < count; i++) {
      const a = this.rng() * Math.PI * 2, r = Math.sqrt(this.rng()) * spread;
      this.strikes.push({ t: t0 + i * tStep, x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, ...props });
    }
  }

  // ------------------------------------------------------------ structures
  addStruct(s) {
    this.structs.push(s);
    s.cells.forEach(([x, z], i) => (this.sgrid[z * this.world.W + x] = i === s.gate ? -s.id : s.id));
    this.fieldT = 0;
  }

  // Zone tag (healing field, napalm): Shelter makes one that touches a wall of its holder last 50%
  // longer and grow 25%
  addZone(h) {
    for (const o of this.players) {
      if (o.fx.has('shelter') && this.structs.some((s) => s.kind === 'wall' && s.owner === o.id && cellDist(s, h.x, h.z) <= h.r)) {
        h.t *= 1.5;
        h.r *= 1.25;
        break;
      }
    }
    this.hazards.push(h);
  }

  // share of damage a structure shrugs off (Fortified Position, Groundwork); adds up, at most half
  structDR(s) {
    let dr = 0;
    const o = this.playerById(s.owner);
    if (o && s.kind === 'wall' && o.fx.has('groundwork') && this.time - s.born < 5) dr += 0.25;
    if (this.players.some((q) => q.fx.has('fortifiedPosition') && this.nearWall(q, s.x, s.z, 5))) dr += 0.3;
    if (o && s.kind === 'turret' && o.fx.has('bulwarkMode')) dr += 0.25;
    return Math.min(0.5, dr);
  }

  // a Deployable (wall, turret) was broken by damage, not crumbled or timed out
  structBroke(s) {
    const o = this.playerById(s.owner);
    if (!o) return;
    if (s.kind === 'wall') {
      if (o.fx.has('rubbleField')) {
        let r = 0;
        for (const [x, z] of s.cells) r = Math.max(r, Math.hypot(x + 0.5 - s.x, z + 0.5 - s.z));
        this.hazards.push({ id: this.nextId++, kind: 'rubble', x: s.x, z: s.z, r: r + 0.8, t: 8, pid: o.id });
      }
      if (o.fx.has('splinterBurst')) {
        const dmg = 200 * threatScale(this.threat);
        this.emit({ k: 'boom', x: s.x, z: s.z, r: 3 });
        for (const z of [...this.zombies]) {
          if (z.dead || cellDist(s, z.x, z.z) > 3 + z.r) continue;
          this.slowZombie(z, 'splinterBurst', 0.4, 2);
          this.damageZombie(z, dmg, o.id, 'explosive');
        }
      }
      if (o.fx.has('foreman')) this.refundCharge(o, 0.5);
    }
    if (s.kind === 'turret') this.dropScrap(s);
    if (o.fx.has('scrapRecovery') && (s.kind === 'wall' || s.kind === 'turret')) {
      this.addGrenades(o, 1);
      this.refundCharge(o, 0.2);
    }
  }

  destroyStruct(s, effect = true) {
    const i = this.structs.indexOf(s);
    if (i < 0) return;
    this.structs.splice(i, 1);
    for (const [x, z] of s.cells) this.sgrid[z * this.world.W + x] = 0;
    if (effect) this.emit({ k: 'sbreak', x: s.x, z: s.z, kind: s.kind });
    this.fieldT = 0;
  }

  // Drone Mode: a drone stays put like a turret while you're within DRONE.leash, and once you go
  // further it trails after you until it's DRONE.settle away. Drones push each other apart within
  // DRONE.gap (so Sentry Network's arcs have length) and keep DRONE.owner off you. It steers its
  // velocity toward what it wants instead of jumping there, so it eases in and out of moves.
  moveDrone(s, o, dt) {
    let wx = 0, wz = 0;
    const dx = o.x - s.x, dz = o.z - s.z, d = Math.hypot(dx, dz) || 1;
    if (d > DRONE.leash) s.trail = true;
    else if (d < DRONE.settle) s.trail = false;
    const top = playerSpeed(o, this.curWeapon(o)?.id) * DRONE.speed;
    if (s.trail) {
      // faster the further behind it is, so it catches up without overshooting
      const v = Math.min(top, (d - DRONE.settle + 0.5) * 2);
      wx += (dx / d) * v;
      wz += (dz / d) * v;
    } else if (d < DRONE.owner) {
      const v = (1 - d / DRONE.owner) * 3;
      wx -= (dx / d) * v;
      wz -= (dz / d) * v;
    }
    for (const t of this.structs) {
      if (t === s || !t.drone) continue;
      const ex = s.x - t.x, ez = s.z - t.z, e = Math.hypot(ex, ez);
      if (e >= DRONE.gap) continue;
      // two in the same spot: split them by id so they don't stay stacked
      const [ux, uz] = e > 1e-3 ? [ex / e, ez / e] : [Math.cos(s.id), Math.sin(s.id)];
      const v = (1 - e / DRONE.gap) * 4;
      wx += ux * v;
      wz += uz * v;
    }
    const k = Math.min(1, DRONE.accel * dt);
    s.vx = (s.vx || 0) + (wx - (s.vx || 0)) * k;
    s.vz = (s.vz || 0) + (wz - (s.vz || 0)) * k;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
  }

  damageStruct(s, dmg) {
    // an overloading turret (Death Rattle) can't be hurt any more
    if (s.overload || !this.structs.includes(s)) return;
    dmg *= 1 - this.structDR(s);
    s.hp -= dmg;
    s.lastHit = this.time;
    if (s.hp <= 0) {
      const o = this.playerById(s.owner);
      if (s.kind === 'turret' && o && o.fx.has('deathRattle')) {
        // Death Rattle: 5s at double fire rate, then it blows
        s.overload = true;
        s.hp = 1;
        s.life = 5;
        s.maxLife = Math.max(s.maxLife, 5);
        this.emit({ k: 'float', x: s.x, z: s.z, s: 'OVERLOAD', p: o.id });
        return;
      }
      this.destroyStruct(s);
      this.structBroke(s);
    }
  }

  updateStructs(dt) {
    for (const s of [...this.structs]) {
      if (s.kind === 'wall') {
        // Last Line's walls only stand for a few seconds
        if (s.life !== Infinity && (s.life -= dt) <= 0) {
          this.destroyStruct(s);
          continue;
        }
        const o = this.playerById(s.owner);
        if (!o || !o.fx.size) continue;
        // Fortress: 2% of max HP a second once a wall has gone 4s without a hit
        if (o.fx.has('fortress') && this.time - s.lastHit >= 4 && s.hp < s.maxHp) s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.02 * dt);
        // Barbed Wire: zombies within 1.5m are slowed
        if (o.fx.has('barbedWire')) for (const z of this.zombies) if (!z.dead && cellDist(s, z.x, z.z) <= 1.5 + z.r) this.slowZombie(z, 'barbedWire', 0.3, 0.2);
        continue;
      }
      if (s.kind !== 'turret') continue;
      const o = this.playerById(s.owner);
      const fx = o ? o.fx : NO_FX;
      if (s.drone && o) this.moveDrone(s, o, dt);
      s.life -= dt;
      if (s.life <= 0) {
        if (s.overload) {
          this.destroyStruct(s);
          this.explode(s.x, s.z, 3, s.dmg * 10, { pid: s.owner });
          this.structBroke(s);
        } else this.turretExpired(s);
        continue;
      }
      // Field Repairs: shield for anyone close (once a tick however many turrets are near);
      // Shared Frame: this turret mends Deployables nearby
      if (fx.has('fieldRepairs')) {
        const { r, rate, cap } = FIELD_REPAIRS;
        for (const q of this.players) {
          if (q.state !== 'alive' || q.fieldAt === this.time || q.shield >= cap || dist2(q.x, q.z, s.x, s.z) > r * r) continue;
          q.fieldAt = this.time;
          q.shield = Math.min(cap, q.shield + rate * dt);
        }
      }
      if (fx.has('sharedFrame')) {
        for (const t of this.structs) if (t !== s && !t.overload && t.hp < t.maxHp && cellDist(t, s.x, s.z) <= 4) t.hp = Math.min(t.maxHp, t.hp + t.maxHp * 0.04 * dt);
      }
      s.cd -= dt;
      if (s.cd > 0) continue;
      const best = this.turretTarget(s, null);
      if (!best) {
        s.cd = 0.2;
        continue;
      }
      let rate = s.rate * (s.overload ? 2 : 1) * (s.hasteUntil > this.time ? 1.5 : 1);
      if (fx.has('twinFeed') && this.structs.filter((t) => t.kind === 'turret' && t.owner === s.owner).length >= 2) rate *= 1.1;
      // Paint Marker: faster at a zombie its owner shot in the last 3s
      if (fx.has('paintMarker') && best.shotBy && best.shotBy[s.owner] > this.time) rate *= 1.15;
      s.cd = 1 / rate;
      s.ang = Math.atan2(best.z - s.z, best.x - s.x);
      this.firing = s;
      if (s.flame) this.turretFlame(s, best);
      else {
        this.turretShot(s, best);
        // Twin Barrels: a second shot, at the next closest zombie if there is one
        if (fx.has('twinBarrels')) this.turretShot(s, this.turretTarget(s, best) || best);
      }
      this.firing = null;
      this.emit({ k: 'sfx', s: 'turret', x: s.x, z: s.z });
    }
    // Sentry Network: an arc between each pair of a player's turrets within 10m
    this.netZapT = (this.netZapT || 0) - dt;
    const zap = this.netZapT <= 0;
    if (zap) this.netZapT = 0.3;
    for (const o of this.players) {
      if (!o.fx.has('sentryNetwork')) continue;
      const ts = this.structs.filter((t) => t.kind === 'turret' && t.owner === o.id);
      for (let i = 0; i < ts.length; i++) {
        for (let j = i + 1; j < ts.length; j++) {
          const a = ts[i], b = ts[j];
          if (dist2(a.x, a.z, b.x, b.z) > 100) continue;
          if (zap) this.emit({ k: 'zap', pts: [a.x, a.z, b.x, b.z], f: 0 });
          for (const z of [...this.zombies]) if (!z.dead && canHit(z) && segDist(z.x, z.z, a.x, a.z, b.x, b.z) <= 0.5 + z.r) this.damageZombie(z, a.dmg * dt, o.id, 'arc');
        }
      }
    }
  }

  // ------------------------------------------------------------ interaction
  updateInteract(p, pressed, held, dt) {
    const target = this.findInteract(p);
    p.interact = target;
    p.prompt = target ? target.text : '';
    p.promptProg = -1;
    p.promptRate = 0;
    if (!target) return;
    if (target.hold) {
      if (held) {
        const before = target.prog();
        target.progress(dt);
        p.promptProg = target.prog();
        p.promptRate = Math.max(0, (p.promptProg - before) / dt);
      } else if (target.release) {
        target.release();
      }
      if (p.promptProg < 0 && target.prog) p.promptProg = target.prog();
    } else if (pressed && target.act) {
      if (target.cost && p.points < target.cost) {
        this.emit({ k: 'sfx', s: 'nope', p: p.id, x: p.x, z: p.z });
        this.emit({ k: 'note', p: p.id, s: 'Not enough points' });
        return;
      }
      if (target.cost) {
        p.points -= target.cost;
        this.emit({ k: 'sfx', s: 'buy', x: p.x, z: p.z });
      }
      if (this.tele) this.tlog('use', { p: p.id, what: String(target.text || '').replace(/^\[E\] /, '').replace(/ — \d+$/, ''), cost: target.cost || 0 });
      target.act();
    }
  }

  findInteract(p) {
    const near = (x, z, r) => dist2(p.x, p.z, x, z) < r * r;
    // revive
    for (const q of this.players) {
      // House Call: from up to 8m, if you can see them
      const reach = near(q.x, q.z, 2) || (p.fx.has('houseCall') && near(q.x, q.z, 8) && hasLOS(this.world, p.x, p.z, q.x, q.z));
      if (q !== p && q.state === 'down' && reach) {
        // Steady Hands (yours) and Quick Fix (them inside a field) each speed it up on top
        const rate = (1 + (p.mods.reviveSpeed || 0)) * (p.fx.has('steadyHands') ? 1.15 : 1) * (this.inField(q.x, q.z, (fx) => fx.has('quickFix')) ? 1.25 : 1);
        const speed = 4 / rate;
        return {
          hold: true,
          text: 'Hold [E] to revive ' + q.name,
          progress: (dt) => {
            q.revive += dt / speed;
            q.reviver = p.id;
            if (q.revive >= 1) this.revivePlayer(q, p);
          },
          release: () => {
            if (q.reviver === p.id) q.revive = 0;
          },
          prog: () => q.revive,
        };
      }
    }
    // story stations
    if (this.step && this.step.type === 'activate') {
      for (const st of this.ss.stations) {
        if (!st.done && near(st.x, st.z, 2.4)) {
          return {
            hold: true,
            text: 'Hold [E] — ' + this.step.label,
            progress: (dt) => {
              st.prog += dt / this.step.hold;
              if (Math.floor(st.prog * 10) !== Math.floor((st.prog - dt / this.step.hold) * 10)) this.emit({ k: 'sfx', s: 'work', x: st.x, z: st.z });
            },
            prog: () => st.prog,
          };
        }
      }
    }
    const cw = this.curWeapon(p);
    // mystery box
    const bs = this.world.spots.box[this.box.spot];
    if (bs && near(bs.x, bs.z, 2.3)) {
      if (this.box.state === 'idle') {
        return { cost: BOX_COST, text: '[E] Mystery Box — ' + BOX_COST, act: () => this.openBox(p) };
      }
      if (this.box.state === 'offer' && this.box.user === p.id) {
        return { text: '[E] Take ' + RARITY[this.box.rarity].name + ' ' + WEAPONS[this.box.wid].name, act: () => {
          this.giveWeapon(p, this.box.wid, this.box.rarity);
          this.box.state = 'idle';
          this.box.wid = '';
        } };
      }
    }
    // weapons dropped from containers
    let bestPick = null, bpd = 1.7 * 1.7;
    for (const k of this.pickups) {
      if (k.kind !== 'weapon') continue;
      const d = dist2(p.x, p.z, k.x, k.z);
      if (d < bpd) {
        bpd = d;
        bestPick = k;
      }
    }
    // loot containers (whichever of container / dropped weapon is closer gets the prompt): reachable
    // from any side of the container, as long as no wall is in the way
    let bc = null, bcd = Infinity;
    for (const c of this.containers) {
      if (!c.full) continue;
      const d = this.lootReach(p, c);
      if (d < bcd) {
        bcd = d;
        bc = c;
      }
    }
    if (bestPick && !(bc && bcd < bpd)) {
      const same = p.weapons.find((w) => w && w.id === bestPick.wid);
      const label = RARITY[bestPick.rarity].name + ' ' + WEAPONS[bestPick.wid].name;
      const verb = same ? (bestPick.rarity > (same.rarity || 0) ? '[E] Upgrade to ' : '[E] Take ammo from ') : p.weapons[1] ? '[E] Swap for ' : '[E] Take ';
      return {
        text: verb + label,
        act: () => {
          this.giveWeapon(p, bestPick.wid, bestPick.rarity);
          this.pickups.splice(this.pickups.indexOf(bestPick), 1);
        },
      };
    }
    if (bc) {
      const def = CONTAINERS[bc.kind];
      return {
        hold: true,
        text: 'Hold [E] Search ' + def.name,
        progress: (dt) => {
          bc.prog += dt / def.time;
          bc.searcher = p.id;
          if (bc.prog >= 1) this.openContainer(bc, p);
        },
        release: () => {
          if (bc.searcher === p.id) bc.prog = 0;
        },
        prog: () => bc.prog,
      };
    }
    // forge
    const fs = this.world.spots.forges.find((s) => near(s.x, s.z, 2.3));
    if (fs) {
      const job = this.forgeJob;
      if (job && !this.playerById(job.pid)) this.forgeJob = null; // owner left the game
      else if (job && job.pid !== p.id) return { text: 'Weapon Forge is busy' };
      // one gun in the forges at a time (the economy gets rethought later): it waits where it went in
      else if (job && job.at && job.at !== fs) return { text: 'Your gun is in the other Weapon Forge' };
      else if (job && job.t > 0) return { text: `Forging ${this.wstat(p, job.w).name}... ${Math.ceil(job.t)}s` };
      else if (job) {
        const free = p.weapons.indexOf(null);
        const old = free < 0 ? this.curWeapon(p) : null;
        return {
          text: `[E] Take ${this.wstat(p, job.w).name}` + (old ? ` (swaps out your ${WEAPONS[old.id].name})` : ''),
          act: () => {
            const slot = free < 0 ? p.cur : free;
            p.weapons[slot] = job.w;
            p.cur = slot;
            p.reloadT = 0;
            p.fireCd = 0.35;
            this.forgeJob = null;
            this.emit({ k: 'sfx', s: 'swap', x: p.x, z: p.z, p: p.id });
          },
        };
      }
      if (cw.forged >= 2) return { text: 'Weapon fully forged' };
      if (cw.forged && (cw.fkills || 0) < FORGE2.kills) return { text: `Forge XX unlocks after ${FORGE2.kills} kills with this gun (${cw.fkills || 0}/${FORGE2.kills})` };
      const cost = cw.forged ? FORGE2.cost : FORGE.cost;
      return {
        cost,
        text: `[E] Weapon Forge: upgrade ${WEAPONS[cw.id].name} to ${cw.forged ? 'XX' : 'X'} — ${cost}`,
        act: () => {
          // the gun goes into the forge; keep the other one in hand (or a loaner pistol)
          const i = p.weapons.indexOf(cw);
          p.weapons[i] = null;
          if (i === 0) [p.weapons[0], p.weapons[1]] = [p.weapons[1], null];
          if (!p.weapons[0]) p.weapons[0] = this.makeWeapon('pistol');
          p.cur = 0;
          p.reloadT = 0;
          cw.forged = (cw.forged || 0) + 1;
          cw.fkills = 0;
          this.refill(p, cw);
          this.forgeJob = { pid: p.id, w: cw, t: FORGE.time, at: fs };
          this.emit({ k: 'sfx', s: 'forgestart', x: fs.x, z: fs.z });
        },
      };
    }
    // upgrade machine: buy one skill-web point (Bargains come later)
    const shop = this.world.spots.shops.find((s) => near(s.x, s.z, 2.1));
    if (shop) {
      const cost = SHOP_COST + SHOP_STEP * p.shopBuys;
      return {
        cost,
        text: '[E] Upgrade Machine: +1 skill point — ' + cost,
        act: () => {
          p.shopBuys++;
          p.webPts++;
          this.emit({ k: 'sfx', s: 'perk', x: shop.x, z: shop.z });
          this.emit({ k: 'float', x: p.x, z: p.z, s: '+1 skill point', p: p.id });
        },
      };
    }
    // perks
    for (const s of this.world.spots.perk) {
      if (near(s.x, s.z, 2.1)) {
        const pk = PERKS[s.perk];
        if (p.perks[s.perk]) return { text: pk.name + ' (owned)' };
        return {
          cost: pk.cost,
          text: '[E] ' + pk.name + ': ' + pk.desc + ' — ' + pk.cost,
          act: () => {
            this.givePerk(p, s.perk);
            this.emit({ k: 'sfx', s: 'perk', x: s.x, z: s.z });
          },
        };
      }
    }
    // tear down a player-built wall (so nobody can ever stay walled in)
    let bw = null, bwd = 1.5 * 1.5;
    for (const s of this.structs) {
      if (s.kind !== 'wall') continue;
      for (const [x, z] of s.cells) {
        const d = dist2(p.x, p.z, x + 0.5, z + 0.5);
        if (d < bwd) {
          bwd = d;
          bw = s;
        }
      }
    }
    if (bw) {
      const wall = bw;
      return {
        hold: true,
        text: 'Hold [E] Dismantle wall',
        progress: (dt) => {
          wall.prog = (wall.prog || 0) + dt / 1.5;
          wall.taker = p.id;
          if (wall.prog >= 1) this.destroyStruct(wall);
        },
        release: () => {
          if (wall.taker === p.id) wall.prog = 0;
        },
        prog: () => wall.prog || 0,
      };
    }
    return null;
  }

  giveWeapon(p, wid, rarity = 0) {
    if (this.tele) this.tlog('gun', { p: p.id, wid, rarity });
    const slot = p.weapons.findIndex((w) => w && w.id === wid);
    if (slot >= 0) {
      const w = p.weapons[slot];
      if (rarity > (w.rarity || 0)) {
        p.weapons[slot] = this.makeWeapon(wid, w.forged, rarity);
      } else {
        this.refill(p, w);
      }
      p.cur = slot;
    } else if (!p.weapons[1]) {
      p.weapons[1] = this.makeWeapon(wid, false, rarity);
      p.cur = 1;
    } else {
      p.weapons[p.cur] = this.makeWeapon(wid, false, rarity);
    }
    const nw = p.weapons[p.cur];
    nw.reserve = this.wstat(p, nw).reserve;
    p.reloadT = 0;
    p.fireCd = 0.3;
    this.emit({ k: 'sfx', s: 'pickup', x: p.x, z: p.z });
  }

  revivePlayer(q, by) {
    q.state = 'alive';
    q.hp = q.maxHp * 0.5;
    q.revive = 0;
    q.surgeon = 0;
    // Second Wind: full health and a burst of speed
    if (by && by.fx.has('secondWind')) {
      q.hp = q.maxHp;
      (q.buffs || (q.buffs = {})).secondWind = this.time + 3;
    }
    q.invuln = 2;
    q.lastHurt = this.time;
    if (by) by.revives++;
    // Field Kit: a shield for both of you
    if (by && by.fx.has('fieldKit')) {
      q.shield = Math.max(q.shield, 25);
      by.shield = Math.max(by.shield, 25);
    }
    if (by) this.givePoints(by, 100);
    this.emit({ k: 'msg', s: q.name + ' was revived' + (by ? ' by ' + by.name : '') });
  }

  // damage over time (burning, acid / fire pools). Bypasses hurtPlayer on purpose for now: the Aegis
  // shield doesn't soak it and no 'hurt' event fires (pending a design decision); a lethal tick still
  // goes through hurtPlayer to handle downing.
  dotPlayer(p, dmg) {
    if (p.invuln <= 0) {
      p.hp -= dmg;
      p.lastHurt = this.time;
      if (p.hp <= 0) this.hurtPlayer(p, 1, 'burn', true);
    }
  }

  // src: the zombie (or a label) that did it, for telemetry. steady: a drain's tick, which neither
  // waits for nor gives hit I-frames
  hurtPlayer(p, dmg, src = null, steady = false) {
    if (p.state !== 'alive' || p.invuln > 0) return;
    if (p.iframe > 0 && !steady) {
      if (this.tele) this.tlog('blocked', { p: p.id, src: srcName(src), dmg: r2(dmg) });
      return;
    }
    const raw = dmg;
    // every damage-taken bonus adds together (web stats and where you stand), never below half
    const dr = (p.mods.dmgTaken || 0) + p.aura.dmgTaken;
    if (dr) dmg *= Math.max(0.5, 1 - dr);
    let absorbed = 0;
    if (p.shield > 0) {
      absorbed = Math.min(p.shield, dmg);
      p.shield -= absorbed;
      dmg -= absorbed;
    }
    p.hp -= dmg;
    p.lastHurt = this.time;
    this.emit({ k: 'hurt', p: p.id, x: p.x, z: p.z });
    if (this.tele) this.tlog('hit', { p: p.id, src: srcName(src), raw: r2(raw), dmg: r2(dmg), sh: r2(absorbed), hp: r2(Math.max(0, p.hp)), ...(steady ? { steady: 1 } : {}) });
    if (p.hp > 0 && !steady) p.iframe = HIT_IFRAMES;
    if (p.hp <= 0 && this.lastLine(p)) return;
    if (p.hp <= 0 && this.miracle(p)) return;
    if (p.hp <= 0) {
      p.hp = 0;
      p.downs++;
      p.perks = {};
      p.maxHp = p.baseMaxHp;
      p.reloadT = 0;
      p.burnT = 0;
      const others = this.players.some((q) => q !== p && q.state === 'alive');
      if (p.fx.has('lastStand') && !p.lastStandUsed) {
        // Last Stand (Fortitude border): once per run
        p.lastStandUsed = true;
        p.selfRevive = true;
        p.state = 'down';
        p.bleed = 3;
        this.emit({ k: 'msg', s: 'LAST STAND', sub: p.name + ' is getting back up!' });
      } else if (this.players.length > 1 && others) {
        p.state = 'down';
        p.revive = 0;
        p.giveUp = 0;
        this.emit({ k: 'msg', s: p.name + ' is down!', sub: 'Hold E near them to revive' });
      } else if (this.players.length === 1 && !p.secondWindUsed) {
        // solo players get one automatic self-revive per game
        p.secondWindUsed = true;
        p.selfRevive = true;
        p.state = 'down';
        p.bleed = 3;
        this.emit({ k: 'msg', s: 'SECOND WIND', sub: 'Getting back up... this only happens once!' });
      } else {
        p.state = this.players.length > 1 ? 'down' : 'dead';
        p.revive = 0;
        p.giveUp = 0;
        p.deadAt = this.time;
      }
      this.emit({ k: 'sfx', s: 'down', x: p.x, z: p.z });
      if (this.tele) this.tlog('down', { p: p.id, src: srcName(src), state: p.state, self: p.selfRevive ? 1 : 0, downs: p.downs });
    }
  }

  // telemetry (dev playtests, src/telemetry.js): a callback set from outside, null otherwise
  tlog(type, data) {
    if (this.tele) this.tele(type, data);
  }

  // what "once per objective" counts: objectives done (endless, with none, counts threat levels)
  get encounter() {
    return this.story ? this.objN : this.threatStep;
  }

  // Last Line (Brick capstone): you or an ally within 8m of a Brick holding it would go down. Walls
  // burst up around them for 6s and they're immune for 2s instead. Once per objective for each player.
  lastLine(q) {
    if (q.lastLineAt === this.encounter) return false;
    const o = this.players.find((b) => b.state === 'alive' && b.fx.has('lastLine') && Math.hypot(b.x - q.x, b.z - q.z) <= 8);
    if (!o) return false;
    q.lastLineAt = this.encounter;
    q.hp = 1;
    q.invuln = 2;
    const st = this.abilityStats(o), scale = threatScale(this.threat);
    const cx = Math.floor(q.x), cz = Math.floor(q.z), cells = [];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (Math.max(Math.abs(dx), Math.abs(dz)) === 2 && this.cellFreeForStruct(cx + dx, cz + dz)) cells.push([cx + dx, cz + dz]);
    if (cells.length) {
      this.addStruct({
        id: this.nextId++, kind: 'wall', owner: o.id, cells, x: q.x, z: q.z, horizontal: false, gate: -1,
        hp: st.wallHp * scale, maxHp: st.wallHp * scale, spikes: st.spikes, heavy: !!st.steel, life: 6, born: this.time, lastHit: this.time,
      });
      this.emit({ k: 'sfx', s: 'build', x: q.x, z: q.z });
    }
    this.emit({ k: 'msg', s: 'LAST LINE', sub: q.name + ' is walled in!' });
    return true;
  }

  // ------------------------------------------------------------ box / pickups
  openBox(p) {
    this.box.state = 'spin';
    this.box.t = 3;
    this.box.user = p.id;
    this.box.uses++;
    this.emit({ k: 'sfx', s: 'box', x: p.x, z: p.z });
  }

  updateBox(dt) {
    const b = this.box;
    if (b.state === 'idle') return;
    b.t -= dt;
    if (b.t > 0) return;
    if (b.state === 'spin') {
      if (b.uses >= b.movesAt && this.world.spots.box.length > 1) {
        b.state = 'moving';
        b.t = 4;
        const u = this.playerById(b.user);
        if (u) u.points += BOX_COST;
        this.emit({ k: 'msg', s: 'The Mystery Box is moving...' });
        this.emit({ k: 'sfx', s: 'boxmove', x: 0, z: 0 });
        return;
      }
      const u = this.playerById(b.user);
      // rarity first: guns with a minimum rarity only turn up on rolls that high. The box is the loot
      // formula with a bonus of 1 luck, and never offers a gun its user already has
      const bs = this.world.spots.box[b.spot], tier = bs ? this.tierAt(bs.x, bs.z) : 1;
      b.rarity = rollRarity(this.rng, 1 + lootLuck(tier, this.threat), 1);
      b.wid = this.pickGun(b.rarity, lootLevel(tier, this.threat), (w) => !!u && u.weapons.some((x) => x && x.id === w));
      b.state = 'offer';
      b.t = 10;
    } else if (b.state === 'offer') {
      b.state = 'idle';
      b.wid = '';
    } else if (b.state === 'moving') {
      let next = b.spot;
      while (next === b.spot) next = this.rng.int(0, this.world.spots.box.length - 1);
      b.spot = next;
      b.state = 'idle';
      b.uses = 0;
      b.movesAt = this.rng.int(...BOX_MOVES);
    }
  }

  // squared distance from a player to the nearest searchable point of a container, or Infinity
  // when it is out of reach or behind a wall
  lootReach(p, c) {
    if (!c.box) {
      const d = dist2(p.x, p.z, c.x, c.z);
      return d < LOOT_REACH_GROUND * LOOT_REACH_GROUND ? d : Infinity;
    }
    const [x0, z0, x1, z1] = c.box;
    const cx = Math.max(x0, Math.min(x1, p.x)), cz = Math.max(z0, Math.min(z1, p.z));
    const d = dist2(p.x, p.z, cx, cz);
    if (d >= LOOT_REACH * LOOT_REACH) return Infinity;
    // aim just outside the container's edge, toward the player, so its own cells don't count as a wall
    const k = 0.05 / (Math.sqrt(d) || 1);
    return hasLOS(this.world, p.x, p.z, cx + (p.x - cx) * k, cz + (p.z - cz) * k) ? d : Infinity;
  }

  updateForge(dt) {
    const job = this.forgeJob;
    if (!job || job.t <= 0) return;
    job.t -= dt;
    if (job.t > 0) return;
    job.t = 0;
    const fs = job.at || this.world.spots.forge;
    this.emit({ k: 'sfx', s: 'forge', x: fs.x, z: fs.z });
    this.emit({ k: 'note', p: job.pid, s: 'Your gun is ready at the Weapon Forge' });
  }

  openContainer(c, p) {
    c.full = false;
    c.prog = 0;
    const def = CONTAINERS[c.kind];
    const kinds = Object.keys(def.loot);
    const roll = this.rng.weighted(kinds, (k) => def.loot[k]);
    // loot pops out toward the player
    const a = Math.atan2(p.z - c.z, p.x - c.x);
    let x = (c.x + p.x) / 2, z = (c.z + p.z) / 2;
    // pick a free spot that isn't on top of another container's search point
    for (const off of [0, 1.2, -1.2, 2.4, -2.4, Math.PI]) {
      const tx = c.x + Math.cos(a + off) * 1.1, tz = c.z + Math.sin(a + off) * 1.1;
      if (circleBlocked(this.world, this.sgrid, tx, tz, 0.3)) continue;
      if (this.containers.some((o) => o !== c && dist2(o.x, o.z, tx, tz) < 1.5 * 1.5)) continue;
      x = tx;
      z = tz;
      break;
    }
    const base = { id: this.nextId++, x, z, fx: c.x, fz: c.z };
    let rarity = -1;
    if (roll === 'weapon') {
      const tier = this.tierAt(c.x, c.z);
      rarity = rollRarity(this.rng, def.luck + lootLuck(tier, this.threat), def.minRarity || 0);
      const wid = this.pickGun(rarity, lootLevel(tier, this.threat));
      this.pickups.push({ ...base, kind: 'weapon', wid, rarity, t: 150 });
    } else if (roll === 'cash') {
      this.pickups.push({ ...base, kind: 'cash', amount: 100 + this.rng.int(0, 4) * 50, t: 60 });
    } else {
      this.pickups.push({ ...base, kind: roll, t: 60 });
    }
    this.emit({ k: 'loot', x: c.x, z: c.z, r: rarity, c: c.id });
    if (this.tele) this.tlog('loot', { p: p.id, box: c.kind, got: roll, ...(roll === 'weapon' ? { gun: this.pickups[this.pickups.length - 1].wid, rarity } : {}) });
  }

  spawnPowerup(x, z, pw) {
    this.pickups.push({ id: this.nextId++, kind: 'power', pw, x, z, t: 25 });
  }

  updatePickups(dt) {
    for (const k of [...this.pickups]) {
      if (k.t !== undefined) {
        k.t -= dt;
        if (k.t <= 0) {
          this.pickups.splice(this.pickups.indexOf(k), 1);
          if (k.kind === 'supply') this.bagExpired(k);
          continue;
        }
      }
      if (k.kind === 'weapon') continue;
      if (k.kind === 'supply') {
        // Bait Bag: zombies close to it take more damage
        if (k.bait) for (const z of this.zombies) if (dist2(z.x, z.z, k.x, k.z) <= 16) this.markZombie(z, 'baitBag', 0.2, 0.1);
        this.grabSupply(k);
        continue;
      }
      if (k.kind === 'crate') {
        const q = this.players.find((a) => a.state === 'alive' && dist2(a.x, a.z, k.x, k.z) <= 1.3 * 1.3);
        if (!q) continue;
        this.pickups.splice(this.pickups.indexOf(k), 1);
        this.lendLauncher(q);
        this.emit({ k: 'sfx', s: 'pickup', x: k.x, z: k.z });
        continue;
      }
      if (k.kind === 'scrap') {
        const o = this.playerById(k.pid);
        if (!o || o.state !== 'alive' || dist2(o.x, o.z, k.x, k.z) > 1.3 * 1.3) continue;
        this.pickups.splice(this.pickups.indexOf(k), 1);
        this.refundCharge(o, 0.3);
        const w = this.curWeapon(o);
        w.mag = this.wstat(o, w).mag;
        this.emit({ k: 'sfx', s: 'pickup', x: k.x, z: k.z });
        this.emit({ k: 'float', x: k.x, z: k.z, s: '+Scrap', p: o.id });
        continue;
      }
      // a dropped magazine waits for someone it would help
      const p = this.players.find((q) => q.state === 'alive' && dist2(q.x, q.z, k.x, k.z) < 1.3 * 1.3 && (k.kind !== 'mag' || this.magUseful(q)));
      if (!p) continue;
      this.pickups.splice(this.pickups.indexOf(k), 1);
      if (k.kind === 'power') this.applyPowerup(k.pw, p);
      else if (k.kind === 'item') this.collectItem(k, p);
      else this.collectSupply(k, p);
    }
  }

  // how likely p's kill is to drop a magazine (AMMO_DROP): more the emptier their gun
  magChance(p) {
    const w = this.curWeapon(p), ws = w && this.wstat(p, w);
    if (!ws) return 0;
    const fill = Math.min(1, (w.mag + w.reserve) / (ws.mag + ws.reserve));
    return AMMO_DROP.min + (AMMO_DROP.max - AMMO_DROP.min) * (1 - fill);
  }

  // would a dropped magazine give p anything (their current gun short of full)?
  magUseful(p) {
    const w = this.curWeapon(p), ws = w && this.wstat(p, w);
    return !!ws && (w.mag < ws.mag || w.reserve < ws.reserve);
  }

  collectSupply(k, p) {
    let text = '';
    if (k.kind === 'mag') {
      const w = this.curWeapon(p), ws = this.wstat(p, w);
      w.mag = ws.mag;
      w.reserve = Math.min(ws.reserve, w.reserve + ws.mag);
      text = '+Magazine';
    } else if (k.kind === 'ammo') {
      this.pickupAmmo(p, 0.5);
      text = '+Ammo';
    } else if (k.kind === 'cash') {
      this.givePoints(p, k.amount);
      text = '+' + k.amount + ' points';
    } else if (k.kind === 'grenade') {
      this.addGrenades(p, 1);
      text = '+1 Grenade';
    } else if (k.kind === 'health') {
      p.hp = Math.min(p.maxHp, p.hp + 50);
      text = '+50 Health';
    }
    this.emit({ k: 'sfx', s: 'pickup', x: k.x, z: k.z });
    this.emit({ k: 'float', x: k.x, z: k.z, s: text, p: p.id });
    if (this.tele) this.tlog('supply', { p: p.id, kind: k.kind });
  }

  applyPowerup(pw, p) {
    this.emit({ k: 'power', pw, s: POWERUPS[pw].name });
    if (pw === 'maxammo') {
      for (const q of this.players) {
        this.restock(q, 1);
        q.grenades = Math.max(q.grenades, this.maxGrenades(q));
      }
    } else if (pw === 'instakill') this.instakill = 20;
    else if (pw === 'double') this.double = 20;
    else if (pw === 'nuke') {
      for (const z of [...this.zombies]) {
        if (z.boss || z.mini) continue;
        this.killZombie(z, null, 'nuke');
      }
      for (const q of this.players) this.givePoints(q, 400);
      this.emit({ k: 'nuke' });
    }
  }

  // ------------------------------------------------------------ threat and spawning
  updateThreat(dt) {
    this.threat += (this.creep * dt) / 60;
    while (Math.floor(this.threat) > this.threatStep) {
      this.threatStep++;
      this.onThreatStep();
    }
  }

  // set the threat outright (tests, harnesses), without the whole-level effects
  setThreat(t) {
    this.threat = t;
    this.threatStep = Math.floor(t);
  }

  // each whole threat level: some searched containers restock, grenades, a fresh powerup allowance
  onThreatStep() {
    const t = this.threatStep;
    this.powerupsThisStep = 0;
    for (const c of this.containers) if (!c.full && this.rng() < RESTOCK_CHANCE) c.full = true;
    for (const p of this.players) this.addGrenades(p, 2);
    this.emit({ k: 'threat', t });
  }

  // an objective is done: a threat step, a calm to regroup in, and the dead come back
  objectiveDone() {
    this.objN++;
    this.threat += THREAT.step;
    this.calmT = THREAT.calm;
    this.kaboom();
    for (const p of this.players) if (p.state === 'dead') this.respawnPlayer(p);
  }

  // how many regular zombies a round at this threat would have sent (the base for spawn numbers)
  roundSize() {
    return (5 + this.threat * 3) * ZOMBIE_COUNT * this.map.crowd * (1 + 0.6 * (this.n - 1));
  }

  // most regular zombies alive at once: the old mid-round density, times frac
  spawnCap(frac) {
    const full = Math.min(64, 20 + this.threat + 6 * (this.n - 1), Math.max(8, Math.ceil(this.roundSize() * 0.45)));
    return Math.max(4, Math.round(full * frac));
  }

  // seconds between spawns at this threat
  spawnGap() {
    return Math.max(0.75, 2.2 - this.threat * 0.08) / ZOMBIE_COUNT / this.map.crowd / (1 + 0.35 * (this.n - 1));
  }

  // zombies come continuously. Horde objectives fill the cap and come faster, and every 75-120s a
  // roaming pack comes through on top of the usual. Nothing spawns during a calm.
  updateSpawns(dt) {
    if (this.calmT > 0) {
      this.calmT -= dt;
      return;
    }
    this.roamT -= dt;
    if (this.roamT <= 0) {
      this.roamT = THREAT.roam[0] + this.rng() * (THREAT.roam[1] - THREAT.roam[0]);
      this.pack = Math.round(this.roundSize() * THREAT.pack);
      this.emit({ k: 'roam' });
    }
    const horde = !!(this.step && this.step.horde && !this.ss.waiting);
    const pushed = horde || this.pack > 0;
    this.maxAlive = this.spawnCap(pushed ? 1 : THREAT.ambient);
    this.spawnT -= dt;
    if (this.spawnT > 0 || this.regularCount() >= this.maxAlive) return;
    this.spawnT = this.spawnGap() * (horde ? 0.7 : 1) * (this.pack > 0 ? 0.35 : 1) * (0.7 + this.rng() * 0.6);
    if (this.spawnRegular() && this.pack > 0) this.pack--;
  }

  // zombies that aren't bosses or minibosses
  regularCount() {
    return this.zombies.filter((z) => !z.boss && !z.mini).length;
  }

  pickSpawnPoint(minD = 9, maxD = 42) {
    const alive = this.players.filter((p) => p.state === 'alive');
    if (!alive.length) return null;
    const cands = [];
    for (const s of this.world.spots.zspawn) {
      const fd = this.field.distAt(s.x, s.z);
      if (!(fd >= minD && fd <= maxD)) continue;
      if (alive.some((p) => dist2(p.x, p.z, s.x, s.z) < 7.5 * 7.5)) continue;
      if (this.sgrid[Math.floor(s.z) * this.world.W + Math.floor(s.x)]) continue;
      cands.push(s);
    }
    if (cands.length) return this.rng.pick(cands);
    let best = null, bd = Infinity;
    for (const s of this.world.spots.zspawn) {
      const fd = this.field.distAt(s.x, s.z);
      if (fd >= 6 && fd < bd) {
        bd = fd;
        best = s;
      }
    }
    return best;
  }

  spawnRegular() {
    const sp = this.pickSpawnPoint();
    if (!sp) return false;
    // each area has its own pool (the snow's leapers, the lab's phantoms); a map without areas, its own
    const area = this.world.areas.length ? areaAt(this.world, sp.x, sp.z) : null;
    const pool = ((area && area.zombies) || this.map.zombies).filter((e) => e.minThreat <= this.threat);
    const e = this.rng.weighted(pool, (x) => x.weight + (x.type !== 'walker' ? Math.min(4, this.threat * 0.25) : 0));
    // hunt steps: the quarry turns up a lot more while it is being hunted
    const hunt = this.step && this.step.type === 'hunt' && !this.ss.waiting && this.rng() < 0.35;
    this.spawnZombie(hunt ? this.step.zombie : e.type, sp.x + (this.rng() - 0.5) * 0.6, sp.z + (this.rng() - 0.5) * 0.6);
    return true;
  }

  // A zombie left far behind climbs back out of the ground at a spawn point near the players,
  // keeping its health and everything else. False if there's no spawn point to use yet.
  regroup(z) {
    const sp = z.boss || z.mini ? this.pickSpawnPoint(14, 42) : this.pickSpawnPoint();
    z.lostT = 0;
    if (!sp) return false;
    z.x = sp.x;
    z.z = sp.z;
    z.state = 'rise';
    z.t = z.boss || z.mini ? 2.4 : 1.4;
    z.target = null;
    this.emit({ k: 'spawn', x: sp.x, z: sp.z, big: z.boss || z.mini ? 1 : 0 });
    return true;
  }

  spawnBossNear(type) {
    const sp = this.pickSpawnPoint(14, 60) || this.world.spots.zspawn[0];
    return this.spawnZombie(type, sp.x, sp.z);
  }

  spawnZombie(type, x, z, rise = true) {
    const def = ZOMBIES[type];
    const n = this.n;
    let hp;
    if (def.fixedHp) {
      hp = def.hp * (1 + 0.75 * (n - 1));
    } else if (def.egg || def.clone) {
      hp = def.hp * (1 + 0.5 * (n - 1)) * (1 + 0.05 * this.threat);
    } else {
      hp = def.hp * (1 + 0.16 * (this.threat - 1)) * (1 + 0.35 * (n - 1));
    }
    // damage: +4% a threat level, up to double at 26
    const dm = def.fixedHp ? 1 : 1 + Math.min(1, 0.04 * (this.threat - 1));
    const speed = def.fixedHp
      ? def.speed
      : Math.min(ZOMBIE_SPEED_CAP, def.speed * (0.9 + this.rng() * 0.2) * (1 + Math.min(0.45, 0.025 * (this.threat - 1))));
    const zb = {
      id: this.nextId++, type, def, x, z, r: def.radius, cr: Math.min(def.radius, 0.45), ang: this.rng() * Math.PI * 2,
      hp, maxHp: hp, speed, damage: def.damage * dm, dm,
      state: rise ? 'rise' : 'move', t: rise ? (def.boss || def.miniboss ? 2.4 : 1.4) : 0,
      atkCd: 0.5, cds: {}, boss: !!def.boss, mini: !!def.miniboss,
      burn: 0, stun: 0, buff: 0, losT: 0, los: false, target: null, targetT: 0, specialCd: 1 + this.rng() * 2,
      trailT: 0, hurtT: 0,
    };
    if (zb.boss || zb.mini) for (const a of def.abilities) zb.cds[a] = 2 + this.rng() * 3;
    if (def.egg) zb.hatchT = def.egg.hatch;
    if (def.clone) zb.life = def.clone.life;
    this.zombies.push(zb);
    if (rise) this.emit({ k: 'spawn', x, z, big: zb.boss || zb.mini ? 1 : 0 });
    if (zb.boss || zb.mini) this.emit({ k: 'boss', s: def.name, b: zb.boss ? 1 : 0 });
    return zb;
  }

  // ------------------------------------------------------------ zombies
  // Bulwark Mode: the closest such turret within 6m of zombie z
  baitFor(z, bulwarks) {
    let best = null, bd = 36;
    for (const s of bulwarks) {
      const d = dist2(s.x, s.z, z.x, z.z);
      if (d < bd) [best, bd] = [s, d];
    }
    return best;
  }

  // the closest bait bag within 8m of zombie z
  bagFor(z, bags) {
    let best = null, bd = 64;
    for (const k of bags) {
      const d = dist2(k.x, k.z, z.x, z.z);
      if (d < bd) [best, bd] = [k, d];
    }
    return best;
  }

  // walk toward (x,tz) until within stop
  walkTo(z, x, tz, stop, dt) {
    const dx = x - z.x, dz = tz - z.z, d = Math.hypot(dx, dz) || 1;
    z.ang = Math.atan2(dz, dx);
    z.state = 'move';
    if (d <= stop) return;
    const sp = z.speed * (z.slowMul ?? 1);
    moveCircle(this.world, this.sgrid, z, (dx / d) * sp * dt, (dz / d) * sp * dt, z.cr);
  }

  // walk at structure s and hit it once in reach
  chaseStruct(z, s, dt) {
    const dx = s.x - z.x, dz = s.z - z.z, d = Math.hypot(dx, dz) || 1;
    z.ang = Math.atan2(dz, dx);
    z.state = 'move';
    z.atkCd -= dt;
    if (d > z.r + 0.75) {
      const sp = z.speed * (z.slowMul ?? 1);
      const frac = moveCircle(this.world, this.sgrid, z, (dx / d) * sp * dt, (dz / d) * sp * dt, z.cr);
      if (frac < 0.35) this.attackStructAhead(z, dx / d, dz / d, 0);
    } else this.hitStruct(z, s, dx / d, dz / d);
  }

  updateZombies(dt) {
    const zs = this.zombies;
    const baits = this.pickups.filter((k) => k.kind === 'supply' && k.bait);
    const bulwarks = this.structs.filter((s) => s.kind === 'turret' && !s.overload && this.playerById(s.owner)?.fx.has('bulwarkMode'));
    const drones = this.structs.filter((s) => s.drone && !s.overload);
    const alive = this.players.filter((p) => p.state === 'alive');
    // screamer buffs
    for (const z of zs) {
      if (z.buff > 0) z.buff -= dt;
      if (z.rally > 0) z.rally -= dt;
      if (z.slows) z.slowMul = 1 - tickEffects(z.slows, dt, Math.max);
      if (z.amps) z.ampAdd = tickEffects(z.amps, dt, (a, b) => a + b);
    }
    for (const z of zs) {
      if (z.def.scream && z.state !== 'rise') {
        const r2 = z.def.scream.radius * z.def.scream.radius;
        for (const o of zs) if (o !== z && dist2(o.x, o.z, z.x, z.z) < r2) o.buff = Math.max(o.buff, 0.4);
      }
    }
    for (const z of [...zs]) {
      if (z.dead) continue;
      if (z.hurtT > 0) z.hurtT -= dt;
      if (z.burn > 0) {
        z.burn -= dt;
        this.damageZombie(z, z.burnDps * dt, z.burnBy, 'burn');
        if (z.dead) continue;
      }
      if (z.state === 'rise') {
        z.t -= dt;
        if (z.t <= 0) z.state = 'move';
        continue;
      }
      if (z.stun > 0) {
        z.stun -= dt;
        continue;
      }
      if (z.def.egg) {
        z.hatchT -= dt;
        if (z.hatchT <= 0) this.hatchEgg(z);
        continue;
      }
      if (z.def.clone) {
        z.life -= dt;
        if (z.life <= 0) {
          this.emit({ k: 'blink', x: z.x, z: z.z, x2: z.x, z2: z.z });
          this.removeZombie(z);
          continue;
        }
      }
      // left outside the path field: rather than wall itself in on the way back (the field is
      // what steers round buildings), it regroups near the players after a few seconds
      if (this.field.ready && this.field.distAt(z.x, z.z) === Infinity) {
        z.lostT = (z.lostT || 0) + dt;
        if (z.lostT > LOST_TIME && this.regroup(z)) continue;
      } else z.lostT = 0;
      // target selection
      z.targetT -= dt;
      if (z.targetT <= 0 || !z.target || z.target.state !== 'alive') {
        z.targetT = 0.5;
        let best = null, bd = Infinity;
        for (const p of alive) {
          const d = dist2(p.x, p.z, z.x, z.z);
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
        z.target = best;
      }
      const tgt = z.target;
      if (!tgt) {
        z.state = 'move';
        continue;
      }
      const bait = bulwarks.length && !z.boss && !z.mini ? this.baitFor(z, bulwarks) : null;
      if (bait) {
        this.chaseStruct(z, bait, dt);
        continue;
      }
      // Bait Bag: a bag within 8m pulls it in, unless a player is within 3m
      const bag = baits.length && !z.boss && !z.mini && dist2(tgt.x, tgt.z, z.x, z.z) > 9 ? this.bagFor(z, baits) : null;
      if (bag) {
        this.walkTo(z, bag.x, bag.z, 1.2, dt);
        continue;
      }
      const dx = tgt.x - z.x, dz = tgt.z - z.z;
      const dist = Math.hypot(dx, dz);
      z.losT -= dt;
      if (z.losT <= 0) {
        z.losT = 0.25 + this.rng() * 0.1;
        z.los = dist < 30 && hasLOS(this.world, z.x, z.z, tgt.x, tgt.z);
        z.walk = z.los && dist < 9 && clearPath(this.world, this.sgrid, z.x, z.z, tgt.x, tgt.z, z.cr);
      }
      z.cdTick = dt;
      if ((z.boss || z.mini) && this.bossThink(z, tgt, dist, dt)) continue;
      if (this.specialThink(z, tgt, dist, dt)) continue;

      // melee attack: regular zombies start the swing a little early and lunge
      // through it, so players can't dodge every hit just by walking
      const reach = z.r + tgt.r + 0.45;
      const big = z.boss || z.mini;
      z.atkCd -= dt;
      // a wall between this zombie and its target soaks the attack instead
      const wall = dist < reach + 0.8 ? this.structBetween(z.x, z.z, tgt.x, tgt.z) : null;
      if (z.state === 'attack') {
        z.t -= dt;
        const lunge = z.speed * 1.4 * (z.slowMul ?? 1);
        if (!big && dist > reach * 0.6) moveCircle(this.world, this.sgrid, z, (dx / dist) * lunge * dt, (dz / dist) * lunge * dt, z.cr);
        if (z.t <= 0) {
          z.state = 'move';
          if (dist < reach + (big ? 0.5 : 0.8) && !wall) {
            if (z.def.ignite && tgt.invuln <= 0) {
              tgt.burnT = z.def.ignite.time;
              tgt.burnDps = z.def.ignite.dps * z.dm;
            }
            this.hurtPlayer(tgt, this.zdmg(z), z);
            if (tgt.mods.thorns) this.damageZombie(z, tgt.mods.thorns * threatScale(this.threat), tgt.id, 'spikes');
          }
          z.atkCd = z.def.attackRate;
        }
        continue;
      }
      if (wall) {
        z.ang = Math.atan2(dz, dx);
        this.hitStruct(z, wall, dx / dist, dz / dist);
        continue;
      }
      // a drone has no cell to bump into: one in reach, nearer than the target, takes the swing
      if (!big && drones.length && z.atkCd <= 0) {
        const dr = drones.find((s) => dist2(s.x, s.z, z.x, z.z) < (z.r + 0.8) * (z.r + 0.8) && dist2(s.x, s.z, z.x, z.z) < dist * dist);
        if (dr) {
          const ex = dr.x - z.x, ez = dr.z - z.z, ed = Math.hypot(ex, ez) || 1;
          z.ang = Math.atan2(ez, ex);
          this.hitStruct(z, dr, ex / ed, ez / ed);
          continue;
        }
      }
      if (dist < reach + (big ? 0 : 0.4) && z.atkCd <= 0) {
        z.state = 'attack';
        z.t = big ? 0.35 : 0.3;
        z.ang = Math.atan2(dz, dx);
        continue;
      }
      if (dist < reach - 0.15) {
        z.ang = Math.atan2(dz, dx);
        continue;
      }
      // movement
      let mx, mz;
      if (z.walk && dist < 9) {
        mx = dx / dist;
        mz = dz / dist;
      } else {
        const f = this.field.dirAt(z.x, z.z);
        if (f) {
          mx = f.x;
          mz = f.z;
        } else {
          mx = dx / (dist || 1);
          mz = dz / (dist || 1);
        }
      }
      let sp = z.speed * (z.buff > 0 ? 1.45 : 1) * (z.slowMul ?? 1);
      if (z.def.spit && z.los && dist < z.def.spit.range * 0.75) sp = 0;
      // turn smoothly
      const want = Math.atan2(mz, mx);
      z.ang += angDiff(want, z.ang) * Math.min(1, dt * 10);
      if (sp > 0) {
        const frac = moveCircle(this.world, this.sgrid, z, mx * sp * dt, mz * sp * dt, z.cr);
        if (frac < 0.35) this.attackStructAhead(z, mx, mz, dt);
      }
      if (z.def.burner) {
        z.trailT -= dt;
        if (z.trailT <= 0) {
          z.trailT = 0.5;
          this.hazards.push({ id: this.nextId++, kind: 'fire', x: z.x, z: z.z, r: 1.1, t: 3, dps: 14 * z.dm });
        }
      }
    }
    // separation
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      if (a.state === 'rise') continue;
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        if (b.state === 'rise') continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const rr = a.r + b.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (rr - d) * 0.5;
        const nx = dx / d, nz = dz / d;
        const wa = a.def.egg ? 0 : a.boss || a.mini ? 0.1 : 1, wb = b.def.egg ? 0 : b.boss || b.mini ? 0.1 : 1;
        if (!circleBlocked(this.world, this.sgrid, a.x - nx * push * wa, a.z - nz * push * wa, a.cr)) {
          a.x -= nx * push * wa;
          a.z -= nz * push * wa;
        }
        if (!circleBlocked(this.world, this.sgrid, b.x + nx * push * wb, b.z + nz * push * wb, b.cr)) {
          b.x += nx * push * wb;
          b.z += nz * push * wb;
        }
      }
    }
  }

  // structure occupying a grid cell, or null
  structAt(cx, cz) {
    const { W, H } = this.world;
    if (cx < 0 || cz < 0 || cx >= W || cz >= H) return null;
    const sid = Math.abs(this.sgrid[cz * W + cx]); // gates are stored as -id
    return (sid && this.structs.find((q) => q.id === sid)) || null;
  }

  attackStructAhead(z, mx, mz, dt) {
    let s = null;
    for (const d of [z.r + 0.4, z.r + 0.8]) {
      s = this.structAt(Math.floor(z.x + mx * d), Math.floor(z.z + mz * d));
      if (s) break;
    }
    if (!s) return;
    z.atkCd -= dt;
    this.hitStruct(z, s, mx, mz);
  }

  // one swing at a structure once the attack cooldown is up (every zombie type can do this)
  hitStruct(z, s, mx, mz) {
    if (z.atkCd > 0) return;
    z.atkCd = z.def.attackRate;
    this.emit({ k: 'hitwall', x: z.x + mx * 0.8, z: z.z + mz * 0.8 });
    this.damageStruct(s, z.damage * (z.boss || z.mini ? 4 : 1.5));
    const o = this.playerById(s.owner);
    const fx = o ? o.fx : NO_FX;
    const scale = threatScale(this.threat);
    if (s.spikes) {
      this.damageZombie(z, s.spikes * scale, s.owner, 'spikes');
      if (fx.has('splinters')) this.slowZombie(z, 'splinters', 0.2, 1);
      if (fx.has('bloodiedStakes')) this.ownMark(z, s.owner, 'bloodiedStakes', 0.1, 3);
    }
    if (s.kind === 'wall' && fx.has('killBox')) this.markZombie(z, 'killBox', 0.2, 2);
    if (fx.has('shockPlating')) {
      this.damageZombie(z, 15 * scale, s.owner, 'spikes');
      this.slowZombie(z, 'shockPlating', 0.3, 1);
    }
  }

  // is there a wall of a Warded Walls holder on the segment between two points?
  wardedBetween(x1, z1, x2, z2) {
    if (!this.players.some((q) => q.fx.has('wardedWalls'))) return false;
    const d = Math.hypot(x2 - x1, z2 - z1), n = Math.ceil(d / 0.3);
    for (let i = 1; i < n; i++) {
      const s = this.structAt(Math.floor(x1 + ((x2 - x1) * i) / n), Math.floor(z1 + ((z2 - z1) * i) / n));
      if (s && this.isWarded(s)) return true;
    }
    return false;
  }

  isWarded(s) {
    const o = s.kind === 'wall' && this.playerById(s.owner);
    return !!o && o.fx.has('wardedWalls');
  }

  // first structure on the segment between two points (sampled every 0.3), or null
  structBetween(x1, z1, x2, z2) {
    if (!this.structs.length) return null;
    const d = Math.hypot(x2 - x1, z2 - z1), n = Math.ceil(d / 0.3);
    const tx = Math.floor(x2), tz = Math.floor(z2);
    for (let i = 1; i < n; i++) {
      const cx = Math.floor(x1 + ((x2 - x1) * i) / n), cz = Math.floor(z1 + ((z2 - z1) * i) / n);
      if (cx === tx && cz === tz) continue; // a player standing in a gate isn't behind it
      const s = this.structAt(cx, cz);
      if (s) return s;
    }
    return null;
  }

  // Up to `want` random spots rMin..rMin+rSpan from (cx,cz) that pass accept(x, z, found), from at
  // most `tries` draws (angle then radius: two rng calls each).
  ringSpots(cx, cz, rMin, rSpan, tries, want, accept) {
    const out = [];
    for (let i = 0; i < tries && out.length < want; i++) {
      const a = this.rng() * Math.PI * 2, r = rMin + this.rng() * rSpan;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (accept(x, z, out)) out.push({ x, z });
    }
    return out;
  }

  // Regular zombie special abilities. Returns true if it consumed the update.
  specialThink(z, tgt, dist, dt) {
    const def = z.def;
    z.specialCd -= dt;
    if (z.state === 'leap') {
      z.t -= dt;
      moveCircle(this.world, this.sgrid, z, z.lvx * dt, z.lvz * dt, z.cr);
      if (dist < z.r + tgt.r + 0.5 && !z.leapHit && !this.structBetween(z.x, z.z, tgt.x, tgt.z)) {
        z.leapHit = true;
        this.hurtPlayer(tgt, this.zdmg(z), z);
      }
      if (z.t <= 0) z.state = 'move';
      return true;
    }
    if (z.state === 'windup') {
      z.t -= dt;
      if (z.t <= 0) {
        z.state = 'move';
        if (z.pending === 'spit') {
          const a = Math.atan2(tgt.z - z.z, tgt.x - z.x);
          this.projs.push({ id: this.nextId++, kind: 'spit', owner: 'z', x: z.x, y: 1.2, z: z.z, vx: Math.cos(a) * 12, vy: 0, vz: Math.sin(a) * 12, g: 0, dmg: this.zdmg(z, def.spit.damage * z.dm), life: 1.4, r: 0.3 });
          this.emit({ k: 'sfx', s: 'spit', x: z.x, z: z.z });
        } else if (z.pending === 'leap') {
          const a = Math.atan2(tgt.z - z.z, tgt.x - z.x);
          const d = Math.min(def.leap.max + 1, dist + 1);
          z.state = 'leap';
          z.t = 0.5;
          z.leapHit = false;
          z.lvx = (Math.cos(a) * d) / 0.5;
          z.lvz = (Math.sin(a) * d) / 0.5;
        }
      }
      return true;
    }
    if (z.specialCd > 0) return false;
    if (def.spit && z.los && dist < def.spit.range && dist > 2.5) {
      z.specialCd = def.spit.cooldown;
      z.state = 'windup';
      z.pending = 'spit';
      z.t = 0.45;
      z.ang = Math.atan2(tgt.z - z.z, tgt.x - z.x);
      return true;
    }
    if (def.leap && z.los && dist > def.leap.min && dist < def.leap.max && !this.structBetween(z.x, z.z, tgt.x, tgt.z)) {
      z.specialCd = def.leap.cooldown;
      z.state = 'windup';
      z.pending = 'leap';
      z.t = 0.4;
      z.ang = Math.atan2(tgt.z - z.z, tgt.x - z.x);
      return true;
    }
    // teleporters land a fair way off (TELEPORT_MIN..), never right on top of a player
    if (def.phase && dist > TELEPORT_MIN + 3 && dist < 26) {
      z.specialCd = def.phase.cooldown + this.rng() * 2;
      const [s] = this.ringSpots(tgt.x, tgt.z, TELEPORT_MIN, 2, 1, 1, (nx, nz) =>
        !circleBlocked(this.world, this.sgrid, nx, nz, z.cr) && hasLOS(this.world, tgt.x, tgt.z, nx, nz) && !this.structBetween(tgt.x, tgt.z, nx, nz) && !this.wardedBetween(z.x, z.z, nx, nz));
      if (s) {
        this.emit({ k: 'blink', x: z.x, z: z.z, x2: s.x, z2: s.z });
        z.x = s.x;
        z.z = s.z;
        z.atkCd = 0.6;
        return true;
      }
    }
    return false;
  }

  bossThink(z, tgt, dist, dt) {
    const def = z.def;
    const enraged = def.enrage && z.hp < z.maxHp * def.enrage;
    if (enraged && !z.enraged) {
      z.enraged = true;
      z.speed *= 1.35;
      this.emit({ k: 'msg', s: def.name + ' is ENRAGED!' });
      this.shockwave(z.x, z.z);
      if (def.summon) this.summonAround(z, def.summon);
    }
    const cdMult = enraged ? 0.6 : 1;
    for (const a in z.cds) z.cds[a] -= dt;
    if (z.state === 'charge') {
      z.t -= dt;
      const frac = moveCircle(this.world, this.sgrid, z, z.cvx * dt, z.cvz * dt, z.cr);
      for (const p of this.players) {
        if (p.state === 'alive' && !z.hitSet.has(p.id) && Math.hypot(p.x - z.x, p.z - z.z) < z.r + p.r + 0.4) {
          z.hitSet.add(p.id);
          this.hurtPlayer(p, this.zdmg(z) * 1.1, z);
        }
      }
      if (frac < 0.3) {
        // smash any structure in the way
        const s = this.structAt(Math.floor(z.x + Math.sign(z.cvx) * (z.r + 0.5)), Math.floor(z.z + Math.sign(z.cvz) * (z.r + 0.5)));
        if (s) this.damageStruct(s, 400);
        z.t = 0;
        this.emit({ k: 'shake', i: 0.4 });
      }
      if (z.t <= 0) z.state = 'move';
      return true;
    }
    if (z.state === 'drain') {
      z.t -= dt;
      z.tickT -= dt;
      const v = z.drainTgt;
      if (!v || v.state !== 'alive' || dist2(v.x, v.z, z.x, z.z) > 13 * 13 || !hasLOS(this.world, z.x, z.z, v.x, v.z)) {
        z.state = 'move';
        return true;
      }
      z.ang = Math.atan2(v.z - z.z, v.x - z.x);
      if (z.tickT <= 0) {
        z.tickT = 0.25;
        this.hurtPlayer(v, 7, z, true);
        z.hp = Math.min(z.maxHp, z.hp + z.maxHp * 0.004);
        this.emit({ k: 'beam', x: z.x, z: z.z, x2: v.x, z2: v.z });
      }
      if (z.t <= 0) z.state = 'move';
      return true;
    }
    if (z.state === 'windup') {
      z.t -= dt;
      if (z.t > 0) return true;
      z.state = 'move';
      const ab = z.pending;
      if (ab === 'charge') {
        const a = Math.atan2(tgt.z - z.z, tgt.x - z.x);
        z.ang = a;
        z.state = 'charge';
        z.t = 1.1;
        z.cvx = Math.cos(a) * 14;
        z.cvz = Math.sin(a) * 14;
        z.hitSet = new Set();
      } else if (ab === 'slam') {
        const r = 2 + z.def.scale * 1.0;
        this.emit({ k: 'slam', x: z.x, z: z.z, r });
        for (const p of this.players) if (p.state === 'alive' && Math.hypot(p.x - z.x, p.z - z.z) < r + p.r) this.hurtPlayer(p, this.zdmg(z), z);
        for (const s of [...this.structs]) if (Math.hypot(s.x - z.x, s.z - z.z) < r + 1) this.damageStruct(s, 300);
      } else if (ab === 'throw') {
        const T = 1.1, g = 20;
        const tx = tgt.x + (this.rng() - 0.5) * 2, tz = tgt.z + (this.rng() - 0.5) * 2;
        this.projs.push({ id: this.nextId++, kind: 'rock', owner: 'z', x: z.x, y: 3, z: z.z, ...lobVelocity(tx - z.x, tz - z.z, T, g, 3), g, dmg: this.zdmg(z, 40), splash: 2.6, life: T + 0.5, r: 0.5, land: true });
      } else if (ab === 'volley') {
        const base = Math.atan2(tgt.z - z.z, tgt.x - z.x);
        const count = z.type === 'hivequeen' ? 9 : 6;
        const kind = z.type === 'hivequeen' || z.type === 'patientzero' ? 'spit' : 'rocket';
        for (let i = 0; i < count; i++) {
          const a = base + (i - (count - 1) / 2) * 0.16;
          const sp = kind === 'rocket' ? 13 : 12;
          this.projs.push({ id: this.nextId++, kind, owner: 'z', x: z.x, y: 1.6, z: z.z, vx: Math.cos(a) * sp, vy: 0, vz: Math.sin(a) * sp, g: 0, dmg: this.zdmg(z, kind === 'rocket' ? 22 : 16), splash: kind === 'rocket' ? 2 : 0, life: 2.2, r: 0.35 });
        }
        this.emit({ k: 'sfx', s: kind === 'rocket' ? 'rocket' : 'spit', x: z.x, z: z.z });
      } else if (ab === 'summon') {
        this.summonAround(z, def.summon);
      } else if (ab === 'sweep') {
        // wide scythe arc in the direction locked in at the start of the windup
        const r = 5.2, half = 1.15;
        const inArc = (x, zz, rr) => Math.hypot(x - z.x, zz - z.z) < r + rr && Math.abs(angDiff(Math.atan2(zz - z.z, x - z.x), z.ang)) < half;
        this.emit({ k: 'sweep', x: z.x, z: z.z, a: z.ang, r, h: half });
        for (const p of this.players) if (p.state === 'alive' && inArc(p.x, p.z, p.r)) this.hurtPlayer(p, this.zdmg(z) * 1.2, z);
        for (const s of [...this.structs]) if (inArc(s.x, s.z, 0.5)) this.damageStruct(s, 250);
      } else if (ab === 'hook') {
        const a = Math.atan2(tgt.z - z.z, tgt.x - z.x);
        z.ang = a;
        this.projs.push({
          id: this.nextId++, kind: 'hook', owner: 'z', zid: z.id, x: z.x + Math.cos(a) * z.r, y: 1.4, z: z.z + Math.sin(a) * z.r,
          vx: Math.cos(a) * 24, vy: 0, vz: Math.sin(a) * 24, g: 0, dmg: 12, life: 0.8, r: 0.45,
        });
        this.emit({ k: 'sfx', s: 'throw', x: z.x, z: z.z });
      } else if (ab === 'bile') {
        // a trail of acid pools spewed along the locked-in direction, stopped by walls
        const a = z.ang;
        let n = 0;
        for (let i = 0; i < 6; i++) {
          const d = z.r + 1 + i * 1.7;
          const bx = z.x + Math.cos(a) * d, bz = z.z + Math.sin(a) * d;
          if (bulletBlocked(this.world, Math.floor(bx), Math.floor(bz))) break;
          this.hazards.push({ id: this.nextId++, kind: 'acid', x: bx, z: bz, r: 1.5, t: 5 + i * 0.15, dps: 18 });
          n++;
        }
        this.emit({ k: 'bile', x: z.x, z: z.z, a, d: z.r + 1 + n * 1.7 });
        this.emit({ k: 'sfx', s: 'spit', x: z.x, z: z.z });
      } else if (ab === 'devour') {
        const prey = this.minionsNear(z, 8).sort((p, q) => dist2(p.x, p.z, z.x, z.z) - dist2(q.x, q.z, z.x, z.z)).slice(0, 5);
        for (const o of prey) {
          this.emit({ k: 'devour', x: o.x, z: o.z, x2: z.x, z2: z.z });
          this.killZombie(o, null, 'devour');
          z.hp = Math.min(z.maxHp, z.hp + z.maxHp * 0.04);
        }
        if (prey.length) this.emit({ k: 'msg', s: def.name + ' devours its minions!', sub: 'Thin out the horde so it cannot heal' });
      } else if (ab === 'barrage') {
        // artillery shells walk in on every player in range; red rings mark the impact zones
        for (const p of this.players) {
          if (p.state !== 'alive' || dist2(p.x, p.z, z.x, z.z) > 32 * 32) continue;
          this.emit({ k: 'strike', x: p.x, z: p.z, r: 4 });
          this.scheduleStrikes(p.x, p.z, 3, 4, 1.3, 0.22, { dmg: 32, r: 2.2, enemy: true });
        }
        this.emit({ k: 'sfx', s: 'strike', x: z.x, z: z.z });
      } else if (ab === 'rally') {
        for (const o of this.minionsNear(z, 12)) {
          o.rally = 6;
          o.buff = Math.max(o.buff, 6);
        }
        this.emit({ k: 'rally', x: z.x, z: z.z, r: 12 });
      } else if (ab === 'eggs') {
        const count = 3 + (this.n > 2 ? 1 : 0);
        for (let i = 0; i < count; i++) {
          const [e] = this.ringSpots(z.x, z.z, z.r + 1.5, 3, 6, 1, (x, zz) => !circleBlocked(this.world, this.sgrid, x, zz, 0.6));
          if (e) this.spawnZombie('egg', e.x, e.z, false);
        }
        this.emit({ k: 'eggs', x: z.x, z: z.z });
        this.emit({ k: 'sfx', s: 'spit', x: z.x, z: z.z });
      } else if (ab === 'mirror') {
        // blink next to the target and leave decoys that look exactly like the real thing
        const spots = this.ringSpots(tgt.x, tgt.z, TELEPORT_MIN + 1, 3, 24, 3, (nx, nz, found) =>
          !circleBlocked(this.world, this.sgrid, nx, nz, z.cr) && !this.structBetween(tgt.x, tgt.z, nx, nz) && found.every((q) => dist2(q.x, q.z, nx, nz) > 9));
        if (spots.length) {
          const me = this.rng.pick(spots);
          this.emit({ k: 'blink', x: z.x, z: z.z, x2: me.x, z2: me.z, big: 1 });
          z.x = me.x;
          z.z = me.z;
          for (const q of spots) {
            if (q === me) continue;
            const c = this.spawnZombie('pzclone', q.x, q.z, false);
            c.ang = Math.atan2(tgt.z - q.z, tgt.x - q.x);
            this.emit({ k: 'blink', x: q.x, z: q.z, x2: q.x, z2: q.z, big: 1 });
          }
        }
      } else if (ab === 'drain') {
        z.state = 'drain';
        z.t = 2.6;
        z.tickT = 0;
        z.drainTgt = tgt;
      } else if (ab === 'teleport') {
        const [s] = this.ringSpots(tgt.x, tgt.z, TELEPORT_MIN + 1, 3, 12, 1, (nx, nz) => !circleBlocked(this.world, this.sgrid, nx, nz, z.cr) && !this.structBetween(tgt.x, tgt.z, nx, nz));
        if (s) {
          this.emit({ k: 'blink', x: z.x, z: z.z, x2: s.x, z2: s.z, big: 1 });
          z.x = s.x;
          z.z = s.z;
        }
      } else if (ab === 'shockwave') {
        this.shockwave(z.x, z.z);
        this.emit({ k: 'shake', i: 0.5 });
      } else if (ab === 'leap') {
        const a = Math.atan2(tgt.z - z.z, tgt.x - z.x);
        z.state = 'leap';
        z.t = 0.6;
        z.leapHit = false;
        z.lvx = (Math.cos(a) * Math.min(14, dist)) / 0.6;
        z.lvz = (Math.sin(a) * Math.min(14, dist)) / 0.6;
      }
      return true;
    }
    if (z.state === 'leap') {
      z.t -= dt;
      moveCircle(this.world, this.sgrid, z, z.lvx * dt, z.lvz * dt, z.cr);
      if (z.t <= 0) {
        z.state = 'move';
        this.emit({ k: 'slam', x: z.x, z: z.z, r: 3.5 });
        for (const p of this.players) if (p.state === 'alive' && Math.hypot(p.x - z.x, p.z - z.z) < 3.5 + p.r) this.hurtPlayer(p, this.zdmg(z) * 0.8, z);
      }
      return true;
    }
    if (z.state === 'attack') return false;
    // choose an ability
    const ok = (a) => {
      switch (a) {
        case 'charge': return dist > 5 && dist < 22 && z.los;
        case 'slam': return dist < 2 + def.scale;
        case 'throw': return dist > 6 && dist < 26 && z.los;
        case 'volley': return dist < 20 && z.los;
        case 'summon': return this.zombies.length < this.maxAlive + 12;
        case 'teleport': return dist > 9;
        case 'shockwave': return dist < 14;
        case 'leap': return dist > 5 && dist < 14 && z.los;
        case 'sweep': return dist < 5.5;
        case 'hook': return dist > 6 && dist < 17 && z.los;
        case 'bile': return dist < 11 && z.los;
        case 'devour': return z.hp < z.maxHp * 0.85 && this.minionsNear(z, 8).length >= 2;
        case 'barrage': return dist < 30;
        case 'rally': return this.minionsNear(z, 12).length >= 3;
        case 'eggs': return this.zombies.reduce((n, o) => n + (o.def.egg ? 1 : 0), 0) < 6;
        case 'mirror': return dist < 22 && !this.zombies.some((o) => o.def.clone);
        case 'drain': return dist < 10 && z.los;
      }
      return false;
    };
    for (const a of def.abilities) {
      if (z.cds[a] > 0 || !ok(a)) continue;
      z.cds[a] = BOSS_CD[a] * cdMult * (0.8 + this.rng() * 0.4);
      z.state = 'windup';
      z.pending = a;
      z.t = BOSS_WINDUP[a] ?? 0.6;
      if (enraged) z.t *= 0.7;
      z.ang = Math.atan2(tgt.z - z.z, tgt.x - z.x);
      this.emit({ k: 'tele', id: z.id, a, x: z.x, z: z.z, ang: z.ang, t: z.t });
      if (a === 'summon' || a === 'rally') this.emit({ k: 'sfx', s: 'roar', x: z.x, z: z.z });
      return true;
    }
    return false;
  }

  // expanding ring that hurts each player once as it passes
  shockwave(x, z) {
    this.hazards.push({ id: this.nextId++, kind: 'ring', x, z, r: 0.5, maxR: 15, speed: 9, t: 2, dmg: 30, hit: new Set() });
  }

  summonAround(z, sm) {
    const count = sm.count + Math.floor(this.n / 2);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const sx = z.x + Math.cos(a) * (z.r + 2), sz = z.z + Math.sin(a) * (z.r + 2);
      if (!circleBlocked(this.world, this.sgrid, sx, sz, 0.45)) this.spawnZombie(sm.type, sx, sz);
    }
  }

  // regular zombies (not bosses or eggs) within r of z
  minionsNear(z, r) {
    const out = [];
    for (const o of this.zombies) {
      if (o === z || o.boss || o.mini || o.def.egg || o.state === 'rise') continue;
      if (dist2(o.x, o.z, z.x, z.z) < r * r) out.push(o);
    }
    return out;
  }

  // KABOOM: every regular zombie near someone still in the game dies, without rewards
  kaboom() {
    const team = this.players.filter((p) => p.state !== 'dead'), r2k = KABOOM.r * KABOOM.r;
    let n = 0;
    for (const z of [...this.zombies]) {
      if (z.boss || z.mini || !team.some((p) => dist2(p.x, p.z, z.x, z.z) < r2k)) continue;
      this.removeZombie(z);
      this.emit({ k: 'die', id: z.id, x: z.x, z: z.z, ty: ZTYPES.indexOf(z.type), a: z.ang });
      n++;
    }
    // a shockwave from each player; the first also carries the sound and the flash (f)
    team.forEach((p, i) => this.emit({ k: 'kaboom', x: p.x, z: p.z, r: KABOOM.r, ...(i ? {} : { f: 1 }) }));
    if (this.tele) this.tlog('kaboom', { n });
    return n;
  }

  // removes a zombie without a kill (no points, XP or drops)
  removeZombie(z) {
    z.dead = true;
    this.zombies.splice(this.zombies.indexOf(z), 1);
  }

  hatchEgg(egg) {
    const h = egg.def.egg;
    this.removeZombie(egg);
    this.emit({ k: 'hatch', x: egg.x, z: egg.z });
    for (let i = 0; i < h.count; i++) {
      const a = (i / h.count) * Math.PI * 2 + this.rng();
      let sx = egg.x + Math.cos(a) * 0.6, sz = egg.z + Math.sin(a) * 0.6;
      if (circleBlocked(this.world, this.sgrid, sx, sz, 0.4)) {
        sx = egg.x;
        sz = egg.z;
      }
      this.spawnZombie(h.type, sx, sz, false);
    }
  }

  // Harvester's hook: yank the player to just in front of the boss
  hookPull(pr, p) {
    const z = this.zombies.find((q) => q.id === pr.zid);
    if (!z || p.state !== 'alive') return;
    const dx = p.x - z.x, dz = p.z - z.z;
    const d = Math.hypot(dx, dz) || 1;
    const fromX = p.x, fromZ = p.z;
    // slide toward the boss and stop at the first spot that would be blocked
    let tx = p.x, tz = p.z;
    const stop = z.r + p.r + 0.6;
    for (let k = d; k >= stop; k -= 0.25) {
      const nx = z.x + (dx / d) * k, nz = z.z + (dz / d) * k;
      if (circleBlocked(this.world, this.sgrid, nx, nz, p.r)) break;
      tx = nx;
      tz = nz;
    }
    p.x = tx;
    p.z = tz;
    p.tp++;
    z.atkCd = Math.min(z.atkCd, 0.25);
    this.emit({ k: 'yank', x: fromX, z: fromZ, x2: tx, z2: tz, zx: z.x, zz: z.z });
  }

  // ------------------------------------------------------------ projectiles / hazards
  updateProjectiles(dt) {
    this.updateProjs(dt);
    this.charging = null;
  }

  updateProjs(dt) {
    for (const pr of [...this.projs]) {
      this.charging = pr.chg || null;
      pr.life -= dt;
      pr.vy -= pr.g * dt;
      const nx = pr.x + pr.vx * dt, nz = pr.z + pr.vz * dt;
      pr.y += pr.vy * dt;
      const cx = Math.floor(nx), cz = Math.floor(nz);
      const hitWall = bulletBlocked(this.world, cx, cz) && pr.y < 3.5;
      let done = false;
      if (pr.kind === 'frag') {
        if (hitWall) {
          pr.vx *= -0.3;
          pr.vz *= -0.3;
        } else {
          pr.x = nx;
          pr.z = nz;
        }
        if (pr.y <= 0.15) {
          pr.y = 0.15;
          pr.vy = Math.abs(pr.vy) * 0.3;
          pr.vx *= 0.6;
          pr.vz *= 0.6;
        }
        if (pr.life <= 0) {
          this.explode(pr.x, pr.z, pr.splash, pr.dmg, { pid: pr.pid });
          done = true;
          // Cluster Grenades: three bomblets land 2m out
          if (this.playerById(pr.pid)?.fx.has('clusterGrenades')) {
            for (let i = 0; i < 3; i++) {
              const a = this.rng() * Math.PI * 2;
              this.strikes.push({ t: 0.4, x: pr.x + Math.cos(a) * 2, z: pr.z + Math.sin(a) * 2, r: 2, dmg: pr.dmg * 0.3, pid: pr.pid, small: true });
            }
          }
        }
      } else {
        if (hitWall || pr.life <= 0 || (pr.land && pr.y <= 0)) {
          if (pr.splash) this.explode(hitWall ? pr.x : nx, hitWall ? pr.z : nz, pr.splash, pr.dmg, pr.owner === 'z' ? { enemy: true } : { pid: pr.pid, kind: 'gunblast' });
          else if (pr.kind === 'spit') this.acidPuddle(pr.x, pr.z);
          done = true;
        } else {
          pr.x = nx;
          pr.z = nz;
          if (pr.owner === 'p' && !(pr.land && pr.y > 1)) {
            for (const z of this.zombies) {
              if (z.id === pr.lastHit || !canHit(z)) continue;
              if (dist2(z.x, z.z, pr.x, pr.z) < (z.r + pr.r) * (z.r + pr.r)) {
                if (pr.splash) {
                  this.explode(pr.x, pr.z, pr.splash, pr.dmg, { pid: pr.pid, kind: 'gunblast' });
                  done = true;
                } else {
                  this.damageZombie(z, pr.dmg, pr.pid, 'bullet');
                  if (pr.kind === 'ray') this.emit({ k: 'rayhit', x: pr.x, z: pr.z, f: pr.forged || 0 });
                  pr.lastHit = z.id;
                  pr.dmg *= 0.85;
                  done = --pr.pierce <= 0;
                }
                break;
              }
            }
          } else if (!pr.land) {
            for (const p of this.players) {
              if (p.state !== 'alive') continue;
              if (dist2(p.x, p.z, pr.x, pr.z) < (p.r + pr.r) * (p.r + pr.r)) {
                if (pr.splash) this.explode(pr.x, pr.z, pr.splash, pr.dmg, { enemy: true });
                else {
                  this.hurtPlayer(p, pr.dmg, pr.src || pr.kind || 'projectile');
                  if (pr.kind === 'spit') this.acidPuddle(pr.x, pr.z);
                  if (pr.kind === 'hook') this.hookPull(pr, p);
                }
                done = true;
                break;
              }
            }
            if (!done) {
              const s = this.structAt(cx, cz);
              if (s) {
                if (!this.isWarded(s)) this.damageStruct(s, pr.dmg * 2); // Warded Walls: no harm done
                done = true;
              }
            }
          }
        }
      }
      if (done) this.projs.splice(this.projs.indexOf(pr), 1);
    }
  }

  acidPuddle(x, z) {
    this.hazards.push({ id: this.nextId++, kind: 'acid', x, z, r: 1.3, t: 3, dps: 12 });
  }

  updateHazards(dt) {
    for (const h of [...this.hazards]) {
      h.t -= dt;
      if (h.t <= 0) {
        this.hazards.splice(this.hazards.indexOf(h), 1);
        if (h.kind === 'orb') this.orbBurst(h);
        continue;
      }
      // Static Field, or a Zone that Ionized Ground electrified: stuns each zombie that enters, once
      if (h.kind === 'static' || h.charged) {
        const o = this.playerById(h.pid);
        for (const z of this.zombies) {
          if (h.hit.has(z.id) || !canHit(z) || dist2(z.x, z.z, h.x, h.z) > h.r * h.r) continue;
          h.hit.add(z.id);
          this.stunZombie(z, 0.5, o);
        }
      }
      if (h.kind === 'orb') this.orbTick(h, dt);
      if (ZONE_KINDS.has(h.kind) && this.playerById(h.pid)?.fx.has('carePackage')) {
        const cared = h.cared || (h.cared = new Set());
        for (const q of this.players) {
          if (q.state !== 'alive' || cared.has(q.id) || dist2(q.x, q.z, h.x, h.z) > h.r * h.r) continue;
          cared.add(q.id);
          this.care(q);
        }
      }
      if (h.ablaze) {
        for (const z of this.zombies) {
          if (!canHit(z) || dist2(z.x, z.z, h.x, h.z) > h.r * h.r) continue;
          z.burn = Math.max(z.burn || 0, 1);
          z.burnDps = h.ablaze.dps;
          z.burnBy = h.ablaze.pid;
        }
      }
      if (h.kind === 'acid' || h.kind === 'fire') {
        for (const p of this.players) if (p.state === 'alive' && dist2(p.x, p.z, h.x, h.z) < h.r * h.r && !this.inField(p.x, p.z, (fx) => fx.has('stimPack'))) this.dotPlayer(p, h.dps * dt);
      } else if (h.kind === 'heal') {
        const o = this.playerById(h.pid), fx = o ? o.fx : NO_FX;
        if (h.follow && o && o.state !== 'dead') {
          h.x = o.x;
          h.z = o.z;
        }
        for (const p of this.players) {
          if (dist2(p.x, p.z, h.x, h.z) >= h.r * h.r) continue;
          if (p.state === 'down' && fx.has('fieldSurgeon')) {
            // Field Surgeon: back up on their own after 3s inside
            p.surgeon = (p.surgeon || 0) + dt / 3;
            if (p.surgeon >= 1) this.revivePlayer(p, o);
          }
          if (p.state !== 'alive') continue;
          if (o) this.docHeal(o, p, h.heal * dt);
          else p.hp = Math.min(p.maxHp, p.hp + h.heal * dt);
          if (p === o && fx.has('selfcare')) p.hp = Math.min(p.maxHp, p.hp + 2 * dt);
          if (fx.has('lingeringCare')) (p.buffs || (p.buffs = {})).linger = this.time + 3;
        }
        if (h.dmg) {
          for (const z of [...this.zombies]) {
            if (dist2(z.x, z.z, h.x, h.z) >= h.r * h.r) continue;
            this.damageZombie(z, h.dmg * dt, h.pid, 'zone');
            if (fx.has('antiseptic') && !z.dead) this.slowZombie(z, 'antiseptic', 0.25, 0.2);
          }
        }
        // Combat Medic: Deployables inside are repaired
        if (fx.has('combatMedic')) for (const s of this.structs) if (s.hp < s.maxHp && cellDist(s, h.x, h.z) <= h.r) s.hp = Math.min(s.maxHp, s.hp + 20 * dt);
      } else if (h.kind === 'rubble') {
        for (const z of this.zombies) if (dist2(z.x, z.z, h.x, h.z) < h.r * h.r) this.slowZombie(z, 'rubble', 0.5, 0.2);
      } else if (h.kind === 'napalm') {
        for (const z of [...this.zombies]) if (dist2(z.x, z.z, h.x, h.z) < h.r * h.r) this.damageZombie(z, h.dps * dt, h.pid, 'zone');
      } else if (h.kind === 'ring') {
        h.r += h.speed * dt;
        if (h.r > h.maxR) h.t = 0;
        for (const p of this.players) {
          if (p.state !== 'alive' || h.hit.has(p.id)) continue;
          const d = Math.hypot(p.x - h.x, p.z - h.z);
          if (Math.abs(d - h.r) < 0.6) {
            h.hit.add(p.id);
            this.hurtPlayer(p, h.dmg, h.src || 'shockwave');
          }
        }
      }
    }
  }

  // Ball Lightning: drifts (stopping at walls) and zaps everything within reach every 0.5s
  orbTick(h, dt) {
    const nx = h.x + h.vx * dt, nz = h.z + h.vz * dt;
    if (bulletBlocked(this.world, Math.floor(nx), Math.floor(nz))) h.vx = h.vz = 0;
    else [h.x, h.z] = [nx, nz];
    h.zapT -= dt;
    if (h.zapT > 0) return;
    h.zapT = 0.5;
    const pts = [];
    for (const z of [...this.zombies]) {
      if (!canHit(z) || dist2(z.x, z.z, h.x, h.z) > h.r * h.r || !hasLOS(this.world, h.x, h.z, z.x, z.z)) continue;
      if (pts.length < 24) pts.push(h.x, h.z, z.x, z.z);
      this.damageZombie(z, h.dmg * 0.1, h.pid, 'ability');
    }
    // one zap event per zombie: each is its own two-point bolt
    for (let i = 0; i < pts.length; i += 4) this.emit({ k: 'zap', pts: pts.slice(i, i + 4), f: 0 });
  }

  orbBurst(h) {
    const o = this.playerById(h.pid);
    this.emit({ k: 'boom', x: h.x, z: h.z, r: 3, s: 1 });
    for (const z of [...this.zombies]) {
      if (!canHit(z) || dist2(z.x, z.z, h.x, h.z) > (3 + z.r) * (3 + z.r)) continue;
      this.stunZombie(z, h.stun, o);
      this.damageZombie(z, h.dmg * 0.6, h.pid, 'ability');
    }
  }

  updateStrikes(dt) {
    for (const s of [...this.strikes]) {
      s.t -= dt;
      if (s.t > 0) continue;
      this.strikes.splice(this.strikes.indexOf(s), 1);
      if (s.ab) this.shellLand(s);
      else this.explode(s.x, s.z, s.r, s.dmg, s.enemy ? { enemy: true } : { pid: s.pid, small: s.small || s.after });
      // Aftershock (Ordnance border): each Strike shell pulses again 1s later
      if (s.ab && this.playerById(s.pid)?.fx.has('aftershock')) this.strikes.push({ t: 1, x: s.x, z: s.z, r: s.r * 0.7, dmg: s.dmg * 0.3, pid: s.pid, after: true });
      if (s.napalm) this.addZone({ id: this.nextId++, kind: 'napalm', x: s.x, z: s.z, r: 2, t: 4, dps: s.dmg * 0.15, pid: s.pid });
    }
  }

  // ------------------------------------------------------------ story
  // Story steps are the run's objectives: each one done steps the threat up and starts a calm
  // (objectiveDone). A step can
  //   threat: N     wait until the threat reaches N before it starts (its items only appear then)
  //   afterCalm     start once the calm after the last objective is over (bosses tear out then)
  //   horde         fill the spawn cap and spawn faster until it is done
  //   timeLimit     (activate) finish every station within this many seconds of the first
  // and 'souls' steps need kills near a collector, 'hunt' steps kills of one zombie type, 'deliver'
  // steps carrying an item to a zone, and 'escort' steps a drone that only moves with someone near.
  startStep(i) {
    const step = this.story.steps[i];
    this.stepIdx = i;
    this.step = step;
    if (this.threat < (step.threat || 0) || (step.afterCalm && this.calmT > 0)) {
      this.ss = { t: 0, waiting: true };
      this.emit({ k: 'obj', s: step.text, i });
      return;
    }
    this.beginStep();
  }

  // A random slot matching query q (a tag, or { tag, area?, module? }), preferring ones not in `used`.
  // A single match uses no randomness, so maps whose story names one place per tag play as before.
  pickSlot(q, used) {
    if (q && typeof q === 'object' && Number.isFinite(q.x)) return q; // a run already chose the place
    const all = findSlots(this.world, q);
    const fresh = used ? all.filter((s) => !used.has(s)) : all;
    const c = fresh.length ? fresh : all;
    if (!c.length) return this.missingSlot(q);
    return c.length === 1 ? c[0] : c[this.rng.int(0, c.length - 1)];
  }

  missingSlot(q) {
    const msg = `${this.map.name}: no slot matches ${queryLabel(q)}`;
    if (STRICT_SLOTS) throw new Error(msg);
    console.error(msg);
    return this.world.spots.playerSpawn[0];
  }

  beginStep() {
    const step = this.step;
    const ss = (this.ss = { t: 0 });
    const at = (q) => this.pickSlot(q);
    if (step.type === 'collect') {
      const cands = Array.isArray(step.spots) ? step.spots : this.rng.shuffle([...findSlots(this.world, step.spots)]);
      if (!cands.length) this.missingSlot(step.spots);
      ss.got = 0;
      ss.need = Math.min(step.count, cands.length);
      for (let k = 0; k < ss.need; k++) this.dropItem(step.item, step.label, cands[k].x, cands[k].z);
    } else if (step.type === 'activate') {
      const used = new Set();
      ss.stations = step.spots.map((q) => {
        const s = this.pickSlot(q, used);
        used.add(s);
        return { name: typeof q === 'string' ? q : q.tag || (q.tags && q.tags[0]), x: s.x, z: s.z, prog: 0, done: false };
      });
    } else if (step.type === 'souls') {
      ss.got = 0;
      ss.need = step.count;
      ss.zone = { ...at(step.spot), r: step.radius };
    } else if (step.type === 'survive') {
      ss.left = step.time;
    } else if (step.type === 'defend') {
      ss.left = step.time;
      ss.zone = { ...at(step.spot), r: step.radius };
      ss.inside = false;
    } else if (step.type === 'boss') {
      const sp = at(step.spot);
      ss.ids = [];
      for (let k = 0; k < (step.count || 1); k++) {
        const z = this.spawnZombie(step.zombie, sp.x + k * 3, sp.z);
        ss.ids.push(z.id);
      }
    } else if (step.type === 'extract') {
      ss.zone = { ...at(step.spot), r: step.radius };
      ss.hold = 0;
    } else if (step.type === 'hunt') {
      ss.got = 0;
      ss.need = step.count;
    } else if (step.type === 'deliver') {
      // a run's delivery can be several trips, each from its own pickup (step.froms)
      ss.froms = step.froms || [step.from];
      ss.trip = 0;
      const a = at(ss.froms[0]);
      this.dropItem(step.item, step.label, a.x, a.z);
      ss.carrier = -1;
      ss.zone = { ...at(step.to), r: step.radius };
    } else if (step.type === 'escort') {
      const a = at(step.from);
      ss.pos = { x: a.x, z: a.z };
      // (a run only offers escorts with a walkable route; a scripted one without falls back to a line)
      ss.path = this.gridPath(a, at(step.to)) || [{ ...at(step.to) }];
      ss.i = 0;
      ss.len = ss.path.reduce((s, q, k) => s + Math.hypot(q.x - (k ? ss.path[k - 1].x : a.x), q.z - (k ? ss.path[k - 1].z : a.z)), 0);
      ss.done = 0;
    }
    this.emit({ k: 'obj', s: step.text, i: this.stepIdx });
  }

  // walkable route between two points (BFS over the grid, then only the corners kept), or null if
  // there is none. Corners are cut only where a player could walk the shortcut: a bullet's line of
  // sight crosses water and fences, which a player (and so an escort drone) can't.
  gridPath(a, b) {
    const { W, H, grid } = this.world;
    const start = Math.floor(a.z) * W + Math.floor(a.x), goal = Math.floor(b.z) * W + Math.floor(b.x);
    const prev = new Int32Array(W * H).fill(-1);
    prev[start] = start;
    const q = [start];
    for (let h = 0; h < q.length && prev[goal] < 0; h++) {
      const i = q[h], x = i % W, z = (i / W) | 0;
      for (const n of [x + 1 < W ? i + 1 : -1, x > 0 ? i - 1 : -1, z + 1 < H ? i + W : -1, z > 0 ? i - W : -1]) {
        if (n < 0 || prev[n] >= 0 || grid[n] !== 0) continue;
        prev[n] = i;
        q.push(n);
      }
    }
    if (prev[goal] < 0) return null;
    const cells = [];
    for (let i = goal; i !== start; i = prev[i]) cells.push({ x: (i % W) + 0.5, z: ((i / W) | 0) + 0.5 });
    cells.reverse();
    const out = [];
    let from = a;
    for (let k = 0; k < cells.length; k++) {
      if (k + 1 < cells.length && clearPath(this.world, null, from.x, from.z, cells[k + 1].x, cells[k + 1].z, PLAYER_R)) continue;
      out.push(cells[k]);
      from = cells[k];
    }
    out[out.length - 1] = { x: b.x, z: b.z };
    return out;
  }

  // story item lying on the ground
  dropItem(item, label, x, z) {
    this.pickups.push({ id: this.nextId++, kind: 'item', item, label, x, z });
  }

  // a run's step: it joins the run's list of steps and starts now
  startRunStep(step) {
    this.story.steps.push(step);
    this.startStep(this.story.steps.length - 1);
  }

  vote(p, i) {
    return !!this.run && castVote(this, p, i);
  }

  givePerk(p, key) {
    p.perks[key] = true;
    if (key === 'tough') {
      p.maxHp = p.baseMaxHp * 2;
      p.hp = p.maxHp;
    }
  }

  completeStep() {
    if (this.run) return runStepDone(this);
    this.stepsDone++;
    for (const p of this.players) this.givePoints(p, 250);
    this.emit({ k: 'stepdone', i: this.stepIdx });
    if (this.stepIdx + 1 >= this.story.steps.length) {
      this.result = 'win';
      this.emit({ k: 'end', r: 'win' });
      return;
    }
    this.objectiveDone();
    this.startStep(this.stepIdx + 1);
  }

  collectItem(k, p) {
    this.emit({ k: 'sfx', s: 'item', x: k.x, z: k.z });
    this.emit({ k: 'note', p: -1, s: p.name + ' found a ' + k.label });
    if (this.step && this.step.type === 'collect') this.ss.got++;
    if (this.step && this.step.type === 'deliver' && k.item === this.step.item) this.ss.carrier = p.id;
    if (this.step && this.step.type === 'boss' && this.ss.dropped) this.ss.pickedDrop = true;
  }

  updateStory(dt) {
    const step = this.step, ss = this.ss;
    if (!step) return;
    if (ss.waiting) {
      if (this.threat >= (step.threat || 0) && !(step.afterCalm && this.calmT > 0)) this.beginStep();
      return;
    }
    ss.t += dt;
    switch (step.type) {
      case 'collect':
        if (ss.got >= ss.need) this.completeStep();
        break;
      case 'activate':
        for (const st of ss.stations) {
          if (!st.done && st.prog >= 1) {
            st.done = true;
            this.emit({ k: 'sfx', s: 'done', x: st.x, z: st.z });
            this.emit({ k: 'note', p: -1, s: step.label + ' — complete' });
          }
        }
        if (ss.stations.every((s) => s.done)) this.completeStep();
        else if (step.timeLimit) {
          // the clock starts with the first station; run out and the whole sequence resets
          if (ss.left === undefined && ss.stations.some((s) => s.done)) ss.left = step.timeLimit;
          if (ss.left !== undefined && (ss.left -= dt) <= 0) {
            ss.left = undefined;
            for (const st of ss.stations) {
              st.done = false;
              st.prog = 0;
            }
            this.emit({ k: 'note', p: -1, s: 'Too slow! ' + step.label + ' reset' });
            this.emit({ k: 'sfx', s: 'nope', x: 0, z: 0 });
          }
        }
        break;
      case 'souls':
      case 'hunt':
        if (ss.got >= ss.need) this.completeStep();
        break;
      case 'deliver': {
        if (ss.carrier < 0) break;
        const c = this.playerById(ss.carrier);
        if (!c || c.state !== 'alive') {
          // the carrier went down: the item falls where they were
          this.dropItem(step.item, step.label, c ? c.x : ss.zone.x, c ? c.z : ss.zone.z);
          this.emit({ k: 'note', p: -1, s: 'The ' + step.label + ' was dropped!' });
          ss.carrier = -1;
        } else if (dist2(c.x, c.z, ss.zone.x, ss.zone.z) < ss.zone.r * ss.zone.r) {
          if (++ss.trip >= ss.froms.length) this.completeStep();
          else {
            // the next load waits at the next pickup
            const n = this.pickSlot(ss.froms[ss.trip]);
            this.dropItem(step.item, step.label, n.x, n.z);
            ss.carrier = -1;
            this.emit({ k: 'note', p: -1, s: `${step.label} delivered: ${ss.trip} of ${ss.froms.length}` });
          }
        }
        break;
      }
      case 'escort': {
        ss.near = this.players.some((p) => p.state === 'alive' && dist2(p.x, p.z, ss.pos.x, ss.pos.z) < step.radius * step.radius);
        let move = ss.near ? step.speed * dt : 0;
        while (move > 0 && ss.i < ss.path.length) {
          const t = ss.path[ss.i], d = Math.hypot(t.x - ss.pos.x, t.z - ss.pos.z);
          if (d <= move) {
            ss.pos.x = t.x;
            ss.pos.z = t.z;
            ss.i++;
            ss.done += d;
            move -= d;
          } else {
            ss.pos.x += ((t.x - ss.pos.x) / d) * move;
            ss.pos.z += ((t.z - ss.pos.z) / d) * move;
            ss.done += move;
            move = 0;
          }
        }
        if (ss.i >= ss.path.length) this.completeStep();
        break;
      }
      case 'survive':
        ss.left -= dt;
        if (ss.left <= 0) this.completeStep();
        break;
      case 'defend':
        ss.inside = this.players.some((p) => p.state === 'alive' && dist2(p.x, p.z, ss.zone.x, ss.zone.z) < ss.zone.r * ss.zone.r);
        if (ss.inside) ss.left -= dt;
        if (ss.left <= 0) this.completeStep();
        break;
      case 'boss': {
        const alive = this.zombies.some((z) => ss.ids.includes(z.id));
        if (alive) break;
        if (step.drop) {
          if (!ss.dropped) {
            ss.dropped = true;
            const pos = this.lastBossPos || this.world.spots.playerSpawn[0];
            this.dropItem(step.drop.item, step.drop.label, pos.x, pos.z);
            this.emit({ k: 'obj', s: 'Grab the ' + step.drop.label + '!', i: this.stepIdx });
          }
          if (ss.pickedDrop) this.completeStep();
        } else {
          this.completeStep();
        }
        break;
      }
      case 'extract': {
        const alive = this.players.filter((p) => p.state === 'alive');
        const inZone = alive.length > 0 && alive.every((p) => dist2(p.x, p.z, ss.zone.x, ss.zone.z) < ss.zone.r * ss.zone.r);
        ss.hold = inZone ? ss.hold + dt : 0;
        if (ss.hold >= 3) this.completeStep();
        break;
      }
    }
  }

  objectiveView() {
    if (!this.story) {
      return { text: 'Endless Survival — hold out as long as you can.', prog: '', mk: [], zone: null, i: 0, n: 0 };
    }
    if (this.run && !this.step) {
      const v = this.run.vote;
      return { text: 'Vote for your next objective', prog: v ? Math.max(0, Math.ceil(v.t)) + 's' : '', mk: [], zone: null, i: this.stepIdx + 1, n: 0, ar: areaName(this, this.run.area) };
    }
    const step = this.step, ss = this.ss;
    const o = { text: step.text, prog: '', mk: [], zone: null, i: this.stepIdx, n: this.run ? 0 : this.story.steps.length };
    if (this.run) o.ar = areaName(this, step.area);
    if (ss.waiting) {
      o.prog = this.threat < (step.threat || 0) ? 'Begins at threat ' + step.threat : 'Begins shortly';
    } else if (step.type === 'collect') {
      o.prog = ss.got + ' / ' + ss.need;
      for (const k of this.pickups) if (k.kind === 'item') o.mk.push([k.x, k.z, 0]);
    } else if (step.type === 'activate') {
      o.prog = ss.stations.filter((s) => s.done).length + ' / ' + ss.stations.length + (ss.left !== undefined ? ' — ' + Math.ceil(ss.left) + 's left' : '');
      for (const s of ss.stations) if (!s.done) o.mk.push([s.x, s.z, 1, r2(s.prog)]);
    } else if (step.type === 'souls') {
      o.prog = ss.got + ' / ' + ss.need + ' souls';
      o.zone = [ss.zone.x, ss.zone.z, ss.zone.r];
    } else if (step.type === 'hunt' && step.goto && !this.players.some((p) => p.state === 'alive' && (areaAt(this.world, p.x, p.z) || {}).key === step.area)) {
      // a run's hunt counts kills in its area only: send the team there first
      o.prog = ss.got + ' / ' + ss.need + ' — go to ' + areaName(this, step.area);
      o.mk.push([step.goto.x, step.goto.z, 1]);
    } else if (step.type === 'hunt') {
      o.prog = ss.got + ' / ' + ss.need + ' ' + ZOMBIES[step.zombie].name + 's';
      for (const z of this.zombies) if (z.type === step.zombie && z.state !== 'rise' && o.mk.length < 12) o.mk.push([z.x, z.z, 2]);
    } else if (step.type === 'deliver') {
      const c = ss.carrier >= 0 && this.playerById(ss.carrier);
      if (c) {
        o.prog = c.name + ' has the ' + step.label;
        o.zone = [ss.zone.x, ss.zone.z, ss.zone.r];
      } else {
        o.prog = 'Pick up the ' + step.label;
        for (const k of this.pickups) if (k.kind === 'item') o.mk.push([k.x, k.z, 0]);
      }
      if (ss.froms.length > 1) o.prog = `${ss.trip + 1} / ${ss.froms.length}: ` + o.prog;
    } else if (step.type === 'escort') {
      o.prog = Math.min(99, Math.floor((ss.done / (ss.len || 1)) * 100)) + '%' + (ss.near ? '' : ' — stay close to keep it moving');
      o.zone = [r2(ss.pos.x), r2(ss.pos.z), step.radius];
      o.dr = [r2(ss.pos.x), r2(ss.pos.z)];
    } else if (step.type === 'survive') {
      o.prog = Math.ceil(ss.left) + 's';
    } else if (step.type === 'defend') {
      o.prog = Math.ceil(ss.left) + 's' + (ss.inside ? '' : ' — get in the zone!');
      o.zone = [ss.zone.x, ss.zone.z, ss.zone.r];
    } else if (step.type === 'boss') {
      for (const z of this.zombies) if (ss.ids.includes(z.id)) o.mk.push([z.x, z.z, 2]);
      if (ss.dropped) for (const k of this.pickups) if (k.kind === 'item') o.mk.push([k.x, k.z, 0]);
    } else if (step.type === 'extract') {
      o.zone = [ss.zone.x, ss.zone.z, ss.zone.r];
      o.prog = ss.hold > 0 ? 'Extracting... ' + Math.ceil(3 - ss.hold) : 'All survivors must be in the zone';
    }
    return o;
  }

  // ------------------------------------------------------------ snapshot
  snapshot() {
    const bossList = [];
    for (const z of this.zombies) if ((z.boss || z.mini) && z.state !== 'rise') bossList.push([z.id, z.def.name, r2(z.hp / z.maxHp), z.boss ? 1 : 0]);
    return {
      t: r2(this.time),
      th: Math.floor(this.threat * 10) / 10,
      // run mode: its state, and the vote while one is open
      ...(this.run ? { rn: runView(this), SC: scoreView(this), ...(this.run.vote ? { V: voteView(this) } : {}) } : {}),
      P: this.players.map((p) => ({
        id: p.id, n: p.name, c: p.char, x: r2(p.x), z: r2(p.z), a: r2(p.ang), hp: Math.ceil(p.hp), mh: p.maxHp,
        s: STATE_CODE[p.state], w: p.weapons.map((w) => (w ? [w.id, w.forged || 0, w.mag, w.reserve, w.rarity || 0, this.wstat(p, w).mag, w.fkills || 0] : null)), cw: p.cur,
        xp: p.xp, xpn: xpForLevel(p.rank), rk: p.rank,
        // skill web: starting skill, held nodes (indices into web.js NODE_IDS), unspent points
        sk: p.skill, wb: p.webWire || (p.webWire = webWire(p.web)), wp: p.webPts,
        pts: p.points, k: p.kills, cd: r2(p.abilityCd), cdm: p.abilityMax || 1, ch: p.charges, chm: p.maxCharges, g: p.grenades,
        pk: Object.keys(p.perks), rl: p.reloadT > 0 ? r2(1 - p.reloadT / p.reloadMax) : -1, pr: p.prompt, pp: r2(p.promptProg), ps: r2(p.promptRate || 0), rs: p.reloadT > 0 ? r2(1 / p.reloadMax) : 0,
        bl: r2(p.bleed), rv: r2(p.revive), ...(p.giveUp > 0 ? { gu: r2(p.giveUp / THREAT.giveUp) } : {}), ...(p.selfRevive ? { sr: 1 } : {}), ...(p.state === 'dead' ? { rs: Math.max(0, Math.ceil(p.deadAt + THREAT.respawn - this.time)) } : {}), iv: p.invuln > 0 || p.iframe > 0 ? 1 : 0, mv: p.moving ? 1 : 0, ...(p.spdBuff ? { sb: p.spdBuff } : {}), ...(p.gunshipT > 0 ? { gs: r2(p.gunshipA) } : {}), ...(p.chargedShots ? { cs: p.chargedShots } : {}), ...(p.tether >= 0 && p.fx.has('lifeline') ? { lt: p.tether } : {}),
        tp: p.tp, er: p.earned, dn: p.downs, rvs: p.revives, sh: Math.ceil(p.shield), bn: p.burnT > 0 ? 1 : 0,
      })),
      Z: this.zombies.map((z) => [
        z.id, ZTYPES.indexOf(z.type), r2(z.x), r2(z.z), r2(z.ang), r2(z.hp / z.maxHp),
        ZSTATE[z.stun > 0 ? 'stun' : z.state] ?? 1, r2(z.state === 'rise' ? z.t : 0), (z.burn > 0 ? 1 : 0) | (z.hurtT > 0 ? 2 : 0) | (z.buff > 0 ? 4 : 0) | (z.enraged ? 8 : 0) | (z.rally > 0 ? 16 : 0) | (z.slowMul < 1 ? 32 : 0) | (z.ampAdd > 0 ? 64 : 0),
      ]),
      R: this.projs.map((p) => [p.id, p.kind, r2(p.x), r2(p.y), r2(p.z), p.kind === 'hook' ? p.zid : p.forged || 0]),
      S: this.structs.map((s) => ({
        id: s.id, k: s.kind, o: s.owner, x: r2(s.x), z: r2(s.z), c: s.cells, hp: r2(s.hp / s.maxHp), a: r2(s.ang || 0),
        hv: s.heavy ? 1 : 0, sp: s.spikes ? 1 : 0, lf: s.kind === 'turret' ? r2(s.life / s.maxLife) : 1, ...(s.gate >= 0 ? { gt: s.gate } : {}),
        ...(s.flame ? { tv: 1 } : s.rail ? { tv: 2 } : {}), ...(s.drone ? { dr: 1 } : {}), ...(s.overload ? { ov: 1 } : {}),
      })),
      I: this.pickups.map((k) => [k.id, k.kind, r2(k.x), r2(k.z), k.wid || k.pw || k.item || '', k.rarity || 0]),
      C: this.containers.map((c) => [c.full ? 1 : 0, r2(c.prog)]),
      B: [this.box.spot, this.box.state, this.box.wid, r2(this.box.t), this.box.user, this.box.rarity],
      // gun in the forge: [weapon id, forge level it comes out at, rarity, progress 0-1, owner id]
      F: this.forgeJob && [this.forgeJob.w.id, this.forgeJob.w.forged, this.forgeJob.w.rarity, r2(1 - this.forgeJob.t / FORGE.time), this.forgeJob.pid],
      H: this.hazards.map((h) => (h.follow ? [h.id, h.kind, r2(h.x), r2(h.z), r2(h.r), r2(h.t), h.pid] : [h.id, h.kind, r2(h.x), r2(h.z), r2(h.r), r2(h.t)])),
      O: this.objectiveView(),
      PW: [r2(Math.max(0, this.instakill)), r2(Math.max(0, this.double))],
      BS: bossList,
      res: this.result,
      kills: this.totalKills,
      steps: this.stepsDone,
    };
  }
}

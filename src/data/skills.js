// The six starting skills: the root nodes of the skill web (src/data/web.js).
// A run picks one at its first level-up and keeps it. `base` holds the root's numbers, as
// reviewed in docs/skill-web-design.md; web nodes change them through p.mods (see webfx.js).
// Names, looks and flavour text stay in characters.js, keyed by the same id.
//
// Every skill uses charges: `charges` is how many it can hold (1 = a plain cooldown) and
// `cooldown` is the time to recharge one charge.
export const SKILLS = {
  brick: {
    passive: '+25 max health',
    mods: { maxHp: 25 },
    // walls: HP grows +10% per threat level like every zombie-facing number; spikes live in the spike lane
    base: { wallHp: 460, charges: 4, cooldown: 18.5, spikes: 0, length: 3, maxWalls: 4 },
  },
  sparks: {
    passive: 'Reloads 15% faster',
    mods: { reload: 0.15 },
    // turrets outlast the recharge, so two are usually out
    base: { damage: 28, rate: 3.2, duration: 40, maxTurrets: 2, hp: 400, charges: 1, cooldown: 22, range: 13 },
  },
  volt: {
    passive: 'Moves 8% faster',
    mods: { moveSpeed: 0.08 },
    base: { damage: 200, chains: 7, stun: 1.3, charges: 2, cooldown: 10 },
  },
  rook: {
    passive: '+10% weapon damage',
    mods: { weaponDmg: 0.1 },
    base: { shells: 6, damage: 240, radius: 3.3, spread: 3.6, charges: 1, cooldown: 28 },
  },
  mags: {
    passive: '+25% max reserve ammo',
    mods: { reserve: 0.25 },
    base: { restock: 1, bags: 3, life: 30, grenades: 1, charges: 1, cooldown: 41 },
  },
  doc: {
    passive: 'Revives teammates twice as fast',
    mods: { reviveSpeed: 1 },
    // one radius for the cast and the lingering field
    base: { heal: 70, radius: 5, zone: 7, zoneHeal: 10, zoneDamage: 18, revive: true, charges: 1, cooldown: 33 },
  },
};
export const SKILL_IDS = Object.keys(SKILLS);

// XP needed to go from in-run level `rank` to the next. Each level-up gives one web point.
// The first level costs base (about 8 walkers: the starting skill comes in the first fight), each
// one after it step more. Flattened from 200 + 145 a level after playtests found levelling slow.
export const XP_CURVE = { base: 100, step: 100 };
export function xpForLevel(rank) {
  return XP_CURVE.base + (rank - 1) * XP_CURVE.step;
}

// Zombie-facing numbers (skill damage, wall and turret HP, field burn) grow 10% per threat level.
// Healing, shields and ammo stay flat because player health doesn't grow with the threat.
export const threatScale = (threat) => 1 + 0.1 * Math.max(0, threat - 1);

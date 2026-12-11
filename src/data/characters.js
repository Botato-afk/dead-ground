// How each starting skill looks and is named. A run spawns as a plain Survivor and takes on a
// skill's look when its first level-up picks that skill (see src/data/skills.js for the numbers
// and src/data/web.js for the skill web).
export const CHARACTERS = {
  survivor: {
    name: 'Survivor', role: 'No skill yet', color: 0x6f7a5a, skin: 0xd8a882, hat: 'hair',
    ability: 'No skill yet',
    desc: 'Level up to choose a starting skill.',
  },
  brick: {
    name: 'Brick', role: 'Engineer', color: 0xd08a30, skin: 0xc89070, hat: 'hardhat',
    ability: 'Barricade',
    desc: 'Builds wooden walls that block zombies. Zombies must smash through them.',
  },
  sparks: {
    name: 'Sparks', role: 'Mechanic', color: 0x3070c0, skin: 0xe0b090, hat: 'goggles',
    ability: 'Sentry Turret',
    desc: 'Deploys an automated sentry turret that shoots nearby zombies.',
  },
  doc: {
    name: 'Doc', role: 'Medic', color: 0xe8e8e8, skin: 0x9a6a4a, hat: 'cap',
    ability: 'Healing Field',
    desc: 'Heals nearby allies instantly and drops a healing zone.',
  },
  rook: {
    name: 'Rook', role: 'Soldier', color: 0x5a6a3a, skin: 0xd0a080, hat: 'helmet',
    ability: 'Airstrike',
    desc: 'Calls in a mortar barrage on the target location.',
  },
  volt: {
    name: 'Volt', role: 'Scientist', color: 0x7040b0, skin: 0xf0c8a8, hat: 'hair',
    ability: 'Chain Lightning',
    desc: 'Unleashes lightning that arcs between zombies and stuns them.',
  },
  mags: {
    name: 'Mags', role: 'Quartermaster', color: 0xb8862e, skin: 0xa87050, hat: 'beanie',
    ability: 'Supply Drop',
    desc: 'Drops supply bags around himself. Anyone who needs what is inside can grab one.',
  },
};

// the six skills a run can pick (the Survivor look is not one of them)
export const CHARACTER_IDS = Object.keys(CHARACTERS).filter((id) => id !== 'survivor');

// Fort Ironside's areas (map 3, ported): the walled base, and the river crossing south of it.
// Format: src/game/modules.js and the header of src/data/areas.js. Modules: src/data/modules/fort.js.

// map 3's zombie pool
const FORT_POOL = [
  { type: 'walker', weight: 9, minThreat: 1 },
  { type: 'runner', weight: 3, minThreat: 1 },
  { type: 'armored', weight: 3, minThreat: 2 },
  { type: 'spitter', weight: 3, minThreat: 2 },
  { type: 'bloater', weight: 1, minThreat: 4 },
];

export const FORT_THEMES = {
  // map 3's look: sun-baked sand, dead trees, dust
  fort: {
    ground: '#d8b97a', ground2: '#e3c68a', path: '#b89660', water: '#4f9ac4', wall: '#a8a08a', roof: '#6b7a4a',
    dark: 0.0, tree: 'dead', particles: 'dust', floor: '#8a7a5a',
  },
  // by the water: the same sand gone olive and damp, a touch darker
  riverside: {
    ground: '#b9b47c', ground2: '#c6c08a', path: '#a88f62', water: '#4a8fba', wall: '#a8a08a', roof: '#6b7a4a',
    dark: 0.04, tree: 'dead', particles: 'dust', floor: '#7e745a',
  },
};

const LAMP = 0xfff0c0;
const CONCRETE = { kind: 'concrete' };

export const FORT_AREAS = {
  // The base. A concrete perimeter 4 cells in from every edge, a tower on each corner and a gate on
  // each side (in line with the area's gateways). Inside, four quarters around the parade yard:
  // barracks north-west, hangar north-east, tent camp south-west, command center and motor pool
  // south-east. Roads run from every gate to the yard.
  fort: {
    key: 'fort',
    name: 'Fort Ironside',
    tier: 3,
    size: [72, 72],
    theme: FORT_THEMES.fort,
    zombies: FORT_POOL,
    roles: ['pickup', 'dropoff', 'defend', 'boss'],
    boss: { zombie: 'general', spot: 'yard' },
    objectives: [
      { id: 'charges', type: 'collect', item: 'charge', label: 'Demolition Charge', count: 4, spots: 'charge', card: 'Recover {count} demolition charges', text: 'The engineers stashed demolition charges all over the base. Recover {count} of them.' },
      { id: 'post', type: 'defend', spot: 'post', radius: 5, time: 45, horde: true, card: 'Hold {place}', text: 'The horde is pouring against the walls. Hold {place} for {time} seconds.' },
      { id: 'yard', type: 'defend', spot: 'yard', radius: 10, time: 60, horde: true, card: 'Survive in {place}', text: 'The base sirens are wailing and every corpse for miles is coming. Survive the horde in {place} for {time} seconds.' },
      { id: 'ammo', type: 'deliver', item: 'ammo_crate', label: 'Ammo Crate', from: 'supply', to: 'post', radius: 3, card: 'Resupply {to}', text: 'The gunners at {to} are down to their last belt. Carry {trips} ammo crates over from around {area}.' },
      { id: 'armored', type: 'hunt', zombie: 'armored', count: 8, card: 'Hunt {count} armored zombies', text: "The General's armored guard is closing in. Take down {count} of them in {area}." },
      { id: 'juggernaut', type: 'boss', zombie: 'juggernaut', spot: 'hangar', afterCalm: true, card: 'Kill the {boss} in {place}', text: 'A {boss} in a blast suit is tearing its way out of {place}. Put it down!' },
    ],
    paths: [
      { pts: [[36, 0], [36, 71]], w: 4 },
      { pts: [[0, 36], [71, 36]], w: 4 },
      { pts: [[42, 36], [53, 32], [53, 28]], w: 3 },
      { pts: [[42, 36], [53, 40], [53, 45]], w: 3 },
      { pts: [[30, 36], [21, 32], [20, 29]], w: 2.6 },
      { pts: [[30, 36], [22, 40], [21, 44]], w: 2.6 },
      { pts: [[38, 44], [44, 52], [45, 58]], w: 2.6 },
    ],
    modules: [
      // the perimeter: towers on the corners, gates on the sides
      { m: 'watchtower', at: [4, 4], id: 'towerNW' },
      { m: 'watchtower', at: [61, 4], rot: 1, id: 'towerNE' },
      { m: 'watchtower', at: [61, 61], rot: 2, id: 'towerSE' },
      { m: 'watchtower', at: [4, 61], rot: 3, id: 'towerSW' },
      { m: 'gatehouse', at: [28, 4], id: 'gateN' },
      { m: 'gatehouse', at: [62, 28], rot: 1, id: 'gateE' },
      { m: 'gatehouse', at: [28, 62], rot: 2, id: 'gateS' },
      { m: 'gatehouse', at: [4, 28], rot: 3, id: 'gateW' },
      // inside
      { m: 'barracks', at: [12, 7], id: 'barracksN' },
      { m: 'barracks', at: [12, 19], id: 'barracksS' },
      { m: 'hangar', at: [43, 12] },
      { m: 'paradeyard', at: [28, 28] },
      { m: 'command', at: [45, 45] },
      { m: 'motorpool', at: [45, 58] },
      { m: 'tentcamp', at: [11, 44] },
    ],
    props: [
      // keep filler off the roads
      ['reserve', 34, 0, 5, 72],
      ['reserve', 0, 34, 72, 5],
      // the wall between towers and gates
      ['wall', 11, 4, 27, 4, CONCRETE],
      ['wall', 44, 4, 60, 4, CONCRETE],
      ['wall', 11, 67, 27, 67, CONCRETE],
      ['wall', 44, 67, 60, 67, CONCRETE],
      ['wall', 4, 11, 4, 27, CONCRETE],
      ['wall', 4, 44, 4, 60, CONCRETE],
      ['wall', 67, 11, 67, 27, CONCRETE],
      ['wall', 67, 44, 67, 60, CONCRETE],
      ['lamp', 7, 20, LAMP],
      ['lamp', 60, 30, LAMP],
      ['lamp', 7, 52, LAMP],
      ['barrel', 47, 7],
      ['barrel', 48, 7],
      ['crate', 55, 7],
      ['crate', 56, 7],
      ['crate', 32, 56],
      ['barrel', 40, 24],
      ['loot', 'body', 23, 33],
      ['loot', 'body', 55, 40],
    ],
    filler: { trees: 12, bushes: 10, rocks: 14 },
  },

  // The river crossing. The river runs down the east side, bending out to the map edge at both
  // ends, so the east bank (the APC landing, the lookout and the east gateway) is reached only over
  // the bridge. The west bank: the container yard north-west, the pump house north, the checkpoint
  // at the bridgehead, the boathouse on the bank south of it, the trench line south-west. Roads from
  // the north, west and south gateways meet at a junction west of the checkpoint.
  riverside: {
    key: 'riverside',
    name: 'Riverside',
    tier: 2,
    size: [72, 72],
    theme: FORT_THEMES.riverside,
    zombies: FORT_POOL,
    roles: ['pickup', 'dropoff', 'station', 'defend', 'escort'],
    objectives: [
      { id: 'charges', type: 'collect', item: 'charge', label: 'Demolition Charge', count: 3, spots: 'pickup', card: 'Find {count} demolition charges', text: 'The convoy dumped its demolition charges when it ran. Find {count} of them along the river.' },
      { id: 'pylons', type: 'activate', spots: ['pylon', 'pylon'], hold: 5, timeLimit: 40, label: 'Plant charges', card: 'Rig the bridge pylons', text: 'Plant charges on two pylons of {place} within {limit} seconds of each other.' },
      { id: 'apc', type: 'defend', spot: 'apc', radius: 5, time: 30, horde: true, card: 'Guard the APC at {place}', text: "The APC at {place} won't start. Hold it while the driver hotwires it!" },
      { id: 'detonator', type: 'deliver', item: 'detonator', label: 'Detonator', from: 'containers', to: 'bridgehead', radius: 3.5, card: 'Carry detonators to {to}', text: 'Detonators are stashed around {area}. Carry {trips} of them to {to} and wire up the charges.' },
      { id: 'escort', type: 'escort', from: 'nearbank', to: 'farbank', speed: 1.6, radius: 4.5, card: 'Escort the drone over the river', text: 'Walk the bomb-disposal drone from {from} across the bridge to {to}. It only moves with someone close.' },
      { id: 'line', type: 'defend', spot: 'defend', radius: 8, time: 45, horde: true, card: 'Hold the line at {place}', text: 'The horde is coming down the river. Hold the line at {place} for {time} seconds.' },
      { id: 'armored', type: 'hunt', zombie: 'armored', count: 8, card: 'Hunt {count} armored zombies', text: 'Armored soldiers from the fort are wading across the river. Kill {count} of them in {area}.' },
    ],
    paths: [
      { pts: [[0, 36], [29, 36], [47, 36]], w: 3.5 },
      { pts: [[58, 36], [71, 36]], w: 3.5 },
      { pts: [[36, 0], [35, 20], [31, 30], [29, 36]], w: 3.5 },
      { pts: [[36, 71], [34, 58], [31, 44], [29, 36]], w: 3.5 },
      { pts: [[62, 38], [62, 44]], w: 2.4 },
      { pts: [[62, 34], [62, 28]], w: 2.4 },
      { pts: [[34, 18], [29, 17]], w: 2.4 },
      { pts: [[35, 18], [42, 17]], w: 2.4 },
      { pts: [[31, 42], [36, 50], [39, 53]], w: 2.4 },
      { pts: [[31, 46], [24, 52]], w: 2.4 },
    ],
    modules: [
      { m: 'containeryard', at: [6, 6] },
      { m: 'pumphouse', at: [39, 9] },
      { m: 'checkpoint', at: [34, 26] },
      { m: 'bridge', at: [45, 29] },
      { m: 'boathouse', at: [40, 47] },
      { m: 'trenchline', at: [6, 46] },
      { m: 'lookout', at: [57, 16] },
      { m: 'landing', at: [58, 44] },
    ],
    props: [
      // keep filler off the roads
      ['reserve', 0, 34, 48, 5],
      ['reserve', 56, 34, 16, 5],
      ['reserve', 32, 0, 6, 22],
      ['reserve', 31, 50, 6, 22],
      // the river, in the gaps the bridge and the boathouse leave
      ['water', 56, 8, 16, 6],
      ['water', 50, 8, 6, 21],
      ['water', 50, 44, 6, 3],
      ['water', 50, 59, 6, 6],
      ['water', 56, 59, 16, 6],
      ['lootCar', 18, 38, true, '#5a6a3a'],
      ['loot', 'body', 45, 22],
      ['fence', 22, 30, 25, 30, { kind: 'sandbag' }],
      ['fence', 22, 42, 25, 42, { kind: 'sandbag' }],
      ['lamp', 27, 33, LAMP],
      ...[[49, 6], [48, 14], [49, 22], [49, 45], [57, 15], [60, 14], [66, 15], [57, 58], [63, 58], [49, 62], [44, 66], [58, 6]].map(([x, z]) => ['decor', 'reeds', x, z]),
    ],
    slots: [
      { tags: ['perk'], at: [25, 39], perk: 'swift' },
      { tags: ['box'], at: [28, 60] },
    ],
    filler: { trees: 16, bushes: 24, rocks: 8 },
  },
};

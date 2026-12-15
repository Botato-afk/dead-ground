// lab areas: Ground Zero (Prometheus Labs), ported from map 5 by build step 5
// (docs/progression-design.md). Format: src/game/modules.js and src/data/areas.js.
//
// Ground Zero sits in the middle of the map, with a neighbour on every side, so the lab is laid out
// as a plus: four corridor wings (north, west, east, south) run from the four gateways to the
// central lab, and the corner wings hold three reactor rooms and the elevator.
//
//        x 4..21          x 23..48              x 50..67
//   z 4   reactor (NW)  | research wing x2   | reactor (NE)
//   z 23  security room | CENTRAL LAB        | uplink array
//   z 50  elevator (SW) | cold storage, shop | reactor (SE)

const THEME = {
  ground: '#5c5866', ground2: '#66626f', path: '#47434f', water: '#5a3a7a', wall: '#7a7f8c', roof: '#3a3f4c',
  dark: 0.55, tree: 'none', particles: 'embers', floor: '#4a4652',
};

const POOL = [
  { type: 'walker', weight: 7, minThreat: 1 },
  { type: 'runner', weight: 3, minThreat: 1 },
  { type: 'phantom', weight: 3, minThreat: 2 },
  { type: 'burner', weight: 3, minThreat: 2 },
  { type: 'spitter', weight: 2, minThreat: 2 },
  { type: 'armored', weight: 2, minThreat: 3 },
  { type: 'leaper', weight: 1, minThreat: 4 },
  { type: 'bloater', weight: 1, minThreat: 4 },
];

// A straight lab wall from `a` to `b` (inclusive) along x (z fixed) or z (x fixed), with
// openings [from, to] (inclusive), as wall props.
function labWall(axis, at, a, b, gaps) {
  const out = [];
  let start = a;
  for (const [g0, g1] of [...gaps, [b + 1, b + 1]]) {
    if (g0 - 1 >= start) out.push(axis === 'x' ? ['wall', start, at, g0 - 1, at, { kind: 'lab' }] : ['wall', at, start, at, g0 - 1, { kind: 'lab' }]);
    start = g1 + 1;
  }
  return out;
}

const WALLS = [
  // the outer walls, 3 cells in from the edges, open at the four gateways (x or z 30..41)
  ...labWall('x', 3, 3, 68, [[30, 41]]),
  ...labWall('x', 68, 3, 68, [[30, 41]]),
  ...labWall('z', 3, 4, 67, [[30, 41]]),
  ...labWall('z', 68, 4, 67, [[30, 41]]),
  // the wing walls, each with an opening into every wing beside it
  ...labWall('z', 22, 4, 67, [[12, 15], [32, 39], [55, 58]]),
  ...labWall('z', 49, 4, 67, [[12, 15], [32, 39], [55, 58]]),
  ...labWall('x', 22, 4, 21, [[14, 17]]),
  ...labWall('x', 22, 23, 48, [[32, 39]]),
  ...labWall('x', 22, 50, 67, [[51, 54]]),
  ...labWall('x', 49, 4, 21, [[18, 21]]),
  ...labWall('x', 49, 23, 48, [[32, 39]]),
  ...labWall('x', 49, 50, 67, [[58, 61]]),
];

export const LAB_AREAS = {
  groundzero: {
    key: 'groundzero',
    name: 'Ground Zero',
    tier: 4,
    size: [72, 72],
    theme: THEME,
    zombies: POOL,
    roles: ['pickup', 'station', 'defend', 'boss', 'souls'],
    boss: { zombie: 'patientzero', spot: 'lab' },
    objectives: [
      { id: 'reactors', type: 'activate', spots: ['station', 'station', 'station'], hold: 5, timeLimit: 60, label: 'Shut down reactor', card: 'Shut down the 3 reactors', text: 'The reactors keep the containment breach alive. Shut down all 3 cores within {limit} seconds.' },
      { id: 'vials', type: 'collect', item: 'vial', label: 'Antidote Vial', count: 3, spots: 'pickup', card: 'Collect {count} antidote vials', text: 'The vault has unsealed. Collect {count} antidote vials from the research labs.' },
      { id: 'synthesize', type: 'defend', spot: 'lab', radius: 6, time: 60, horde: true, card: 'Defend {place}', text: 'The cure is synthesizing. Defend {place} for {time} seconds!' },
      { id: 'cure', type: 'deliver', item: 'cure', label: 'Cure Canister', from: 'pickup', to: 'uplink', radius: 3.5, card: 'Carry the cure to {to}', text: 'Carry {trips} cure canisters from around {area} to {to} so the formula can be broadcast.' },
      { id: 'phantoms', type: 'hunt', zombie: 'phantom', count: 8, card: 'Hunt {count} phantoms', text: 'Phantoms are stalking the halls. Hunt down {count} of them in {area}.' },
      { id: 'lockdown', type: 'defend', spot: 'defend', radius: 7, time: 60, horde: true, card: 'Lockdown: hold {place}', text: 'LOCKDOWN. Hold {place} for {time} seconds until the power comes back.' },
      { id: 'tissue', type: 'souls', spot: 'souls', radius: 7, count: 15, card: 'Feed the sampler at {place}', text: 'The tissue sampler at {place} needs fresh samples. Kill {count} zombies near it.' },
      { id: 'security', type: 'boss', zombie: 'juggernaut', spot: 'boss', afterCalm: true, card: 'Destroy the {boss}', text: 'Facility security has turned. Destroy the {boss} at {place}!' },
    ],
    // corridors from the four gateways to the central lab
    paths: [
      { pts: [[36, 0], [36, 26]], w: 3 },
      { pts: [[36, 71], [36, 46]], w: 3 },
      { pts: [[0, 36], [26, 36]], w: 3 },
      { pts: [[71, 36], [46, 36]], w: 3 },
    ],
    modules: [
      { m: 'centrallab', at: [26, 26] },
      { m: 'reactor', id: 'reactorA', at: [6, 6] },
      { m: 'reactor', id: 'reactorB', at: [52, 6], flip: true },
      { m: 'reactor', id: 'reactorC', at: [52, 52], rot: 2 },
      { m: 'research', id: 'researchW', at: [25, 5] },
      { m: 'research', id: 'researchE', at: [38, 5], flip: true },
      { m: 'security', at: [7, 36] },
      { m: 'elevator', at: [8, 52], rot: 3 },
      { m: 'uplink', at: [56, 24] },
      { m: 'storage', at: [24, 52] },
    ],
    props: [
      ...WALLS,
      // red emergency lights along the corridors
      ['light', 36, 14, 0xff7050, 1, 9],
      ['light', 12, 30, 0xff7050, 1, 9],
      ['light', 60, 41, 0xff7050, 1, 9],
      ['light', 40, 60, 0xff7050, 1, 9],
      ['light', 19, 60, 0xff7050, 1, 9],
      // tanks, drums and crates
      ['solid', 4, 23, 2, 2, { kind: 'tank', h: 2 }],
      ['solid', 63, 44, 2, 2, { kind: 'tank', h: 2 }],
      ['solid', 45, 63, 2, 2, { kind: 'tank', h: 2 }],
      ['barrel', 67, 24],
      ['barrel', 67, 25],
      ['barrel', 48, 50],
      ['barrel', 47, 50],
      ['crate', 50, 47],
      ['crate', 50, 48],
      ['crate', 51, 48],
      ['crate', 48, 67],
      ['crate', 21, 23],
      // the dead
      ['loot', 'body', 40, 18],
      ['loot', 'body', 14, 31],
      // floor cracks
      ['decor', 'crack', 33, 9, { r: 2, rot: 0.5 }],
      ['decor', 'crack', 15, 27, { r: 1.6, rot: 2.3 }],
      ['decor', 'crack', 58, 37, { r: 2.4, rot: 1.2 }],
      ['decor', 'crack', 39, 57, { r: 1.8, rot: 3.0 }],
      ['decor', 'crack', 19, 46, { r: 1.2, rot: 0.2 }],
      ['decor', 'crack', 24, 35, { r: 1.5, rot: 1.7 }],
    ],
    slots: [
      { tags: ['shop'], at: [44.5, 57.5] },
      { tags: ['box'], at: [9.5, 27.5] },
    ],
    filler: {},
  },
};

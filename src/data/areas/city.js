// City areas: Dead End Downtown (old map 2), ported as two 72 x 72 areas (build step 5,
// docs/progression-design.md). Format: src/game/modules.js and src/data/areas.js; modules in
// src/data/modules/city.js.
//
// Both areas share one street grid: an 8-wide east-west road through the middle of the west and
// east edges (z 32-39) and a north-south road through the middle of the north edge (x 32-39), so
// the roads line up across every shared edge and run into the gateways.

// the old city's look: rainy, overcast, half dark
const CITY_THEME = {
  ground: '#6f7468', ground2: '#7b8074', path: '#4a4d52', water: '#4a86b0', wall: '#8b8f99', roof: '#5b6170',
  dark: 0.42, tree: 'oak', particles: 'rain', floor: '#5e5a56',
};
// the industrial south-east: a shade darker and greyer
const SUBWAY_THEME = { ...CITY_THEME, ground: '#6a6e66', ground2: '#74786e', dark: 0.5 };

const CITY_POOL = [
  { type: 'walker', weight: 10, minThreat: 1 },
  { type: 'runner', weight: 3, minThreat: 2 },
  { type: 'crawler', weight: 3, minThreat: 2 },
  { type: 'bloater', weight: 2, minThreat: 3 },
];

// a road with a 1-cell sidewalk on each side, kept free of filler
const road = (x, z, w, d) => {
  const horizontal = w > d;
  const [sx, sz, sw, sd] = horizontal ? [x, z - 1, w, d + 2] : [x - 1, z, w + 2, d];
  return [
    ['decor', 'sidewalk', sx, sz, { w: sw, d: sd }],
    ['decor', 'road', x, z, { w, d, horizontal }],
    ['reserve', sx, sz, sw, sd],
  ];
};

export const CITY_AREAS = {
  // The heart of the old city: the plaza at the crossroads, the police station (north-west), shops
  // and apartments (north-east), the park with its pond (south-west), the gas station (south-east)
  downtown: {
    key: 'downtown',
    name: 'Downtown',
    tier: 2,
    size: [72, 72],
    theme: CITY_THEME,
    zombies: CITY_POOL,
    roles: ['pickup', 'dropoff', 'defend', 'escort'],
    boss: { zombie: 'abomination', spot: 'plaza' },
    objectives: [
      { id: 'precinct', type: 'defend', spot: 'police', radius: 6, time: 45, horde: true, card: 'Hold the police station', text: 'Survivors are stripping the armory at {place}. Hold it for {time} seconds while they work.' },
      { id: 'medicine', type: 'deliver', item: 'medicine', label: 'Medicine', from: 'meds', to: 'dropoff', radius: 3, card: 'Bring medicine to {to}', text: 'The wounded at {to} are running out of time. Carry {trips} loads of medicine over from around {area}.' },
      { id: 'drone', type: 'escort', from: 'escort', to: 'escort', speed: 1.6, radius: 4.5, card: 'Escort the drone to {to}', text: 'A repair drone is mapping a safe route across the blocks. Escort it from {from} to {to}; it only moves with someone close.' },
      { id: 'shops', type: 'collect', item: 'supplies', label: 'Supplies', count: 3, spots: 'store', card: 'Raid {count} shops for supplies', text: 'Some shops downtown were never looted. Grab the supplies left in {count} of them.' },
      { id: 'plaza', type: 'defend', spot: 'plaza', radius: 10, time: 60, horde: true, card: 'Survive at the plaza', text: 'The fountain alarm is drawing in every zombie downtown. Survive the horde at {place} for {time} seconds.' },
      { id: 'bloaters', type: 'hunt', zombie: 'bloater', count: 6, card: 'Pop {count} bloaters', text: 'Bloaters are clogging the streets. Pop {count} of them in {area}.' },
    ],
    modules: [
      { m: 'police', at: [4, 4] },
      { m: 'plaza', at: [26, 26] },
      { m: 'pharmacy', at: [42, 3], rot: 1 },
      { m: 'hardware', at: [42, 15], rot: 1 },
      { m: 'apartments', at: [56, 3] },
      { m: 'cornerstore', at: [56, 17] },
      { m: 'park', at: [4, 46] },
      { m: 'gasstation', at: [47, 46] },
    ],
    props: [
      // the four streets into the plaza, each out to its gateway
      ...road(32, 0, 8, 26),
      ...road(32, 46, 8, 26),
      ...road(0, 32, 26, 8),
      ...road(46, 32, 26, 8),
      // wrecks and an abandoned car with a searchable trunk
      ['car', 34, 9, false],
      ['car', 11, 33, true],
      ['car', 36, 57, false],
      ['lootCar', 57, 36, true],
      // street lamps on the sidewalks
      ['lamp', 31, 12],
      ['lamp', 40, 14],
      ['lamp', 12, 30],
      ['lamp', 20, 40],
      ['lamp', 52, 31],
      ['lamp', 62, 40],
      ['lamp', 31, 58],
      ['lamp', 40, 52],
      // street clutter
      ['barrel', 28, 4],
      ['barrel', 29, 5],
      ['crate', 67, 43],
      ['barrel', 44, 66],
      ['crate', 3, 42],
    ],
    filler: { trees: 10, bushes: 10, rocks: 2, flowers: 4 },
  },

  // The industrial corner: three fenced substations (north-west, north-east, south-east), row
  // houses and apartments, the parking lot (south-west) and the subway entrance with the bunker
  // beneath it at the end of the north-south road
  subway: {
    key: 'subway',
    name: 'Subway & Substations',
    tier: 2,
    size: [72, 72],
    theme: SUBWAY_THEME,
    zombies: CITY_POOL,
    roles: ['station', 'pickup', 'dropoff', 'defend', 'souls', 'escort'],
    objectives: [
      { id: 'power', type: 'activate', spots: ['station', 'station'], hold: 5, timeLimit: 40, label: 'Restore power', card: 'Restore power at 2 substations', text: 'The city grid is dead. Restore power at two substations within {limit} seconds of each other.' },
      { id: 'souls', type: 'souls', spot: 'souls', radius: 7, count: 15, card: 'Feed the subway bio-lock', text: "The bunker's bio-lock needs feeding. Kill {count} zombies near the collector at {place}." },
      { id: 'entrance', type: 'defend', spot: 'subway', radius: 6, time: 45, horde: true, card: 'Hold the subway entrance', text: 'Hold {place} for {time} seconds while the security shutters grind open.' },
      { id: 'fuses', type: 'deliver', item: 'fuse', label: 'Fuse Box', from: 'substation', to: 'substation', radius: 3, card: 'Bring {trips} fuses to {to}', text: 'The fuses at {to} are blown. Carry {trips} spares over from the other substations.' },
      { id: 'drone', type: 'escort', from: 'escort', to: 'subway', speed: 1.6, radius: 4.5, card: 'Escort the repair drone', text: 'The bunker gate jammed halfway. Escort the repair drone from {from} to {to}; it only moves with someone close.' },
      { id: 'batteries', type: 'collect', item: 'battery', label: 'Battery', count: 3, spots: 'pickup', card: 'Find {count} batteries', text: "The bunker's radio is dead. Scavenge {count} batteries from around the blocks." },
      { id: 'crawlers', type: 'hunt', zombie: 'crawler', count: 10, card: 'Hunt {count} crawlers', text: 'Crawlers are spilling out of the tunnels. Kill {count} of them in {area}.' },
    ],
    modules: [
      { m: 'sub_elm', at: [4, 5] },
      { m: 'rowhouses', at: [20, 5] },
      { m: 'apartments', at: [40, 4] },
      { m: 'sub_canal', at: [55, 15], rot: 1 },
      { m: 'parking', at: [3, 44] },
      { m: 'subway', at: [25, 44] },
      { m: 'bunker', at: [28, 58] },
      { m: 'sub_rail', at: [53, 51], rot: 2 },
    ],
    props: [
      // the north-south road ends at the subway's forecourt; the east-west road runs edge to edge
      ...road(32, 0, 8, 44),
      ...road(0, 32, 72, 8),
      ['car', 34, 14, false],
      ['car', 10, 33, true],
      ['car', 46, 36, true],
      ['lootCar', 58, 33, true],
      ['lamp', 31, 12],
      ['lamp', 40, 24],
      ['lamp', 12, 40],
      ['lamp', 24, 31],
      ['lamp', 50, 31],
      ['lamp', 62, 40],
      ['barrel', 19, 21],
      ['barrel', 20, 22],
      ['crate', 51, 47],
      ['barrel', 67, 45],
      ['crate', 46, 21],
    ],
    filler: { trees: 8, bushes: 8, rocks: 4, flowers: 2 },
  },
};

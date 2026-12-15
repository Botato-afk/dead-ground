// Snow areas (Whiteout Station, ported): the research compound and the Frozen Wilds west of it.
// Format: src/game/modules.js and src/data/areas.js. Modules: src/data/modules/snow.js.
// Both are 72 x 72; the middle 12 cells of every edge (4 deep) stay open as gateways.

// Whiteout Station's look, as the old map had it
const STATION_THEME = {
  ground: '#e6eef5', ground2: '#d7e3ee', path: '#b9c8d6', water: '#9cc8e6', wall: '#8a9aaa', roof: '#4a6a8a',
  dark: 0.12, tree: 'pine', particles: 'snow', floor: '#7a828c',
};
// the wilds: a shade greyer, colder and darker than the compound
const WILDS_THEME = {
  ground: '#dce6ef', ground2: '#cbd8e4', path: '#adbdcc', water: '#8cbcdc', wall: '#7a6a5a', roof: '#3e5a78',
  dark: 0.2, tree: 'pine', particles: 'snow', floor: '#6a6560',
};

// the old map's zombie pool
const SNOW_POOL = [
  { type: 'walker', weight: 8, minThreat: 1 },
  { type: 'runner', weight: 3, minThreat: 1 },
  { type: 'leaper', weight: 3, minThreat: 2 },
  { type: 'screamer', weight: 2, minThreat: 3 },
  { type: 'armored', weight: 2, minThreat: 3 },
  { type: 'crawler', weight: 2, minThreat: 2 },
];

// keeps filler (trees, bushes, rocks) off a path: reserves a square about w wide every 2 cells along it
function keepClear(pts, w) {
  const out = [];
  const r = Math.ceil(w / 2);
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(ax + ((bx - ax) * i) / n), z = Math.round(az + ((bz - az) * i) / n);
      // one cell more to the west and north: a rock grows east and south from its cell
      out.push(['reserve', x - r - 1, z - r - 1, 2 * r + 2, 2 * r + 2]);
    }
  }
  return out;
}
const roads = (list) => ({ paths: list, clear: list.flatMap(({ pts, w }) => keepClear(pts, w)) });

// ---------------------------------------------------------------- Whiteout Station
// A fenced compound split by two roads that cross at the firepit; each road leaves through a gate
// in the fence that lines up with the area's gateway. North-west: generator shed, radio mast, cold
// store. North-east: the lab. South-west: the dorm. South-east: the water tower and the garage.
const STATION_ROADS = roads([
  { pts: [[36, 0], [36, 71]], w: 5 },
  { pts: [[0, 36], [71, 36]], w: 5 },
  { pts: [[33, 30], [24, 26], [16, 21]], w: 2.4 },
  { pts: [[16, 31], [16, 33]], w: 2.4 },
  { pts: [[27, 18], [31, 18], [33, 20]], w: 2 },
  { pts: [[52, 26], [52, 33]], w: 2.4 },
  { pts: [[39, 17], [41, 17]], w: 2 },
  { pts: [[17, 47], [17, 40]], w: 2.4 },
  { pts: [[55, 49], [59, 45], [59, 40]], w: 2.4 },
]);

// the fence, with a gate (cells 32-39) on every side
const FENCE = [
  [6, 6, 31, 6], [40, 6, 65, 6],
  [6, 65, 31, 65], [40, 65, 65, 65],
  [6, 7, 6, 31], [6, 40, 6, 64],
  [65, 7, 65, 31], [65, 40, 65, 64],
];

const whiteout = {
  key: 'whiteout',
  name: 'Whiteout Station',
  tier: 3,
  size: [72, 72],
  theme: STATION_THEME,
  zombies: SNOW_POOL,
  roles: ['pickup', 'dropoff', 'station', 'defend', 'escort'],
  objectives: [
    { id: 'power', type: 'activate', spots: ['station', 'station', 'station'], hold: 6, label: 'Restart', card: 'Restart the generators', text: 'Whiteout Station has gone dark. Get {places} running again: hold E at each to restart it.' },
    { id: 'analysis', type: 'defend', spot: 'defend', radius: 6, time: 45, horde: true, card: 'Defend {place}', text: 'The centrifuge is running the analysis, and its whine is drawing a horde. Hold {place} for {time} seconds.' },
    { id: 'samples', type: 'collect', item: 'sample', label: 'Tissue Sample', count: 3, spots: 'pickup', card: 'Recover {count} tissue samples', text: 'The researchers left tissue samples behind when the station went silent. Recover {count} of them.' },
    { id: 'coldchain', type: 'deliver', item: 'sample', label: 'Tissue Sample', from: 'pickup', to: 'dropoff', radius: 3, card: 'Get the samples to {to}', text: 'Tissue samples are thawing around {area}. Carry {trips} of them to the freezer in {to} before they spoil.' },
    { id: 'snowcat', type: 'escort', from: 'escort', to: 'escort', speed: 1.6, radius: 4.5, card: 'Escort the snowcat', text: "The snowcat's autopilot only creeps forward with someone beside it. Walk it from {from} to {to}." },
    { id: 'screamers', type: 'hunt', zombie: 'screamer', count: 5, card: 'Silence {count} screamers', text: 'Screamers keep waking the thing under the ice. Silence {count} of them around {area}.' },
    { id: 'brutes', type: 'boss', zombie: 'brute', count: 2, spot: 'defend', afterCalm: true, card: 'Stop the twin Brutes', text: 'Twin Brutes are tearing through the station. Stop them at {place} and put both of them down.' },
  ],
  paths: STATION_ROADS.paths,
  modules: [
    { m: 'gen_shed', at: [9, 9] },
    { m: 'station_mast', at: [23, 10] },
    { m: 'cold_store', at: [12, 22] },
    { m: 'station_lab', at: [42, 9] },
    { m: 'station_firepit', at: [22, 40] },
    { m: 'station_dorm', at: [8, 48] },
    { m: 'station_tower', at: [42, 40] },
    { m: 'snowcat_garage', at: [46, 50] },
  ],
  props: [
    ...STATION_ROADS.clear,
    // the yard inside the fence is kept clear: the filler pines grow in a belt outside it
    ['reserve', 7, 7, 58, 58],
    ['rock', 29, 58, 2, 1],
    ['rock', 58, 27, 1, 2],
    ['bush', 8, 44],
    ['bush', 63, 47],
    ...FENCE.map((f) => ['fence', ...f]),
    // a lamp on each gatepost
    ...[[31, 7], [40, 7], [31, 64], [40, 64], [7, 31], [7, 40], [64, 31], [64, 40]].map(([x, z]) => ['lamp', x, z, 0xfff0c0]),
    ['loot', 'body', 58, 29],
    ['loot', 'body', 20, 63],
    ['loot', 'crate', 61, 44, 's'],
    ['barrel', 60, 42],
    ['barrel', 62, 42],
    ['crate', 27, 30],
    ['crate', 28, 30],
    ['barrel', 9, 27],
  ],
  slots: [
    { tags: ['forge'], at: [49.5, 53.5] },
    { tags: ['perk'], at: [12.5, 45.5], perk: 'rapid' },
  ],
  filler: { trees: 60, bushes: 14, rocks: 8 },
};

// ---------------------------------------------------------------- Frozen Wilds
// Pine forest around a crossroads campfire. North-west: the ice field over the hive. North-east:
// the plane wreck. West: the frozen pond. South: the outcrop, the trapper's cabin (west) and the
// hunting lodge (east). Paths run from the east and south gateways to every site.
const WILDS_ROADS = roads([
  { pts: [[71, 36], [44, 36], [37, 42], [36, 71]], w: 3 },
  { pts: [[45, 35], [52, 27], [57, 21]], w: 2.4 },
  { pts: [[38, 38], [29, 30], [20, 25]], w: 2.4 },
  { pts: [[36, 50], [32, 52]], w: 2 },
  { pts: [[36, 58], [22, 58]], w: 2.4 },
  { pts: [[36, 56], [51, 55]], w: 2.4 },
  { pts: [[30, 31], [22, 37]], w: 2 },
]);

const wilds = {
  key: 'wilds',
  name: 'Frozen Wilds',
  tier: 3,
  size: [72, 72],
  theme: WILDS_THEME,
  zombies: SNOW_POOL,
  roles: ['pickup', 'defend', 'souls', 'escort', 'station'],
  boss: { zombie: 'hivequeen', spot: 'hive' },
  objectives: [
    { id: 'lure', type: 'escort', from: 'escort', to: 'hive', speed: 1.6, radius: 4.5, card: 'Escort the lure drone', text: 'Draw the hive out: walk the sonic lure drone from {from} to {to}. It only moves with someone close.' },
    { id: 'holdout', type: 'defend', spot: 'defend', radius: 10, time: 60, horde: true, card: 'Survive at {place}', text: 'Something under the ice is herding the dead your way. Dig in at {place} and survive for {time} seconds.' },
    { id: 'samples', type: 'collect', item: 'sample', label: 'Tissue Sample', count: 3, spots: 'pickup', card: 'Dig out {count} frozen samples', text: 'Frozen tissue samples are scattered across the wilds. Dig out {count} of them before they thaw.' },
    { id: 'souls', type: 'souls', spot: 'souls', radius: 7, count: 15, card: 'Feed the collector at {place}', text: 'The hive feeds on the dead. Kill {count} zombies near the collector at {place}.' },
    { id: 'leapers', type: 'hunt', zombie: 'leaper', count: 10, card: 'Hunt {count} leapers', text: 'Leapers are pouncing from the pines. Kill {count} of them in {area}.' },
    { id: 'beacon', type: 'activate', spots: ['station', 'station', 'station'], hold: 5, label: 'Light the fire', card: 'Light the signal fires', text: 'Snowcat crews navigate by fire. Light signal fires at {places} and tend each while it catches.' },
  ],
  paths: WILDS_ROADS.paths,
  modules: [
    { m: 'hive', at: [6, 6] },
    { m: 'plane_wreck', at: [46, 6] },
    { m: 'frozen_pond', at: [6, 31] },
    { m: 'wilds_outcrop', at: [22, 46] },
    { m: 'trapper_cabin', at: [5, 54] },
    { m: 'hunting_lodge', at: [52, 50], flip: true },
  ],
  props: [
    ...WILDS_ROADS.clear,
    ['campfire', 42, 44],
    ['solid', 40, 45, 2, 1, { kind: 'log', h: 0.5, low: true }],
    ['loot', 'body', 44, 28],
    ['loot', 'body', 60, 40],
    ['loot', 'crate', 46, 46, 'w'],
  ],
  slots: [{ tags: ['box'], at: [44.5, 41.5] }],
  filler: { trees: 240, bushes: 40, rocks: 16 },
};

export const SNOW_AREAS = { whiteout, wilds };

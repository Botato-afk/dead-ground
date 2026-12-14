// City points of interest (Dead End Downtown, ported). Local coordinates: (0, 0) is the footprint's
// north-west corner. Format and slot tags: see src/game/modules.js and src/data/modules/index.js.
// name: how objectives refer to the place ("Hold the police station").
//
// Place tags used here, besides the roles:
//   police, plaza       the police station's and the plaza's own spots (defend / survive there)
//   store               a shop's back room (collect supplies)
//   meds                where medicine can be picked up (deliver)
//   subway              the subway entrance (defend it, escort the drone to it)
//   substation          one per substation (fuses go from one to another)

// A walk-in shop with its door and sign on the south side; fill(m) furnishes it
function store(name, sign, color, floor, fill) {
  return {
    name,
    size: [10, 12],
    doors: [{ side: 's', at: 3, w: 4 }],
    build(m) {
      m.building(0, 0, 10, 10, { gaps: { s: [[3, 4]] }, color, floor });
      m.decor('sign', 5, 11, { text: sign });
      m.reserve(0, 0, 10, 12);
      fill(m);
    },
  };
}

// A fenced substation: three transformers, a control box to hold E at (station), a toolbox. Its
// fence opens on the south and east. Every substation gets its own name, so a fuse run reads
// "from the Elm St. substation to the rail yard substation".
function substation(name, transformers) {
  return {
    name,
    size: [14, 14],
    doors: [
      { side: 's', at: 5, w: 4 },
      { side: 'e', at: 5, w: 4 },
    ],
    build(m) {
      m.fence(0, 0, 13, 0);
      m.fence(0, 13, 4, 13);
      m.fence(9, 13, 13, 13);
      m.fence(0, 1, 0, 12);
      m.fence(13, 1, 13, 4);
      m.fence(13, 9, 13, 12);
      for (const [x, z] of transformers) m.solid(x, z, 2, 2, { kind: 'transformer', h: 2 });
      m.lamp(12, 1, 0xa8d8ff);
      m.slot(['substation', 'station', 'dropoff', 'defend'], 8.5, 8.5);
      m.loot('toolbox', 11, 11);
      m.reserve(0, 0, 14, 14);
    },
  };
}

export const CITY_MODULES = {
  // ------------------------------------------------------------------ Downtown
  // The precinct: armory with weapon racks, lockers, briefing table, a holding cell, and the front
  // lot with a squad car and sandbags
  police: {
    name: 'the police station',
    size: [22, 22],
    doors: [
      { side: 'e', at: 7, w: 3 },
      { side: 's', at: 8, w: 6 },
    ],
    build(m) {
      m.building(0, 0, 22, 16, { gaps: { s: [[9, 4]], e: [[6, 3]] }, color: '#5a6f94', floor: '#4d5260' });
      // armory, north-west, opening south
      m.wall(7, 1, 7, 5, { color: '#5a6f94' });
      m.wall(1, 6, 4, 6, { color: '#5a6f94' });
      m.loot('rack', 2, 1, 's');
      m.loot('rack', 4, 1, 's');
      // lockers and the evidence shelf, north-east
      m.loot('locker', 16, 1, 's');
      m.loot('locker', 18, 1, 's');
      // briefing table
      m.solid(10, 5, 4, 2, { kind: 'table', h: 0.9, low: true });
      // holding cell, south-east, opening north
      m.wall(14, 10, 14, 14, { color: '#5a6f94' });
      m.wall(15, 10, 17, 10, { color: '#5a6f94' });
      m.loot('body', 16, 12);
      // front lot
      m.decor('sign', 11, 17.5, { text: 'POLICE' });
      m.lootCar(1, 18, true, '#2c3e70');
      m.car(17, 18, true, '#2c3e70');
      m.fence(7, 17, 8, 17, { kind: 'sandbag' });
      m.fence(13, 17, 14, 17, { kind: 'sandbag' });
      m.lamp(0, 16);
      m.lamp(21, 16);
      m.slot(['police', 'defend'], 11.5, 10.5);
      m.slot(['police'], 3.5, 3.5);
      m.slot(['police', 'defend', 'escort'], 11.5, 20.5);
      m.slot(['meds', 'pickup'], 18.5, 4.5);
      m.reserve(0, 0, 22, 22);
    },
  },

  // The town square: fountain, benches, flower beds, four trees and lamps. The Abomination's arena,
  // and where the Upgrade Machine stands
  plaza: {
    name: 'the plaza',
    size: [20, 20],
    build(m) {
      m.decor('tiles', 0, 0, { w: 20, d: 20 });
      m.solid(8, 8, 4, 4, { kind: 'fountain', h: 1.2 });
      for (const [x, z] of [[2, 2], [17, 2], [2, 17], [17, 17]]) m.tree(x, z, 1.0);
      for (const [x, z] of [[4, 5], [14, 5], [4, 14], [14, 14]]) m.solid(x, z, 2, 1, { kind: 'bench', h: 0.6, low: true });
      m.flowers(5, 10, 1.5);
      m.flowers(15, 10, 1.5);
      m.flowers(10, 5, 1.2);
      for (const [x, z] of [[1, 4], [18, 4], [1, 15], [18, 15]]) m.lamp(x, z);
      m.loot('body', 11, 16);
      m.slot(['plaza', 'boss', 'defend', 'dropoff'], 10.5, 14.5);
      m.slot(['plaza', 'defend'], 3.5, 9.5);
      m.slot(['plaza', 'defend'], 16.5, 9.5);
      m.slot(['shop'], 10.5, 2.5);
      m.reserve(0, 0, 20, 20);
    },
  },

  // Gas station: canopy over three pumps, the mini-mart behind the forecourt, the Quick perk machine
  gasstation: {
    name: 'the gas station',
    size: [20, 20],
    build(m) {
      m.decor('canopy', 3, 2, { w: 14, d: 7 });
      for (const x of [5, 9, 13]) m.solid(x, 4, 1, 2, { kind: 'pump', h: 1.4 });
      m.building(2, 11, 14, 8, { gaps: { n: [[5, 4]] }, color: '#e0ddd0', floor: '#b8b0a0' });
      m.solid(4, 13, 1, 3, { kind: 'table', h: 0.9, low: true });
      m.loot('crate', 14, 16, 'w');
      m.loot('locker', 3, 17, 'e');
      m.decor('sign', 9, 10.5, { text: 'GAS' });
      m.lamp(0, 1);
      m.lamp(19, 1);
      m.barrel(18, 18);
      m.barrel(19, 17);
      m.slot(['store', 'meds', 'pickup'], 9.5, 15.5);
      m.slot(['defend', 'escort'], 9.5, 8.5);
      m.slot(['perk'], 18.5, 13.5, { perk: 'quick' });
      m.reserve(0, 0, 20, 20);
    },
  },

  // City park: lawn, a pond, a paved footpath, trees and bushes, and a survivors' campfire
  park: {
    name: 'the park',
    size: [24, 22],
    build(m) {
      m.decor('grass', 0, 0, { w: 24, d: 22 });
      m.path([[0, 15], [7, 15], [13, 16], [19, 13], [23, 6]], 2);
      m.pond(14, 8, 4.5, 3);
      for (const [x, z] of [[2, 2], [7, 1], [21, 1], [3, 7], [22, 17], [11, 20], [17, 20], [1, 19]]) m.tree(x, z, 1.0);
      for (const [x, z] of [[5, 4], [9, 3], [20, 9], [16, 18], [8, 19]]) m.bush(x, z);
      m.flowers(5, 11, 2);
      m.flowers(19, 16, 1.6);
      m.campfire(5, 18);
      m.solid(2, 18, 1, 2, { kind: 'bench', h: 0.6, low: true });
      m.loot('body', 21, 7);
      m.slot(['dropoff', 'defend'], 7.5, 17.5);
      m.slot(['dropoff'], 19.5, 14.5);
      m.slot(['escort'], 2.5, 12.5);
      m.reserve(0, 0, 24, 22);
    },
  },

  pharmacy: store('the pharmacy', 'PHARMACY', '#8fa3b8', '#c8ccc4', (m) => {
    m.solid(3, 5, 4, 1, { kind: 'table', h: 0.9, low: true });
    m.loot('locker', 1, 1, 's');
    m.loot('crate', 8, 1, 's');
    m.slot(['store', 'meds', 'pickup'], 4.5, 2.5);
  }),

  hardware: store('the hardware store', 'HARDWARE', '#b8a07a', '#8a7a66', (m) => {
    m.solid(1, 2, 1, 4, { kind: 'table', h: 0.9, low: true });
    m.solid(6, 6, 3, 1, { kind: 'table', h: 0.9, low: true });
    m.loot('toolbox', 7, 2);
    m.slot(['store', 'pickup'], 4.5, 3.5);
  }),

  cornerstore: store('the corner store', 'MARKET', '#c4b49a', '#9a8a76', (m) => {
    m.solid(3, 2, 4, 1, { kind: 'table', h: 0.9, low: true });
    m.solid(3, 5, 4, 1, { kind: 'table', h: 0.9, low: true });
    m.loot('crate', 8, 1, 'w');
    m.slot(['store', 'pickup'], 5.5, 7.5);
  }),

  // An ordinary city block: two buildings with an alley between them, a crate in the alley
  apartments: {
    name: 'the apartments',
    size: [14, 14],
    build(m) {
      m.block(0, 0, 6, 9, { color: '#c98f6a', roof: '#6b4a3a' });
      m.block(8, 0, 6, 9, { color: '#9b7f9e', roof: '#5a4a6a' });
      m.loot('crate', 6, 2, 'e');
      m.barrel(12, 11);
      m.slot(['escort', 'defend', 'pickup'], 7.5, 11.5);
    },
  },

  // ------------------------------------------------------------------ Subway & Substations
  // A row of houses split by an alley that opens east
  rowhouses: {
    name: 'the row houses',
    size: [10, 22],
    build(m) {
      m.block(0, 0, 7, 10, { color: '#7f9e8a', roof: '#3e5a4a' });
      m.block(0, 12, 7, 10, { color: '#b8a07a', roof: '#7a5a3a' });
      m.loot('crate', 1, 10, 'e');
      m.barrel(9, 1);
      m.slot(['pickup', 'escort'], 8.5, 10.5);
    },
  },

  sub_elm: substation('the Elm St. substation', [[2, 2], [6, 2], [2, 6]]),
  sub_canal: substation('the Canal St. substation', [[2, 2], [9, 2], [2, 9]]),
  sub_rail: substation('the rail yard substation', [[2, 2], [5, 2], [8, 2]]),

  // The subway entrance: tiled forecourt with the sign, the concourse with its turnstiles, and
  // stairs down (the south doorway) into the bunker
  subway: {
    name: 'the subway entrance',
    size: [22, 14],
    doors: [{ side: 's', at: 9, w: 4 }],
    build(m) {
      m.decor('tiles', 0, 0, { w: 22, d: 5 });
      m.decor('sign', 11, 4.5, { text: 'SUBWAY' });
      m.building(2, 5, 18, 9, { gaps: { n: [[7, 4]], s: [[7, 4]] }, color: '#7a7a80', floor: '#3a3a40' });
      m.fence(4, 9, 7, 9, { kind: 'rail' });
      m.fence(14, 9, 17, 9, { kind: 'rail' });
      m.loot('locker', 18, 6, 'w');
      m.lamp(0, 4);
      m.lamp(21, 4);
      m.slot(['subway', 'defend', 'souls'], 6.5, 2.5);
      m.slot(['subway', 'defend'], 15.5, 2.5);
      m.slot(['subway', 'souls'], 10.5, 11.5);
      m.reserve(0, 0, 22, 14);
    },
  },

  // The bunker under the subway: bunks, a generator, a stash; the way out (extract)
  bunker: {
    name: 'the subway bunker',
    size: [16, 10],
    doors: [{ side: 'n', at: 6, w: 4 }],
    build(m) {
      m.building(0, 0, 16, 10, { gaps: { n: [[6, 4]] }, color: '#5a5a60', floor: '#2e2e34' });
      m.solid(1, 1, 2, 2, { kind: 'bed', h: 0.6, low: true });
      m.solid(1, 5, 2, 2, { kind: 'bed', h: 0.6, low: true });
      m.solid(12, 6, 2, 2, { kind: 'generator', h: 1.4 });
      m.loot('crate', 14, 1, 'w');
      m.loot('chest', 14, 3, 'w');
      m.lamp(4, 8, 0xffc070);
      m.slot(['extract', 'souls'], 7.5, 5.5);
      m.slot(['pickup'], 10.5, 2.5);
      m.reserve(0, 0, 16, 10);
    },
  },

  // A parking lot: two rows of stalls, cars with searchable trunks, a ticket booth
  parking: {
    name: 'the parking lot',
    size: [22, 20],
    build(m) {
      m.decor('lot', 0, 0, { w: 22, d: 20 });
      m.lootCar(2, 1, false);
      m.car(5, 1, false);
      m.lootCar(11, 1, false);
      m.car(17, 1, false);
      m.car(5, 15, false);
      m.lootCar(8, 15, false);
      m.lootCar(17, 15, false);
      m.block(10, 8, 3, 3, { color: '#c4b49a', roof: '#6a6a5a' });
      m.lamp(0, 9);
      m.lamp(21, 9);
      m.slot(['pickup', 'escort'], 4.5, 9.5);
      m.slot(['box'], 17.5, 9.5);
      m.reserve(0, 0, 22, 20);
    },
  },
};

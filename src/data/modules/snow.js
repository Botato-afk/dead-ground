// Snow points of interest (Whiteout Station, ported). Local coordinates: (0, 0) is the footprint's
// north-west corner. Format and slot tags: see src/game/modules.js and src/data/modules/index.js.
// name: how objectives refer to the place ("Hold the lab").
//
// Slots sit on cell centres (x.5) so they land on the same cell however a module is turned.

export const SNOW_MODULES = {
  // ---------------------------------------------------------------- Whiteout Station (the compound)

  // The generator shed: the station's power, fuel drums stacked outside
  gen_shed: {
    name: 'the generator shed',
    size: [14, 11],
    doors: [{ side: 's', at: 4, w: 3 }],
    build(m) {
      m.building(0, 0, 12, 9, { gaps: { s: [[4, 3]] }, color: '#a8805a', floor: '#5a5a60' });
      m.solid(2, 2, 2, 2, { kind: 'generator', h: 1.4 });
      m.slot(['generator', 'station', 'defend'], 6.5, 4.5);
      m.slot(['pickup'], 9.5, 6.5);
      m.loot('toolbox', 9, 2);
      m.loot('crate', 1, 7, 'e');
      for (const [x, z] of [[12, 1], [13, 1], [12, 2], [13, 3], [12, 5]]) m.barrel(x, z);
      m.lamp(9, 9);
    },
  },

  // The radio mast: a lattice tower with the long-range set bolted to its foot
  station_mast: {
    name: 'the radio mast',
    size: [8, 8],
    build(m) {
      m.reserve(0, 0, 8, 8);
      m.solid(1, 1, 2, 2, { kind: 'tower', h: 6 });
      m.solid(4, 1, 3, 1, { kind: 'console', h: 1 });
      m.slot(['radio', 'station'], 4.5, 2.5);
      m.slot(['escort'], 1.5, 5.5);
      m.slot(['pickup'], 5.5, 6.5);
      m.loot('crate', 7, 4, 'w');
      m.lamp(0, 4, 0xbfe6ff);
    },
  },

  // The cold store: walk-in freezers where the station kept its samples
  cold_store: {
    name: 'the cold store',
    size: [10, 8],
    doors: [{ side: 's', at: 3, w: 2 }],
    build(m) {
      m.building(0, 0, 10, 7, { gaps: { s: [[3, 2]] }, color: '#8aa0bc', floor: '#6a7282' });
      m.solid(5, 1, 2, 2, { kind: 'tank', h: 2 });
      m.loot('locker', 1, 1, 's');
      m.loot('locker', 8, 1, 's');
      m.slot(['dropoff', 'freezer'], 4.5, 3.5);
      m.light(5, 3.5, 0xbfe6ff, 12, 8, 3);
    },
  },

  // The lab: consoles, the centrifuge in the middle, sample lockers along the east wall
  station_lab: {
    name: 'the lab',
    size: [22, 16],
    doors: [
      { side: 's', at: 9, w: 3 },
      { side: 'w', at: 7, w: 2 },
    ],
    build(m) {
      m.building(1, 1, 20, 14, { gaps: { s: [[8, 3]], w: [[5, 2]] }, color: '#8aa0bc', floor: '#6a7282' });
      m.solid(5, 3, 4, 1, { kind: 'console', h: 1 });
      m.solid(15, 3, 4, 1, { kind: 'console', h: 1 });
      m.solid(5, 10, 3, 1, { kind: 'table', h: 0.9, low: true });
      m.solid(14, 10, 3, 1, { kind: 'table', h: 0.9, low: true });
      m.slot(['centrifuge', 'defend', 'dropoff', 'station'], 11.5, 7.5);
      m.slot(['escort'], 10.5, 15.5);
      m.loot('locker', 19, 2, 'w');
      m.loot('locker', 19, 5, 'w');
      m.loot('chest', 2, 12, 'e');
      m.light(11, 7, 0x9fd8ff, 20, 10, 3);
    },
  },

  // The dorm: bunks, a mess table, and the infirmary's sample freezer in the corner
  station_dorm: {
    name: 'the dorm',
    size: [18, 14],
    doors: [
      { side: 'n', at: 7, w: 3 },
      { side: 'e', at: 6, w: 2 },
    ],
    build(m) {
      m.building(1, 1, 16, 12, { gaps: { n: [[6, 3]], e: [[4, 2]] }, color: '#b07a6a', floor: '#6a5a4a' });
      for (let k = 0; k < 3; k++) m.solid(3 + k * 4, 9, 2, 2, { kind: 'bed', h: 0.6, low: true });
      m.solid(4, 5, 4, 1, { kind: 'table', h: 0.9, low: true });
      m.solid(14, 2, 2, 2, { kind: 'tank', h: 1.6 });
      m.slot(['dropoff', 'infirmary'], 12.5, 3.5);
      m.slot(['defend'], 9.5, 7.5);
      m.slot(['escort'], 8.5, 0.5);
      m.loot('locker', 2, 2, 's');
      m.loot('locker', 15, 10, 'w');
      m.decor('rug', 9, 9, { w: 1, d: 2, color: '#6a7a8a' });
    },
  },

  // The water tower and its tank farm, with the pump at the tower's foot
  station_tower: {
    name: 'the water tower',
    size: [14, 8],
    build(m) {
      m.reserve(0, 0, 14, 8);
      m.solid(1, 1, 3, 3, { kind: 'tower', h: 5 });
      m.solid(5, 1, 3, 3, { kind: 'tank', h: 2.5 });
      m.solid(9, 1, 3, 3, { kind: 'tank', h: 2.5 });
      m.slot(['pump', 'station'], 2.5, 5.5);
      m.slot(['pickup'], 10.5, 5.5);
      m.loot('rack', 13, 2, 'w');
      m.lamp(6, 6);
    },
  },

  // The garage: the snowcat in its bay, the way out of the station
  snowcat_garage: {
    name: 'the garage',
    size: [18, 14],
    doors: [{ side: 'n', at: 7, w: 4 }],
    build(m) {
      m.building(1, 1, 16, 12, { gaps: { n: [[6, 4]] }, color: '#7a8a9a', floor: '#45454c' });
      m.solid(5, 6, 3, 4, { kind: 'snowcat', h: 1.8 });
      m.slot(['snowcat', 'extract', 'defend', 'escort'], 11.5, 7.5);
      m.slot(['pickup'], 8.5, 10.5);
      m.loot('toolbox', 14, 3);
      m.loot('rack', 15, 10, 'w');
      m.loot('crate', 2, 10, 'e');
      m.barrel(2, 6);
      m.barrel(2, 7);
      m.solid(12, 11, 3, 1, { kind: 'table', h: 0.9, low: true });
      m.light(9, 7, 0xffd8a0, 16, 10, 3);
    },
  },

  // The firepit by the crossroads, where the last researchers sat out the night
  station_firepit: {
    name: 'the firepit',
    size: [9, 7],
    build(m) {
      m.reserve(0, 0, 9, 7);
      m.campfire(4, 3);
      m.solid(1, 3, 2, 1, { kind: 'bench', h: 0.6, low: true });
      m.solid(6, 3, 2, 1, { kind: 'bench', h: 0.6, low: true });
      m.solid(3, 0, 3, 1, { kind: 'log', h: 0.5, low: true });
      m.slot(['defend', 'escort', 'pickup'], 4.5, 5.5);
      m.loot('body', 7, 5);
    },
  },

  // ---------------------------------------------------------------- the Frozen Wilds

  // The ice field over the hive: the Hive Queen's lair, vents where the dead are drawn down
  hive: {
    name: 'the hive',
    size: [24, 20],
    build(m) {
      m.decor('ice', 0, 0, { w: 24, d: 20 });
      m.reserve(0, 0, 24, 20);
      m.slot(['hive'], 12.5, 10.5);
      m.slot(['hive', 'souls'], 6.5, 6.5);
      m.slot(['hive', 'souls'], 17.5, 14.5);
      m.slot(['pickup'], 19.5, 4.5);
      m.loot('body', 4, 14);
      m.loot('body', 20, 8);
      m.rock(0, 0, 2, 2);
      m.rock(22, 0, 2, 1);
      m.rock(0, 18, 1, 2);
      m.rock(21, 18, 3, 2);
    },
  },

  // The plane wreck: fuselage, a torn-off wing and tail, cargo strewn in the snow
  plane_wreck: {
    name: 'the plane wreck',
    size: [20, 16],
    build(m) {
      m.reserve(0, 0, 20, 16);
      m.solid(2, 2, 9, 2, { kind: 'wreck', h: 1.4 });
      m.solid(6, 5, 2, 5, { kind: 'wreck', h: 1.2 });
      m.solid(15, 11, 3, 2, { kind: 'wreck', h: 1.2 });
      m.campfire(14, 3);
      m.crate(17, 6);
      m.crate(18, 6);
      m.crate(17, 7);
      m.slot(['defend', 'escort'], 11.5, 9.5);
      m.slot(['pickup'], 3.5, 8.5);
      m.slot(['station', 'fire'], 14.5, 5.5);
      m.loot('chest', 1, 5, 'e');
      m.loot('body', 11, 5);
      m.loot('crate', 12, 13, 'n');
    },
  },

  // A trapper's cabin with a fire pit in its yard
  trapper_cabin: {
    name: "the trapper's cabin",
    size: [16, 11],
    doors: [{ side: 'e', at: 4, w: 2 }],
    build(m) {
      m.reserve(0, 0, 16, 11);
      m.building(0, 0, 12, 10, { gaps: { e: [[3, 2]] }, color: '#8a5a3a', floor: '#5a4a3a' });
      m.solid(8, 6, 2, 2, { kind: 'bed', h: 0.6, low: true });
      m.solid(3, 4, 2, 1, { kind: 'table', h: 0.9, low: true });
      m.loot('locker', 10, 1, 'w');
      m.loot('rack', 1, 1, 's');
      m.slot(['pickup'], 5.5, 6.5);
      m.campfire(14, 8);
      m.solid(13, 1, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.slot(['defend', 'escort'], 13.5, 4.5);
      m.slot(['station', 'fire'], 12.5, 8.5);
    },
  },

  // The hunting lodge: a smaller hut, its woodpile and fire round the side
  hunting_lodge: {
    name: 'the hunting lodge',
    size: [14, 10],
    doors: [{ side: 'e', at: 4, w: 2 }],
    build(m) {
      m.reserve(0, 0, 14, 10);
      m.building(0, 0, 10, 8, { gaps: { e: [[3, 2]] }, color: '#7a5a42', floor: '#4a3a2a' });
      m.loot('rack', 1, 1, 's');
      m.loot('locker', 8, 1, 'w');
      m.slot(['pickup'], 4.5, 4.5);
      m.solid(11, 0, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.solid(11, 1, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.campfire(12, 8);
      m.slot(['defend', 'escort'], 11.5, 5.5);
      m.slot(['station', 'fire'], 10.5, 8.5);
    },
  },

  // The outcrop: a knot of boulders, cover for a last stand
  wilds_outcrop: {
    name: 'the outcrop',
    size: [10, 12],
    build(m) {
      m.reserve(0, 0, 10, 12);
      m.rock(1, 1, 3, 3);
      m.rock(5, 5, 2, 3);
      m.rock(7, 1, 2, 1);
      m.rock(0, 8, 2, 2);
      m.slot(['pickup'], 3.5, 10.5);
      m.slot(['defend', 'escort'], 7.5, 9.5);
      m.loot('body', 4, 6);
    },
  },

  // The frozen pond: thin ice over black water, a body by the shore
  frozen_pond: {
    name: 'the frozen pond',
    size: [16, 11],
    build(m) {
      m.reserve(0, 0, 16, 11);
      m.decor('ice', 1, 0, { w: 14, d: 11 });
      m.pond(8, 5.5, 6, 4);
      m.slot(['pickup'], 14.5, 9.5);
      m.slot(['souls'], 1.5, 1.5);
      m.loot('body', 1, 9);
    },
  },
};

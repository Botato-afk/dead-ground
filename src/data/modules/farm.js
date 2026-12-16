// Farm points of interest (Harvest Farm, ported). Local coordinates: (0, 0) is the footprint's
// north-west corner. Format and slot tags: see src/game/modules.js and src/data/modules/index.js.
// name: how objectives refer to the place ("Hold the barn").

export const FARM_MODULES = {
  // The farmhouse with the ham radio, and its porch lamps
  farmhouse: {
    name: 'the farmhouse',
    size: [16, 16],
    doors: [
      { side: 's', at: 7, w: 3 },
      { side: 'n', at: 3, w: 2 },
      { side: 'e', at: 6, w: 2 },
    ],
    build(m) {
      m.building(0, 0, 16, 12, { gaps: { s: [[7, 3]], n: [[3, 2]], e: [[5, 2]] }, color: '#d8b48a', floor: '#a0764c' });
      m.solid(3, 2, 2, 1, { kind: 'console', h: 1 }); // the ham radio's desk (clear of every cell around the slot's corner)
      m.slot(['radio', 'station', 'dropoff'], 4, 4);
      m.slot(['defend'], 8, 7);
      m.slot(['pickup'], 2, 2);
      m.solid(9, 5, 3, 1, { kind: 'table', h: 0.9, low: true });
      m.decor('rug', 7, 7, { w: 4, d: 3, color: '#b5523b' });
      m.loot('locker', 14, 1, 's');
      m.loot('crate', 1, 10, 'e');
      m.lamp(5, 13);
      m.lamp(11, 13);
      m.flowers(3, 15, 1.6);
      m.flowers(14, 15, 1.6);
    },
  },

  // The big red barn: the Harvester's lair and where the fuel can starts
  barn: {
    name: 'the barn',
    size: [22, 17],
    doors: [
      { side: 's', at: 8, w: 5 },
      { side: 'e', at: 7, w: 2 },
    ],
    build(m) {
      m.building(0, 0, 22, 17, { gaps: { s: [[8, 5]], e: [[6, 2]] }, color: '#a8443a', floor: '#8a6a44', h: 2.8 });
      m.slot(['barn', 'boss', 'defend', 'pickup', 'fuel'], 11, 8);
      m.loot('rack', 3, 1, 's');
      m.loot('crate', 19, 2, 's');
      m.solid(2, 12, 2, 1, { kind: 'hay', h: 1, low: true });
      m.solid(2, 14, 2, 1, { kind: 'hay', h: 1, low: true });
      m.solid(16, 13, 2, 2, { kind: 'hay', h: 1, low: true });
      m.slot(['part', 'pickup'], 18, 6);
    },
  },

  // Two grain silos and a tractor
  silos: {
    name: 'the silos',
    size: [6, 17],
    build(m) {
      m.solid(1, 1, 3, 3, { kind: 'silo', h: 4 });
      m.solid(1, 6, 3, 3, { kind: 'silo', h: 4 });
      m.reserve(0, 0, 6, 10);
      m.solid(2, 14, 3, 2, { kind: 'tractor', h: 1.4 });
      m.slot(['pickup', 'fuel'], 1.5, 13.5);
    },
  },

  // Fenced crop field with a scarecrow
  cropfield: {
    name: 'the crop field',
    size: [34, 27],
    // a gate on every side, so an objective inside is never a long walk around
    doors: [
      { side: 's', at: 4, w: 4 },
      { side: 'w', at: 12, w: 4 },
      { side: 'n', at: 15, w: 4 },
      { side: 'e', at: 11, w: 4 },
    ],
    build(m) {
      m.decor('crops', 2, 2, { w: 30, d: 23 });
      m.fence(0, 0, 14, 0);
      m.fence(19, 0, 33, 0);
      m.fence(0, 26, 3, 26);
      m.fence(8, 26, 33, 26);
      m.fence(0, 1, 0, 11);
      m.fence(0, 16, 0, 25);
      m.fence(33, 1, 33, 10);
      m.fence(33, 15, 33, 25);
      m.reserve(0, 0, 34, 27);
      m.decor('scarecrow', 17, 13);
      m.slot(['part', 'pickup'], 29, 4);
      m.slot(['boss', 'defend'], 12, 18);
      m.loot('crate', 3, 23, 'e');
      m.loot('body', 25, 21);
    },
  },

  // Helipad in the meadow: the flares and the chopper's landing zone
  helipad: {
    name: 'the helipad',
    size: [13, 13],
    build(m) {
      m.decor('helipad', 6, 6, {});
      m.slot(['helipad', 'extract', 'station', 'boss', 'defend', 'dropoff'], 6, 6);
      m.reserve(0, 0, 13, 13);
    },
  },

  windmill: {
    name: 'the windmill',
    size: [5, 7],
    build(m) {
      m.solid(1, 1, 3, 3, { kind: 'windmill', h: 5 });
      m.reserve(0, 0, 5, 5);
      m.slot(['pump', 'station', 'dropoff'], 2.5, 5.5);
    },
  },

  // Well with a hand pump
  well: {
    name: 'the well',
    size: [2, 4],
    build(m) {
      m.solid(0, 0, 2, 2, { kind: 'well', h: 1.2, low: true });
      m.slot(['well', 'station', 'dropoff'], 1, 3);
    },
  },

  // Tool shed (rare chest inside)
  toolshed: {
    name: 'the tool shed',
    size: [13, 11],
    doors: [{ side: 'e', at: 5, w: 2 }],
    build(m) {
      m.building(0, 0, 13, 11, { gaps: { e: [[4, 2]] }, color: '#9a8a6a', floor: '#6a5238' });
      m.slot(['part', 'pickup'], 3, 3);
      m.loot('chest', 2, 8, 'e');
      m.loot('toolbox', 8, 8);
    },
  },

  // Pond with a dock and reeds
  pond: {
    name: 'the pond',
    size: [26, 18],
    build(m) {
      m.pond(12, 8, 9, 6);
      m.decor('dock', 1, 6, { w: 4, d: 2 });
      m.loot('body', 1, 1);
      m.slot(['part', 'pickup', 'escort'], 24, 16);
      m.solid(22, 13, 1, 1, { kind: 'well', h: 1.2, low: true }); // the pump
      m.slot(['pump', 'station'], 22.5, 15);
      m.rock(22, 2, 2, 1);
      for (let k = 0; k < 10; k++) m.decor('reeds', 3 + m.rng() * 18, 2 + m.rng() * 13);
    },
  },

  // Fruit orchard: a 5 x 6 grid of trees
  orchard: {
    name: 'the orchard',
    size: [19, 21],
    build(m) {
      for (let x = 2; x <= 18; x += 4) for (let z = 0; z <= 20; z += 4) m.tree(x, z, 0.8, 'fruit');
      m.slot(['part', 'pickup'], 9, 10);
      m.slot(['souls', 'defend', 'escort'], 11, 14);
      m.loot('crate', 0, 16, 'e');
      m.slot(['pump', 'station'], 1, 2); // the irrigation pump
    },
  },

  // Survivors' camp: campfire, logs and a tent
  camp: {
    name: 'the camp',
    size: [12, 9],
    build(m) {
      m.campfire(5, 4);
      m.solid(2, 4, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.solid(7, 6, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.solid(0, 0, 4, 3, { kind: 'tent', h: 1.8 });
      m.loot('body', 9, 2);
      m.slot(['part', 'pickup'], 11, 8);
      m.slot(['souls', 'defend', 'escort'], 5, 7);
    },
  },

  // Little fenced graveyard
  graveyard: {
    name: 'the graveyard',
    size: [14, 10],
    build(m) {
      for (const [x, z] of [[2, 2], [5, 2], [8, 2], [2, 6], [5, 6], [8, 6], [11, 4]]) m.grave(x, z);
      m.fence(0, 0, 13, 0);
      m.loot('crate', 12, 9, 'w');
      m.slot(['souls', 'defend'], 6, 4);
      m.slot(['pickup'], 3, 8);
    },
  },
};

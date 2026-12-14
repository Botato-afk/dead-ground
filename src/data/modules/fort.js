// Fort Ironside points of interest (map 3, ported): the walled base (Fort Ironside) and the river
// crossing south of it (Riverside). Local coordinates: (0, 0) is the footprint's north-west corner.
// Format and slot tags: see src/game/modules.js and src/data/modules/index.js.
// name: how objectives refer to the place ("Hold the gate").
//
// Place tags used here:
//   charge      a demolition charge can lie here (also pickup)
//   post        a wall post a team can hold: watchtowers and gates (also defend, dropoff)
//   supply      an ammo store a resupply run starts from
//   yard        the parade yard: the Iron General's arena and the place to survive the horde
//   hangar      the hangar floor: the Juggernaut's arena
//   pylon       a bridge pylon to plant charges on (also station)
//   bridgehead  a spot on the bridge deck (also dropoff)
//   containers  a spot in the container yard (also pickup)
//   apc         beside a stalled APC (also defend)
//   nearbank / farbank  escort ends west / east of the river (also escort)

const OLIVE = '#5a6a3a';
const BOXES = ['#a8503a', '#3a6aa8', '#4a8a4a'];
const SANDBAG = { kind: 'sandbag' };
const CONCRETE = { kind: 'concrete' };
const LAMP = 0xfff0c0;

export const FORT_MODULES = {
  // ------------------------------------------------------------------ Fort Ironside
  // A corner of the perimeter: the tower on the outer corner, a wall stub along each outer edge, and
  // a sandbag nest at its foot. Placed with rot so the tower sits on the base's outer corner.
  watchtower: {
    name: 'the watchtower',
    size: [7, 7],
    build(m) {
      m.solid(0, 0, 2, 2, { kind: 'tower', h: 4 });
      m.wall(2, 0, 6, 0, CONCRETE);
      m.wall(0, 2, 0, 6, CONCRETE);
      m.fence(2, 5, 3, 5, SANDBAG);
      m.fence(5, 2, 5, 3, SANDBAG);
      m.lamp(2, 2, LAMP);
      m.slot(['post', 'defend', 'dropoff'], 3.5, 3.5);
      m.reserve(0, 0, 7, 7);
    },
  },

  // A gate in the perimeter: two towers either side of an 8-cell opening on the north edge (the wall
  // line), a wall stub beyond each, sandbags just inside. Turn it to face out of the base.
  gatehouse: {
    name: 'the gate',
    size: [16, 6],
    doors: [
      { side: 'n', at: 4, w: 8 },
      { side: 's', at: 4, w: 8 },
    ],
    build(m) {
      m.wall(0, 0, 1, 0, CONCRETE);
      m.solid(2, 0, 2, 2, { kind: 'tower', h: 4 });
      m.solid(12, 0, 2, 2, { kind: 'tower', h: 4 });
      m.wall(14, 0, 15, 0, CONCRETE);
      m.fence(4, 3, 5, 3, SANDBAG);
      m.fence(10, 3, 11, 3, SANDBAG);
      m.lamp(1, 2, LAMP);
      m.lamp(14, 2, LAMP);
      m.crate(0, 4);
      m.barrel(15, 4);
      m.slot(['post', 'defend', 'dropoff'], 8, 2.5);
      m.reserve(0, 0, 16, 6);
    },
  },

  // A barracks hut: four beds, two lockers, a table; doors south and east
  barracks: {
    name: 'the barracks',
    size: [16, 10],
    doors: [
      { side: 's', at: 7, w: 2 },
      { side: 'e', at: 4, w: 2 },
    ],
    build(m) {
      m.building(0, 0, 16, 10, { gaps: { s: [[7, 2]], e: [[3, 2]] }, color: '#9a9a72', floor: '#7a6e52' });
      for (const x of [2, 5, 10, 13]) m.solid(x, 6, 2, 2, { kind: 'bed', h: 0.6, low: true });
      m.loot('locker', 2, 1, 's');
      m.loot('locker', 3, 1, 's');
      m.solid(8, 2, 3, 1, { kind: 'table', h: 0.9, low: true });
      m.slot(['charge', 'pickup'], 13.5, 3.5);
    },
  },

  // The hangar: a wide door south, a side door west; crate stack and racks, an olive truck, fuel
  // drums. The Juggernaut's lair.
  hangar: {
    name: 'the hangar',
    size: [20, 16],
    doors: [
      { side: 's', at: 5, w: 10 },
      { side: 'w', at: 6, w: 3 },
    ],
    build(m) {
      m.building(0, 0, 20, 16, { gaps: { s: [[5, 10]], w: [[5, 3]] }, color: '#7f8a72', floor: '#5a5a54', h: 2.8 });
      m.solid(3, 3, 5, 2, { kind: 'crate', h: 1.6, low: true });
      m.loot('rack', 2, 1, 's');
      m.loot('rack', 4, 1, 's');
      m.lootCar(12, 3, true, OLIVE);
      m.loot('crate', 17, 13, 'n');
      m.barrel(17, 8);
      m.barrel(18, 8);
      m.barrel(18, 9);
      m.slot(['hangar', 'boss', 'defend'], 10, 9.5);
      m.slot(['charge', 'pickup'], 17.5, 3.5);
      m.slot(['supply'], 4.5, 12.5);
    },
  },

  // The command center: the console, the armory chest, the forge
  command: {
    name: 'the command center',
    size: [18, 12],
    doors: [
      { side: 'n', at: 7, w: 3 },
      { side: 'e', at: 7, w: 2 },
    ],
    build(m) {
      m.building(0, 0, 18, 12, { gaps: { n: [[7, 3]], e: [[6, 2]] }, color: '#8a8a80', floor: '#4a4a4a' });
      m.solid(9, 4, 4, 2, { kind: 'console', h: 1 });
      m.solid(3, 4, 3, 1, { kind: 'table', h: 0.9, low: true });
      m.loot('chest', 2, 9, 'n');
      m.loot('rack', 15, 1, 's');
      m.slot(['forge'], 14.5, 8.5);
      m.slot(['charge', 'pickup'], 5.5, 7.5);
      m.slot(['supply'], 10.5, 8.5);
    },
  },

  // The tent camp: two rows of tents around two campfires
  tentcamp: {
    name: 'the tent camp',
    size: [20, 17],
    build(m) {
      for (const [x, z] of [[1, 1], [7, 1], [13, 1], [1, 13], [7, 13], [13, 13]]) m.solid(x, z, 4, 3, { kind: 'tent', h: 1.8 });
      m.campfire(5, 8);
      m.campfire(14, 7);
      m.solid(3, 10, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.solid(15, 9, 2, 1, { kind: 'log', h: 0.5, low: true });
      m.loot('body', 18, 10);
      m.loot('crate', 19, 15, 'w');
      m.slot(['camp', 'boss', 'defend'], 10, 8.5);
      m.slot(['charge', 'pickup'], 18.5, 2.5);
      m.reserve(0, 0, 20, 17);
    },
  },

  // The parade yard in the middle of the base: a helipad, lamps, sandbag nests in the corners.
  // The Iron General holds it.
  paradeyard: {
    name: 'the yard',
    size: [16, 16],
    build(m) {
      m.decor('helipad', 8, 8, {});
      // a nest in each corner, open towards the middle
      m.fence(1, 1, 3, 1, SANDBAG);
      m.fence(1, 2, 1, 3, SANDBAG);
      m.fence(12, 1, 14, 1, SANDBAG);
      m.fence(14, 2, 14, 3, SANDBAG);
      m.fence(1, 14, 3, 14, SANDBAG);
      m.fence(1, 12, 1, 13, SANDBAG);
      m.fence(12, 14, 14, 14, SANDBAG);
      m.fence(14, 12, 14, 13, SANDBAG);
      for (const [x, z] of [[0, 0], [15, 0], [0, 15], [15, 15]]) m.lamp(x, z, LAMP);
      m.slot(['yard', 'boss', 'defend'], 8, 8);
      m.slot(['yard', 'defend'], 2.5, 2.5);
      m.slot(['yard', 'defend'], 13.5, 13.5);
      m.reserve(0, 0, 16, 16);
    },
  },

  // The motor pool: two olive trucks, a parked APC, a toolbox
  motorpool: {
    name: 'the motor pool',
    size: [16, 8],
    build(m) {
      m.lootCar(1, 1, true, OLIVE);
      m.lootCar(7, 1, true, OLIVE);
      m.solid(12, 1, 3, 5, { kind: 'apc', h: 2 });
      m.loot('toolbox', 3, 5);
      m.barrel(0, 6);
      m.barrel(1, 6);
      m.slot(['charge', 'pickup', 'supply'], 7.5, 5.5);
      m.reserve(0, 0, 16, 8);
    },
  },

  // ------------------------------------------------------------------ Riverside
  // The bridge: a 6-cell stretch of river (along z) crossed west to east by a railed deck, with a
  // concrete pylon at each corner. Its water lines up with the river the area lays either side.
  bridge: {
    name: 'the bridge',
    size: [16, 15],
    doors: [
      { side: 'w', at: 4, w: 7 },
      { side: 'e', at: 4, w: 7 },
    ],
    build(m) {
      m.water(5, 0, 6, 3);
      m.water(5, 12, 6, 3);
      m.decor('bridge', 3, 3, { w: 10, d: 9 });
      m.fence(3, 3, 12, 3, { kind: 'rail' });
      m.fence(3, 11, 12, 11, { kind: 'rail' });
      for (const [x, z] of [[4, 1], [11, 1], [4, 12], [11, 12]]) m.solid(x, z, 1, 2, { kind: 'concrete', h: 1.4 });
      m.slot(['pylon', 'station'], 3, 1.5);
      m.slot(['pylon', 'station'], 12.5, 1.5);
      m.slot(['pylon', 'station'], 3, 13.5);
      m.slot(['pylon', 'station'], 12.5, 13.5);
      m.slot(['bridgehead', 'dropoff'], 1.5, 7.5);
      m.slot(['bridgehead', 'dropoff', 'defend'], 8, 7.5);
      m.slot(['bridgehead', 'dropoff'], 14.5, 7.5);
      m.reserve(0, 0, 16, 15);
    },
  },

  // The checkpoint at the west bridgehead: sandbag lines either side of the road (which runs west to
  // east through local z 8-12), a stalled APC north of it, a weapon rack south
  checkpoint: {
    name: 'the checkpoint',
    size: [10, 20],
    doors: [
      { side: 'w', at: 8, w: 5 },
      { side: 'e', at: 8, w: 5 },
    ],
    build(m) {
      m.solid(1, 1, 5, 3, { kind: 'apc', h: 2 });
      m.fence(0, 7, 4, 7, SANDBAG);
      m.fence(8, 2, 8, 6, SANDBAG);
      m.fence(0, 13, 4, 13, SANDBAG);
      m.fence(8, 13, 8, 17, SANDBAG);
      m.lamp(7, 1, LAMP);
      m.lamp(7, 18, LAMP);
      m.loot('rack', 1, 17, 'n');
      m.loot('crate', 5, 18, 'n');
      m.slot(['apc', 'defend'], 3.5, 5.5);
      m.slot(['pickup'], 4.5, 15.5);
      m.reserve(0, 0, 10, 20);
    },
  },

  // The container yard: stacked shipping containers around an APC that was being loaded
  containeryard: {
    name: 'the container yard',
    size: [24, 22],
    build(m) {
      const box = (x, z, w, d, k) => m.solid(x, z, w, d, { kind: 'container', h: 2.2, color: BOXES[k % 3] });
      box(1, 1, 6, 2, 0);
      box(1, 3, 6, 2, 1);
      box(9, 1, 6, 2, 2);
      box(17, 1, 6, 2, 1);
      box(17, 3, 6, 2, 0);
      box(1, 9, 2, 6, 2);
      box(4, 9, 2, 6, 0);
      box(18, 9, 2, 6, 1);
      box(1, 18, 6, 2, 1);
      box(10, 18, 6, 2, 2);
      m.solid(10, 8, 5, 3, { kind: 'apc', h: 2 });
      m.loot('crate', 8, 4, 's');
      m.loot('crate', 21, 12, 'w');
      m.loot('crate', 17, 19, 'w');
      m.barrel(22, 18);
      m.barrel(22, 19);
      m.barrel(21, 19);
      m.lamp(7, 7, LAMP);
      m.slot(['containers', 'pickup'], 12, 5);
      m.slot(['containers', 'pickup'], 3.5, 16.5);
      m.slot(['containers', 'pickup'], 21.5, 7);
      m.slot(['apc', 'defend'], 12, 12.5);
      m.slot(['nearbank', 'escort'], 8.5, 15.5);
      m.reserve(0, 0, 24, 22);
    },
  },

  // The pump house: a small building with the river pump and its generator
  pumphouse: {
    name: 'the pump house',
    size: [9, 9],
    doors: [{ side: 's', at: 3, w: 2 }],
    build(m) {
      m.building(0, 0, 8, 7, { gaps: { s: [[3, 2]] }, color: '#8f8a74', floor: '#5e5a4c' });
      m.solid(2, 2, 2, 2, { kind: 'pump', h: 1.4 });
      m.solid(5, 2, 2, 1, { kind: 'generator', h: 1.2 });
      m.loot('toolbox', 5, 4);
      m.barrel(8, 7);
      m.slot(['pickup'], 2.5, 5);
    },
  },

  // The boathouse on the west bank and its pier into a 6-cell stretch of river (local x 10-15)
  boathouse: {
    name: 'the boathouse',
    size: [16, 12],
    doors: [
      { side: 'w', at: 6, w: 2 },
      { side: 's', at: 3, w: 2 },
    ],
    build(m) {
      m.water(10, 0, 6, 4);
      m.water(14, 4, 2, 2);
      m.water(10, 6, 6, 6);
      m.decor('dock', 9, 4, { w: 5, d: 2 });
      m.building(0, 1, 9, 9, { gaps: { e: [[2, 2]], w: [[4, 2]], s: [[3, 2]] }, color: '#8a7a5a', floor: '#6a5a42' });
      m.solid(5, 2, 2, 1, { kind: 'table', h: 0.9, low: true });
      m.loot('toolbox', 2, 3);
      m.loot('body', 13, 5);
      m.slot(['pickup'], 11.5, 4.5);
      m.slot(['nearbank', 'escort'], 4.5, 11);
    },
  },

  // The APC landing on the east bank: the convoy's last running APC behind sandbags. The way out.
  landing: {
    name: 'the APC landing',
    size: [10, 14],
    build(m) {
      m.solid(4, 3, 3, 5, { kind: 'apc', h: 2 });
      m.fence(5, 0, 8, 0, SANDBAG);
      m.fence(9, 1, 9, 10, SANDBAG);
      m.fence(2, 12, 7, 12, SANDBAG);
      m.lamp(0, 0, LAMP);
      m.loot('crate', 8, 9, 'w');
      m.slot(['apc', 'defend', 'extract', 'farbank', 'escort'], 2, 5.5);
      m.slot(['farbank', 'escort'], 5.5, 10);
      m.reserve(0, 0, 10, 14);
    },
  },

  // The lookout on the east bank: a tower, a sandbag nest and a locker
  lookout: {
    name: 'the lookout',
    size: [10, 12],
    build(m) {
      m.solid(7, 1, 2, 2, { kind: 'tower', h: 4 });
      m.fence(1, 5, 5, 5, SANDBAG);
      m.fence(5, 6, 5, 8, SANDBAG);
      m.lamp(1, 1, LAMP);
      m.loot('locker', 8, 5, 'w');
      m.slot(['defend'], 3, 7.5);
      m.slot(['pickup'], 8.5, 9.5);
      m.slot(['farbank', 'escort'], 2.5, 2.5);
      m.reserve(0, 0, 10, 12);
    },
  },

  // The trench line: staggered sandbag lines, a tent, stacked crates
  trenchline: {
    name: 'the trench line',
    size: [20, 14],
    build(m) {
      m.fence(1, 2, 6, 2, SANDBAG);
      m.fence(9, 4, 14, 4, SANDBAG);
      m.fence(17, 2, 19, 2, SANDBAG);
      m.fence(3, 8, 8, 8, SANDBAG);
      m.fence(12, 8, 17, 8, SANDBAG);
      m.solid(1, 10, 4, 3, { kind: 'tent', h: 1.8 });
      m.crate(9, 11);
      m.crate(10, 11);
      m.barrel(11, 12);
      m.loot('body', 15, 6);
      m.loot('crate', 18, 12, 'w');
      m.slot(['defend'], 10, 6.5);
      m.slot(['pickup'], 7.5, 11.5);
      m.slot(['nearbank', 'escort'], 16, 11);
      m.reserve(0, 0, 20, 14);
    },
  },
};

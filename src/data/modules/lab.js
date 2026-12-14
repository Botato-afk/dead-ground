// Prometheus Labs points of interest (Ground Zero, ported). Local coordinates: (0, 0) is the
// footprint's north-west corner. Format and slot tags: see src/game/modules.js and
// src/data/modules/index.js. name: how objectives refer to the place ("Hold the central lab").
//
// The lab's wing walls belong to the area (src/data/areas/lab.js); these are the rooms and fittings
// inside the wings, so each one can stand on its own wherever it is placed.

const GREEN = 0x50ff90; // reactor glow
const RED = 0xff5050; // the central lab's alarm
const EMERGENCY = 0xff7050; // red emergency lights

export const LAB_MODULES = {
  // A reactor core with its shutdown desk, coolant tanks and drums. Three of them keep the
  // containment breach alive; shutting them down is the station objective.
  reactor: {
    name: 'the reactor room',
    size: [14, 14],
    build(m) {
      m.decor('tiles', 0, 0, { w: 14, d: 14, color: '#4f5a66' });
      m.solid(5, 3, 4, 4, { kind: 'reactor', h: 2.5 });
      m.light(7, 5, GREEN, 1, 9);
      // the shutdown panel: hold E in front of the desk
      m.slot(['reactor', 'station'], 7.5, 9.5);
      m.solid(5, 11, 4, 1, { kind: 'console', h: 1 });
      // coolant tanks and drums in the corners
      m.solid(0, 0, 2, 2, { kind: 'tank', h: 2 });
      m.solid(12, 0, 2, 2, { kind: 'tank', h: 2 });
      m.barrel(0, 12);
      m.barrel(1, 13);
      m.crate(13, 13);
      m.loot('toolbox', 11, 9);
      m.decor('crack', 3, 8, { r: 1.6, rot: 0.7 });
      m.decor('crack', 11, 4, { r: 1.2, rot: 2.1 });
    },
  },

  // The heart of the facility: synthesis consoles, the culture tank and the red alarm light.
  // Patient Zero wakes here; the cure is synthesized and defended here.
  centrallab: {
    name: 'the central lab',
    size: [20, 20],
    build(m) {
      m.decor('tiles', 0, 0, { w: 20, d: 20, color: '#5a4a5a' });
      m.solid(4, 4, 3, 2, { kind: 'console', h: 1 });
      m.solid(13, 4, 3, 2, { kind: 'console', h: 1 });
      m.solid(8, 14, 4, 2, { kind: 'tank', h: 2 });
      m.light(10, 10, RED, 1, 10);
      m.slot(['lab', 'defend', 'pickup'], 10.5, 9.5);
      m.slot(['lab', 'defend'], 4.5, 14.5);
      m.solid(0, 0, 2, 2, { kind: 'tank', h: 2 });
      m.solid(18, 18, 2, 2, { kind: 'tank', h: 2 });
      m.loot('body', 15, 12);
      m.decor('crack', 9, 7, { r: 2.2, rot: 1.1 });
      m.decor('crack', 15, 16, { r: 1.4, rot: 2.6 });
    },
  },

  // A research bay: two lab benches, lockers and a specimen tank. Antidote vials turn up here,
  // and the bay's sampler can be fed for tissue (souls).
  research: {
    name: 'the research wing',
    size: [9, 15],
    build(m) {
      m.decor('tiles', 0, 0, { w: 9, d: 15, color: '#4f5a66' });
      m.solid(3, 1, 2, 5, { kind: 'console', h: 1.2 });
      m.solid(3, 9, 2, 5, { kind: 'console', h: 1.2 });
      m.loot('locker', 0, 1, 'e');
      m.loot('locker', 0, 13, 'e');
      m.solid(0, 6, 2, 2, { kind: 'tank', h: 2 });
      m.slot(['pickup', 'vial'], 7.5, 3.5);
      m.slot(['souls', 'sampler'], 7.5, 11.5);
      m.light(4, 7.5, EMERGENCY, 1, 9);
      m.decor('crack', 6, 7, { r: 1.3, rot: 0.4 });
    },
  },

  // The security room: weapon racks and lockers behind lab walls, two wide openings. Facility
  // security's Juggernaut breaks out of here.
  security: {
    name: 'the security room',
    size: [12, 10],
    doors: [
      { side: 'n', at: 4, w: 4 },
      { side: 'e', at: 4, w: 3 },
    ],
    build(m) {
      m.building(0, 0, 12, 10, { kind: 'lab', color: '#5a5f6c', floor: '#30303a', gaps: { n: [[4, 4]], e: [[3, 3]] } });
      m.loot('rack', 1, 2, 'e');
      m.loot('rack', 1, 4, 'e');
      m.loot('rack', 1, 6, 'e');
      m.loot('locker', 4, 8, 'n');
      m.loot('locker', 6, 8, 'n');
      m.slot(['security', 'boss', 'defend'], 7.5, 4.5);
      m.light(6, 5, EMERGENCY, 1, 9);
    },
  },

  // The elevator to the surface: a bare lobby, its doorway cleared. Evac opens here only after
  // Patient Zero falls.
  elevator: {
    name: 'the elevator',
    size: [14, 10],
    doors: [{ side: 's', at: 5, w: 4 }],
    build(m) {
      m.building(0, 0, 14, 10, { kind: 'lab', color: '#4a4f5c', floor: '#202028', gaps: { s: [[5, 4]] } });
      m.slot(['elevator', 'extract'], 7.5, 3.5, { only: 'patientzero' });
      m.slot(['defend'], 3.5, 6.5);
      m.solid(1, 1, 1, 2, { kind: 'console', h: 1.2 });
      m.loot('chest', 12, 1, 's');
      m.light(7, 3, EMERGENCY, 1, 9);
      m.decor('crack', 10, 6, { r: 1.5, rot: 1.9 });
    },
  },

  // The uplink array: transmitter banks that can broadcast the cure's formula.
  uplink: {
    name: 'the uplink array',
    size: [10, 8],
    build(m) {
      m.decor('tiles', 0, 0, { w: 10, d: 8, color: '#4a5550' });
      m.solid(1, 1, 3, 1, { kind: 'console', h: 1.2 });
      m.solid(6, 1, 3, 1, { kind: 'console', h: 1.2 });
      m.slot(['uplink', 'dropoff', 'boss', 'defend'], 5.5, 4.5);
      m.loot('rack', 9, 6, 'w');
      m.light(5, 2, EMERGENCY, 1, 9);
    },
  },

  // Cold storage: rows of specimen tanks, a locker and a supply crate. Vials and tissue both.
  storage: {
    name: 'the cold storage',
    size: [10, 14],
    build(m) {
      m.decor('tiles', 0, 0, { w: 10, d: 14, color: '#4a5550' });
      for (const z of [0, 4, 8, 12]) m.solid(0, z, 2, 2, { kind: 'tank', h: 2 });
      m.solid(4, 4, 2, 2, { kind: 'tank', h: 2 });
      m.loot('locker', 4, 0, 's');
      m.loot('crate', 4, 13, 'n');
      m.slot(['pickup', 'vial'], 8.5, 2.5);
      m.slot(['pickup', 'vial'], 8.5, 11.5);
      m.slot(['souls', 'boss', 'sampler'], 6.5, 8.5);
      m.decor('crack', 3, 10, { r: 1.4, rot: 0.9 });
    },
  },
};

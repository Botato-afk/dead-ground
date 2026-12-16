// Areas: data only (format: src/game/modules.js). Coordinates are local to the area, (0, 0) being
// its north-west corner; the map decides where the area goes.
//
// roles: the slot roles this area's objectives may use. Every one needs at least 3 slots in the
// area, so destinations change between runs (checked by test/moduletest.mjs).
//
// objectives: what a run can ask for in the area. Each template is a story step (format: maps.js)
// whose places are slot tags; a run picks the actual slots, at random within the area, when it
// offers the objective. card is the vote card's line, text the objective's; in both, {place} is
// the step's place (its module's name, or the area's), {from} / {to} a delivery's or escort's ends,
// {area} the area. Hunts only count kills inside the area. Every area offers at least 5.
//
// boss: the boss that lives here. A run draws its final boss from these; the others turn up now
// and then as hunts in their home areas.

import { CITY_AREAS } from './areas/city.js';
import { FORT_AREAS } from './areas/fort.js';
import { SNOW_AREAS } from './areas/snow.js';
import { LAB_AREAS } from './areas/lab.js';

const FARM_POOL = [
  { type: 'walker', weight: 10, minThreat: 1 },
  { type: 'runner', weight: 3, minThreat: 2 },
];

export const THEMES = {
  farm: {
    ground: '#7fb35a', ground2: '#93c266', path: '#c9a66b', water: '#5aa9d6', wall: '#c99b6d', roof: '#b5523b',
    dark: 0.0, tree: 'oak', particles: 'leaves', floor: '#a0764c',
  },
  // the farm's wooded south: a shade deeper green
  woods: {
    ground: '#74a852', ground2: '#86b85e', path: '#c2a068', water: '#5aa9d6', wall: '#c99b6d', roof: '#b5523b',
    dark: 0.05, tree: 'oak', particles: 'leaves', floor: '#a0764c',
  },
};

// the farm's own areas; the rest live in src/data/areas/ (one file per old map) and join below
const FARM_AREAS = {
  // Harvest Farm's farmyard: the farmhouse with the radio, barn and silos, crop field, helipad.
  // South-west corner of the map: the Woods to the north, Downtown to the east.
  farmstead: {
    key: 'farmstead',
    name: 'Farmstead',
    tier: 1,
    size: [72, 72],
    theme: THEMES.farm,
    zombies: FARM_POOL,
    roles: ['pickup', 'dropoff', 'station', 'defend', 'boss'],
    boss: { zombie: 'harvester', spot: 'barn' },
    objectives: [
      { id: 'parts', type: 'collect', item: 'radio_part', label: 'Radio Part', count: 3, spots: 'pickup', card: 'Find {count} radio parts', text: 'Scavengers stripped the ham radio. Find {count} radio parts around the farmstead.' },
      { id: 'fuel', type: 'deliver', item: 'fuel', label: 'Fuel Can', from: 'pickup', to: 'dropoff', radius: 3, card: 'Haul {trips} fuel cans to {to}', text: 'The generator at {to} is dry. Haul {trips} fuel cans over from around {area}, one at a time.' },
      { id: 'repair', type: 'activate', spots: ['station', 'station', 'station'], hold: 6, label: 'Repair', card: 'Get the farm machinery running', text: 'Get the equipment at {places} running again: hold E at each to repair it.' },
      { id: 'hold', type: 'defend', spot: 'defend', radius: 6, time: 45, horde: true, card: 'Hold {place}', text: 'A horde is coming. Hold {place} for {time} seconds.' },
      { id: 'runners', type: 'hunt', zombie: 'runner', count: 10, card: 'Hunt {count} runners', text: 'Runners are tracking the noise. Kill {count} of them in {area}.' },
    ],
    paths: [
      { pts: [[36, 0], [36, 20], [37, 38]], w: 3 },
      { pts: [[36, 56], [36, 66]], w: 3 },
      // from Downtown's street, around the crop field's corner (not through its fence)
      { pts: [[72, 36], [70, 40], [66, 42], [58, 42.5], [45, 46]], w: 2.6 },
      { pts: [[35, 48], [24, 48], [17, 34], [17, 24]], w: 2.4 },
      { pts: [[44, 50], [52, 56]], w: 2.2 },
      { pts: [[28, 50], [19, 55]], w: 2.2 },
    ],
    modules: [
      { m: 'barn', at: [5, 5] },
      { m: 'silos', at: [28, 6] },
      { m: 'cropfield', at: [41, 6], rot: 1 }, // 6 from the top: its north doorway clears a map-edge tree border
      { m: 'farmhouse', at: [28, 40] },
      { m: 'helipad', at: [52, 50] },
      { m: 'well', at: [22, 44] },
      { m: 'toolshed', at: [6, 50] },
    ],
    props: [
      ['reserve', 27, 56, 18, 11], // a clearing where the team starts
      ['lootCar', 46, 62, true, '#c0392b'],
      ['flowers', 26, 62, 2.5],
      ['flowers', 66, 46, 2],
      ['loot', 'body', 20, 30],
      ['loot', 'body', 50, 44],
      ['loot', 'toolbox', 31, 26],
      ['loot', 'crate', 66, 40, 'w'],
      ['loot', 'body', 10, 40],
    ],
    slots: [
      { tags: ['spawn'], at: [36, 62] },
      { tags: ['spawn'], at: [34, 63] },
      { tags: ['spawn'], at: [38, 63] },
      { tags: ['spawn'], at: [36, 64] },
      { tags: ['spawn'], at: [32, 62] },
      { tags: ['perk'], at: [47, 47], perk: 'tough' },
      { tags: ['box'], at: [22, 38] },
    ],
    filler: { trees: 26, bushes: 20, rocks: 4, flowers: 10 },
  },

  // Harvest Farm's woods: the pond, the orchard, the survivors' camp, the graveyard, the windmill.
  // West-middle of the map: Frozen Wilds to the north, Ground Zero to the east, Farmstead south.
  woods: {
    key: 'woods',
    name: 'Woods & Graveyard',
    tier: 1,
    size: [72, 72],
    theme: THEMES.woods,
    zombies: FARM_POOL,
    roles: ['pickup', 'souls', 'defend', 'escort', 'station'],
    objectives: [
      { id: 'souls', type: 'souls', spot: 'souls', radius: 7, count: 15, card: 'Feed the collector at {place}', text: 'Something at {place} hungers. Kill {count} zombies near the collector.' },
      { id: 'escort', type: 'escort', from: 'escort', to: 'escort', speed: 1.6, radius: 4.5, card: 'Escort the scout drone', text: 'Escort the scout drone from {from} to {to}. It only moves with someone close.' },
      { id: 'supplies', type: 'collect', item: 'supplies', label: 'Lost Supplies', count: 3, spots: 'pickup', card: 'Recover {count} lost supplies', text: 'Survivors dropped their supplies in the woods. Recover {count} of them.' },
      { id: 'camp', type: 'defend', spot: 'defend', radius: 10, time: 60, horde: true, card: 'Survive at {place}', text: 'Dig in at {place} and survive the horde for {time} seconds.' },
      { id: 'runners', type: 'hunt', zombie: 'runner', count: 10, card: 'Hunt {count} runners', text: 'Runners are stalking the treeline. Kill {count} of them in {area}.' },
      { id: 'pump', type: 'activate', spots: ['station', 'station', 'station'], hold: 6, label: 'Repair the pump', card: 'Repair the water pumps', text: 'The survivors need clean water. Repair the pumps at {places}: hold E at each.' },
    ],
    paths: [
      { pts: [[36, 0], [34, 14], [36, 30], [36, 72]], w: 3 },
      { pts: [[36, 36], [52, 36], [72, 36]], w: 2.6 },
      { pts: [[34, 14], [22, 14], [16, 18]], w: 2.2 },
      { pts: [[36, 30], [50, 20]], w: 2.2 },
      { pts: [[36, 46], [22, 48]], w: 2.2 },
    ],
    modules: [
      { m: 'graveyard', at: [8, 8] },
      { m: 'camp', at: [46, 12] },
      { m: 'windmill', at: [22, 26] },
      { m: 'orchard', at: [7, 40] },
      { m: 'pond', at: [40, 46] },
    ],
    slots: [
      { tags: ['spawn'], at: [36, 40] },
      { tags: ['spawn'], at: [34, 41] },
      { tags: ['spawn'], at: [38, 41] },
      { tags: ['spawn'], at: [36, 42] },
      { tags: ['spawn'], at: [33, 39] },
      { tags: ['shop'], at: [44, 32] },
    ],
    props: [
      ['reserve', 26, 34, 24, 12], // a clearing where the team starts
      ['loot', 'body', 28, 60],
      ['loot', 'crate', 58, 30, 's'],
      ['loot', 'toolbox', 20, 34],
      ['loot', 'body', 60, 8],
      ['loot', 'crate', 14, 28, 'e'],
      ['loot', 'body', 62, 62],
      ['loot', 'toolbox', 50, 40],
      ['loot', 'crate', 26, 64, 'n'],
    ],
    filler: { trees: 70, bushes: 30, rocks: 6, flowers: 8 },
  },
};

// likewise one area per key
export const AREAS = {};
for (const set of [FARM_AREAS, CITY_AREAS, FORT_AREAS, SNOW_AREAS, LAB_AREAS]) {
  for (const [key, def] of Object.entries(set)) {
    if (AREAS[key]) throw new Error(`area '${key}' is defined twice`);
    AREAS[key] = def;
  }
}

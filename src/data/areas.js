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

export const AREAS = {
  // Harvest Farm's north: farmhouse with the radio, barn and silos, crop field, helipad meadow, shed
  farmstead: {
    key: 'farmstead',
    name: 'Farmstead',
    tier: 1,
    size: [96, 64],
    theme: THEMES.farm,
    zombies: FARM_POOL,
    roles: ['pickup', 'dropoff', 'station', 'defend', 'boss'],
    boss: { zombie: 'harvester', spot: 'barn' },
    objectives: [
      { id: 'parts', type: 'collect', item: 'radio_part', label: 'Radio Part', count: 3, spots: 'pickup', card: 'Find 3 radio parts', text: 'Scavengers stripped the ham radio. Find 3 radio parts around the farmstead.' },
      { id: 'fuel', type: 'deliver', item: 'fuel', label: 'Fuel Can', from: 'pickup', to: 'dropoff', radius: 3, card: 'Haul fuel to {to}', text: 'The generator at {to} is dry. Haul the fuel can from {from}.' },
      { id: 'repair', type: 'activate', spots: ['station'], hold: 6, label: 'Repair', card: 'Get {place} running', text: 'Get the equipment at {place} running again: hold E to repair it.' },
      { id: 'hold', type: 'defend', spot: 'defend', radius: 6, time: 45, horde: true, card: 'Hold {place}', text: 'A horde is coming. Hold {place} for 45 seconds.' },
      { id: 'runners', type: 'hunt', zombie: 'runner', count: 10, card: 'Hunt 10 runners', text: 'Runners are tracking the noise. Kill 10 of them in the {area}.' },
    ],
    paths: [
      { pts: [[46, 64], [47, 56]], w: 3 },
      { pts: [[44, 56], [34, 54], [24, 44], [19, 30], [19, 25]], w: 2.6 },
      { pts: [[52, 55], [62, 55], [70, 52], [78, 50]], w: 2.6 },
      { pts: [[44, 60], [32, 60], [20, 58]], w: 2.2 },
      { pts: [[62, 34], [64, 40], [62, 46]], w: 2 },
    ],
    modules: [
      { m: 'farmhouse', at: [38, 38] },
      { m: 'barn', at: [8, 8] },
      { m: 'silos', at: [32, 8] },
      { m: 'cropfield', at: [57, 7] },
      { m: 'helipad', at: [72, 44] },
      { m: 'windmill', at: [61, 44] },
      { m: 'well', at: [33, 51] },
      { m: 'toolshed', at: [6, 52] },
    ],
    props: [
      ['lootCar', 57, 52, true, '#c0392b'],
      ['flowers', 70, 60, 2.5],
      ['flowers', 88, 44, 2],
      ['loot', 'body', 22, 40],
      ['loot', 'body', 70, 46],
      ['loot', 'toolbox', 37, 24],
      ['loot', 'crate', 87, 36, 'w'],
      ['loot', 'body', 10, 46],
    ],
    slots: [
      { tags: ['spawn'], at: [48, 58] },
      { tags: ['spawn'], at: [46, 59] },
      { tags: ['spawn'], at: [50, 59] },
      { tags: ['spawn'], at: [48, 61] },
      { tags: ['spawn'], at: [44, 58] },
      { tags: ['perk'], at: [34, 35], perk: 'tough' },
      { tags: ['perk'], at: [66, 57], perk: 'quick' },
      { tags: ['perk'], at: [24, 34], perk: 'swift' },
      { tags: ['perk'], at: [88, 60], perk: 'rapid' },
      { tags: ['box'], at: [44, 62] },
      { tags: ['box'], at: [22, 50] },
      { tags: ['box'], at: [70, 40] },
    ],
    filler: { trees: 40, bushes: 27, rocks: 5, flowers: 12 },
  },

  // Harvest Farm's south: pond, orchard, survivors' camp, graveyard
  woods: {
    key: 'woods',
    name: 'Woods & Graveyard',
    tier: 1,
    size: [96, 32],
    theme: THEMES.woods,
    zombies: FARM_POOL,
    roles: ['pickup', 'souls', 'defend', 'escort'],
    objectives: [
      { id: 'souls', type: 'souls', spot: 'souls', radius: 7, count: 15, card: 'Feed the collector at {place}', text: 'Something at {place} hungers. Kill 15 zombies near the collector.' },
      { id: 'escort', type: 'escort', from: 'escort', to: 'escort', speed: 1.6, radius: 4.5, card: 'Escort the scout drone', text: 'Escort the scout drone from {from} to {to}. It only moves with someone close.' },
      { id: 'supplies', type: 'collect', item: 'supplies', label: 'Lost Supplies', count: 3, spots: 'pickup', card: 'Recover 3 lost supplies', text: 'Survivors dropped their supplies in the woods. Recover 3 of them.' },
      { id: 'camp', type: 'defend', spot: 'defend', radius: 10, time: 60, horde: true, card: 'Survive at {place}', text: 'Dig in at {place} and survive the horde for 60 seconds.' },
      { id: 'runners', type: 'hunt', zombie: 'runner', count: 10, card: 'Hunt 10 runners', text: 'Runners are stalking the treeline. Kill 10 of them in the {area}.' },
    ],
    paths: [
      { pts: [[48, 31], [48, 14], [46, 2], [46, 0]], w: 3 },
      { pts: [[50, 4], [56, 14], [60, 20]], w: 2.2 },
    ],
    modules: [
      { m: 'pond', at: [63, 0] },
      { m: 'orchard', at: [24, 4] },
      { m: 'camp', at: [55, 18] },
      { m: 'graveyard', at: [6, 14] },
    ],
    slots: [{ tags: ['shop'], at: [52, 20] }],
    filler: { trees: 20, bushes: 13, rocks: 3, flowers: 6 },
  },
};

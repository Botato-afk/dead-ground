// Maps for tests and harnesses (src/harness/testkit.js registers the farm).
// The test farm: Harvest Farm's Woods (north) and Farmstead (south), 72 x 144 m, the same areas as
// in the game's map. Most tests play here: it builds fast and its starts are clearings, so skills
// and bosses get open ground.
import { MAPS, getMap } from '../data/maps.js';
import { THEMES, AREAS } from '../data/areas.js';

export const FARM_ID = 91;

export function testFarmMap() {
  return {
    id: FARM_ID,
    key: 'testfarm',
    name: 'Harvest Farm (test)',
    size: [72, 144],
    crowd: 1.0,
    theme: THEMES.farm,
    zombies: AREAS.farmstead.zombies,
    miniboss: 'brute',
    boss: 'harvester',
    areas: [
      { area: 'woods', at: [0, 0] },
      { area: 'farmstead', at: [0, 72] },
    ],
    neighbours: [['farmstead', 'woods']],
    border: { thickness: 4, density: 0.55 },
  };
}

export function registerTestFarm() {
  if (!getMap(FARM_ID)) MAPS.push(testFarmMap());
  return FARM_ID;
}

// An empty square map of `size` m with no areas or regions, the team starting in the middle: open
// ground for engine tests (a zombie with nothing in its way, a fixed-size path field to compare).
export function plainMap(size, id = 92) {
  return {
    id,
    key: 'plain',
    name: `Plain ${size} m (test)`,
    size: [size, size],
    crowd: 1.0,
    theme: THEMES.farm,
    zombies: [{ type: 'walker', weight: 1, minThreat: 1 }],
    miniboss: 'brute',
    boss: 'harvester',
    build(c) {
      c.spot('playerSpawn', size / 2, size / 2);
    },
  };
}

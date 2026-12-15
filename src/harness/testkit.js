// Entry for dist/testkit.mjs: the simulation plus the test maps and theme regions, in one bundle so
// a map registered here is one the bundled Game finds (one MAPS array).
export * from '../game/sim.js';
export { FARM_ID, testFarmMap, registerTestFarm, plainMap } from './testmaps.js';
import { registerTestFarm } from './testmaps.js';

registerTestFarm(); // tests play on it by default (test/helpers.mjs)
export { themeWeights, themeAt, themePick, uniformTheme, BLEND } from '../game/regions.js';
export { FlowField } from '../game/flowfield.js';

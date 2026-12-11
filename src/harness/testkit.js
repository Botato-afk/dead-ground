// Entry for dist/testkit.mjs: the simulation plus the big test world and theme regions, in one
// bundle so the world registered here is the one the bundled Game finds (one MAPS array).
export * from '../game/sim.js';
export { BIG_ID, bigWorldMap, registerBigWorld } from './bigworld.js';
export { themeWeights, themeAt, themePick, uniformTheme, BLEND } from '../game/regions.js';
export { FlowField } from '../game/flowfield.js';

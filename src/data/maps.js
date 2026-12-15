// The map. It is built from areas of modules (src/data/areas.js, src/data/modules/, and the format
// in src/game/modules.js) and played as a run (src/game/run.js): its objectives come from the areas'
// templates, not from a script.
//
// Objective step types (each spot is a slot query: a tag such as 'radio', or { tag, area?, module? };
// a step picks at random among the slots that match, and a query nothing matches is an error):
//   collect  { item, label, count, spots: <query> }            walk over items to pick up
//   activate { spots: [...queries], hold, label }               hold E at every station
//   survive  { time }                                          survive with extra pressure
//   defend   { spot, radius, time }                            keep a player inside the zone
//   boss     { zombie, spot, count?, drop? }                   kill it (drop => then pick up item)
//   extract  { spot, radius }                                  every living player in the zone
//   souls    { spot, radius, count }                           kills near the collector
//   hunt     { zombie, count }                                 kill that many of one type (they spawn more)
//   deliver  { item, label, from, to, radius }                 carry it there; dropped if the carrier goes down
//   escort   { from, to, speed, radius }                       a drone that only moves while someone is near
//
// Theme (2D renderer): ground/ground2/path colours, `dark` = how night-like an area is (0-1: lit
// windows, stronger light glow), tree style, ambient particles. Each area has its own.
import { THEMES } from './areas.js';

export const MAPS = [
  // The nine-area map (docs/progression-design.md): played as a run, no story. Danger rises toward
  // the north and the centre: the farm is the outskirts, Ground Zero the core.
  {
    id: 1,
    key: 'zone',
    name: 'The Quarantine Zone',
    subtitle: 'Nine areas, one run',
    size: [216, 216],
    crowd: 1.0,
    theme: THEMES.farm, // only where no area is (each area has its own look)
    zombies: [{ type: 'walker', weight: 10, minThreat: 1 }], // likewise: each area has its own pool
    miniboss: 'juggernaut',
    boss: 'patientzero',
    //   Frozen Wilds [3]     | Whiteout Station [3] | Fort Ironside [3]
    //   Woods & Graveyard [1]| Ground Zero [4]      | Riverside [2]
    //   Farmstead [1]        | Downtown [2]         | Subway & Substations [2]
    areas: [
      { area: 'wilds', at: [0, 0] },
      { area: 'whiteout', at: [72, 0] },
      { area: 'fort', at: [144, 0] },
      { area: 'woods', at: [0, 72] },
      { area: 'groundzero', at: [72, 72] },
      { area: 'riverside', at: [144, 72] },
      { area: 'farmstead', at: [0, 144] },
      { area: 'downtown', at: [72, 144] },
      { area: 'subway', at: [144, 144] },
    ],
    neighbours: [
      ['wilds', 'whiteout'], ['whiteout', 'fort'],
      ['woods', 'groundzero'], ['groundzero', 'riverside'],
      ['farmstead', 'downtown'], ['downtown', 'subway'],
      ['wilds', 'woods'], ['woods', 'farmstead'],
      ['whiteout', 'groundzero'], ['groundzero', 'downtown'],
      ['fort', 'riverside'], ['riverside', 'subway'],
    ],
    border: { thickness: 4, density: 0.55 },
  },
];

export function getMap(id) {
  return MAPS.find((m) => m.id === id);
}

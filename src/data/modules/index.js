// Every point-of-interest module, by key. A module is a small builder in its own local coordinates
// (format: src/game/modules.js); areas place it by key.
//
// Slot tags. Roles, which objectives look up (each area needs 3+ of every role it lists):
//   pickup   where an item can be dropped for collect, or where a delivery starts
//   dropoff  where a delivery ends
//   station  something to hold E at (activate)
//   defend   a zone to hold (defend, survive)
//   boss     a boss arena
//   souls    a kill zone that feeds a collector
//   escort   an escort start or end
//   extract  an evac zone
// Economy and spawn tags fill the sim's own lists: spawn, perk (extra: { perk }), box, forge, shop.
// Any other tag (radio, barn, part, fuel …) names a place, so a story step can ask for it by name.
import { FARM_MODULES } from './farm.js';

export const MODULES = { ...FARM_MODULES };

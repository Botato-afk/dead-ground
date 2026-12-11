// Throwaway big test world for the engine harnesses (perf, live stress, tests), standing in for
// the real nine-area map until it exists. Four of today's maps are laid out 2x2 in one world of
// 230 x 240 m, each in its own region with its own theme:
//   Harvest Farm  | Whiteout Station
//   Dead End Downtown | Fort Ironside
// Each map's build runs through a context that shifts it into its quarter, and the dense tree
// rings at map edges get a wide gap mid-side so the quarters connect. Not a playable layout:
// story mode uses the farm's steps, which only reach into the farm quarter.
import { MAPS, getMap } from '../data/maps.js';

export const BIG_ID = 90;
const GRID = [
  [1, 4],
  [2, 3],
];
const GAP = 14; // width of the opening left in each tree ring

// a build context for one map placed at (ox, oz) in the big world
// `once` (shared by the four) remembers which single spots (forge, upgrade machine) are placed
function shifted(c, ox, oz, W, H, theme, once) {
  const { rng } = c;
  const xz = (name) => (x, z, ...rest) => c[name](x + ox, z + oz, ...rest);
  const s = {
    rng, W, H, theme,
    wall: (x1, z1, x2, z2, o) => c.wall(x1 + ox, z1 + oz, x2 + ox, z2 + oz, o),
    fence: (x1, z1, x2, z2, o) => c.fence(x1 + ox, z1 + oz, x2 + ox, z2 + oz, o),
    decor: (kind, x, z, o) => c.decor(kind, x + ox, z + oz, o),
    spot: (type, x, z, extra) => {
      // one set of player spawns (the farm's) and one forge / upgrade machine
      if (type === 'playerSpawn' && (ox || oz)) return { x, z };
      if (type === 'forge' || type === 'boonshop') {
        if (once.has(type)) return { x, z };
        once.add(type);
      }
      return c.spot(type, x + ox, z + oz, extra);
    },
    loot: (kind, x, z, face) => c.loot(kind, x + ox, z + oz, face),
    path: (points, ...rest) => c.path(points.map(([x, z]) => [x + ox, z + oz]), ...rest),
    scatter(n, placer, area = [1, 1, W - 2, H - 2], tries = n * 20) {
      let placed = 0;
      for (let t = 0; t < tries && placed < n; t++) {
        const x = Math.floor(area[0] + rng() * area[2]);
        const z = Math.floor(area[1] + rng() * area[3]);
        if (!s.free(x, z)) continue;
        if (placer(x, z) !== false) placed++;
      }
      return placed;
    },
    forestBorder(thickness = 4, density = 0.55, fn) {
      const place = fn || ((x, z) => s.tree(x, z, 0.8 + rng() * 0.6));
      for (let z = 1; z < H - 1; z++) {
        for (let x = 1; x < W - 1; x++) {
          const edge = Math.min(x, z, W - 1 - x, H - 1 - z);
          if (edge > thickness) continue;
          // the middle of each side stays open
          if (Math.abs(x - W / 2) < GAP / 2 || Math.abs(z - H / 2) < GAP / 2) continue;
          const p = edge <= 1 ? 1 : density;
          if (rng() < p && s.free(x, z)) place(x, z);
        }
      }
    },
  };
  for (const name of ['solid', 'block', 'building', 'tree', 'rock', 'car', 'crate', 'barrel', 'water', 'light', 'reserve', 'clear', 'free', 'door', 'lootCar', 'pond', 'bush', 'flowers', 'campfire', 'lamp', 'grave']) s[name] = xz(name);
  return s;
}

export function bigWorldMap() {
  const colW = [0, 1].map((i) => Math.max(...GRID.map((row) => getMap(row[i]).size[0])));
  const rowH = GRID.map((row) => Math.max(...row.map((id) => getMap(id).size[1])));
  const W = colW[0] + colW[1], H = rowH[0] + rowH[1];
  const parts = [];
  GRID.forEach((row, j) => row.forEach((id, i) => {
    const m = getMap(id);
    const ox = i ? colW[0] : 0, oz = j ? rowH[0] : 0;
    parts.push({ m, ox, oz, x1: i ? W : colW[0], z1: j ? H : rowH[0] });
  }));
  const farm = getMap(1), lab = getMap(5);
  // maps built from areas (the farm, since the module system) join as areas shifted into their
  // quarter; hand-built maps run their build through a shifted context
  const { areas: _a, neighbours: _n, border: _b, build: _f, ...farmDef } = farm;
  const byAreas = parts.filter((p) => p.m.areas), byHand = parts.filter((p) => !p.m.areas);
  return {
    ...farmDef,
    id: BIG_ID,
    key: 'bigtest',
    name: 'Big Test World',
    subtitle: 'Engine test: four maps in one world',
    size: [W, H],
    // the heaviest zombie pool, so the harnesses see every kind
    zombies: lab.zombies,
    miniboss: lab.miniboss,
    boss: lab.boss,
    areas: byAreas.flatMap((p) => p.m.areas.map((a) => ({ ...a, at: [a.at[0] + p.ox, a.at[1] + p.oz] }))),
    neighbours: byAreas.flatMap((p) => p.m.neighbours || []),
    // one region per quarter, in GRID order (the tests and smoke read them by position)
    regions: parts.map((p) => ({ x0: p.ox, z0: p.oz, x1: p.x1, z1: p.z1, theme: p.m.theme })),
    build(c) {
      // the areas already placed their upgrade machine (and any forge); keep those
      const once = new Set(byAreas.length ? ['boonshop'] : []);
      for (const p of byHand) p.m.build(shifted(c, p.ox, p.oz, p.m.size[0], p.m.size[1], p.m.theme, once));
    },
  };
}

// make the big world findable by id (getMap) for the rest of this run
export function registerBigWorld() {
  if (!getMap(BIG_ID)) MAPS.push(bigWorldMap());
  return BIG_ID;
}

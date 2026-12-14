// Build helpers shared by the world builder (mapgen.js, world coordinates) and by module and area
// builders (modules.js, local coordinates that get moved, turned and mirrored into the world).
//
// withShapes(c) adds every shape that is built only from a context's primitives, so the same code
// runs in both coordinate systems. A context provides these primitives:
//   rng, W, H, theme
//   solid(x, z, w, d, o)   reserve(x, z, w, d)   clear(x, z, w, d)
//   free(x, z, w?, d?)     open(x, z)             (open: on the grid and nothing built there)
//   decor(kind, x, z, o)   glow(x, z, props)      (glow: a light source)
//   door, spot/slot, loot, lootCar, pond, path

// Slot tags that fill the sim's spawn and economy lists, rather than the objective lookups. A map
// can have several forges and Upgrade Machines (spots.forges, spots.shops); spots.forge and
// spots.boonshop are the first of each.
const LIST_TAGS = { spawn: 'playerSpawn', perk: 'perk', box: 'box', forge: 'forges', shop: 'shops' };
const ONE_TAGS = { forge: 'forge', shop: 'boonshop' };
// old spot type names that are tags under another name
const TAG_OF = { playerSpawn: 'spawn', boonshop: 'shop' };

// Adds a slot at world (x, z) with its tags. `where` says which area and module it belongs to (both
// null on a map built by hand). The slot object is shared by world.slots and the lists its tags feed
// (spots.perk, spots.named.radio …), so moving it to a free cell later moves it everywhere.
export function addSlot(c, world, tags, x, z, extra, where = {}) {
  tags = tags.map((t) => TAG_OF[t] || t);
  const s = { x, z, ...extra, tags, area: where.area ?? null, module: where.module ?? null };
  const { spots } = world;
  for (const t of tags) {
    if (LIST_TAGS[t]) spots[LIST_TAGS[t]].push(s);
    if (ONE_TAGS[t]) spots[ONE_TAGS[t]] = spots[ONE_TAGS[t]] || s;
    if (!LIST_TAGS[t] && !ONE_TAGS[t]) (spots.named[t] = spots.named[t] || []).push(s);
  }
  world.slots.push(s);
  c.reserve(Math.floor(x) - 1, Math.floor(z) - 1, 3, 3);
  return s;
}

export function withShapes(c) {
  return Object.assign(c, {
    light(x, z, color = 0xffd8a0, intensity = 30, distance = 14, y = 4) {
      c.glow(x, z, { color, intensity, distance, y });
    },
    block(x, z, w, d, o = {}) {
      c.solid(x, z, w, d, { kind: 'building', h: o.h ?? c.rng.range(2.2, 3.4), color: o.color, extra: { roof: o.roof } });
      c.reserve(x - 1, z - 1, w + 2, d + 2);
    },
    // Roofless building whose walls have gaps (doorways) per side, offsets along the side.
    building(x, z, w, d, o = {}) {
      const h = Math.min(o.h ?? 2.4, 2.8);
      const color = o.color;
      const gaps = o.gaps || {};
      const kind = o.kind || 'wall';
      const runs = (side, len, emit) => {
        let start = -1;
        for (let k = 0; k <= len; k++) {
          const inGap = k < len && (gaps[side] || []).some(([off, l]) => k >= off && k < off + l);
          const here = k < len && !inGap;
          if (here && start < 0) start = k;
          if (!here && start >= 0) {
            emit(start, k - start);
            start = -1;
          }
        }
      };
      runs('n', w, (s, l) => c.solid(x + s, z, l, 1, { h, color, kind }));
      runs('s', w, (s, l) => c.solid(x + s, z + d - 1, l, 1, { h, color, kind }));
      runs('w', d - 2, (s, l) => c.solid(x, z + 1 + s, 1, l, { h, color, kind }));
      runs('e', d - 2, (s, l) => c.solid(x + w - 1, z + 1 + s, 1, l, { h, color, kind }));
      c.decor('floor', x + 0.5, z + 0.5, { w: w - 1, d: d - 1, color: o.floor });
      c.reserve(x - 1, z - 1, w + 2, d + 2);
    },
    // Axis-aligned straight wall line between two cells (inclusive)
    wall(x1, z1, x2, z2, o = {}) {
      const x = Math.min(x1, x2), z = Math.min(z1, z2);
      c.solid(x, z, Math.abs(x2 - x1) + 1, Math.abs(z2 - z1) + 1, { h: Math.min(o.h ?? 2.6, 2.8), color: o.color, kind: o.kind || 'wall', low: o.low });
      c.reserve(x - 1, z - 1, Math.abs(x2 - x1) + 3, Math.abs(z2 - z1) + 3);
    },
    fence(x1, z1, x2, z2, o = {}) {
      c.wall(x1, z1, x2, z2, { h: 1.1, kind: o.kind || 'fence', low: true, color: o.color });
    },
    tree(x, z, s = 1, variant) {
      if (!c.open(x, z)) return false;
      c.solid(x, z, 1, 1, { kind: 'tree', h: 4, extra: { s, variant } });
      return true;
    },
    rock(x, z, w = 2, d = 2) {
      c.solid(x, z, w, d, { kind: 'rock', h: 1.4 });
    },
    car(x, z, horizontal = true, color) {
      const w = horizontal ? 4 : 2, d = horizontal ? 2 : 4;
      c.solid(x, z, w, d, { kind: 'car', h: 1.4, color: color ?? c.rng.pick([0x8a2020, 0x2a4a8a, 0x4a4a4a, 0xa0a0a0, 0x2a6a3a, 0xc0a040]), extra: { horizontal } });
    },
    crate(x, z) {
      c.solid(x, z, 1, 1, { kind: 'crate', h: 1, low: true });
    },
    barrel(x, z) {
      c.solid(x, z, 1, 1, { kind: 'barrel', h: 1.1, low: true });
    },
    water(x, z, w, d) {
      c.solid(x, z, w, d, { kind: 'water', h: 0.05, low: true });
      c.reserve(x - 1, z - 1, w + 2, d + 2);
    },
    bush(x, z) {
      if (!c.free(x, z)) return false;
      c.solid(x, z, 1, 1, { kind: 'bush', h: 0.8, low: true });
      return true;
    },
    flowers(x, z, r = 2) {
      c.decor('flowers', x, z, { r });
    },
    campfire(x, z) {
      c.solid(x, z, 1, 1, { kind: 'campfire', h: 0.5, low: true });
      c.glow(x + 0.5, z + 0.5, { color: 0xffa040, intensity: 1, distance: 7, flicker: true });
      c.reserve(x - 1, z - 1, 3, 3);
    },
    lamp(x, z, color = 0xffd890) {
      c.solid(x, z, 1, 1, { kind: 'lamp', h: 2.5, low: true });
      c.glow(x + 0.5, z + 0.5, { color, intensity: 1, distance: 6 });
    },
    grave(x, z) {
      c.solid(x, z, 1, 1, { kind: 'grave', h: 0.8, low: true });
    },
    // Place `n` things at random free cells inside an area, using placer(x,z) -> bool
    scatter(n, placer, area = [1, 1, c.W - 2, c.H - 2], tries = n * 20) {
      let placed = 0;
      for (let t = 0; t < tries && placed < n; t++) {
        const x = Math.floor(area[0] + c.rng() * area[2]);
        const z = Math.floor(area[1] + c.rng() * area[3]);
        if (!c.free(x, z)) continue;
        if (placer(x, z) !== false) placed++;
      }
      return placed;
    },
  });
}

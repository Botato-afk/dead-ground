// Builds a deterministic world (collision grid + render description + slots) from a map
// definition: either its own build(c) function, or its areas (see modules.js).
import { mulberry32 } from './rng.js';
import { addSlot, withShapes } from './builders.js';
import { buildAreas } from './modules.js';

// the cells a trail of this width covers (a cell whose middle is within half the width of it)
export function trailCells(points, width, W, H) {
  const out = [];
  const seen = new Set();
  const segDist = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
    const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
    return Math.hypot(px - ax - t * dx, pz - az - t * dz);
  };
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1], [bx, bz] = points[k];
    for (let z = Math.floor(Math.min(az, bz) - width); z <= Math.max(az, bz) + width; z++) {
      for (let x = Math.floor(Math.min(ax, bx) - width); x <= Math.max(ax, bx) + width; x++) {
        if (x < 0 || z < 0 || x >= W || z >= H || seen.has(z * W + x)) continue;
        if (segDist(x + 0.5, z + 0.5, ax, az, bx, bz) < width / 2) {
          seen.add(z * W + x);
          out.push([x, z]);
        }
      }
    }
  }
  return out;
}

// raw: leave slots where they were put instead of moving each to the nearest free cell (tests use it
// to check that modules put their slots on free cells in the first place)
export function createWorld(mapDef, { raw = false } = {}) {
  const [W, H] = mapDef.size;
  const world = {
    id: mapDef.id,
    W,
    H,
    grid: new Uint8Array(W * H),
    reserved: new Uint8Array(W * H),
    solids: [],
    decor: [],
    lights: [],
    spots: { playerSpawn: [], box: [], perk: [], forge: null, boonshop: null, forges: [], shops: [], zspawn: [], named: {}, loot: [] },
    // every slot with its tags, area and module: what objectives look up (findSlots in modules.js)
    slots: [],
    // areas [{ key, name, tier, x0, z0, x1, z1, theme, zombies, roles, neighbours }], placed modules
    // [{ key, id, area, x0, z0, x1, z1, theme, doors }] and ground themes [{ x0, z0, x1, z1, theme }],
    // x1 / z1 exclusive. A map built by hand has no areas and no regions (the renderer then uses its theme).
    areas: [],
    modules: [],
    theme: mapDef.theme,
    regions: mapDef.regions || [], // per-area looks: [{ x0, z0, x1, z1, theme }], see regions.js
  };
  const rng = mulberry32(mapDef.id * 7919 + 13);
  const ctx = makeCtx(world, rng);

  // hard map boundary
  for (let x = 0; x < W; x++) {
    world.grid[x] = 1;
    world.grid[(H - 1) * W + x] = 1;
  }
  for (let z = 0; z < H; z++) {
    world.grid[z * W] = 1;
    world.grid[z * W + W - 1] = 1;
  }

  // a map is built from its areas, by hand, or both (the big test world mixes the two)
  if (mapDef.areas) buildAreas(ctx, world, mapDef);
  if (mapDef.build) mapDef.build(ctx);
  if (!raw) finalizeSpots(world, rng);
  return world;
}

// The world-coordinate build context: primitives here, shared shapes from builders.js
function makeCtx(world, rng) {
  const { W, H, grid, reserved } = world;
  const inb = (x, z) => x >= 0 && z >= 0 && x < W && z < H;
  const mark = (x, z, w, d, v) => {
    for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) if (inb(i, j)) grid[j * W + i] = v;
  };
  const ctx = {
    rng,
    W,
    H,
    theme: world.theme,
    solid(x, z, w, d, o = {}) {
      const low = !!o.low;
      mark(x, z, w, d, low ? 3 : 1);
      world.solids.push({ x, z, w, d, h: o.h ?? (low ? 1 : 3), kind: o.kind || 'box', color: o.color, low, ...o.extra });
    },
    decor(kind, x, z, o = {}) {
      world.decor.push({ kind, x, z, ...o });
    },
    glow(x, z, props) {
      world.lights.push({ x, z, ...props });
    },
    reserve(x, z, w, d) {
      for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) if (inb(i, j)) reserved[j * W + i] = 1;
    },
    clear(x, z, w, d) {
      mark(x, z, w, d, 0);
    },
    open(x, z) {
      return inb(x, z) && grid[z * W + x] === 0;
    },
    // whether a w x d block at (x, z) would leave a free cell squeezed between it and something
    // else: a one-cell gap looks open but is barely wider than a player. Filler either touches
    // what's beside it or leaves two cells.
    roomy(x, z, w = 1, d = 1) {
      const inBlock = (i, j) => i >= x && i < x + w && j >= z && j < z + d;
      const shut = (i, j) => !inb(i, j) || grid[j * W + i] !== 0 || inBlock(i, j);
      for (let j = z - 1; j <= z + d; j++) {
        for (let i = x - 1; i <= x + w; i++) {
          if (inBlock(i, j) || shut(i, j)) continue;
          if ((shut(i - 1, j) && shut(i + 1, j)) || (shut(i, j - 1) && shut(i, j + 1))) return false;
        }
      }
      return true;
    },
    free(x, z, w = 1, d = 1) {
      for (let j = z; j < z + d; j++) {
        for (let i = x; i < x + w; i++) {
          if (!inb(i, j) || grid[j * W + i] !== 0 || reserved[j * W + i]) return false;
        }
      }
      return true;
    },
    // a spot on a map built by hand: a slot whose one tag is its type
    spot(type, x, z, extra) {
      return addSlot(ctx, world, [type], x, z, extra);
    },
    // Searchable loot container. Props (rack/locker/crate/chest) occupy cell (x,z) and are
    // searched from the neighbouring cell on side `face`; body/toolbox lie on the ground.
    loot(kind, x, z, face = 's') {
      const off = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[face];
      const ground = kind === 'body' || kind === 'toolbox';
      if (!ground) mark(x, z, 1, 1, 3);
      const sx = ground ? x + 0.5 : x + 0.5 + off[0], sz = ground ? z + 0.5 : z + 0.5 + off[1];
      // box: the footprint it can be searched from any side of (a point for loot lying on the ground)
      world.spots.loot.push({ kind, x: sx, z: sz, px: x, pz: z, face, box: ground ? null : [x, z, x + 1, z + 1] });
      ctx.reserve(x - 1, z - 1, 3, 3);
    },
    // a car whose trunk can be searched (trunk on the west / north end)
    lootCar(x, z, horizontal = true, color) {
      ctx.car(x, z, horizontal, color);
      if (horizontal) world.spots.loot.push({ kind: 'car', x: x - 0.5, z: z + 1, px: x, pz: z, face: 'w', car: true, box: [x, z, x + 4, z + 2] });
      else world.spots.loot.push({ kind: 'car', x: x + 1, z: z - 0.5, px: x, pz: z, face: 'n', car: true, box: [x, z, x + 2, z + 4] });
    },
    // organic elliptical pond (blocks movement, not bullets)
    pond(cx, cz, rx, rz) {
      for (let j = Math.floor(cz - rz); j <= Math.ceil(cz + rz); j++) {
        for (let i = Math.floor(cx - rx); i <= Math.ceil(cx + rx); i++) {
          const dx = (i + 0.5 - cx) / rx, dz = (j + 0.5 - cz) / rz;
          if (dx * dx + dz * dz <= 1 && inb(i, j)) grid[j * W + i] = 3;
        }
      }
      world.decor.push({ kind: 'pond', x: cx, z: cz, rx, rz });
      ctx.reserve(Math.floor(cx - rx) - 1, Math.floor(cz - rz) - 1, Math.ceil(rx * 2) + 3, Math.ceil(rz * 2) + 3);
    },
    // winding path through points [[x,z],...]; random filler stays off it (as off roads)
    path(points, width = 2.4, style = 'dirt') {
      world.decor.push({ kind: 'trail', points, width, style });
      for (const [x, z] of trailCells(points, width, W, H)) reserved[z * W + x] = 1;
    },
    // Dense tree belt around the map edge
    forestBorder(thickness = 4, density = 0.55, fn) {
      world.border = thickness;
      const place = fn || ((x, z) => ctx.tree(x, z, 0.8 + rng() * 0.6));
      for (let z = 1; z < H - 1; z++) {
        for (let x = 1; x < W - 1; x++) {
          const edge = Math.min(x, z, W - 1 - x, H - 1 - z);
          if (edge > thickness) continue;
          const p = edge <= 1 ? 1 : density;
          // the belt's inner rows face the play space: no one-cell gaps there
          if (rng() < p && ctx.free(x, z) && (edge < thickness - 1 || ctx.roomy(x, z))) place(x, z);
        }
      }
    },
  };
  return withShapes(ctx);
}

function nearestFree(world, x, z) {
  const { W, H, grid } = world;
  const cx = Math.floor(x), cz = Math.floor(z);
  for (let r = 0; r < 12; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 1 || nz < 1 || nx >= W - 1 || nz >= H - 1) continue;
        if (grid[nz * W + nx] === 0) return r === 0 ? { x, z } : { x: nx + 0.5, z: nz + 0.5 };
      }
    }
  }
  return { x, z };
}

function finalizeSpots(world, rng) {
  const fix = (s) => {
    if (!s) return;
    const p = nearestFree(world, s.x, s.z);
    s.x = p.x;
    s.z = p.z;
  };
  const { spots } = world;
  // a slot can sit in several lists (world.slots, spots.named.radio, spots.named.station …): move it once
  const all = new Set([...world.slots, ...spots.playerSpawn, ...spots.box, ...spots.perk, ...spots.loot, ...spots.forges, ...spots.shops, ...Object.values(spots.named).flat()]);
  all.forEach(fix);

  // Zombie spawn points: evenly spread free cells (they claw out of the ground anywhere)
  const { W, H, grid } = world;
  const step = 6;
  for (let z = 3; z < H - 3; z += step) {
    for (let x = 3; x < W - 3; x += step) {
      const px = x + Math.floor(rng() * step), pz = z + Math.floor(rng() * step);
      if (px >= W - 2 || pz >= H - 2) continue;
      if (grid[pz * W + px] !== 0) continue;
      // keep away from walls a bit
      let ok = true;
      for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1; i++) if (grid[(pz + j) * W + px + i] !== 0) ok = false;
      if (ok) spots.zspawn.push({ x: px + 0.5, z: pz + 0.5 });
    }
  }
}

// Random free cells for weapon pickups etc (per-game seed)
export function randomFreeCells(world, rng, n, avoid = [], minDist = 6) {
  const out = [];
  const { W, H, grid } = world;
  for (let t = 0; t < n * 80 && out.length < n; t++) {
    const x = 2 + Math.floor(rng() * (W - 4)), z = 2 + Math.floor(rng() * (H - 4));
    let ok = true;
    for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1; i++) if (grid[(z + j) * W + x + i] !== 0) ok = false;
    if (!ok) continue;
    const p = { x: x + 0.5, z: z + 0.5 };
    if (avoid.concat(out).some((a) => Math.hypot(a.x - p.x, a.z - p.z) < minDist)) continue;
    out.push(p);
  }
  return out;
}

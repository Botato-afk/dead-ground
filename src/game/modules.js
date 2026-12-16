// Maps built from data: modules placed in areas, areas placed on the map.
//
// MODULE (src/data/modules/): one point of interest, built in its own local coordinates.
//   { name,                               how objectives refer to it ("the barn")
//     size: [w, d],                       footprint in cells; everything it builds stays inside
//     doors: [{ side, at, w }],           openings on the footprint edge (n/s: `at` cells from the
//                                         west, w/e: from the north) that must open onto free ground
//     theme?,                             optional look of its own (kept on world.modules)
//     build(m) }                          m: the shapes of mapgen (building, fence, loot, tree …) in
//                                         local cells, plus m.slot(tags, x, z, extra)
//
// AREA (src/data/areas.js): data only, in the area's local coordinates.
//   { key, name, tier, size: [w, d], theme, zombies, roles: [tags every run may pick from: each
//     needs 3+ slots], paths: [{ pts, w }], modules: [{ m, at: [x, z], rot?, flip?, id? }],
//     props: [[shape, ...args]] (one-off loot, cars, flowers), slots: [{ tags, at, ...extra }],
//     filler: { trees, bushes, rocks, flowers },
//     boss?: { zombie, spot },            the boss that lives here (run mode: finale or hunt)
//     objectives: [template] }            what a run can ask for here (see src/game/run.js)
//
// MAP (src/data/maps.js): { size, theme, areas: [{ area, at: [x, z] }], neighbours: [[a, b]],
//   border?: { thickness, density } } instead of build(c).
//
// A placement turns a module's local cells into world cells: mirror (flip: x -> w - x), then turn
// `rot` quarter turns clockwise, then move to `at` inside the area, which is moved to its `at` on
// the map. Slots come out in world coordinates with their tags, area and module.
import { mulberry32 } from './rng.js';
import { trailCells } from './mapgen.js';
import { addSlot, withShapes } from './builders.js';
import { MODULES } from '../data/modules/index.js';
import { AREAS } from '../data/areas.js';

const DIRS = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

// Gateways: the middle GATE.w cells of every area edge, GATE.d cells deep, stay open ground, so
// a team can walk to any neighbour however areas are arranged. Where two areas meet, the shared
// edge's gateway is reserved before filler goes down; modules and props must leave all four clear.
export const GATE = { w: 12, d: 4 };

// an area's gateway strips in its local cells: { side: [x, z, w, d] }
export function gateRects([w, d]) {
  const gx = Math.floor((w - GATE.w) / 2), gz = Math.floor((d - GATE.w) / 2);
  return {
    n: [gx, 0, GATE.w, GATE.d],
    s: [gx, d - GATE.d, GATE.w, GATE.d],
    w: [0, gz, GATE.d, GATE.w],
    e: [w - GATE.d, gz, GATE.d, GATE.w],
  };
}
const sideOf = (dx, dz) => (dx < 0 ? 'w' : dx > 0 ? 'e' : dz < 0 ? 'n' : 's');

// Local -> world for a w x d footprint placed with its corner at (ox, oz)
export function makeTransform(ox, oz, w, d, rot = 0, flip = false) {
  const r = (((rot | 0) % 4) + 4) % 4;
  const pt = (x, z) => {
    if (flip) x = w - x;
    if (r === 1) return [ox + d - z, oz + x];
    if (r === 2) return [ox + w - x, oz + d - z];
    if (r === 3) return [ox + z, oz + w - x];
    return [ox + x, oz + z];
  };
  // a block of cells [x, x + rw) x [z, z + rd), as [x, z, w, d]
  const rect = (x, z, rw, rd) => {
    const [ax, az] = pt(x, z), [bx, bz] = pt(x + rw, z + rd);
    return [Math.min(ax, bx), Math.min(az, bz), Math.abs(bx - ax), Math.abs(bz - az)];
  };
  const side = (s) => {
    let [dx, dz] = DIRS[s];
    if (flip) dx = -dx;
    for (let k = 0; k < r; k++) [dx, dz] = [-dz, dx];
    return sideOf(dx, dz);
  };
  return { pt, rect, cell: (x, z) => rect(x, z, 1, 1), side, swap: r % 2 === 1 };
}

// A build context in local coordinates that writes into the world through `base` (mapgen's context)
function localCtx(base, world, T, size, rng, where) {
  const m = {
    rng,
    W: size[0],
    H: size[1],
    theme: base.theme,
    solid(x, z, w, d, o = {}) {
      // a car (or anything long) lying along x lies along z after a quarter turn
      if (T.swap && o.extra && 'horizontal' in o.extra) o = { ...o, extra: { ...o.extra, horizontal: !o.extra.horizontal } };
      base.solid(...T.rect(x, z, w, d), o);
    },
    decor(kind, x, z, o = {}) {
      if (o.w !== undefined && o.d !== undefined) {
        const [X, Z, W, D] = T.rect(x, z, o.w, o.d);
        base.decor(kind, X, Z, { ...o, w: W, d: D });
      } else base.decor(kind, ...T.pt(x, z), o);
    },
    glow: (x, z, props) => base.glow(...T.pt(x, z), props),
    reserve: (x, z, w, d) => base.reserve(...T.rect(x, z, w, d)),
    clear: (x, z, w, d) => base.clear(...T.rect(x, z, w, d)),
    open: (x, z) => base.open(...T.cell(x, z).slice(0, 2)),
    free: (x, z, w = 1, d = 1) => base.free(...T.rect(x, z, w, d)),
    roomy: (x, z, w = 1, d = 1) => base.roomy(...T.rect(x, z, w, d)),
    loot: (kind, x, z, face = 's') => base.loot(kind, ...T.cell(x, z).slice(0, 2), T.side(face)),
    lootCar(x, z, horizontal = true, color) {
      const w = horizontal ? 4 : 2, d = horizontal ? 2 : 4;
      m.car(x, z, horizontal, color);
      // the trunk: the car's local west (lying along x) or north end, searched from just outside it
      const [tx, tz, face] = horizontal ? [x - 0.5, z + 1, 'w'] : [x + 1, z - 0.5, 'n'];
      const [bx, bz, bw, bd] = T.rect(x, z, w, d);
      const [X, Z] = T.pt(tx, tz);
      world.spots.loot.push({ kind: 'car', x: X, z: Z, px: bx, pz: bz, face: T.side(face), car: true, box: [bx, bz, bx + bw, bz + bd] });
    },
    pond(cx, cz, rx, rz) {
      base.pond(...T.pt(cx, cz), T.swap ? rz : rx, T.swap ? rx : rz);
    },
    path: (points, width, style) => base.path(points.map(([x, z]) => T.pt(x, z)), width, style),
    // a slot: where objectives and the economy can put things, found by its tags
    slot: (tags, x, z, extra) => addSlot(base, world, tags, ...T.pt(x, z), extra, where),
    spot: (type, x, z, extra) => m.slot([type], x, z, extra),
  };
  return withShapes(m);
}

// a seed per map and area, so an area's random filler is the same wherever it is placed
function seedOf(mapId, key) {
  let h = 2166136261 ^ mapId;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function getArea(ref) {
  const def = typeof ref === 'string' ? AREAS[ref] : ref;
  if (!def) throw new Error(`unknown area '${ref}'`);
  return def;
}

// Places one module (placement `p`) into an area that sits at (ax, az) in the world
export function placeModule(base, world, p, ax, az, areaKey, rng) {
  const def = MODULES[p.m];
  if (!def) throw new Error(`unknown module '${p.m}' in area '${areaKey}'`);
  const [w, d] = def.size;
  const T = makeTransform(ax + p.at[0], az + p.at[1], w, d, p.rot, p.flip);
  const [x0, z0, W, D] = T.rect(0, 0, w, d);
  const id = p.id || p.m;
  // each doorway as the world cells just outside it
  const doors = (def.doors || []).map(({ side, at, w: dw }) => {
    const cells = [];
    for (let k = 0; k < dw; k++) {
      const [lx, lz] = side === 'n' ? [at + k, -1] : side === 's' ? [at + k, d] : side === 'w' ? [-1, at + k] : [w, at + k];
      cells.push(T.cell(lx, lz).slice(0, 2));
    }
    return { side: T.side(side), cells };
  });
  world.modules.push({ key: p.m, id, area: areaKey, x0, z0, x1: x0 + W, z1: z0 + D, theme: def.theme || null, doors });
  // nothing random (filler, border trees) may grow in front of a doorway
  for (const d of doors) for (const [x, z] of d.cells) base.reserve(x, z, 1, 1);
  def.build(localCtx(base, world, T, def.size, rng, { area: areaKey, module: id }));
}

// Builds a map's areas into the world: each area's paths, modules, props and slots, then the
// forest belt along the map edge, then each area's random filler.
export function buildAreas(base, world, mapDef) {
  const placed = mapDef.areas.map((p) => {
    const def = getArea(p.area);
    const key = p.key || def.key;
    const [x0, z0] = p.at;
    const T = makeTransform(x0, z0, def.size[0], def.size[1]);
    const rng = mulberry32(seedOf(mapDef.id, key));
    return { def, key, x0, z0, rng, c: localCtx(base, world, T, def.size, rng, { area: key, module: null }) };
  });
  world.areas = placed.map(({ def, key, x0, z0 }) => ({
    key,
    name: def.name,
    tier: def.tier,
    x0,
    z0,
    x1: x0 + def.size[0],
    z1: z0 + def.size[1],
    theme: def.theme || mapDef.theme,
    zombies: def.zombies || mapDef.zombies,
    roles: def.roles || [],
    boss: def.boss || null,
    objectives: def.objectives || [],
    neighbours: [],
  }));
  const byKey = Object.fromEntries(world.areas.map((a) => [a.key, a]));
  for (const [a, b] of mapDef.neighbours || []) {
    if (!byKey[a] || !byKey[b]) throw new Error(`neighbours: unknown area '${byKey[a] ? b : a}'`);
    byKey[a].neighbours.push(b);
    byKey[b].neighbours.push(a);
  }
  // one region per area, unless the map lists its own (the big test world keeps one per quarter)
  world.regions = mapDef.regions || world.areas.map(({ x0, z0, x1, z1, theme }) => ({ x0, z0, x1, z1, theme }));

  for (const { def, key, x0, z0, rng, c } of placed) {
    for (const { pts, w } of def.paths || []) c.path(pts, w);
    for (const p of def.modules || []) placeModule(base, world, p, x0, z0, key, rng);
    for (const [shape, ...args] of def.props || []) c[shape](...args);
    for (const { tags, at, ...extra } of def.slots || []) c.slot(tags, at[0], at[1], extra);
  }
  // keep the gateways between neighbours clear of filler (and of the map's border trees)
  for (const a of world.areas) {
    const rects = gateRects([a.x1 - a.x0, a.z1 - a.z0]);
    for (const k of a.neighbours) {
      const b = byKey[k];
      const side = b.x1 === a.x0 ? 'w' : b.x0 === a.x1 ? 'e' : b.z1 === a.z0 ? 'n' : b.z0 === a.z1 ? 's' : null;
      if (!side) continue;
      const [x, z, w, d] = rects[side];
      base.reserve(a.x0 + x, a.z0 + z, w, d);
    }
  }
  if (mapDef.border) base.forestBorder(mapDef.border.thickness, mapDef.border.density);
  for (const { def, rng, c } of placed) {
    const f = def.filler || {};
    // filler never leaves a one-cell gap (see roomy in mapgen.js)
    c.scatter(f.trees || 0, (x, z) => c.roomy(x, z) && c.tree(x, z, 0.8 + rng() * 0.6));
    c.scatter(f.bushes || 0, (x, z) => c.roomy(x, z) && c.bush(x, z));
    c.scatter(f.rocks || 0, (x, z) => {
      const w = 1 + rng.int(0, 1);
      if (!c.free(x, z, w, 1) || !c.roomy(x, z, w, 1)) return false;
      c.rock(x, z, w, 1);
    });
    for (let k = 0; k < (f.flowers || 0); k++) c.flowers(2 + rng() * (c.W - 4), 2 + rng() * (c.H - 4), 1 + rng() * 1.5);
  }
}

// ------------------------------------------------------------------ slot queries
// A query is a tag ('radio') or { tag, area?, module? }. Story steps use them wherever they name a spot.
const asQuery = (q) => (typeof q === 'string' ? { tag: q } : q);
export const queryLabel = (q) => (typeof q === 'string' ? `tag '${q}'` : JSON.stringify(q));

export function findSlots(world, q) {
  const { tag, area, module } = asQuery(q);
  return world.slots.filter((s) => s.tags.includes(tag) && (!area || s.area === area) && (!module || s.module === module));
}

// ------------------------------------------------------------------ checks (tests and dev)
// Everything wrong with an area-built world, as text. Build it with createWorld(map, { raw: true })
// so slots are where their modules put them.
const FILLER = new Set(['tree', 'bush', 'rock']);

export function checkWorld(world) {
  const bad = [];
  const { W, H, grid } = world;
  const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
  const inside = (a, b) => a.x0 >= b.x0 && a.z0 >= b.z0 && a.x1 <= b.x1 && a.z1 <= b.z1;
  const map = { x0: 0, z0: 0, x1: W, z1: H };
  world.areas.forEach((a, i) => {
    if (!inside(a, map)) bad.push(`area ${a.key} is off the map`);
    for (const b of world.areas.slice(i + 1)) if (overlap(a, b)) bad.push(`areas ${a.key} and ${b.key} overlap`);
  });
  world.modules.forEach((m, i) => {
    const area = world.areas.find((a) => a.key === m.area);
    if (area && !inside(m, area)) bad.push(`module ${m.id} sticks out of area ${m.area}`);
    for (const o of world.modules.slice(i + 1)) if (overlap(m, o)) bad.push(`modules ${m.id} and ${o.id} overlap`);
    for (const d of m.doors) {
      const shut = d.cells.filter(([x, z]) => x < 0 || z < 0 || x >= W || z >= H || (grid[z * W + x] !== 0 && grid[z * W + x] !== 2));
      if (shut.length) bad.push(`module ${m.id}: ${d.side} doorway opens onto ${shut.map((c) => c.join(',')).join(' ')}`);
    }
  });
  // every slot on a free cell, and reachable on foot from the first spawn
  const cellOf = (s) => Math.floor(s.z) * W + Math.floor(s.x);
  const reach = new Uint8Array(W * H);
  const sp = world.spots.playerSpawn[0];
  if (sp && grid[cellOf(sp)] === 0) {
    const queue = [cellOf(sp)];
    reach[queue[0]] = 1;
    while (queue.length) {
      const c = queue.pop();
      for (const n of [c - 1, c + 1, c - W, c + W]) {
        if (n < 0 || n >= W * H || reach[n] || (grid[n] !== 0 && grid[n] !== 2)) continue;
        reach[n] = 1;
        queue.push(n);
      }
    }
  } else bad.push('no free player spawn');
  for (const s of world.slots) {
    const where = `${s.tags.join('/')} slot at ${s.x},${s.z} (${s.module || s.area || 'map'})`;
    if (grid[cellOf(s)] !== 0) bad.push(`${where} is on a blocked cell`);
    else if (!reach[cellOf(s)]) bad.push(`${where} can't be reached`);
  }
  // nothing random on a path or road: filler (trees, bushes, rocks) outside modules stays off them
  if (world.areas.length) {
    const lane = new Uint8Array(W * H);
    for (const d of world.decor) {
      if (d.kind === 'trail') for (const [x, z] of trailCells(d.points, d.width, W, H)) lane[z * W + x] = 1;
      else if (d.kind === 'road' || d.kind === 'sidewalk') for (let z = d.z; z < d.z + d.d; z++) for (let x = d.x; x < d.x + d.w; x++) lane[z * W + x] = 1;
    }
    const inModule = (s) => world.modules.some((m) => s.x >= m.x0 && s.x < m.x1 && s.z >= m.z0 && s.z < m.z1);
    for (const s of world.solids) {
      if (!FILLER.has(s.kind) || inModule(s)) continue;
      let on = false;
      for (let z = s.z; z < s.z + s.d; z++) for (let x = s.x; x < s.x + s.w; x++) if (lane[z * W + x]) on = true;
      if (on) bad.push(`${s.kind} at ${s.x},${s.z} sits on a path or road`);
    }
  }
  // no one-cell gaps between two different things: a gap like that looks open but a player only
  // just fits it. Inside one module it's by design (rows of beds, a counter), and a gap nobody can
  // reach (behind a wall) or that is part of the forest belt along the map edge doesn't matter.
  if (world.areas.length) {
    const owner = new Int16Array(W * H);
    world.modules.forEach((m, k) => {
      for (let z = m.z0; z < m.z1; z++) for (let x = m.x0; x < m.x1; x++) owner[z * W + x] = k + 1;
    });
    const shut = (x, z) => x < 0 || z < 0 || x >= W || z >= H || (grid[z * W + x] !== 0 && grid[z * W + x] !== 2);
    for (let z = 1; z < H - 1; z++) {
      for (let x = 1; x < W - 1; x++) {
        if (!reach[z * W + x] || Math.min(x, z, W - 1 - x, H - 1 - z) <= (world.border || 0)) continue;
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          if (!shut(x - dx, z - dz) || !shut(x + dx, z + dz)) continue;
          const a = owner[(z - dz) * W + x - dx], b = owner[(z + dz) * W + x + dx];
          if (a && a === b) continue;
          const name = (o) => (o ? world.modules[o - 1].id : 'area');
          bad.push(`one-cell gap at ${x},${z} between ${name(a)} and ${name(b)}`);
        }
      }
    }
  }
  return bad;
}

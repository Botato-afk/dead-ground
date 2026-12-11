// Per-area looks. A world may carry `regions`: [{ x0, z0, x1, z1, theme }] (world units, x1/z1
// exclusive), each with a theme shaped like a map's (ground, ground2, path, water, wall, roof,
// floor, dark, tree, particles). Anywhere no region covers uses `world.theme`. Themes cross-fade
// over BLEND metres centred on each region's edge; an edge on the map border doesn't fade.
// Regions are expected not to overlap (where they do, their weights are shared out).
export const BLEND = 6;

const hasRegions = (world) => world.regions && world.regions.length > 0;

// how far (x, z) is inside region r (negative: outside), ignoring sides on the map border
function depth(world, r, x, z) {
  const l = r.x0 <= 0 ? Infinity : x - r.x0, rt = r.x1 >= world.W ? Infinity : r.x1 - x;
  const t = r.z0 <= 0 ? Infinity : z - r.z0, b = r.z1 >= world.H ? Infinity : r.z1 - z;
  const dx = Math.min(l, rt), dz = Math.min(t, b);
  if (dx >= 0 && dz >= 0) return Math.min(dx, dz);
  return -Math.hypot(Math.max(0, -dx), Math.max(0, -dz));
}

// [[theme, weight], ...] at (x, z), weights summing to 1
export function themeWeights(world, x, z) {
  if (!hasRegions(world)) return [[world.theme, 1]];
  const out = [];
  let sum = 0;
  for (const r of world.regions) {
    const w = Math.min(1, Math.max(0, 0.5 + depth(world, r, x, z) / BLEND));
    if (w <= 0) continue;
    const e = out.find((o) => o[0] === r.theme);
    if (e) e[1] += w;
    else out.push([r.theme, w]);
    sum += w;
  }
  if (sum < 1) {
    const e = out.find((o) => o[0] === world.theme);
    if (e) e[1] += 1 - sum;
    else out.push([world.theme, 1 - sum]);
    sum = 1;
  }
  if (sum !== 1) for (const o of out) o[1] /= sum;
  return out;
}

// the theme with the most weight at (x, z)
export function themeAt(world, x, z) {
  if (!hasRegions(world)) return world.theme;
  let best = world.theme, bw = -1;
  for (const [th, w] of themeWeights(world, x, z)) if (w > bw) [best, bw] = [th, w];
  return best;
}

// A theme drawn by weight with h in [0, 1): things scattered across a border (tufts, trees)
// then mix in proportion instead of switching along a line.
export function themePick(world, x, z, h = hash2(x, z)) {
  if (!hasRegions(world)) return world.theme;
  const ws = themeWeights(world, x, z);
  for (const [th, w] of ws) {
    if (h < w) return th;
    h -= w;
  }
  return ws[ws.length - 1][0];
}

// The one theme covering the whole rectangle, or null if it straddles a blend.
export function uniformTheme(world, x0, z0, x1, z1) {
  if (!hasRegions(world)) return world.theme;
  const m = BLEND / 2;
  let hit = null;
  for (const r of world.regions) {
    // touches the region or its fade band at all?
    if (x1 <= r.x0 - m || x0 >= r.x1 + m || z1 <= r.z0 - m || z0 >= r.z1 + m) continue;
    if (hit) return null;
    hit = r;
  }
  if (!hit) return world.theme;
  // fully inside its solid core? (depth >= m at all four corners, which is enough for a rectangle)
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (depth(world, hit, x, z) < m) return null;
  return hit.theme;
}

// every distinct theme in the world, the fallback first
export function allThemes(world) {
  const out = [world.theme];
  for (const r of world.regions || []) if (!out.includes(r.theme)) out.push(r.theme);
  return out;
}

// stable pseudo-random [0, 1) from a position
export function hash2(x, z) {
  let h = Math.imul(Math.floor(x * 16) | 0, 0x27d4eb2d) ^ Math.imul(Math.floor(z * 16) | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

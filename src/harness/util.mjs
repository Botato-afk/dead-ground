// Helpers shared by the test and automation harnesses (smoke, perf, trailer, live stress) and the
// Node tests. Dev builds only: `node build.js --release` leaves the harnesses out of the bundle.
// Nothing here touches the page until called, so Node can import it too (hence .mjs).

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const shot = (name) => window.native.smokeShot(name);

// check(name, ok) for a report: records the result in report.checks, clears report.ok on a failure
export const checker = (report) => (name, ok) => {
  report.checks[name] = !!ok;
  if (!ok) report.ok = false;
};

// the zombie nearest p as [zombie, distance] (the first one on a tie); [null, Infinity] when none
// is closer than maxDist
export function nearestZombie(game, p, maxDist = Infinity) {
  let best = null, bd = Infinity;
  for (const z of game.zombies) {
    const d = Math.hypot(z.x - p.x, z.z - p.z);
    if (d < bd) [best, bd] = [z, d];
  }
  return bd < maxDist ? [best, bd] : [null, Infinity];
}

// q-quantile and mean of a sample (0 when empty)
export function pct(arr, q) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))] || 0;
}
export const avg = (arr) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);

// open ground near the middle of an area (a 3 x 3 block of free cells)
export function openIn(world, key) {
  const a = world.areas.find((q) => q.key === key);
  const x = (a.x0 + a.x1) / 2, z = (a.z0 + a.z1) / 2;
  for (let r = 0; r < 30; r++) {
    for (let k = 0; k < 8 * Math.max(1, r); k++) {
      const ang = (k / (8 * Math.max(1, r))) * Math.PI * 2;
      const cx = Math.floor(x + Math.cos(ang) * r), cz = Math.floor(z + Math.sin(ang) * r);
      let ok = cx > a.x0 + 2 && cz > a.z0 + 2 && cx < a.x1 - 3 && cz < a.z1 - 3;
      for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1; i++) if (world.grid[(cz + j) * world.W + cx + i] !== 0) ok = false;
      if (ok) return { x: cx + 0.5, z: cz + 0.5 };
    }
  }
  return { x, z };
}

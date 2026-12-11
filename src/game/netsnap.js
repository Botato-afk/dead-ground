// What the host sends its guests is a trimmed copy of Game.snapshot(): zombies, pickups and
// hazards only within CULL_R of some player, and the loot containers as one bit each (full or
// searched) plus the progress of the few being searched. On a big map that keeps a snapshot about
// as small as on a small one. Guests turn it back into the full shape with expandSnapshot(), so
// the renderer and HUD read one format; `cr` tells them how far the snapshot reaches.
// The cull reaches past the widest view (about 47 m sideways on a 2560 px screen zoomed out).
export const CULL_R = 60;

// Is (x, z) within r of a player in P?
function nearAny(P, x, z, r) {
  const r2 = r * r;
  for (let i = 0; i < P.length; i++) {
    const dx = P[i].x - x, dz = P[i].z - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

export function cullSnapshot(snap, R = CULL_R) {
  const P = snap.P;
  let full = '';
  const CP = [];
  // four containers per hex digit, container i in bit (i % 4)
  for (let i = 0; i < snap.C.length; i += 4) {
    let v = 0;
    for (let k = 0; k < 4 && i + k < snap.C.length; k++) {
      const c = snap.C[i + k];
      if (c[0]) v |= 1 << k;
      if (c[1] > 0) CP.push([i + k, c[1]]);
    }
    full += v.toString(16);
  }
  const { C, ...rest } = snap;
  return {
    ...rest,
    cr: R,
    Z: snap.Z.filter((z) => nearAny(P, z[2], z[3], R)),
    // objective items are always sent: the HUD marks them wherever they are
    I: snap.I.filter((it) => it[1] === 'item' || nearAny(P, it[2], it[3], R)),
    H: snap.H.filter((h) => nearAny(P, h[2], h[3], R + h[4])),
    CF: full,
    CP,
    CN: snap.C.length,
  };
}

// The full snapshot shape back from a culled one (a full one is passed through).
export function expandSnapshot(s) {
  if (s.CF === undefined) return s;
  const C = new Array(s.CN);
  for (let i = 0; i < s.CN; i++) C[i] = [(parseInt(s.CF[i >> 2], 16) >> (i & 3)) & 1, 0];
  for (const [i, prog] of s.CP) if (C[i]) C[i][1] = prog;
  s.C = C;
  return s;
}

// Did something last seen at (x, z) drop out of a culled snapshot by leaving its reach (rather
// than by dying or being picked up)? The margin covers a snapshot's worth of movement.
export function outOfReach(snap, x, z, margin = 3) {
  return snap.cr !== undefined && !nearAny(snap.P, x, z, snap.cr - margin);
}

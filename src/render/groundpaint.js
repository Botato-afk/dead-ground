// The static ground of a map, painted lazily a tile at a time.
// Loading only records what to draw: every brush stroke becomes an op with its pixel bounds,
// filed under each TILE-px tile it touches, in drawing order. paintTile() then draws one tile by
// replaying just its ops, so memory follows the tiles in use, not the map's area. Random detail
// keeps the order it always had: ops that roll dice while drawing remember the dice seed they
// started from and replay it, so a tile looks exactly as it did cut from one map-sized canvas.
// Each area's theme (see game/regions.js) is used where it lies, cross-fading at borders.
import { shade, rgba, rr, blob, ellipse, circle } from './sprites.js';
import { themeAt, themePick, themeWeights, uniformTheme, hash2 } from '../game/regions.js';

export const PX = 32; // texture pixels per world unit
export const TILE = 512; // tile size in texture pixels
const SAMPLE = 16; // texture pixels per colour sample where ground colours blend

// a context that ignores everything: running an op against it only advances the dice
const NOOP_FN = function () {};
const NOOP = new Proxy(NOOP_FN, { get: () => NOOP, set: () => true, apply: () => NOOP });

const seeded = (s) => {
  const r = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  r.seed = () => s;
  return r;
};

export class Ground {
  constructor(world) {
    this.world = world;
    this.width = world.W * PX;
    this.height = world.H * PX;
    this.tilesX = Math.ceil(this.width / TILE);
    this.tilesY = Math.ceil(this.height / TILE);
    this.buckets = Array.from({ length: this.tilesX * this.tilesY }, () => []);
    this.painted = 0;
    this.paintMs = 0;
    this.paintMax = 0;
    this.record();
  }

  // file an op under every tile its bounds (texture px) touch
  add(x0, y0, x1, y1, draw, seed) {
    const tx0 = Math.max(0, Math.floor(x0 / TILE)), tx1 = Math.min(this.tilesX - 1, Math.floor(x1 / TILE));
    const ty0 = Math.max(0, Math.floor(y0 / TILE)), ty1 = Math.min(this.tilesY - 1, Math.floor(y1 / TILE));
    const op = seed === undefined ? draw : { draw, seed };
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.buckets[ty * this.tilesX + tx].push(op);
  }

  // an op that rolls dice while drawing: note the seed, then roll them now to keep the order
  addDice(x0, y0, x1, y1, draw) {
    const seed = this.rnd.seed();
    draw(NOOP, this.rnd);
    this.add(x0, y0, x1, y1, draw, seed);
  }

  record() {
    const world = this.world;
    const { W, H } = world;
    const rnd = (this.rnd = seeded(world.id * 977));
    const P = (v) => v * PX;
    const cw = this.width, ch = this.height;
    const at = (px, py) => themePick(world, px / PX, py / PX, hash2(px / PX + 0.37, py / PX + 0.71));

    // soft colour variation
    for (let i = 0; i < W * H * 0.05; i++) {
      const x = rnd() * cw, y = rnd() * ch, r = P(1 + rnd() * 3.5);
      const th = at(x, y);
      const col = rnd() < 0.5 ? th.ground2 : shade(th.ground, -0.08);
      this.add(x - r, y - r, x + r, y + r, (g) => {
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, rgba(col, 0.55));
        grd.addColorStop(1, rgba(th.ground, 0));
        g.fillStyle = grd;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      });
    }
    // grass tufts / speckles (the tile painter sets lineCap round and lineWidth 2 for these)
    for (let i = 0; i < W * H * 0.35; i++) {
      const x = rnd() * cw, y = rnd() * ch;
      const th = at(x, y);
      const tuft = th.tree === 'pine' ? shade(th.ground, -0.08) : th.tree === 'none' ? shade(th.ground, -0.12) : shade(th.ground, -0.18);
      if (th.tree === 'pine') {
        // soft snow drifts instead of grass
        if (i % 3) continue;
        const rx = 6 + rnd() * 10, ry = 2 + rnd() * 3;
        const fill = rnd() < 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(170,190,215,0.25)';
        this.add(x - rx, y - ry, x + rx, y + ry, (g) => {
          g.beginPath();
          g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
          g.fillStyle = fill;
          g.fill();
        });
      } else if (th.tree === 'oak') {
        this.add(x - 8, y - 13, x + 9, y + 2, (g) => {
          g.strokeStyle = tuft;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(x - 4, y);
          g.quadraticCurveTo(x - 4, y - 6, x - 6, y - 9);
          g.moveTo(x, y);
          g.quadraticCurveTo(x, y - 8, x + 1, y - 11);
          g.moveTo(x + 4, y);
          g.quadraticCurveTo(x + 4, y - 6, x + 7, y - 8);
          g.stroke();
        });
      } else {
        const r = 1.5 + rnd() * 2, fill = rgba(tuft, 0.5);
        this.add(x - r - 1, y - r - 1, x + r + 1, y + r + 1, (g) => {
          circle(g, x, y, r);
          g.fillStyle = fill;
          g.fill();
        });
      }
    }

    // painted decor: ops over the decor's box (world units, plus a margin)
    const box = (x0, z0, x1, z1, m, draw) => this.addDice(P(x0 - m), P(z0 - m), P(x1 + m), P(z1 + m), draw);
    const R = (g, d, col, rad = 0.4) => {
      rr(g, P(d.x), P(d.z), P(d.w), P(d.d), P(rad));
      g.fillStyle = col;
      g.fill();
    };
    const order = ['grass', 'sidewalk', 'road', 'lot', 'tiles', 'trail', 'path', 'crops', 'ice', 'floor', 'rug', 'helipad', 'flowers', 'crack'];
    const decor = [...world.decor].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    for (const d of decor) {
      const rect = (m, draw) => box(d.x, d.z, d.x + d.w, d.z + d.d, m, draw);
      const theme = d.points ? themeAt(world, d.points[0][0], d.points[0][1]) : themeAt(world, d.x + (d.w || 0) / 2, d.z + (d.d || 0) / 2);
      switch (d.kind) {
        case 'grass':
          rect(0.2, (g) => R(g, d, '#5e9a48', 1.2));
          break;
        case 'sidewalk':
          rect(0.2, (g) => {
            R(g, d, '#9a9a96', 0.6);
            g.strokeStyle = 'rgba(0,0,0,0.12)';
            g.lineWidth = 2;
            for (let x = d.x; x < d.x + d.w; x += 2) {
              g.beginPath();
              g.moveTo(P(x), P(d.z));
              g.lineTo(P(x), P(d.z + d.d));
              g.stroke();
            }
          });
          break;
        case 'road':
          rect(0.2, (g) => {
            R(g, d, '#4b4e55', 0);
            g.fillStyle = '#e8d070';
            if (d.horizontal) for (let x = d.x; x < d.x + d.w; x += 4) {
              rr(g, P(x), P(d.z + d.d / 2 - 0.1), P(2), P(0.2), 3);
              g.fill();
            }
            else for (let z = d.z; z < d.z + d.d; z += 4) {
              rr(g, P(d.x + d.w / 2 - 0.1), P(z), P(0.2), P(2), 3);
              g.fill();
            }
          });
          break;
        case 'lot':
          rect(0.2, (g) => {
            R(g, d, '#55585e', 0.6);
            g.fillStyle = 'rgba(255,255,255,0.6)';
            for (let x = d.x + 1; x < d.x + d.w; x += 3) {
              g.fillRect(P(x), P(d.z + 1), 3, P(3.5));
              g.fillRect(P(x), P(d.z + d.d - 4.5), 3, P(3.5));
            }
          });
          break;
        case 'tiles':
          rect(0.2, (g) => {
            const col = d.color || shade(theme.ground, 0.15);
            R(g, d, col, 0.8);
            g.strokeStyle = 'rgba(0,0,0,0.1)';
            g.lineWidth = 2;
            for (let x = d.x; x <= d.x + d.w; x += 1.5) {
              g.beginPath();
              g.moveTo(P(x), P(d.z));
              g.lineTo(P(x), P(d.z + d.d));
              g.stroke();
            }
            for (let z = d.z; z <= d.z + d.d; z += 1.5) {
              g.beginPath();
              g.moveTo(P(d.x), P(z));
              g.lineTo(P(d.x + d.w), P(z));
              g.stroke();
            }
          });
          break;
        case 'trail': {
          const xs = d.points.map((p) => p[0]), zs = d.points.map((p) => p[1]);
          box(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), d.width + 0.5, (g, rnd) => {
            const style = theme.path;
            g.lineCap = 'round';
            g.lineJoin = 'round';
            const line = () => {
              g.beginPath();
              const pts = d.points;
              g.moveTo(P(pts[0][0]), P(pts[0][1]));
              for (let i = 1; i < pts.length - 1; i++) {
                const mx = (pts[i][0] + pts[i + 1][0]) / 2, mz = (pts[i][1] + pts[i + 1][1]) / 2;
                g.quadraticCurveTo(P(pts[i][0]), P(pts[i][1]), P(mx), P(mz));
              }
              const l = pts[pts.length - 1];
              g.lineTo(P(l[0]), P(l[1]));
            };
            line();
            g.strokeStyle = shade(style, -0.12);
            g.lineWidth = P(d.width + 0.35);
            g.stroke();
            line();
            g.strokeStyle = style;
            g.lineWidth = P(d.width);
            g.stroke();
            // pebbles
            for (let i = 0; i < 40 * d.points.length; i++) {
              const k = Math.floor(rnd() * (d.points.length - 1));
              const a = d.points[k], b = d.points[k + 1], t = rnd();
              const x = a[0] + (b[0] - a[0]) * t + (rnd() - 0.5) * d.width * 0.7;
              const z = a[1] + (b[1] - a[1]) * t + (rnd() - 0.5) * d.width * 0.7;
              circle(g, P(x), P(z), 1.5 + rnd() * 2.5);
              g.fillStyle = rgba(shade(style, rnd() < 0.5 ? -0.2 : 0.2), 0.6);
              g.fill();
            }
          });
          break;
        }
        case 'path':
          rect(0.2, (g) => R(g, d, theme.path, 1));
          break;
        case 'crops':
          rect(0.5, (g, rnd) => {
            R(g, d, '#8a6a42', 0.8);
            for (let z = d.z + 0.6; z < d.z + d.d; z += 1.5) {
              rr(g, P(d.x + 0.3), P(z), P(d.w - 0.6), P(0.55), P(0.27));
              g.fillStyle = '#9a7a4e';
              g.fill();
              for (let x = d.x + 0.6; x < d.x + d.w - 0.5; x += 0.8) {
                blob(g, P(x), P(z + 0.1), P(0.32), x * 3 + z, 0.15, 6);
                g.fillStyle = rnd() < 0.15 ? '#e2b93b' : rnd() < 0.5 ? '#6a9a3a' : '#7aac44';
                g.fill();
              }
            }
          });
          break;
        case 'ice':
          rect(2, (g, rnd) => {
            ellipse(g, P(d.x + d.w / 2), P(d.z + d.d / 2), P(d.w / 2), P(d.d / 2));
            g.fillStyle = '#bfe0f2';
            g.fill();
            g.strokeStyle = 'rgba(255,255,255,0.7)';
            g.lineWidth = 2;
            for (let i = 0; i < 24; i++) {
              const x = d.x + d.w * (0.2 + rnd() * 0.6), z = d.z + d.d * (0.2 + rnd() * 0.6);
              g.beginPath();
              g.moveTo(P(x), P(z));
              g.lineTo(P(x + (rnd() - 0.5) * 3), P(z + (rnd() - 0.5) * 3));
              g.stroke();
            }
          });
          break;
        case 'floor':
          rect(0.2, (g) => {
            const col = d.color || theme.floor;
            R(g, d, col, 0.25);
            g.strokeStyle = shade(col, -0.18);
            g.lineWidth = 2;
            for (let z = d.z + 0.5; z < d.z + d.d; z += 0.5) {
              g.beginPath();
              g.moveTo(P(d.x), P(z));
              g.lineTo(P(d.x + d.w), P(z));
              g.stroke();
            }
            for (let z = d.z; z < d.z + d.d; z += 0.5) {
              const off = (z * 2) % 2 ? 0.7 : 1.9;
              for (let x = d.x + off; x < d.x + d.w; x += 2.4) {
                g.beginPath();
                g.moveTo(P(x), P(z));
                g.lineTo(P(x), P(z + 0.5));
                g.stroke();
              }
            }
          });
          break;
        case 'rug':
          rect(0.2, (g) => {
            R(g, d, d.color || '#a04a3a', 0.6);
            rr(g, P(d.x + 0.3), P(d.z + 0.3), P(d.w - 0.6), P(d.d - 0.6), P(0.4));
            g.strokeStyle = 'rgba(255,230,180,0.6)';
            g.lineWidth = 3;
            g.stroke();
          });
          break;
        case 'helipad':
          box(d.x, d.z, d.x, d.z, 5, (g) => {
            circle(g, P(d.x), P(d.z), P(4.6));
            g.fillStyle = '#6a6e74';
            g.fill();
            circle(g, P(d.x), P(d.z), P(3.9));
            g.strokeStyle = '#f2f2f2';
            g.lineWidth = P(0.25);
            g.stroke();
            g.fillStyle = '#f2f2f2';
            g.font = `bold ${P(4)}px Segoe UI, sans-serif`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('H', P(d.x), P(d.z) + P(0.2));
          });
          break;
        case 'flowers':
          box(d.x, d.z, d.x, d.z, d.r + 0.4, (g, rnd) => {
            for (let i = 0; i < d.r * d.r * 6; i++) {
              const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * d.r;
              const x = P(d.x + Math.cos(a) * r), y = P(d.z + Math.sin(a) * r);
              const col = ['#ff8fb1', '#ffd45a', '#ffffff', '#b58cff', '#ff6a5a'][Math.floor(rnd() * 5)];
              for (let p = 0; p < 5; p++) {
                circle(g, x + Math.cos(p * 1.26) * 3, y + Math.sin(p * 1.26) * 3, 2.6);
                g.fillStyle = col;
                g.fill();
              }
              circle(g, x, y, 2);
              g.fillStyle = '#ffe9a0';
              g.fill();
            }
          });
          break;
        case 'crack':
          box(d.x, d.z, d.x, d.z, d.r + 1.2, (g, rnd) => {
            g.save();
            g.translate(P(d.x), P(d.z));
            g.rotate(d.rot);
            g.strokeStyle = '#ff6a3a';
            g.shadowColor = '#ff3a1a';
            g.shadowBlur = 10;
            g.lineWidth = 3;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(-P(d.r), 0);
            for (let i = 1; i <= 5; i++) g.lineTo(-P(d.r) + (P(d.r * 2) * i) / 5, (rnd() - 0.5) * P(0.6));
            g.stroke();
            g.restore();
          });
          break;
      }
    }

    // water (rect rivers + organic ponds) with shore + highlights
    const shoreOf = (th) => (th.tree === 'pine' ? '#d6e4ee' : th.tree === 'dead' ? '#c9ac72' : '#c8b07a');
    for (const s of world.solids) {
      if (s.kind !== 'water') continue;
      const th = themeAt(world, s.x + s.w / 2, s.z + s.d / 2);
      box(s.x, s.z, s.x + s.w, s.z + s.d, 0.7, (g, rnd) => {
        rr(g, P(s.x - 0.25), P(s.z - 0.25), P(s.w + 0.5), P(s.d + 0.5), P(0.9));
        g.fillStyle = shoreOf(th);
        g.fill();
        rr(g, P(s.x), P(s.z), P(s.w), P(s.d), P(0.7));
        g.fillStyle = th.water;
        g.fill();
        for (let i = 0; i < s.w * s.d * 0.2; i++) {
          const x = P(s.x + rnd() * s.w), y = P(s.z + rnd() * s.d);
          g.strokeStyle = 'rgba(255,255,255,0.35)';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(x, y, 6 + rnd() * 6, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
        }
      });
    }
    for (const d of world.decor) {
      if (d.kind !== 'pond') continue;
      const th = themeAt(world, d.x, d.z);
      box(d.x - d.rx, d.z - d.rz, d.x + d.rx, d.z + d.rz, 0.7, (g, rnd) => {
        ellipse(g, P(d.x), P(d.z), P(d.rx + 0.45), P(d.rz + 0.45));
        g.fillStyle = shoreOf(th);
        g.fill();
        ellipse(g, P(d.x), P(d.z), P(d.rx), P(d.rz));
        g.fillStyle = shade(th.water, -0.1);
        g.fill();
        ellipse(g, P(d.x - d.rx * 0.08), P(d.z - d.rz * 0.1), P(d.rx * 0.85), P(d.rz * 0.8));
        g.fillStyle = th.water;
        g.fill();
        for (let i = 0; i < 10; i++) {
          const a = rnd() * Math.PI * 2, r = rnd() * 0.7;
          const x = P(d.x + Math.cos(a) * d.rx * r), y = P(d.z + Math.sin(a) * d.rz * r);
          if (th.tree !== 'pine' && rnd() < 0.5) {
            // lily pad
            g.beginPath();
            g.arc(x, y, P(0.3), 0.4, Math.PI * 2 - 0.2);
            g.lineTo(x, y);
            g.fillStyle = '#5fa04a';
            g.fill();
          } else {
            g.strokeStyle = 'rgba(255,255,255,0.4)';
            g.lineWidth = 2;
            g.beginPath();
            g.arc(x, y, 8, Math.PI * 1.1, Math.PI * 1.9);
            g.stroke();
          }
        }
      });
    }
    // bridges and docks over water
    for (const d of world.decor) {
      if (d.kind !== 'bridge' && d.kind !== 'dock') continue;
      box(d.x, d.z, d.x + d.w, d.z + d.d, 0.2, (g) => {
        rr(g, P(d.x), P(d.z), P(d.w), P(d.d), P(0.3));
        g.fillStyle = '#9a7048';
        g.fill();
        g.strokeStyle = '#6e4c30';
        g.lineWidth = 2;
        const horiz = d.w >= d.d;
        for (let k = 0; k <= (horiz ? d.w : d.d); k += 0.5) {
          g.beginPath();
          if (horiz) {
            g.moveTo(P(d.x + k), P(d.z));
            g.lineTo(P(d.x + k), P(d.z + d.d));
          } else {
            g.moveTo(P(d.x), P(d.z + k));
            g.lineTo(P(d.x + d.w), P(d.z + k));
          }
          g.stroke();
        }
      });
    }
    // soft ambient-occlusion shadows at the base of every solid
    for (const s of world.solids) {
      if (s.kind === 'water' || s.kind === 'tree' || s.low) continue;
      box(s.x - 0.15, s.z + 0.1, s.x + s.w + 0.15, s.z + s.d + 0.4, 0.1, (g) => {
        rr(g, P(s.x - 0.15), P(s.z + 0.1), P(s.w + 0.3), P(s.d + 0.3), P(0.4));
        g.fillStyle = 'rgba(20,20,30,0.18)';
        g.fill();
      });
    }
    this.rnd = null;
  }

  // the base colour under a tile: one fill, or where themes meet a blend sampled every half metre
  paintBase(g, tx, ty, w, h) {
    const world = this.world;
    const x0 = (tx * TILE) / PX, z0 = (ty * TILE) / PX;
    const one = uniformTheme(world, x0, z0, x0 + w / PX, z0 + h / PX);
    if (one) {
      g.fillStyle = one.ground;
      g.fillRect(0, 0, w, h);
      return;
    }
    // sample k sits on tile pixel k * SAMPLE; drawn at -SAMPLE/2 and stretched, sample centres land there
    const n = Math.ceil(TILE / SAMPLE) + 2;
    const small = document.createElement('canvas');
    small.width = small.height = n;
    const sg = small.getContext('2d');
    const img = sg.createImageData(n, n);
    const rgb = new Map();
    const parse = (hex) => {
      let v = rgb.get(hex);
      if (!v) rgb.set(hex, (v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))));
      return v;
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        let r = 0, gg = 0, b = 0;
        for (const [th, wt] of themeWeights(world, x0 + (i * SAMPLE) / PX, z0 + (j * SAMPLE) / PX)) {
          const c = parse(th.ground);
          r += c[0] * wt;
          gg += c[1] * wt;
          b += c[2] * wt;
        }
        const o = (j * n + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = gg;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    sg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(small, -SAMPLE / 2, -SAMPLE / 2, n * SAMPLE, n * SAMPLE);
  }

  // one tile as a canvas (TILE px square, smaller along the map's right and bottom edges)
  paintTile(tx, ty) {
    const t0 = performance.now();
    const c = document.createElement('canvas');
    c.width = Math.min(TILE, this.width - tx * TILE);
    c.height = Math.min(TILE, this.height - ty * TILE);
    const g = c.getContext('2d');
    this.paintBase(g, tx, ty, c.width, c.height);
    g.translate(-tx * TILE, -ty * TILE);
    g.lineCap = 'round';
    g.lineWidth = 2;
    for (const op of this.buckets[ty * this.tilesX + tx]) {
      if (typeof op === 'function') op(g);
      else op.draw(g, seeded(op.seed));
    }
    this.painted++;
    const ms = performance.now() - t0;
    this.paintMs += ms;
    this.paintMax = Math.max(this.paintMax, ms);
    return c;
  }
}

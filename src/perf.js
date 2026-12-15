// Frame-rate benchmark, only runs when Electron is launched with --perf (npm run perf).
// Plays the heaviest maps with a large horde and a minigun and reports frame times.
import { wait, shot, nearestZombie, pct, avg } from './harness/util.mjs';
import { autoAllocate } from './game/sim.js';
import { registerBigWorld, BIG_ID } from './harness/bigworld.js';

const SECONDS = 8; // measured per scene

const SCENES = [
  { map: 1, name: 'Harvest Farm (forest)', zoom: 1 },
  { map: 1, name: 'Harvest Farm zoomed out', zoom: 0.65 },
  { map: 4, name: 'Whiteout Station (forest)', zoom: 1 },
  { map: 2, name: 'Dead End Downtown', zoom: 1 },
  { map: 2, name: 'Downtown grenade spam', zoom: 1, grenades: true },
  { map: 3, name: 'Fort Ironside', zoom: 1 },
  { map: 5, name: 'Ground Zero', zoom: 1 },
  // the harness's 230 x 240 m world of four areas (see harness/bigworld.js)
  { map: BIG_ID, name: 'Big world (230 m, 4 areas)', zoom: 1 },
  // the camera sweeps across two area borders at 12 m/s: ground tiles paint on the fly, themes blend
  { map: BIG_ID, name: 'Big world sweep across borders, zoomed out', zoom: 0.65, sweep: [[40, 40], [12, 12]] },
  // the old Ground Zero's central lab (its spawn above is an empty corner), for a fair comparison
  { map: 5, name: 'Ground Zero: central lab', zoom: 1, sweep: [[64, 66], [0, 0]] },
  // the nine-area map: standing in Ground Zero, then Farmstead → Downtown → Ground Zero at 12 m/s.
  // Its Ground Zero runs twice: glows blended one by one at full size, then on the 1/4-size layer.
  { map: 6, name: 'Quarantine Zone: Ground Zero, full-size glows', zoom: 1, sweep: [[108, 112], [0, 0]], lightScale: 1 },
  { map: 6, name: 'Quarantine Zone: Ground Zero', zoom: 1, sweep: [[108, 112], [0, 0]] },
  { map: 6, name: 'Quarantine Zone sweep, zoomed out', zoom: 0.65, sweep: [[40, 180], [8.5, -8.5]] },
];

export async function runPerf(app, opts = {}) {
  app.smoke = true;
  const report = { ok: true, scenes: [] };
  try {
    app.profile.unlocked = 5;
    registerBigWorld();
    for (const sc of SCENES) {
      app.openLobby('solo');
      app.lobby.unlocked = BIG_ID;
      app.lobby.mapId = sc.map;
      app.lobby.mode = 'endless';
      const l0 = performance.now();
      app.lobbyStart(); // builds the world, paints the ground, starts the session
      const loadMs = Math.round(performance.now() - l0);
      await wait(300);
      app.closeIntro();
      const s = app.session;
      const g = s.game;
      const r = s.renderer;
      if (opts.vector) r.drawSolidCached = r.drawSolid; // compare against uncached prop drawing
      r.adaptQuality = () => {}; // measure at full quality
      r.zoom = sc.zoom;
      if (sc.lightScale) r.lightScale = sc.lightScale;
      g.setThreat(10);
      g.calmT = 1e9; // we spawn the horde ourselves
      const p = g.players[0];
      p.weapons[0] = g.makeWeapon('minigun', false, 3);
      const t0 = performance.now();
      s.input.sample = () => {
        p.hp = p.maxHp;
        p.invuln = 99;
        if (p.webPts > 0) autoAllocate(g, p, 'rook');
        const w = g.curWeapon(p);
        w.reserve = 999;
        const t = (performance.now() - t0) / 1000;
        const acts = {};
        if (sc.sweep) {
          const [[x, z], [vx, vz]] = sc.sweep;
          [p.x, p.z] = [x + vx * t, z + vz * t];
        }
        if (sc.grenades) {
          p.grenades = 3;
          if (t - (p.lastNade || 0) > 0.4) {
            p.lastNade = t;
            acts.grenade = true;
          }
        }
        const [best, bd] = nearestZombie(g, p);
        return {
          mx: Math.cos(t * 0.5), mz: Math.sin(t * 0.5), ax: best ? best.x : p.x + 3, az: best ? best.z : p.z,
          fire: !!best && bd < 18, use: false, acts,
        };
      };
      const keepHorde = setInterval(() => {
        while (g.zombies.length < 45) if (!g.spawnRegular()) break;
      }, 250);
      const deltas = [], work = [];
      let last = 0, measuring = false;
      const orig = s.frame.bind(s);
      s.frame = (now) => {
        if (measuring && last) deltas.push(now - last);
        last = now;
        const a = performance.now();
        orig(now);
        if (measuring) work.push(performance.now() - a);
      };
      await wait(1500);
      measuring = true;
      await wait(SECONDS * 500);
      await shot(`perf-${app.profile.settings.graphics}-${SCENES.indexOf(sc)}-map${sc.map}`);
      await wait(SECONDS * 500);
      measuring = false;
      clearInterval(keepHorde);
      report.scenes.push({
        scene: sc.name + (opts.vector ? ' [uncached]' : ''),
        loadMs,
        avgFps: Math.round(1000 / avg(deltas)),
        low1Fps: Math.round(1000 / pct(deltas, 0.99)),
        p90Ms: +pct(deltas, 0.9).toFixed(1),
        over25: +((deltas.filter((d) => d > 25).length / Math.max(1, deltas.length)) * 100).toFixed(1) + '%',
        worstFrameMs: Math.round(Math.max(...deltas)),
        avgCpuMs: +avg(work).toFixed(1),
        p99CpuMs: +pct(work, 0.99).toFixed(1),
        zombies: g.zombies.length,
        // ground tiles painted this scene, their average and worst paint time, and how many are kept
        tiles: `${r.ground.painted} painted, avg ${(r.ground.paintMs / Math.max(1, r.ground.painted)).toFixed(1)} ms, worst ${r.ground.paintMax.toFixed(1)} ms, ${r.tiles.size} kept of ${r.tilesX * r.tilesY}`,
        quality: r.quality,
        canvas: `${r.canvas.width}x${r.canvas.height}`,
      });
      app.endSession();
      await wait(300);
    }
  } catch (err) {
    report.ok = false;
    report.error = String((err && err.stack) || err);
  }
  window.native.smokeDone(report);
}

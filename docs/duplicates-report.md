# Dead Ground — duplicate & redundant function report

Generated 2026-12-08 from 5 domain reviews of 663 functions.

Findings: 122 (HIGH 48, MEDIUM 41, LOW 33). Dead/redundant items: 36.

## HIGH confidence

### simulation

#### S01 — mulberry32 PRNG copied verbatim into music.js

- **Members:** `src/game/rng.js:1` mulberry32; `src/music.js:41` rng
- **Intent:** Seeded 32-bit mulberry32 PRNG returning floats in [0,1).
- **Differences:** Core generator is bit-identical (same constants 0x6d2b79f5, same imul/xor sequence). music.rng returns a bare function; mulberry32 adds .range/.int/.pick/.shuffle/.weighted. Same seed gives the same sequence, so swapping does not change music output. Sim determinism is not affected (music is client-only).
- **Recommendation:** Delete music.js rng; `import { mulberry32 as rng } from './game/rng.js'` (pure ESM, no DOM, safe in both builds).
- **Risk:** None (identical sequence).
- **Lines removable:** 9

#### S02 — rand / wrap / smooth (and pick, lerp, clamp01, exp-ease) duplicated between finale.js and trailer.js

- **Members:** `src/finale.js:19` rand; `src/trailer.js:53` rand; `src/finale.js:24` wrap; `src/trailer.js:54` wrap; `src/finale.js:22` smooth; `src/trailer.js:56` smooth; `src/trailer.js:55` ease; `src/finale.js:255` (inline 1 - Math.exp(-dt*k) in update); `src/finale.js:409` (inline 1 - Math.exp(-dt*2) in updateZombies)
- **Intent:** Cosmetic Math.random range helper, angle normalisation to [-pi,pi], smoothstep easing, frame-rate independent exponential ease.
- **Differences:** rand and wrap are character-identical. finale.smooth clamps its input via clamp01; trailer.smooth does not, but every trailer call (lines 625, 632) already passes Math.min(1, t>=0), so outputs are identical. trailer.ease(rate,dt) == the inline `1 - Math.exp(-dt*rate)` used twice in finale. Both use Math.random (non-deterministic) so no seeded-RNG impact.
- **Recommendation:** New pure module src/lib/mathx.js exporting rand(a,b), pick(arr), wrapAngle(a), smoothstep(t) (clamped version), lerp, clamp01, expEase(rate,dt). finale.js and trailer.js import it. Keep Math.random helpers out of src/game so the sim cannot accidentally use them.
- **Risk:** None.
- **Lines removable:** 6

#### S04 — sim.js defines r2 (round to 0.01) twice, plus a third inline copy

- **Members:** `src/game/sim.js:2590` r2 (objectiveView, escort branch); `src/game/sim.js:2611` r2 (snapshot); `src/game/sim.js:2573` inline Math.round(s.prog * 100) / 100 (objectiveView, activate)
- **Intent:** Quantise floats to 2 decimals for snapshots.
- **Differences:** Identical bodies. Note: also unrelated to physics.circleBlocked's local `r2 = r*r` (physics.js:52) and updateZombies' `r2` (sim.js:1599) which are squared radii, not this helper.
- **Recommendation:** Hoist `const r2 = (v) => Math.round(v * 100) / 100;` to module scope next to dist2; use it at all three sites.
- **Risk:** None (snapshot only, after simulation).
- **Lines removable:** 2

#### S08 — Seeded rng helpers (pick/int/range) re-inlined in sim.js

- **Members:** `src/game/rng.js:10` rng.range / rng.int / rng.pick; `src/game/sim.js:132` constructor movesAt: 4 + Math.floor(rng()*5); `src/game/sim.js:133` constructor box.spot: Math.floor(rng()*n); `src/game/sim.js:659` killZombie kinds[Math.floor(rng()*len)]; `src/game/sim.js:1316` updateBox next spot; `src/game/sim.js:1320` updateBox movesAt (dup of line 132); `src/game/sim.js:1376` openContainer cash amount; `src/game/sim.js:1526` pickSpawnPoint cands[Math.floor(rng()*len)]; `src/game/sim.js:2034` mirror spots[Math.floor(rng()*len)]
- **Intent:** Draw a random index/element/integer from the game's seeded rng.
- **Differences:** rng.pick(arr) and rng.int(lo,hi) are bit-identical to the inline forms (Math.floor(0 + x) == Math.floor(x); floor(4 + r*5) never rounds up for mulberry32 outputs), one rng() call each, so seeded results are unchanged. CAUTION: replacing `lo + rng()*span` (about 15 sites, e.g. 0.7 + rng()*0.6 at 1471, 0.8 + rng()*0.4 at 2110) with rng.range(lo,hi) is NOT safe: hi-lo is recomputed in floating point (1.3-0.7 = 0.6000000000000001), which changes values and could shift seeded test outcomes.
- **Recommendation:** Use this.rng.pick(...) at 659/1526/2034, this.rng.int(0, n-1) at 133/1316, this.rng.int(4, 8) at 132/1320 (and give 4..8 a named constant), this.rng.int(0,4) at 1376. Leave `lo + rng()*span` inline, or add rng.span(lo, span) = lo + rng()*span which is bit-identical.
- **Risk:** None for pick/int; seeded drift if rng.range is used for non-exact spans.
- **Lines removable:** 0

#### S09 — Airstrike and Iron General barrage: same disc-scatter strike scheduling

- **Members:** `src/game/sim.js:866` Game.airstrike; `src/game/sim.js:1994` bossThink 'barrage' branch
- **Intent:** Emit a 'strike' telegraph and queue N delayed explosions uniformly scattered in a disc around a point.
- **Differences:** Both draw a = rng()*2PI then r = sqrt(rng())*R per shell (identical RNG order). airstrike: t = 1.0 + i*0.16, dmg from stats, r = st.radius, pid + napalm, telegraph r = spread+radius, target clamped to 28m toward cursor. barrage: per player within 32m, 4 shells, t = 1.3 + i*0.22, dmg 32, r 2.2, enemy:true, telegraph r 4.
- **Recommendation:** Game.scheduleStrikes(cx, cz, spread, count, t0, tStep, props) used by both (props merged into each strike). Keeps the a-then-r draw order.
- **Risk:** None if draw order kept.
- **Lines removable:** 5

#### S10 — Random free spot on a ring around a point (teleport / mirror / eggs / phase / trailer openSpot)

- **Members:** `src/game/sim.js:1853` specialThink phase teleport (1 try); `src/game/sim.js:2014` bossThink 'eggs' (6 tries per egg); `src/game/sim.js:2028` bossThink 'mirror' (24 tries, want 3); `src/game/sim.js:2051` bossThink 'teleport' (12 tries); `src/trailer.js:364` openSpot (30 tries, Math.random)
- **Intent:** Sample angle + radius around a centre until a spot passes circleBlocked (plus extra predicates).
- **Differences:** Sim: a = rng()*2PI then r = rMin + rng()*span, identical draw order everywhere; predicates differ: phase adds hasLOS + structBetween, mirror adds structBetween + 3m spacing and collects up to 3, teleport adds structBetween, eggs only circleBlocked(0.6). Radii: phase TELEPORT_MIN+[0,2], mirror/teleport TELEPORT_MIN+1+[0,3], eggs z.r+1.5+[0,3]. trailer.openSpot uses Math.random, r = d*rand(0.8,1.2), checks field.distAt < 1e6, returns centre on failure.
- **Recommendation:** Game.ringSpots(cx, cz, rMin, rSpan, tries, want, accept) -> array (draws exactly 2 rng values per try, stops when want reached) in sim.js; trailer may keep openSpot or call a pure physics-level version taking an rnd function. Mirror must keep the single shared 24-try budget (not 3 separate calls) or RNG consumption changes.
- **Risk:** None if try budgets and predicate order are preserved; otherwise seeded drift.
- **Lines removable:** 15

#### S11 — Clamp-toward-cursor aim and ballistic launch velocity repeated (lob gun, grenade, airstrike, boss rock)

- **Members:** `src/game/sim.js:471` fireWeapon lob branch; `src/game/sim.js:685` throwGrenade; `src/game/sim.js:867` airstrike target clamp; `src/game/sim.js:1940` bossThink 'throw' (rock)
- **Intent:** Vector from origin to aim point, length clamped to [min,max]; then vx = dx/T, vz = dz/T, vy = (0.5*g*T^2 - y0)/T so the arc lands there.
- **Differences:** lob: origin = muzzle (ox,oz), clamp [2, ws.range], T = 0.35 + dd*0.025, g 24, y0 1.1. grenade: origin p.x/p.z, clamp [3,15], T = 0.55 + dd*0.035, g 22, y0 1.2. airstrike: clamp max 28 only, no min. rock: no clamp, target jittered by rng, T 1.1, g 20, y0 3. All use `hypot || 1` guard. No RNG in the shared part.
- **Recommendation:** Pure helpers in physics.js (or mathutil.js): aimClamp(ox, oz, tx, tz, min, max) -> {dx, dz, dd}; lobVelocity(dx, dz, T, g, y0) -> {vx, vy, vz}.
- **Risk:** None (same arithmetic order).
- **Lines removable:** 10

#### S12 — Damage-over-time to players duplicated (burn vs acid/fire hazards), both bypass hurtPlayer

- **Members:** `src/game/sim.js:358` updatePlayer burn tick; `src/game/sim.js:2280` updateHazards acid/fire tick; `src/game/sim.js:1235` hurtPlayer (the main path)
- **Intent:** Apply dps*dt to a player, mark lastHurt, and route a lethal tick through hurtPlayer to handle downing.
- **Differences:** Both blocks are identical: `if (p.invuln <= 0) { p.hp -= dps*dt; p.lastHurt = time; if (p.hp <= 0) hurtPlayer(p, 1); }`. Versus hurtPlayer they skip the Aegis shield and emit no 'hurt' event (probably intentional to avoid event spam, but shield not absorbing DoT may be accidental).
- **Recommendation:** Game.tickPlayerDamage(p, amount) used by both; decide explicitly whether shields absorb DoT (changing that alters balance/tests).
- **Risk:** None for pure extraction; balance change if shield handling is unified.
- **Lines removable:** 5

#### S14 — 'Can this zombie be hit yet' predicate repeated with inconsistent thresholds

- **Members:** `src/game/sim.js:492` fireWeapon flame (t > 0.8); `src/game/sim.js:513` hitscan (t > 0.9); `src/game/sim.js:534` chainLightning first target (0.8); `src/game/sim.js:563` chainLightning hop (0.8); `src/game/sim.js:911` turret targeting (0.8); `src/game/sim.js:2225` player projectile hit (0.8); `src/trailer.js:93` Survivor.pickTarget (any 'rise')
- **Intent:** Skip zombies still mostly underground while rising.
- **Differences:** hitscan uses 0.9 while all others use 0.8. doMelee (670), explode (588), heal/napalm zones (2297/2299) have no check at all (rising zombies can be knifed/blown up). Trailer bots skip any rising zombie.
- **Recommendation:** const hittable = (z, grace = 0.8) => !(z.state === 'rise' && z.t > grace); pass 0.9 at hitscan to keep behaviour, or unify deliberately.
- **Risk:** None if thresholds passed through; unifying 0.9->0.8 changes bullet hits on rising zombies (seeded tests).
- **Lines removable:** 0

#### S16 — Ammo refill logic duplicated (restock vs collectSupply vs maxammo vs giveWeapon/forge)

- **Members:** `src/game/sim.js:857` Game.restock; `src/game/sim.js:1413` collectSupply 'ammo' branch; `src/game/sim.js:1437` applyPowerup maxammo; `src/game/sim.js:1205` giveWeapon same-gun refill; `src/game/sim.js:1105` forge act refill; `src/game/sim.js:1218` giveWeapon reserve top-up (redundant expression)
- **Intent:** Top a player's weapons up toward their wstat maxima.
- **Differences:** collectSupply ammo == restock(p, 0.5, false) exactly. maxammo `w.reserve = wstat.reserve` == restock(q, 1) (min(st, r + ceil(st)) = st for r >= 0). giveWeapon/forge set mag and reserve to max == refill(p, w). Line 1218 `Math.min(st.reserve, Math.max(nw.reserve, st.reserve))` always equals st.reserve.
- **Recommendation:** Keep restock(q, frac, mags); add refill(p, w); replace 1413-1417 with this.restock(p, 0.5); simplify 1218 to `nw.reserve = st.reserve`.
- **Risk:** None.
- **Lines removable:** 8

#### S17 — Grenade top-up clamp repeated; maxGrenades(p) ignores p

- **Members:** `src/game/sim.js:255` Game.maxGrenades; `src/game/sim.js:299` pickBoon grenadier (uses MAX_GRENADES directly); `src/game/sim.js:848` grabSupply; `src/game/sim.js:1423` collectSupply grenade; `src/game/sim.js:1438` applyPowerup maxammo; `src/game/sim.js:1494` startWave
- **Intent:** p.grenades = min(cap, p.grenades + n).
- **Differences:** pickBoon bypasses maxGrenades and reads the constant; maxGrenades(p) returns MAX_GRENADES regardless of p (callers in test? none). maxammo uses max(...) (fill) instead of +n.
- **Recommendation:** Game.addGrenades(p, n) = Math.min(MAX_GRENADES, p.grenades + n); inline maxGrenades as MAX_GRENADES (or keep it only if per-player caps are planned).
- **Risk:** None.
- **Lines removable:** 4

#### S19 — Entity lookups re-inlined: player by id, structure at cell, regular-zombie count

- **Members:** `src/game/sim.js:260` players.find(id) - setInput; `src/game/sim.js:598` players.find(id) - damageZombie; `src/game/sim.js:1298` players.find(id) - updateBox (x2, 1304); `src/game/sim.js:2290` players.find(id) - heal follow; `src/game/sim.js:2492` players.find(id) - deliver (also 2581); `src/game/sim.js:1764` attackStructAhead sgrid->struct; `src/game/sim.js:1795` structBetween sgrid->struct; `src/game/sim.js:1893` boss charge smash sgrid->struct (no bounds check); `src/game/sim.js:2255` enemy projectile sgrid->struct; `src/game/sim.js:1457` regular count (also 1469, 1474, 2619)
- **Intent:** Find player by id; find the structure occupying a cell; count non-boss zombies.
- **Differences:** Charge smash (1893) indexes sgrid without a bounds check (can read the neighbouring row at x=-1/W; harmless because border cells can never hold structures). updateWaves 1474 uses some() instead of count.
- **Recommendation:** playerById(id), structAt(cx, cz) (with bounds check), regularCount() on Game.
- **Risk:** None.
- **Lines removable:** 8

#### S20 — physics.bulletBlocked / cellBlocked logic re-implemented inside sim.js

- **Members:** `src/game/physics.js:12` bulletBlocked; `src/game/physics.js:6` cellBlocked; `src/game/sim.js:2193` updateProjectiles hitWall; `src/game/sim.js:1977` bossThink 'bile' wall stop; `src/game/sim.js:749` cellFreeForStruct
- **Intent:** Is a grid cell a bullet-blocking wall/door (or out of bounds) / blocked for movement.
- **Differences:** updateProjectiles: OOB -> 1, then v===1||v===2 -> exactly bulletBlocked(world,cx,cz) (&& pr.y < 3.5 stays). bile: OOB break, v 1/2 break -> exactly bulletBlocked. cellFreeForStruct line 753 `grid[i] !== 0 || sgrid[i] !== 0` == cellBlocked(world, sgrid, cx, cz) (interior check at 751 stays). Bounds-check idiom also repeated in flowfield.js (82, 104, 125, 133, 138) and mapgen inb.
- **Recommendation:** Import bulletBlocked/cellBlocked into sim.js and use them; optionally add inBounds(world, cx, cz) to physics.js for flowfield.
- **Risk:** None.
- **Lines removable:** 6

#### S21 — Story item pickup literal x4 and shockwave ring hazard literal x2

- **Members:** `src/game/sim.js:2358` beginStep collect; `src/game/sim.js:2387` beginStep deliver; `src/game/sim.js:2496` updateStory deliver drop; `src/game/sim.js:2541` updateStory boss drop; `src/game/sim.js:1876` bossThink enrage ring; `src/game/sim.js:2062` bossThink shockwave ring
- **Intent:** Push { id: nextId++, kind:'item', item, label, x, z } / identical expanding-ring hazard.
- **Differences:** Item literals identical except source of item/label/x/z. Ring literals are byte-identical (r 0.5, maxR 15, speed 9, t 2, dmg 30).
- **Recommendation:** Game.dropItem(item, label, x, z) and Game.shockwave(x, z). nextId increments in the same order.
- **Risk:** None.
- **Lines removable:** 4

#### S22 — killZombie re-implements removeZombie

- **Members:** `src/game/sim.js:623` killZombie (lines 624-626); `src/game/sim.js:2143` removeZombie
- **Intent:** Mark dead and splice out of this.zombies.
- **Differences:** killZombie adds the `if (z.dead) return` guard before; removeZombie has none.
- **Recommendation:** killZombie: `if (z.dead) return; this.removeZombie(z);`.
- **Risk:** None.
- **Lines removable:** 2

### tests

#### T1 — wait(ms) promise sleep defined 4x in renderer harnesses

- **Members:** `src/perf.js:3` wait; `src/smoke.js:12` wait; `src/stresslive.js:7` wait; `src/trailer.js:9` wait
- **Intent:** Promise that resolves after ms milliseconds.
- **Differences:** None; byte-identical one-liners `(ms) => new Promise((r) => setTimeout(r, ms))`. No other wait/sleep exists in src (grep for `const wait`/`sleep` only hits unrelated locals in bugreport.js/main.js).
- **Recommendation:** New src/harness/util.js exporting `wait(ms)` (plus until, check-report, stats below); import in all four.
- **Risk:** None.
- **Lines removable:** 3

#### T2 — Pass/fail report check() and shot() duplicated in renderer harnesses (incl. twice inside smoke.js)

- **Members:** `src/smoke.js:43` check (runSmoke); `src/smoke.js:558` check (runCrashTest); `src/stresslive.js:63` check (runStress); `src/smoke.js:42` shot (runSmoke); `src/smoke.js:568` shot (runCrashTest)
- **Intent:** Record a named boolean in report.checks and flip report.ok on failure; take a named screenshot via window.native.smokeShot.
- **Differences:** check: identical bodies (`report.checks[k]=!!v; if(!v) report.ok=false`), only param names differ. shot: identical closures `(n) => window.native.smokeShot(n)`; perf.js:88 calls window.native.smokeShot directly.
- **Recommendation:** src/harness/util.js: `export const shot = (n) => window.native.smokeShot(n)` at module scope; `export function reporter(extra = {}) { const report = { ok: true, errors: [], checks: {}, ...extra }; report.check = (k, v) => { report.checks[k] = !!v; if (!v) report.ok = false; }; return report; }` (or return [report, check] to keep report JSON clean, since smokeDone JSON-serialises it).
- **Risk:** Low. Don't attach check as an enumerable prop of report if it is JSON.stringified (functions are dropped by JSON anyway, so harmless).
- **Lines removable:** 10

#### T3 — Node test check()/PASS-FAIL printing + summary/exit duplicated across all 4 test files

- **Members:** `test/coopstress.mjs:9` check; `test/featuretest.mjs:6` check; `test/simtest.mjs:59` inline `if (!ok) failures++; console.log(PASS/FAIL...)` (x4: 59-62, 87-89, 112-114, 127-129); `test/bosstest.mjs:46` inline PASS/FAIL (178-180 in file numbering: lines 46-48); `test/simtest.mjs:131` summary + process.exit; `test/bosstest.mjs:54` summary + process.exit; `test/coopstress.mjs:426` summary + process.exit; `test/featuretest.mjs:508` summary + process.exit
- **Intent:** Count failures, print `PASS|FAIL name (info)`, and at the end print a summary and exit non-zero on failure.
- **Differences:** coopstress pads info with two spaces `'  ('`, featuretest one `' ('`. simtest summary says `N FAILURES`, the others `N FAILED`. simtest/bosstest build the line themselves (padEnd columns) and also count thrown exceptions as failures. Each file redeclares `const DT = 1 / 60` and `let failures = 0`.
- **Recommendation:** test/helpers.mjs: `export const DT = 1/60; let failures = 0; export function check(name, ok, info = '') {...}; export function fail(name, err) {...}; export function done() { console.log(failures ? `${failures} FAILED` : 'ALL PASSED'); process.exit(failures ? 1 : 0); }`. simtest/bosstest call check(name, ok, details).
- **Risk:** Cosmetic output change only (column padding / FAILURES wording). Nothing parses Node test output (release.yml just runs `npm test` and uses exit codes).
- **Lines removable:** 20

#### T4 — Bot AI 'aim at nearest zombie, wander, fire in range, random ability/grenade' reimplemented 5x

- **Members:** `src/smoke.js:14` botInput; `src/stresslive.js:40` teamBot; `src/perf.js:47` inline s.input.sample closure in runPerf; `test/coopstress.mjs:23` bot; `test/simtest.mjs:8` bot
- **Intent:** Produce a player input that aims/fires at the nearest zombie, moves a bit, and occasionally uses ability/grenade/melee.
- **Differences:** smoke.botInput: looks player up by id, circular wander cos/sin(t*0.7)*0.6, fire<22, ability 0.004, grenade 0.003; returns input. stresslive.teamBot: same as smoke but phase +me.id, rate 0.6, grenade 0.002, adds `sprint`, and a revive-first branch; takes abstract data (me, P[{id,x,z,s}], Z[[x,z]]) because guests only have snapshots. perf inline: same as smoke but wander rate 0.5 amplitude 1, fire<18, deterministic grenade spam every 0.4s when sc.grenades, plus cheats (hp/invuln/reserve/pickBoon). coopstress.bot: revive-first branch (like teamBot, threshold 1.5 vs 1.2, no sprint), no wander, back-off when <4, fire<22, ability 0.02 grenade 0.004 melee 0.01; reads g.players/g.zombies. simtest.bot: no wander, fire<25, god mode (invuln, ammo, teleports to objective markers, holds use), random ability/grenade/melee/usePress/swap; calls g.setInput itself instead of returning. trailer.js Survivor is intentionally different (see T13).
- **Recommendation:** src/game/bot.js (pure, no DOM; re-export from src/game/sim.js so dist/sim.mjs carries it): `export function nearest(list, x, z, xy = (o) => [o.x, o.z])` and `export function botInput(me, players, zombies, t, o = {})` where me={id,x,z}, players=[{id,x,z,down}], zombies=[[x,z]] and o={range:22, wander:0.6|0, wanderRate:0.7, phase:0, revive:true, reviveDist:1.2, backoff:0, rates:{ability,grenade,melee,usePress,swap}}. stresslive.teamBot becomes the canonical implementation; smoke/perf call it with revive:false; coopstress with wander:0, backoff:4; simtest keeps its god-mode objective/teleport block as a wrapper around botInput. Adapters convert g.players/g.zombies or snapshot P/Z into the abstract shape (teamBot already does this at stresslive.js:123 and :222).
- **Risk:** Medium: bots are random-driven so results are not deterministic anyway, but thresholds (fire range 18/22/25, revive distance, random rates) affect test coverage and perf numbers; keep per-call options equal to today's values. coopstress 'lone survivor revives' check depends on the revive branch.
- **Lines removable:** 60

#### T5 — 'Make a Game with N players' setup duplicated across Node tests

- **Members:** `test/coopstress.mjs:14` team; `test/featuretest.mjs:12` quiet; `test/featuretest.mjs:412` story (local arrow); `test/simtest.mjs:43` players construction inside run(); `test/bosstest.mjs:16` inline players + new Game; `test/featuretest.mjs:207` inline new Game (also 240, 324, 485); `test/simtest.mjs:78` inline new Game (also 93, 119); `test/coopstress.mjs:333` inline solo new Game
- **Intent:** Construct a sim Game for a map/mode/seed with a list of characters at a level.
- **Differences:** Defaults differ: seed (team 7, quiet 5, simtest 1234/9/3/4, bosstest 99), level (team 5, quiet 3, simtest 3), names ('P'+i vs 'Bot'+i vs letters), mode (team/quiet endless). quiet additionally sets wave=5 and waveT=1e9 (no waves). Some inline calls omit unlockedMap:5 (simtest 78/93/119, coopstress 333). Character lists: CHARS constant in coopstress duplicates the chars array in simtest:43.
- **Recommendation:** test/helpers.mjs: `export const CHARS = ['brick','sparks','doc','rook','volt','mags']; export function makeGame({ mapId = 1, mode = 'endless', seed = 7, chars = ['brick'], level = 3, names, unlockedMap = 5, quiet = false } = {})` returning the Game (quiet => wave=5, waveT=1e9). Callers pass their current seed/level explicitly.
- **Risk:** Low if each call passes its existing seed/level/unlockedMap; seeds drive map loot/spawn rng so must be preserved to avoid flipping pass/fail on borderline checks.
- **Lines removable:** 25

#### T6 — 'Step the sim N ticks feeding inputs' loops: coopstress.step vs featuretest.run vs simtest/bosstest inline loops

- **Members:** `test/coopstress.mjs:44` step; `test/featuretest.mjs:21` run; `test/simtest.mjs:52` inline loop in run(); `test/bosstest.mjs:25` inline loop; `test/coopstress.mjs:71` inline revive loops (also 91, 107, 113, 184, 191, 265, 301, 358, 400); `test/featuretest.mjs:155` inline loops (also 256, 291)
- **Intent:** For each tick: set every player's input, g.update(DT), drain events; repeat for a duration or until a condition.
- **Differences:** step(g, n, input(g,p), keepAlive): tick count, stops on g.result, always sets reserve=999 and optionally hp=maxHp, discards events. run(g, seconds, input(p,i)): seconds, no result stop, no cheats, returns collected events. simtest loop: also samples maxZ and snapshot size. Many inline loops exist only because they need a per-tick condition (`while a.state==='down' && t<600`) or to drive just one player.
- **Recommendation:** test/helpers.mjs: `export function tick(g, { ticks, seconds, input = (g, p, i) => idle(p), until, keepAlive = false, ammo = false, onTick } = {})` returning { events, ticks }. Replaces step/run and most inline loops (`until: () => a.state !== 'down'`). Note input signature unification ((g,p) vs (p,i)) -> use (p, i, g).
- **Risk:** Medium-low: step() silently gives infinite ammo to every caller today, run() does not; a merged helper must keep those as explicit flags or test outcomes (e.g. featuretest reserve checks for Mags bags) change.
- **Lines removable:** 60

#### T7 — idle(p, extra) neutral input builder in two Node tests

- **Members:** `test/coopstress.mjs:20` idle; `test/featuretest.mjs:20` idle
- **Intent:** Build a no-op input aimed 5 units to +x, merged with overrides.
- **Differences:** coopstress also sets sprint:false; otherwise identical. Similar inline literals: stresslive.js:122/221 `{mx:0,mz:0,ax:0,az:0,fire:false,acts:{}}`, smoke.js:327, simtest:105/125.
- **Recommendation:** test/helpers.mjs `export const idle = (p, extra = {}) => ({ mx: 0, mz: 0, ax: p.x + 5, az: p.z, fire: false, sprint: false, use: false, acts: {}, ...extra })`. (If T4's src/game/bot.js is adopted, export idle from there so the renderer harnesses can share it.)
- **Risk:** None (sprint:false is the sim default).
- **Lines removable:** 1

#### T8 — Percentile/average helpers: pct x3, avg reduce x6

- **Members:** `src/perf.js:15` pct; `src/stresslive.js:173` pct; `test/coopstress.mjs:419` pct; `test/coopstress.mjs:420` avg; `src/stresslive.js:33` inline avg in frameMeter.stats (also 174, 175); `src/perf.js:92` inline avg (also 101)
- **Intent:** Sorted-copy percentile and arithmetic mean of a numeric sample array.
- **Differences:** perf.pct clamps index to length-1 and returns 0 for empty; stresslive.pct returns 0 for empty but no clamp (q<1 so index never overflows unless empty); coopstress.pct neither (undefined on empty). perf avg divides by max(1,len); stresslive/coopstress divide by len (NaN on empty). stresslive.frameMeter.stats also inlines a p95 lookup.
- **Recommendation:** Single `pct(arr, q)` (perf.js version, the safest) and `avg(arr)` (max(1,len)) in a pure module reachable from both sides, e.g. src/game/stats.js re-exported via sim.js for Node, or duplicated once into test/helpers.mjs if you don't want test utilities in the sim bundle.
- **Risk:** Negligible; perf.js semantics are a superset.
- **Lines removable:** 8

#### T14 — scripts/run.js and scripts/stress.js both spawn Electron with ELECTRON_RUN_AS_NODE stripped

- **Members:** `scripts/run.js:6` env clean + spawn(electron, ['.', ...args]); `scripts/stress.js:7` env clean + spawn(electron, ['.', '--stress='+role])
- **Intent:** Launch the Electron app from the repo root with a clean environment and extra CLI flags.
- **Differences:** run.js inherits stdio and forwards the exit code; stress.js pipes stdout to scrape the `SMOKE REPORT {json}` line printed by electron/main.js:169 (an implicit cross-file protocol).
- **Recommendation:** scripts/launch.js `module.exports = function launch(args, opts = {}) { const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; return spawn(require('electron'), ['.', ...args], { env, cwd: path.join(__dirname, '..'), ...opts }); }`; run.js becomes 3 lines; stress.js uses launch(['--stress='+role], { stdio: ['ignore','pipe','pipe'] }). Export the 'SMOKE REPORT' marker as a constant shared by electron/main.js and stress.js.
- **Risk:** Low.
- **Lines removable:** 6

### app

#### APP-03 — Copy-to-clipboard with native/browser fallback + toast written twice

- **Members:** `src/main.js:79` init: #error-copy click handler; `src/main.js:571` App.copyCode
- **Intent:** Copy text via window.native.copyText (Electron clipboard IPC) or navigator.clipboard, then toast a confirmation.
- **Differences:** Only the text and the toast message differ ('Error copied' vs 'Code copied: ' + code). Neither handles rejection.
- **Recommendation:** Add `App.copy(text, msg)` in src/main.js (or `copyText(text)` in a small src/platform.js adapter, see APP-10) and call it from both; copyCode becomes a 2-liner.
- **Risk:** None.
- **Lines removable:** 3

#### APP-04 — Safe JSON file read repeated three times in electron/main.js (profile:load, savedFullscreen, crash:take)

- **Members:** `electron/main.js:49` savedFullscreen; `electron/main.js:100` ipcMain 'profile:load'; `electron/main.js:155` ipcMain 'crash:take'
- **Intent:** try { JSON.parse(fs.readFileSync(file,'utf8')) } catch { fallback }.
- **Differences:** savedFullscreen falls back to true and derives a boolean; crash:take also unlinks the file after reading; profile:load returns null. (Renderer-side analogues - net.js parse(), relay.js inline try/JSON.parse - live in different runtimes; leave them.)
- **Recommendation:** Add `function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }` in electron/main.js; profile:load => readJson(profilePath()); savedFullscreen => `const s = (readJson(profilePath()) || {}).settings || {}`; crash:take => `const info = readJson(crashPath()); if (info) try { fs.unlinkSync(crashPath()) } catch {} return info;`. Similarly `writeFileIn(dir, name, data)` could fold the mkdirSync+writeFileSync pairs in profile:save, smoke:shot and trailer:save.
- **Risk:** Low. Note crash:take today returns null if unlink fails (inside the same try); with the refactor it would still return the crash info - arguably better, but could re-report the same crash next launch if unlink keeps failing.
- **Lines removable:** 8

#### APP-06 — show('lobby') is always followed by a manual renderLobby() (6 sites) although show() already renders every other screen

- **Members:** `src/main.js:99` App.show; `src/main.js:545` openLobby; `src/main.js:601` joinGame; `src/main.js:836` onClientMsg toLobby; `src/main.js:909` quitToMenu host branch; `src/main.js:986` onGameEnd 'Back to Lobby' button; `src/main.js:1028` toLobby
- **Intent:** Switch to the lobby screen and render it.
- **Differences:** None - every call site pairs the two. show() special-cases main/chars/settings/howto/bugs but not lobby.
- **Recommendation:** Add `if (name === 'lobby') this.renderLobby();` to App.show and delete the 6 trailing renderLobby() calls. renderLobby already no-ops when !this.lobby. Bonus: onGameEnd's `this.show(this.screen)` after the finale would then also re-render the lobby.
- **Risk:** Very low.
- **Lines removable:** 6

#### APP-07 — leaveLobby vs onDisconnected; quitToMenu host branch vs toLobby

- **Members:** `src/main.js:611` App.leaveLobby; `src/main.js:621` App.onDisconnected; `src/main.js:901` App.quitToMenu (host branch 905-910); `src/main.js:1019` App.toLobby
- **Intent:** (a) tear down session+net+lobby and go to main menu; (b) host sends everyone back to the lobby with ready flags cleared.
- **Differences:** (a) onDisconnected additionally hides #overlay-pause and #overlay-intro and toasts the reason; otherwise identical to leaveLobby. (b) toLobby also raises lobby.unlocked from the profile and refreshes the host's own level, and sends 'toLobby' before the lobby broadcast (quitToMenu sends after) - order is harmless since clients render on 'toLobby'.
- **Recommendation:** onDisconnected(reason) { leaveLobby(); toast(reason) } with leaveLobby hiding the two overlays itself. quitToMenu: `if (role === 'host') this.toLobby(); else if (role === 'client') this.leaveLobby(); else this.show('main');`.
- **Risk:** Low: quitToMenu host path would now also bump lobby.unlocked/host level (which is desirable and matches the end-screen 'Lobby' button).
- **Lines removable:** 9

#### APP-08 — broadcastLobby()+renderLobby() pair repeated after every host-side lobby mutation

- **Members:** `src/main.js:636` setMode; `src/main.js:644` selectMap; `src/main.js:654` selectChar (host branch); `src/main.js:775` onHostMsg join/leave/char/ready (4 sites)
- **Intent:** Push the changed lobby to guests and redraw it locally.
- **Differences:** leave renders only when !this.session; setMode/selectMap also clearReady() first; char/ready branches in onHostMsg share the same 'find player by msg.from, mutate, sync' shape.
- **Recommendation:** `syncLobby({ unready = false } = {}) { if (unready) this.clearReady(); this.broadcastLobby(); if (!this.session) this.renderLobby(); }` in src/main.js; also a `lobbyPlayer(id)` getter for the 8 `this.lobby.players.find((q) => q.id === X)` lookups (lines 662, 673, 727, 793, 803, 812, 927, 1026).
- **Risk:** Very low (renderLobby during a session is currently skipped only in the leave branch; others run while !session anyway because they are guarded).
- **Lines removable:** 8

#### APP-09 — Untrusted lobby input sanitisation (name, level, char) repeated with magic numbers

- **Members:** `src/main.js:251` bindSettings #set-name change: trim().slice(0,16) || 'Survivor'; `src/main.js:580` joinGame name: trim().slice(0,16) || 'Survivor'; `src/main.js:787` onHostMsg join: String(d.name||'Survivor').slice(0,16), Math.max(1, Math.min(5, d.level|0||1)); `src/main.js:807` onHostMsg char: Math.max(1, Math.min(5, d.level|0||1))
- **Intent:** Clamp a player name to 16 chars with a 'Survivor' fallback and a level to 1..MAX_LEVEL.
- **Differences:** Host path does not trim and can produce an empty name if d.name is whitespace; level clamp hard-codes 5 instead of MAX_LEVEL (imported in main.js already). Related magic 5s for map count: Math.min(p.unlocked, 5), '/5', m.id === 5, m.id < 5 (MAPS.length).
- **Recommendation:** `const cleanName = (s) => String(s || '').trim().slice(0, 16) || 'Survivor'` and `const clampLevel = (n) => Math.max(1, Math.min(MAX_LEVEL, n | 0 || 1))` at top of src/main.js (or in profile.js next to upgradeCost).
- **Risk:** None (trim on host side is a tightening).
- **Lines removable:** 3

#### APP-10 — Upgrade affordability + upgrade button markup duplicated between the Upgrades screen and the lobby panel

- **Members:** `src/main.js:501` renderUpgrades; `src/main.js:523` buyUpgrade; `src/main.js:739` renderLobby (#lobby-upgrade block)
- **Intent:** Compute cost = upgradeCost(level), can = cost !== null && salvage >= cost, and render a button 'MAX LEVEL' / 'Upgrade — ⚙ cost' that is .big when affordable and disabled otherwise.
- **Differences:** Lobby button has id='lobby-up'; Upgrades buttons carry data-up=id. Character card markup (portrait img, name, role, ability, 'Level x/MAX_LEVEL') is also similar between renderUpgrades and the #char-pick cards (LOW, different layouts).
- **Recommendation:** In src/main.js: `upgradeState(id) -> { lvl, cost, can }` (or extend profile.js `upgradeCost` with `canUpgrade(profile, id)`), and `upgradeButton(cost, can, attrs)` returning the button HTML; use from both renderers and from buyUpgrade.
- **Risk:** None.
- **Lines removable:** 5

#### APP-12 — Hud: restart-CSS-animation trick x3 and revive marker drawn twice in drawMap

- **Members:** `src/hud.js:235` handleEvents 'nuke' (flash); `src/hud.js:244` handleEvents 'wave' (roundNum pulse); `src/hud.js:279` update (msg show); `src/hud.js:491` drawMap edge revive icon; `src/hud.js:508` drawMap in-view revive icon
- **Intent:** (a) remove class, force reflow (void el.offsetWidth), re-add class; (b) draw the red ring + cross revive marker.
- **Differences:** (b) sizes differ: ring blink?8:6 with 8x3 cross at an offset point vs ring blink?10:7 with 10x3 cross at the mark.
- **Recommendation:** `const restartAnim = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }` and `reviveIcon(g, x, y, r, arm)` as module-level helpers in src/hud.js.
- **Risk:** None if the sizes are passed through.
- **Lines removable:** 10

#### APP-13 — `wait(ms)` sleep helper defined in four renderer test drivers; percentile/frame-stat code in three

- **Members:** `src/perf.js:3` wait; `src/smoke.js:12` wait; `src/stresslive.js:7` wait; `src/trailer.js:9` wait; `src/perf.js:15` pct; `src/stresslive.js:173` pct (inline); `test/coopstress.mjs:419` pct (inline); `src/stresslive.js:14` frameMeter().stats (avgFps / p95 / worst)
- **Intent:** Promise sleep; sorted-array percentile; frame-time summary (avg fps, high-percentile frame ms, worst frame).
- **Differences:** wait is byte-identical. pct: perf clamps the index to length-1 and returns 0 for empty; stresslive returns 0 for empty (no clamp - index is always < length for q<1 so equivalent); coopstress has no empty fallback (NaN-safe only by luck). perf reports p90/p99 + low1Fps, stresslive p95.
- **Recommendation:** New `src/testutil.js` exporting `wait(ms)`, `pct(arr, q)` (perf's clamped version) and optionally `frameStats(deltas)`; coopstress.mjs can import it directly (plain ESM, no DOM).
- **Risk:** None (test/benchmark code only).
- **Lines removable:** 8

### audio

#### AUD-01 — mtof defined twice (identical one-liner)

- **Members:** `src/music.js:12` mtof; `src/rock.js:4` mtof
- **Intent:** Convert a MIDI note number to frequency in Hz (A4=69=440Hz).
- **Differences:** None. Byte-identical: (m) => 440 * Math.pow(2, (m - 69) / 12).
- **Recommendation:** Move to a shared src/synth.js: export const mtof = (m) => 440 * 2 ** ((m - 69) / 12); import in music.js and rock.js.
- **Risk:** None.
- **Lines removable:** 1

#### AUD-02 — osc() oscillator factory duplicated in Music and Rock

- **Members:** `src/music.js:200` Music.osc; `src/rock.js:144` Rock.osc
- **Intent:** Create an oscillator of a type/frequency/detune, connect it to dest, start at t and stop at end, return it.
- **Differences:** None. Same signature (type, f, t, end, dest, detune = 0) and same body; both read this.ctx.
- **Recommendation:** Shared free function in src/synth.js: osc(ctx, type, f, t, end, dest, detune = 0). Keep thin this.osc wrappers or call osc(this.ctx, ...) directly.
- **Risk:** None.
- **Lines removable:** 9

#### AUD-03 — Attack/decay gain envelope: Audio.env vs Music.env (same signature, different attack curve)

- **Members:** `src/audio.js:50` Audio.env; `src/music.js:194` Music.env
- **Intent:** Schedule a one-shot gain envelope: from silence rise to peak over `attack`, then exponential decay to silence over `decay`.
- **Differences:** Identical parameter order (gainNode, t, attack, peak, decay) and identical decay (exponentialRamp to 0.0001 at t+attack+decay). Attack differs: Audio uses exponentialRampToValueAtTime and clamps peak to >= 0.0002; Music uses linearRampToValueAtTime with no clamp. Audio receives a GainNode and touches .gain; Music also receives a GainNode (g.gain) - same.
- **Recommendation:** src/synth.js: env(g, t, attack, peak, decay, curve = 'exp'|'lin'). Audio calls with 'exp', Music with 'lin' (or pick one default and pass the other explicitly). Always clamp peak >= 0.0002 when curve is 'exp'.
- **Risk:** If unified to a single curve without the flag, every SFX (exp attack) or every music instrument (linear attack) changes transient character; most attacks are 1-10 ms so audible only on long attacks (groan/wave/roar/spawn 0.1-0.3 s attack; Music pluck/kick barely). Keep the curve flag to be bit-exact.
- **Lines removable:** 5

#### AUD-05 — Filtered noise burst: Audio.noiseHit vs Rock.noiseHit vs Music.noise

- **Members:** `src/audio.js:57` Audio.noiseHit; `src/rock.js:225` Rock.noiseHit; `src/music.js:401` Music.noise
- **Intent:** Play a slice of the shared white-noise buffer (audio.noise) through a biquad filter with a decaying gain envelope into a destination.
- **Differences:** Audio: options object {dur=0.2, peak=0.5, type='bandpass', freq=1200, q=1, freqEnd, attack=0.002}, explicit out arg; random playbackRate 0.8-1.2; optional exponential filter sweep to freqEnd; env = exp attack then exp decay to 0.0001; start offset rand*1.5 s; stop t+dur+attack+0.05. Rock: positional (t, dur, type, freq, peak, q=1), dest hard-wired to this.g.drums; NO attack (setValueAtTime(peak) at t) and decays to 0.001 (not 0.0001); no playbackRate jitter; offset rand*1.5; stop t+dur+0.02. Music: positional (t, dur, type, freq, vol, dest, q=1); skips if dest is drum bus and drums are off; loops the buffer when dur>1.5; linear attack of min(0.3,dur*0.3) (x0.01 when dur<=1.5, i.e. effectively instant); exp decay to 0.0001; offset rand*1.0; stop t+dur+0.05. All three reuse audio.noise (no duplicated buffer). Latent bug in all three: audio.noise is 2 s, non-looping sources start at up to 1.5 s (Audio/Rock) or 1.0 s (Music), so long hits (Rock crash 1.6/2.2 s, Audio boom 1.2 s / roar 1.4 s, Music crash default 1.3 s) can be cut short at the buffer end.
- **Recommendation:** Keep Audio.noiseHit's options-object form as the survivor, moved to src/synth.js: noiseBurst(ctx, buf, dest, t, {dur, peak, type, freq, freqEnd, q, attack, attackCurve, floor=0.0001, rateJitter=0, maxOffset, loop}). Set loop = dur + offset > buf.duration (fixes truncation). Rock.noiseHit becomes noiseBurst(..., this.g.drums, t, {dur, type, freq, peak, q, attack:0}); Music.noise keeps its drumsOn guard then delegates.
- **Risk:** Rock percussion has zero attack and a 0.001 floor; switching it to Audio's 2 ms exp attack softens hats/snare transients and lengthens tails slightly. Adding playbackRate jitter to Music/Rock would change timbre of hats/crash. Fixing the loop/offset truncation makes long crashes/booms consistently longer than today (audible, arguably a fix).
- **Lines removable:** 22

#### AUD-06 — Drum kit voices duplicated between Music and Rock (kick, snare, hat, crash)

- **Members:** `src/music.js:389` Music.kick; `src/rock.js:190` Rock.kick; `src/music.js:414` Music.snare; `src/rock.js:203` Rock.snare; `src/music.js:423` Music.hat; `src/rock.js:217` Rock.hat; `src/music.js:445` Music.crash; `src/rock.js:221` Rock.crash
- **Intent:** Synthesized drum voices: pitch-swept sine kick, noise+triangle snare, highpassed-noise hat, long highpassed-noise crash.
- **Differences:** kick: Music (t, dest=drum bus, vol=0.5) sweeps 130->42 Hz over 0.14 s, env 2 ms linear attack, exp decay 0.22 s to 0.0001, stop t+0.3, gated by drumsOn. Rock (t) sweeps 165->42 Hz over 0.13 s, gain jumps to 1.0 then exp to 0.001 over 0.3 s, stop t+0.32, and ADDS a 20 ms highpass-3 kHz noise click at 0.25. snare: Music (t, vol=0.22) noise bandpass 1800 Hz q1 0.16 s + triangle 190 Hz FIXED at vol*0.55, 0.08 s decay. Rock (t) noise bandpass 1900 Hz q0.7 0.2 s peak 0.85 + triangle 200->150 Hz sweep, 0.5 gain, 0.12 s decay. hat: Music 0.04 s highpass 7500; Rock 0.045 s highpass 7500 (identical except duration and underlying noise envelope, see AUD-05). crash: Music (t, dur=1.3, vol=0.1) highpass 4500; Rock (t, dur) highpass 4200, peak 0.4.
- **Recommendation:** src/synth.js drum kit taking (ctx, noiseBuf, dest, t, opts): kick({f0, f1, sweep, peak, decay, click}), snare({noiseFreq, noiseDur, q, noisePeak, toneFreq, toneEnd, tonePeak, toneDecay}), hat({dur, peak}), crash({dur, peak, freq}). Music keeps its drumsOn gating in thin wrappers; Rock passes its rock presets (165 Hz, click, 1900 Hz etc.). Music.tom (line 427) is the same pitch-swept-sine as kick (f -> 0.6f over 0.2 s) and can use kick() with f0/f1 params too.
- **Risk:** Must carry every preset number or the finale rock kit loses its punch (louder, higher-start kick with click; swept, louder snare). Envelope floor/attack differences come from AUD-05.
- **Lines removable:** 25

#### AUD-09 — Fade-out-and-dispose / ramp-from-current idiom: Music.stop, Rock.stop, Music.setIntensity

- **Members:** `src/music.js:101` Music.stop; `src/rock.js:240` Rock.stop; `src/music.js:113` Music.setIntensity (lines 120-123 ramp idiom)
- **Intent:** Stop the sequencer timer, ramp the output gain from its current value to 0 over a fade time, then disconnect nodes later.
- **Differences:** Music.stop(): fixed 1.2 s fade, no double-stop guard, disconnects out AND this.nodes (reverb + wet) after a fixed 1.5 s. Rock.stop(fade=1.2): guards on this.timer, nulls it, disconnects only out after fade*1000+3000 ms (the limiter, amps and gates hang off out). The 3-line 'cancelScheduledValues(t); setValueAtTime(value, t); linearRampToValueAtTime(v, t+d)' idiom appears in both stops and in Music.setIntensity's per-bus loop.
- **Recommendation:** src/synth.js: rampTo(param, value, t, dur) for the 3-line idiom; fadeOutAndDispose(ctx, gainNode, fade, extraNodes = [], tailMs = 300). Both stop() methods become clearInterval + fadeOutAndDispose. Music should compute disconnect delay from fade instead of hard-coding 1500.
- **Risk:** Low. If Music adopted Rock's longer disconnect tail (fade+3 s) its reverb tail would be kept alive longer (inaudible, gain is 0). Adding Rock's timer guard to Music is harmless.
- **Lines removable:** 8

#### AUD-10 — Vibrato LFO: Music.vibrato vs inline vibrato in Rock.leadNote

- **Members:** `src/music.js:227` Music.vibrato; `src/rock.js:163` Rock.leadNote (inline LFO lines 169-176)
- **Intent:** Delayed-onset sine LFO that modulates an oscillator's pitch.
- **Differences:** Music.vibrato(o, t, dur, rate, depth, delay=0.3) modulates o.frequency (depth in Hz, callers pass f*0.006-0.008), LFO stops t+dur+0.2. Rock inline modulates o.detune (depth 14 cents), rate 5.5 Hz, onset ramp over min(dur, 0.3), LFO stops t+dur+0.05.
- **Recommendation:** Shared vibrato(ctx, param, t, dur, rate, depth, delay=0.3, tail=0.2) taking the AudioParam to modulate; Rock calls vibrato(ctx, o.detune, t, dur, 5.5, 14, Math.min(dur, 0.3), 0.05).
- **Risk:** None if the target param, delay and tail are passed through.
- **Lines removable:** 7

#### AUD-13 — Chopped looping-noise vehicle loops: finale engineSound vs trailer rotorSound (outside the three core files, audio domain)

- **Members:** `src/finale.js:1638` engineSound; `src/trailer.js:333` rotorSound
- **Intent:** Continuous vehicle sound: looping audio.noise through a lowpass, amplitude-chopped by a square LFO, into sfxBus, returning {set, stop} controls.
- **Differences:** lowpass 320 vs 420 Hz; chop base gain 0.6 vs 0.55; LFO 16 vs 11 Hz; LFO depth 0.35 vs 0.45. engineSound adds a 46 Hz sawtooth growl through a 170 Hz lowpass at 0.35, set(v, rev) also retunes LFO (14+rev*22) and growl (42+rev*40), has a stopped guard, stop time-constant 0.3 s / node stop after 2 s. rotorSound set(v, tc=0.4) only sets volume, stop tc 0.4 / node stop after 2.5 s, no double-stop guard.
- **Recommendation:** Add Audio.chopLoop({cutoff, chop, rate, depth, growl}) in src/audio.js returning {out, lfo, growl, set(v, tc), stop(tc, ms)}; engineSound wraps it adding rev retuning; rotorSound becomes a one-line call.
- **Risk:** None if all numbers are passed; rotorSound gains a harmless double-stop guard (currently a second stop() would throw InvalidStateError on src.stop()).
- **Lines removable:** 18

### rendering

#### R1 — Downed-teammate revive icon (red ring + cross) drawn three times: Renderer.reviveIcon and two inline copies in Hud.drawMap

- **Members:** `src/render/renderer.js:2176` Renderer.reviveIcon; `src/hud.js:483` Hud.drawMap (inline, edge-pinned revive icon); `src/hud.js:507` Hud.drawMap (inline, on-map revive icon)
- **Intent:** Draw a pulsing red ring with a white/red flashing cross marking a downed teammate.
- **Differences:** Renderer is parameterised by r: ring radius blink ? 1.4r : r, ring lw 0.42r, cross bars 0.42r x 1.42r, cross outline lw 0.28r, colours #ff2a1a / #2a1e1a / fill blink ? #ff2a1a : #ffffff. Hud on-map copy is the same with r=7 hard-coded (ring 10 when blinking = 1.43r, ring lw 3, bars 3x10, outline 2) -> pixel-identical within rounding. Hud edge copy uses r=6 (blink 8 = 1.33r, bars 3x8 i.e. 0.5r x 1.33r) and shares the final closePath/stroke/fill with the other marker branches. The comment on reviveIcon already says 'as on the minimap'.
- **Recommendation:** Move to sprites.js as export function reviveIcon(ctx, x, y, r, blink, blinkScale = 1.4) and call it from Renderer.drawOverlayUI (replacing the method) and both Hud.drawMap branches (r=7 on-map, r=6 with blinkScale 1.33 for the edge pin). Hud branches must then 'continue' rather than fall through to the shared closePath/stroke/fill.
- **Risk:** Edge-pinned minimap icon cross becomes ~0.3px different if blinkScale/bar ratio are normalised; otherwise none. Care needed with the shared fall-through stroke/fill at the end of the hud marker loop.
- **Lines removable:** 20

#### R2 — Hex-to-RGB parsing duplicated: finale rgbOf vs sprites.js private rgb()

- **Members:** `src/finale.js:25` rgbOf; `src/render/sprites.js:13` rgb (not exported)
- **Intent:** Turn a colour string into an [r,g,b] array.
- **Differences:** rgbOf only handles 7-char '#rrggbb'. sprites rgb() also handles numeric colours, '#rgb' short form, 'rgb(...)' strings, and memoises in rgbCache. For finale's inputs (six SKY hex literals) the outputs are identical. finale.mixRgb (lerp two rgb arrays -> 'rgb()' string) has no sprites.js equivalent.
- **Recommendation:** Export rgb from sprites.js (or a new src/render/color.js holding hex/rgb/shade/rgba/mix) and add export function mix(a, b, k) returning 'rgb(...)'; delete rgbOf and mixRgb from finale.js and import them.
- **Risk:** None visible: same numbers for the inputs used. rgb() caches results by string, harmless.
- **Lines removable:** 2

#### R3 — Outline colour constant OUT defined twice; cutscene/trailer use two more near-identical edge colours

- **Members:** `src/render/sprites.js:90` OUT; `src/render/renderer.js:71` OUT; `src/finale.js:16` EDGE; `src/trailer.js:227` HELI.edge
- **Intent:** The single dark ink colour used to outline every hand-drawn shape.
- **Differences:** sprites/renderer OUT are byte-identical 'rgba(40,30,30,0.85)'. finale EDGE '#2a1d16' and trailer HELI.edge '#24170f' are opaque, browner and slightly different from each other (and from the CSS --edge used by the trailer captions).
- **Recommendation:** export const OUT from sprites.js and import it in renderer.js (HIGH, zero risk). Optionally export a second INK = '#2a1d16' for the opaque cutscene/trailer outline and use it for HELI.edge too (MEDIUM: heli outline shifts slightly).
- **Risk:** OUT merge: none. Unifying EDGE/HELI.edge: heli outline colour changes from #24170f to #2a1d16 (barely visible).
- **Lines removable:** 2

#### R4 — Zombie/egg HP bar drawn by two copy-pasted blocks inside Renderer.drawZombie (and a third variant in label pills)

- **Members:** `src/render/renderer.js:1576` Renderer.drawZombie (egg HP bar); `src/render/renderer.js:1628` Renderer.drawZombie (zombie HP bar); `src/render/renderer.js:2099` Renderer.drawOverlayUI (label hp strip)
- **Intent:** Draw a rounded background bar plus a rounded fill proportional to hp.
- **Differences:** Egg: width 0.8u, y = Y-1.1u, fill #8ad0ff. Zombie: width 0.8u (1.6u miniboss), y depends on scale, fill #e2574c / #ff7a4a. Both use bh=0.12u, radius bh/2, background rgba(20,10,10,0.7). Label strip has no background and fixed #6fd36a.
- **Recommendation:** Add sprites.js export function hpBar(ctx, cx, y, w, h, frac, fill, bg = 'rgba(20,10,10,0.7)') and call it from both drawZombie branches (label strip can call it with bg=null).
- **Risk:** None if the parameters are passed through exactly.
- **Lines removable:** 10

#### R5 — 'On fire' ember emitter duplicated for burning players and burning zombies

- **Members:** `src/render/renderer.js:432` Renderer.syncPlayers (p.bn ember emit); `src/render/renderer.js:469` Renderer.syncZombies (flags & 1 ember emit)
- **Intent:** Spawn rising glowing embers over an entity that is set alight.
- **Differences:** Byte-identical emit call (rate dt*22, x jitter 0.5, h 0.6-1.6, vh 1.6, colours #ff8a2a/#ffd04a, life 0.5, size 0.18, grow -0.6, glow). Only the condition differs.
- **Recommendation:** Renderer.emitBurning(o, dt) private helper called from both sync loops.
- **Risk:** None.
- **Lines removable:** 1

#### R6 — Jittered lightning polyline generated twice in Renderer.handleEvent ('zap' and 'beam')

- **Members:** `src/render/renderer.js:2293` Renderer.handleEvent case 'zap'; `src/render/renderer.js:2359` Renderer.handleEvent case 'beam'
- **Intent:** Build a list of points between two world positions with random perpendicular jitter, endpoints fixed.
- **Differences:** zap: n = max(3, floor(len/0.7)), jitter 0.4. beam: n = 6, jitter 0.35. Same formula otherwise.
- **Recommendation:** Module-level function jagged(x1, z1, x2, z2, n, j) in renderer.js used by both cases.
- **Risk:** None.
- **Lines removable:** 5

#### R7 — Hazard (yellow/black) stripe band drawn twice in finale.js

- **Members:** `src/finale.js:1002` Finale.midChunk (Prometheus Labs base stripes); `src/finale.js:1250` Finale.drawLift (lift sill stripes)
- **Intent:** Fill a rectangle with n alternating #f2c14e / #2a2a2a blocks.
- **Differences:** midChunk: 10 blocks across bw, 26px high. drawLift: 8 blocks across 3.4m, 0.25m high. Same colours and pattern.
- **Recommendation:** Local function stripes(c, x, y, w, h, n) in finale.js.
- **Risk:** None.
- **Lines removable:** 4

## MEDIUM confidence

### simulation

#### S03 — Angle-difference helpers: sim angDiff vs finale/trailer wrap

- **Members:** `src/game/sim.js:48` angDiff; `src/finale.js:24` wrap; `src/trailer.js:54` wrap
- **Intent:** Shortest signed angle (angDiff(a,b) == wrap(a-b)).
- **Differences:** angDiff uses while-loops adding/subtracting 2*PI; wrap uses atan2(sin,cos). Results can differ in the last few ulps (and at exactly +/-PI). angDiff feeds zombie turning (sim.js:1722), flame/melee/chain/sweep cone tests -> swapping the sim to the atan2 form could perturb seeded runs and test results.
- **Recommendation:** Move angDiff into a pure shared module (proposed src/game/mathutil.js: dist2, dist, angDiff, angleTo, clamp) and keep the while-loop implementation as canonical. finale/trailer may use `angDiff(x, 0)` or keep wrapAngle from S02; do NOT change sim to the atan2 version.
- **Risk:** Low if the sim keeps its implementation; medium (seeded drift) if replaced by atan2 form.
- **Lines removable:** 2

#### S13 — Radial area damage loops over players / structures re-written per attack

- **Members:** `src/game/sim.js:579` explode enemy branch (players + structs); `src/game/sim.js:588` explode player branch (zombies); `src/game/sim.js:1884` bossThink charge contact; `src/game/sim.js:1937` bossThink slam (players + structs); `src/game/sim.js:1958` bossThink sweep inArc (players + structs); `src/game/sim.js:2080` boss leap landing; `src/game/sim.js:2303` updateHazards ring
- **Intent:** For each alive player (or each structure) within radius of a point, apply damage.
- **Differences:** explode: falloff dmg*(1-0.5d/(R+r)), structs get dmg*2 within R+1. slam: flat z.damage, structs 300 within r+1. leap: flat 0.8*damage within 3.5+p.r. charge: once per player via hitSet, radius z.r+p.r+0.4. ring: annulus |d-r|<0.6 with hit set. sweep: arc test. Structure loops iterate a copy ([...structs]) because destroyStruct mutates. All use Math.hypot; swapping to dist2 can flip exact-boundary cases.
- **Recommendation:** Game.forPlayersWithin(x, z, r, fn, pad=p.r) and Game.damageStructsWithin(x, z, r, dmg); keep Math.hypot inside for bit-identical comparisons. Leave ring/sweep predicates custom.
- **Risk:** Low (iteration order unchanged).
- **Lines removable:** 8

#### S15 — Nearest/best-target argmin searches hand-rolled ~11 times

- **Members:** `src/game/sim.js:1637` updateZombies target = nearest alive player; `src/game/sim.js:909` updateStructs turret nearest zombie in range + LOS; `src/game/sim.js:561` chainLightning next hop (nearest unhit within 8 + LOS); `src/game/sim.js:532` chainLightning first (scored dist + angle*6, cone, LOS); `src/game/sim.js:1018` findInteract nearest weapon pickup; `src/game/sim.js:1029` findInteract nearest container (lootReach); `src/game/sim.js:1150` findInteract nearest wall cell; `src/game/sim.js:1527` pickSpawnPoint fallback (min field dist >= 6); `src/trailer.js:88` Survivor.pickTarget (scored); `src/finale.js:351` shoot target pick (scored)
- **Intent:** Return the item minimising a score, optionally under a cap and a costly validity check.
- **Differences:** Turret/chain evaluate hasLOS only after `d < best` (keep that laziness for perf). Ties resolve to first in array order everywhere (strict <). updatePickups (1401) and grabSupply (844) use players.find = FIRST in array order, not nearest - semantically different; do not silently convert. No RNG.
- **Recommendation:** argmin(items, scoreFn, limit = Infinity, accept) in src/game/mathutil.js where accept runs only for improving candidates. Use in sim; trailer/finale optional.
- **Risk:** Low (deterministic, same tie-break).
- **Lines removable:** 25

#### S18 — Heal-with-cap one-liner repeated

- **Members:** `src/game/sim.js:384` regen; `src/game/sim.js:633` vamp; `src/game/sim.js:812` healField; `src/game/sim.js:1426` health pickup; `src/game/sim.js:2296` heal hazard; `src/game/sim.js:1915` boss drain self-heal; `src/game/sim.js:1991` boss devour self-heal
- **Intent:** ent.hp = Math.min(ent.maxHp, ent.hp + amount).
- **Differences:** Identical arithmetic; amounts differ.
- **Recommendation:** const heal = (e, amt) => { e.hp = Math.min(e.maxHp, e.hp + amt); } in sim.js.
- **Risk:** None.
- **Lines removable:** 0

#### S23 — Leap windup/flight duplicated between specialThink (Leaper) and bossThink (Hive Queen)

- **Members:** `src/game/sim.js:1805` specialThink leap flight; `src/game/sim.js:1823` specialThink windup -> leap; `src/game/sim.js:2064` bossThink windup -> leap; `src/game/sim.js:2074` bossThink leap flight
- **Intent:** Lock direction to target, set lvx/lvz = cos/sin(a)*d/T, integrate with moveCircle for T seconds.
- **Differences:** Regular: T 0.5, d = min(max+1, dist+1), contact hit once during flight if no structure between. Boss: T 0.6, d = min(14, dist), AoE slam (3.5m) on landing. No RNG.
- **Recommendation:** startLeap(z, tgt, d, T) and stepLeap(z, dt) helpers; keep the different hit rules at call sites.
- **Risk:** Low.
- **Lines removable:** 8

#### S24 — Cone / arc hit test written four times

- **Members:** `src/game/sim.js:493` flame cone; `src/game/sim.js:535` chainLightning first-target cone; `src/game/sim.js:670` doMelee arc; `src/game/sim.js:1958` sweep inArc
- **Intent:** hypot(target - origin) < reach && |angDiff(atan2(...), facing)| < halfAngle.
- **Differences:** flame: d > range + z.r excluded, half = spread + 0.15, plus LOS. chain: d <= range, half 0.7, scored. melee: d < 1.9 + z.r, half 1.0, sorted by d, max 2 hits. sweep: d < 5.2 + rr, half 1.15.
- **Recommendation:** inArc(ox, oz, ang, x, z, reach, half) in mathutil.js.
- **Risk:** None if inequality directions (< vs <=) preserved per site.
- **Lines removable:** 4

#### S25 — Closest point on an axis-aligned rectangle computed three ways

- **Members:** `src/game/physics.js:56` circleBlocked nearest point on cell; `src/game/sim.js:1331` lootReach nearest point on container box; `src/game/sim.js:1180` findInteract nearest point on door rect
- **Intent:** Clamp a point into a rectangle to get distance to its edge.
- **Differences:** physics uses ternaries over a unit cell; sim uses Math.max/Math.min over [x0,x1] or [x, x+w]. Numerically identical.
- **Recommendation:** closestOnRect(x0, z0, x1, z1, px, pz) in physics.js; keep circleBlocked's inline version if it is a measured hot path.
- **Risk:** None.
- **Lines removable:** 3

#### S27 — Six hand-written CHARACTERS[*].stats(lvl) functions with the same shape

- **Members:** `src/data/characters.js:19` brick.stats; `src/data/characters.js:42` sparks.stats; `src/data/characters.js:67` doc.stats; `src/data/characters.js:93` rook.stats; `src/data/characters.js:116` volt.stats; `src/data/characters.js:138` mags.stats
- **Intent:** Return per-level ability numbers: each key is a 5-entry table indexed lvl-1, or a boolean threshold (lvl >= N), or a constant.
- **Differences:** Only the data differs. Callers: sim.js:164 (addPlayer, only .charges) and sim.js:716 (useAbility, wraps result in a redundant { ...spread } although stats() already returns a fresh object).
- **Recommendation:** Make stats declarative (`stats: { wallHp: [200,320,360,460,600], length: [3,3,3,3,5], explosive: [0,0,0,0,1], range: 13 }`) and add abilityStats(char, lvl) in characters.js that picks arr[lvl-1] or the scalar; drop the spread in useAbility.
- **Risk:** Low; booleans become 0/1 unless kept as booleans in the tables (truthiness checks only, e.g. `if (st.invuln)`, `st.double`).
- **Lines removable:** 20

### tests

#### T9 — Renderer harness lifecycle: console.error capture, reportError override, watchdog timeout, try/catch -> smokeDone

- **Members:** `src/smoke.js:33` runSmoke prologue/epilogue (36-41, 532-537); `src/stresslive.js:60` runStress (67-90); `src/perf.js:20` runPerf (21-22, 110-114); `src/trailer.js:405` recordFinale (406-408, 442-447); `src/trailer.js:450` runTrailer (451-453, 714-719); `src/smoke.js:544` runCrashTest (545, 647)
- **Intent:** Put the app in harness mode (app.smoke=true), collect errors, guard with a timeout, run the body, mark ok=false on exceptions, and hand the report to window.native.smokeDone.
- **Differences:** smoke.js:36-41 and stresslive.js:67-72 are byte-identical console.error/app.reportError wrappers. Watchdogs: stresslive 240 s, trailer 150 s, finale 90 s, smoke/perf none. Error field naming differs: report.errors[] ('SMOKE EXCEPTION'/'STRESS EXCEPTION') vs report.error string (perf, trailer, finale). runCrashTest must NOT override reportError (it tests it).
- **Recommendation:** src/harness/util.js `export async function harness(app, body, { timeoutMs, captureErrors = true, label = 'HARNESS' } = {})` that creates the report (T2), wraps console.error/reportError when captureErrors, arms the watchdog, awaits body(report, check), catches, finalises ok and calls smokeDone. runCrashTest passes captureErrors:false.
- **Risk:** Medium: scripts/stress.js reads `r.checks` and every field from the report; perf/trailer consumers read report.error. Keep field names or update scripts/stress.js. The finale/trailer timeouts must remain distinct.
- **Lines removable:** 35

#### T10 — 'Start a solo session on map X' scene setup in smoke/perf/trailer

- **Members:** `src/smoke.js:212` map loop setup (212-222); `src/perf.js:27` scene setup (27-36); `src/trailer.js:499` scene setup (499-506)
- **Intent:** openLobby('solo'), unlock all maps, pick map/mode/players, lobbyStart(), closeIntro(), return {s, g, r}.
- **Differences:** smoke keeps default mode and sets players[0].char/level and waits 400 ms (intro screenshot) before closeIntro; perf sets mode endless, times lobbyStart, waits 300 ms; trailer sets mode endless and a full players list, no wait. All three also set app.profile.unlocked = 5 beforehand.
- **Recommendation:** src/harness/util.js `export async function startSolo(app, { mapId, mode, players, beforeIntro }) { app.openLobby('solo'); app.lobby.unlocked = 5; app.lobby.mapId = mapId; if (mode) app.lobby.mode = mode; if (players) app.lobby.players = players; const t0 = performance.now(); app.lobbyStart(); const loadMs = ...; if (beforeIntro) await beforeIntro(); app.closeIntro(); const s = app.session; return { s, g: s.game, r: s.renderer, loadMs }; }`.
- **Risk:** Low; keep the smoke intro screenshot hook and perf timing around lobbyStart only.
- **Lines removable:** 15

#### T11 — 'Force round N to start now' / 'no waves' sim pokes and keep-alive cheats repeated

- **Members:** `test/coopstress.mjs:131` g.waveState='break'; g.waveT=0 (+g.wave) also 167, 260, 315, 336, 384, 395; `src/trailer.js:510` wave = sc.wave-1; waveState='break'; waveT=0; `src/stresslive.js:117` wave=9; waveState='break'; waveT=0; `test/featuretest.mjs:16` quiet: wave=5; waveT=1e9 (also 209, 241, 486); `test/bosstest.mjs:18` waveState='break'; waveT=1e9; `src/perf.js:43` wave=10; waveT=1e9; `test/coopstress.mjs:47` keepAlive hp/reserve in step (also 266-268, 401-404); `src/perf.js:48` hp/invuln/pickBoon/reserve cheats; `src/smoke.js:233` hp + auto pickBoon; `src/trailer.js:545` hp + pickBoon + reserve in think(); `src/stresslive.js:128` guard interval hp/invuln; `test/simtest.mjs:20` god: invuln + reserve; `test/bosstest.mjs:29` invuln + hp
- **Intent:** Reach into Game internals to start a specific round immediately / suppress waves, and keep players alive with ammo and auto-picked upgrades.
- **Differences:** Set of fields varies per caller (hp vs invuln vs both; reserve; pickBoon). The sim already has startWave() (used in featuretest:327/365/483) which may make the 3-field poke unnecessary.
- **Recommendation:** Shared tiny helpers (src/game/bot.js or test/helpers.mjs + src/harness/util.js): `forceRound(g, n)` (wave=n-1, waveState='break', waveT=0), `holdWaves(g, wave)` (wave, waveT=1e9), `sustain(g, p, { hp, invuln, ammo, autoPick })`. Consider adding forceRound as a real Game method used by tests only.
- **Risk:** Low; purely test setup. Check startWave() semantics before replacing the poke (it may also spawn immediately, unlike waveT=0 which defers to next tick).
- **Lines removable:** 30

#### T12 — Frame-time / FPS sampling implemented three ways

- **Members:** `src/stresslive.js:14` frameMeter (rAF loop + stats); `src/perf.js:76` s.frame wrapper collecting deltas/work (76-86) + stats (92-106); `src/smoke.js:228` frames counted in input.sample, fps = frames/elapsed (228-238); `src/render/renderer.js:60` measureRefresh (rAF delta median) - production, out of scope, shown for overlap; `src/stresslive.js:133` g.update wrapper timing ticks; `test/coopstress.mjs:407` inline g.update timing
- **Intent:** Collect per-frame (or per-tick) durations and summarise them as avg FPS / percentile frame ms.
- **Differences:** frameMeter uses its own rAF loop (independent of session frame), reports avgFps/p95/worst/loadMs. perf wraps session.frame to get both inter-frame delta and CPU work, reports avgFps/low1Fps/p90/over25/worst/avgCpu/p99Cpu. smoke approximates FPS from input.sample call count (one per frame). Tick timing wrappers in stresslive and coopstress are the same idea (time g.update).
- **Recommendation:** Keep collection methods (they measure different things) but share the summariser: `frameStats(deltasMs) -> { avgFps, p90Ms, p95Ms, p99Ms, low1Fps, worstMs, frames }` in src/harness/util.js built on T8's pct/avg. smoke could reuse frameMeter instead of counting sample calls.
- **Risk:** Low for the summariser; changing smoke's FPS method changes reported numbers (not asserted).
- **Lines removable:** 15

#### T13 — Polling 'until condition or timeout' loops in renderer harnesses

- **Members:** `src/stresslive.js:8` until; `src/smoke.js:569` settled; `src/smoke.js:203` inline finale-ends poll loop; `src/trailer.js:677` inline boarding poll loop (side effects per iteration)
- **Intent:** Await a predicate with a polling interval and a max time.
- **Differences:** until(fn, ms, step) returns bool; settled is until(() => !/Logging/.test(note()), 20000, 200); smoke:203 is until(() => !app.finalePlaying, 45000, 500) (with first-iteration quirk `|| !t`). trailer:677 does work per tick, so only partly fits.
- **Recommendation:** Move stresslive.until into src/harness/util.js; rewrite settled and smoke:203 with it. Leave trailer:677 as is.
- **Risk:** Low; preserve the initial-delay semantics of smoke:203 (it always waits at least one 500 ms step).
- **Lines removable:** 5

#### T15 — Stress role list hard-coded 4x; app:args smoke expression redundant

- **Members:** `electron/main.js:63` createWindow: ['host','guest1','guest2','guest3'].indexOf(stressRole) written twice in one expression; `scripts/stress.js:9` roles; `src/stresslive.js:6` GUEST_CHARS keys; `electron/main.js:135` app:args smoke: isSmoke && !isPerf && !isTrailer && !stressRole && !crashTest
- **Intent:** Know the four live-stress roles / decide which harness to run.
- **Differences:** app:args `smoke` re-derives exactly `process.argv.includes('--smoke')` by negating every other term that was OR-ed into isSmoke at line 15 (only true difference: when --smoke is combined with another flag it yields false, which is the intent). Role index computed twice inline.
- **Recommendation:** In electron/main.js: `const isSmokeRun = process.argv.includes('--smoke')` and `const isHarness = isSmokeRun || isPerf || isTrailer || !!stressRole || !!crashTest`; send `smoke: isSmokeRun && !isHarnessOther` or keep exact semantics with a named var; hoist `const roleIdx = ROLES.indexOf(stressRole)`. Gate all harness flags on `!app.isPackaged` (see notes).
- **Risk:** Low; keep the mutual-exclusion behaviour if someone passes --smoke --perf.
- **Lines removable:** 3

#### T16 — Harness audio RMS metering duplicated (smoke finale loudness vs recordFinale levels)

- **Members:** `src/smoke.js:181` analyser + RMS loop (181-193); `src/trailer.js:416` recordFinale analyser + RMS/peak interval (416-425)
- **Intent:** Attach an AnalyserNode to the audio master bus and compute RMS (and peak) of the time-domain buffer.
- **Differences:** smoke takes the max RMS over 6 samples 150 ms apart and asserts >0.02; recordFinale logs rms/peak every 500 ms for the report. smoke uses default fftSize, finale 2048.
- **Recommendation:** src/harness/util.js `export function levelMeter(A, fftSize = 2048) { const an = A.ctx.createAnalyser(); an.fftSize = fftSize; A.master.connect(an); const buf = new Float32Array(fftSize); return { read() { an.getFloatTimeDomainData(buf); let s = 0, pk = 0; for (const v of buf) { s += v*v; pk = Math.max(pk, Math.abs(v)); } return { rms: Math.sqrt(s / buf.length), peak: pk }; }, detach() { A.master.disconnect(an); } }; }`.
- **Risk:** Low. Note recordFinale connects the meter after startRecorder rewires master; keep that ordering.
- **Lines removable:** 8

#### T17 — runTrailer and recordFinale share setup/teardown (audio init, cursor, watchdog, report)

- **Members:** `src/trailer.js:405` recordFinale; `src/trailer.js:450` runTrailer
- **Intent:** Prepare the app for recording (smoke mode, audio init/resume/volumes, hide cursor, watchdog), record, save via native.trailerSave, report.
- **Differences:** Volumes differ (sfx 0.6 vs 0.55, music 0.85 vs 0.9); timeouts 90 s vs 150 s; runTrailer also patches music/jingles.
- **Recommendation:** Fold into T9's harness() wrapper plus a `prepAudio(A, vols)` helper; or a local `recordingSession(app, { vols, timeoutMs }, body)` in trailer.js.
- **Risk:** Low.
- **Lines removable:** 10

#### T18 — trailer.js math helpers duplicate finale.js / sim.js helpers

- **Members:** `src/trailer.js:53` rand; `src/finale.js:19` rand; `src/trailer.js:54` wrap; `src/finale.js:24` wrap; `src/game/sim.js:48` angDiff (wrap(a-b) via while loops); `src/trailer.js:56` smooth; `src/finale.js:22` smooth (clamped)
- **Intent:** Uniform random in [a,b); wrap an angle to [-pi,pi]; smoothstep.
- **Differences:** rand and wrap identical. finale.smooth clamps t to [0,1]; trailer.smooth does not but every trailer call passes Math.min(1, ...) of a non-negative value, so clamped version is a drop-in. sim.angDiff(a,b) == wrap(a-b) (loop vs atan2; equal within float error).
- **Recommendation:** src/util/math.js (or src/game/mathutil.js so sim can use it) exporting rand, wrap, smooth (clamped), ease(rate, dt)=1-exp(-rate*dt) (the same exponential-ease formula is inlined in finale.js:255/409 and renderer.js:359/372). Cross-category: coordinate with whoever audits finale/renderer.
- **Risk:** Low; sim.angDiff should only be swapped if sim determinism across host/guest is not sensitive to the last-ulp difference (it isn't networked as a lockstep, so fine).
- **Lines removable:** 4

#### T19 — Overlapping test cases across Node suites (Mags supply bags, bleed-out timer, snapshot size)

- **Members:** `test/coopstress.mjs:287` Mags bags block (287-310); `test/featuretest.mjs:205` Mags bags block (205-230); `test/coopstress.mjs:67` downed with bleed > 40; `test/featuretest.mjs:126` bleed time 45s; `test/simtest.mjs:57` max snapshot bytes (reported, not asserted); `test/coopstress.mjs:423` snapshot p99 size asserted
- **Intent:** Each pair verifies the same game rule.
- **Differences:** Both Mags tests assert 'short-on-ammo teammate takes bag and is restocked' and 'full-ammo teammate leaves the bag'; featuretest additionally checks 3 bags at L5, ring placement, grenades and +25% reserve, so it is the superset. Bleed tests: featuretest asserts exactly 45, coopstress >40 plus no self-revive in co-op. simtest only prints snapshot size.
- **Recommendation:** Drop coopstress 287-310 (featuretest covers it) or keep only its 'bags drop with 4 players' angle; keep both bleed checks (different assertions) or fold coopstress's into featuretest #5.
- **Risk:** Lose a little coverage in a 4-player context if the Mags block is removed.
- **Lines removable:** 24

### app

#### APP-01 — Host-side per-client router implemented twice: electron/relay.js (LAN WebSocket) and Net.acceptPeer/toClients/sendSnap/close (PeerJS)

- **Members:** `electron/relay.js:20` start (connection/message/close handlers); `electron/relay.js:83` stop; `src/net.js:152` Net.acceptPeer; `src/net.js:280` Net.toClients; `src/net.js:294` Net.sendSnap; `src/net.js:319` Net.close
- **Intent:** Accept a client 'hello', assign an id and reply 'welcome', surface join/leave/c messages to the host, fan host messages out as {t:'h',d}, skip snapshots for backed-up clients, and send 'hostgone' on shutdown.
- **Differences:** Name-collision 'relay start/stop vs Net' is NOT a duplicate as such: Net.host()->native.hostServer->relay.start and Net.close()->native.stopServer->relay.stop are layered (renderer client of a main-process server). The real duplication is the routing protocol. Differences that matter: (1) backpressure threshold 64 KB in relay vs 16 KB in Net (MAX_QUEUED); (2) relay simply drops a backed-up snapshot INCLUDING its one-off events s.E (sounds, notes, messages are lost for LAN/IP guests), while Net.sendSnap holds them in conn.heldEvents (capped at MAX_HELD_EVENTS=400) and prepends them to the next snapshot; (3) id spaces differ (relay 1.., Peer 100.. via FIRST_PEER_ID) and Net.toClients routes by id range; (4) relay runs in Node (CommonJS, ws package), Net in the renderer; (5) PeerJS side adds ping/bye/LINK_TIMEOUT stale sweep which relay gets for free from TCP close.
- **Recommendation:** Do not try to share code across the CJS/esbuild boundary. Instead make the relay a thinner pipe and keep policy in one place: have the relay forward host frames verbatim (already {to,d}) and move snapshot-skip + held-event logic into Net for relay clients too, e.g. relay exposes per-client bufferedAmount in a periodic {t:'q', id, bytes} note to the host, or simpler: port Net.sendSnap's heldEvents merge into relay.js (a ~8-line change keyed by ws). At minimum align MAX_QUEUED via a single documented value. Proposed: keep relay.js; add `heldEvents` per client socket in relay with the same merge rule as Net.sendSnap.
- **Risk:** Medium: changing the relay skip rule changes what LAN guests receive under congestion (currently a latent bug: lost events). Must keep the hello/welcome/join/leave/c/hostgone wire format identical since PROTOCOL=4 clients depend on it; bump PROTOCOL if the envelope changes.
- **Lines removable:** 10

#### APP-02 — Client handshake with timeout duplicated in Net.joinCode, Net.connect (and the timeout/settled pattern again in openHostPeer)

- **Members:** `src/net.js:187` Net.joinCode; `src/net.js:240` Net.connect; `src/net.js:112` Net.openHostPeer
- **Intent:** Open a transport, send a hello on open, wait (with a timeout and a 'settled' guard) for {t:'welcome', id}, resolve the id, and from then on forward every message to emit().
- **Differences:** Timeouts 20 s (PeerJS) vs 6 s (WS) vs 10 s (host peer open); error text via friendly(err) for PeerJS vs fixed strings for WS; joinCode starts a ping interval after welcome; connect() is also used by the HOST to attach to its own relay, hence the `!this.isHost` guard in ws.onclose; joinCode destroys the peer on failure, connect closes the socket only on timeout.
- **Recommendation:** Extract a private helper in net.js: `awaitWelcome({ ms, timeoutMsg, onWelcome, cleanup }) -> { settle(msg)->bool, fail(message), promise }` used by both joinCode and connect; keep transport-specific wiring in each. Also have openHostPeer's timeout reuse friendly({type:'network'}) instead of repeating the 'Could not reach the matchmaking server...' literal (duplicated at lines 61 and 122).
- **Risk:** Low-medium: ordering of clearTimeout/settled and the host-uses-connect() onClose suppression must be preserved; covered by smoke 'code join' and stress:live IP joins.
- **Lines removable:** 15

#### APP-05 — Profile-setting knowledge duplicated across the CJS boundary: savedFullscreen hard-codes GFX_VERSION=2 and the fullscreen default; DEFAULT_PORT literal repeated in profile.js

- **Members:** `electron/main.js:49` savedFullscreen (s.gfxV !== 2 || s.fullscreen !== false); `src/main.js:40` App.init settings migration (GFX_VERSION, fullscreen=true); `src/gfx.js:4` GFX_VERSION = 2; `src/profile.js:18` defaultProfile().settings (fullscreen: true, port: 27015); `src/net.js:14` DEFAULT_PORT = 27015
- **Intent:** Decide the effective fullscreen setting (with the v2 migration) and the default co-op port.
- **Differences:** electron/main.js must decide before the renderer loads, so it re-implements the migration rule with a magic number 2; profile.js repeats 27015 instead of importing DEFAULT_PORT. Profile load/save themselves are NOT duplicated: profile.js picks native IPC vs localStorage and merges defaults; electron/main.js only does raw fs read/write - that layering is fine.
- **Recommendation:** Create a tiny dependency-free shared constants file usable from both sides, e.g. `shared/constants.cjs` exporting { GFX_VERSION, DEFAULT_PORT } via module.exports (esbuild bundles CJS requires/imports fine; Electron main requires it directly). gfx.js and net.js re-export from it; profile.js uses DEFAULT_PORT. Alternatively, at minimum, `import { DEFAULT_PORT } from './net.js'` in profile.js and a comment cross-referencing GFX_VERSION in electron/main.js.
- **Risk:** Low; risk is packaging (make sure the new file is included in the electron-builder files list).
- **Lines removable:** 2

#### APP-11 — Player stats table rendered twice (in-game scoreboard and end screen)

- **Members:** `src/hud.js:389` Hud.update scoreboard; `src/main.js:979` onGameEnd #end-stats
- **Intent:** Render snap.P as an HTML table: Survivor (esc(p.n)), Character (CHARACTERS[p.c].name), ..., Kills, Downs, Revives.
- **Differences:** Scoreboard has Level (p.rk) and Points (p.pts); end screen has 'Points earned' (p.er) and no level. Column order differs (end: Kills before Points).
- **Recommendation:** Export `statsTable(P, cols)` from src/hud.js next to esc(), with cols as [header, (p)=>cell] pairs; both callers pass their column list.
- **Risk:** Low (pure markup; CSS keyed on .scoreboard / #end-stats table).
- **Lines removable:** 3

#### APP-14 — Random short uppercase ID generators: makeCode (game code) vs newReportId (bug report id)

- **Members:** `src/net.js:36` makeCode; `src/bugreport.js:78` newReportId
- **Intent:** Generate a 6-character uppercase human-facing id.
- **Differences:** makeCode uses an unambiguous alphabet (no 0/O, 1/I) via CODE_CHARS; newReportId uses Math.random().toString(36) (can contain 0/O/1/I and pads short results with '0').
- **Recommendation:** Generalise net.js `makeCode(len = CODE_LEN, chars = CODE_CHARS)` (or move to a src/util.js `randomCode`) and define `newReportId = () => makeCode()`. Report ids shown to players ('#ABC123') become unambiguous too.
- **Risk:** Low: ID format changes for new reports only; existing saved reports keep their ids; no parser depends on the base36 shape.
- **Lines removable:** 1

#### APP-15 — `window.native ? native.X() : browserFallback` platform checks scattered across renderer modules

- **Members:** `src/profile.js:22` loadProfile (native.loadProfile vs localStorage); `src/profile.js:38` saveProfile (native.saveProfile vs localStorage); `src/main.js:81` copyText vs navigator.clipboard; `src/main.js:574` copyText vs navigator.clipboard; `src/main.js:143` native.quit vs window.close; `src/main.js:86` native.args vs {}; `src/main.js:567` native.localIPs vs []; `src/main.js:480` setFullscreen (no-op without native); `src/net.js:95` native.hostServer (throws without native, caught); `src/net.js:341` native.stopServer
- **Intent:** Call the Electron preload bridge, falling back to a browser equivalent when running outside Electron.
- **Differences:** Each site picks its own fallback; net.js host() relies on a TypeError being caught when window.native is missing.
- **Recommendation:** Optional `src/platform.js` wrapping window.native with browser fallbacks (`platform.copyText`, `.quit`, `.args`, `.localIPs`, `.loadProfile/.saveProfile`, `.hostServer` returning {ok:false}). Mirrors electron/preload.js 1:1. Only worthwhile if a browser build is a goal; otherwise LOW value.
- **Risk:** Low.
- **Lines removable:** 6

### audio

#### AUD-04 — Attack-hold-release envelopes: Rock.env vs Music.hold (+ inline copy in Music.pad, variant in Music.flute)

- **Members:** `src/rock.js:137` Rock.env; `src/music.js:220` Music.hold; `src/music.js:238` Music.pad (inline envelope lines 242-245); `src/music.js:272` Music.flute (inline envelope lines 274-277)
- **Intent:** Sustained note envelope: rise to peak, hold until dur-release, then fall to silence by t+dur.
- **Differences:** Rock.env(g, t, peak, dur, release=0.08): fixed 6 ms EXPONENTIAL attack, hold point max(0.01, dur-release), EXPONENTIAL release. Music.hold(g, t, a, peak, dur, rel): variable LINEAR attack, hold point max(a, dur-rel), LINEAR release. Music.pad inline = hold(g, t, 0.6, 0.035, dur+0.4, 0.2*dur+0.4) exactly (pad durs are always >= ~2 s so the max() never bites). Music.flute inline differs: sustain drops to 0.85*vol before release (not a pure hold) and release end is dur+0.12.
- **Recommendation:** src/synth.js: ahr(g, t, {attack, peak, dur, release, curve:'lin'|'exp', sustain=1}). Music.hold -> ahr(...curve:'lin'); Rock.env -> ahr({attack:0.006, curve:'exp'}); Music.pad calls hold/ahr instead of 4 inline lines; flute uses sustain:0.85.
- **Risk:** Exponential vs linear release is clearly audible on guitar chords (rock release 0.25 s) and strings/horn; must keep the curve flag. pad replacement is exact only while 0.8*dur >= 0.6.
- **Lines removable:** 10

#### AUD-07 — Bass voice: Music.bass vs Rock.bass

- **Members:** `src/music.js:379` Music.bass; `src/rock.js:179` Rock.bass
- **Intent:** Low-passed oscillator bass note doubled by a sine one octave down.
- **Differences:** Music (t, f Hz, dur, vol=0.16, type='triangle'): gated by bassOn; lowpass 500 Hz; BOTH the main osc and the sub sine (f/2) go through the filter; env = 10 ms linear attack then exp decay over dur (no hold); stop t+dur+0.1. Rock (t, note MIDI, dur): lowpass 520 Hz on the sawtooth only; sub sine (note-12) BYPASSES the filter straight into gain; Rock.env AHR (6 ms exp attack, hold, 40 ms release) peak 0.55; stop t+dur+0.02; routes to this.g.out.
- **Recommendation:** Shared bassNote(ctx, dest, t, f, dur, {type, cutoff, peak, envelope:'decay'|'hold', subThroughFilter}) in src/synth.js; Rock converts MIDI with mtof first. Only worth it once AUD-03/04 envelopes are shared.
- **Risk:** Held vs decaying envelope and filtered vs unfiltered sub are clearly audible; needs both flags.
- **Lines removable:** 8

#### AUD-08 — Look-ahead step scheduler loop: Music.tick vs Rock.tick (+ setInterval timer setup)

- **Members:** `src/music.js:166` Music.tick; `src/rock.js:108` Rock.tick
- **Intent:** Web Audio look-ahead sequencer: on a JS timer, schedule every 16th-note step whose time falls within the look-ahead window, advancing next/step.
- **Differences:** Music: setInterval 25 ms (line 87), look-ahead 0.15 s, step length computed per tick from bpm, NO catch-up - after a timer stall it schedules every missed step at once (a burst of stale notes in the past). Rock: setInterval 40 ms (line 73), look-ahead 0.3 s, constant STEP, returns if no section, and SKIPS missed steps (ceil((now-next)/STEP)) keeping step count aligned. Music calls this.schedule(step, t, sd); Rock calls this.play(sec, step, t).
- **Recommendation:** src/synth.js: class StepClock { constructor(ctx, {stepDur, lookahead, interval, skipMissed=true}, onStep) ; start(t0); stop(); } used by both. Music.schedule / Rock.play become the onStep callbacks.
- **Risk:** Adopting Rock's skip-missed logic in Music changes behaviour after window/tab stalls (no note burst) - a fix, but a change. Different look-ahead/interval values must be preserved per user to keep identical timing jitter.
- **Lines removable:** 8

#### AUD-11 — Gain-node-connected-to-dest factories and voice-bus setup: Music `bus` closure, Rock `gate` / `amp` closures, Music/Rock out-gain fade-in

- **Members:** `src/music.js:63` Music constructor (out fade-in 63-66, bus() 74-79); `src/rock.js:38` Rock constructor (out fade-in 38-40, amp() 49-64); `src/rock.js:78` Rock.gates (gate() 84-88); `src/music.js:211` Music.filter (biquad factory; Rock builds the same biquads inline at 54-59, 180-182, 228-231)
- **Intent:** Build an output gain that fades in from 0, and small gain/filter nodes pre-connected to a destination for per-instrument buses.
- **Differences:** Music out: 0 -> 1 over 2 s (0.4 s for boss), feeds musicBus and a convolver reverb. Rock out: 0 -> 0.72*max(1, sfx/0.6) over 1.5 s, feeds a limiter (threshold -3, ratio 20) straight into audio.master, deliberately bypassing musicBus. bus(v) sets gain value v; gate(dest) default gain 1. Rock never uses a filter helper; it repeats createBiquadFilter + type + frequency (+Q) 3 times.
- **Recommendation:** src/synth.js: gainTo(ctx, dest, value=1) and filter(ctx, type, freq, q=1) (promote Music.filter to a free function and use it in Rock amp/bass/noiseHit). Keep the two out-chain topologies separate (different routing by design).
- **Risk:** None for helpers. Do NOT unify the out routing: Rock must bypass musicBus (smoke test 'finale-music-ignores-volume' in src/smoke.js:189 depends on it).
- **Lines removable:** 12

#### AUD-12 — finale.js ad-hoc one-shot SFX duplicate the Audio.play dispatch path

- **Members:** `src/audio.js:87` Audio.play; `src/finale.js:762` Finale.sfx; `src/finale.js:487` Finale.ding
- **Intent:** Play a named procedural one-shot: create a per-sound gain on sfxBus, call noiseHit/tone primitives, disconnect later.
- **Differences:** Audio.play adds distance attenuation, 30 ms same-name throttle, 5 ms offset, disconnect after 4 s, and looks the recipe up in SOUNDS. Finale.sfx re-implements the out-gain/sfxBus/disconnect(3 s) plumbing for 'splash' and 'rev' recipes; Finale.ding calls A.tone directly on A.sfxBus with no per-sound gain.
- **Recommendation:** Add splash, rev and ding recipes to SOUNDS in src/audio.js and replace Finale.sfx/ding bodies with A.play('splash') etc. (ding's delayed 'door' stays as is).
- **Risk:** play() throttles identical names within 30 ms and starts 5 ms later instead of 10 ms; negligible. ding gains a per-sound gain node (unity) - inaudible.
- **Lines removable:** 10

### rendering

#### R8 — Outlined floating text (strokeText then fillText) in three places

- **Members:** `src/render/renderer.js:2108` Renderer.drawOverlayUI (floating damage/info texts); `src/finale.js:1612` Finale.drawFx (damage numbers, 'as in the game'); `src/hud.js:165` Hud.mapText
- **Intent:** Draw readable text with a dark outline behind a coloured fill.
- **Differences:** Renderer: font '800 {size*u*pop}px Fredoka', stroke rgba(30,20,25,0.9), lw max(2, 0.08u), rises and pops with life, alpha min(1, f*2.5). Finale: '700 30px Fredoka', stroke EDGE #2a1d16, lw 7, alpha clamp01(life*3), no pop. Hud: '800 12px Nunito', stroke rgba(28,22,30,0.85), lw 3, baseline bottom, y-7. finale's own comment says it mimics the game's damage numbers but weight, outline colour and animation differ.
- **Recommendation:** sprites.js export function outlinedText(ctx, text, x, y, fill, stroke, lw) (just the two draw calls + lineJoin='round'); callers keep their own font/alpha. Optionally make finale use the renderer's pop/rise curve so cutscene damage numbers match the game.
- **Risk:** Pure helper extraction: none. Harmonising finale numbers with the game's: weight 700->800, outline colour and pop animation would change visibly.
- **Lines removable:** 6

#### R9 — Two particle systems: Renderer emit/burst/stepEffects/drawParticle vs Finale part/burstAt/updateFx/drawFx (name collision 'burst' is a false match)

- **Members:** `src/render/renderer.js:270` Renderer.emit; `src/render/renderer.js:277` Renderer.burst; `src/render/renderer.js:494` Renderer.stepEffects; `src/render/renderer.js:1944` Renderer.drawParticle; `src/finale.js:660` Finale.part; `src/finale.js:674` Finale.burstAt; `src/finale.js:714` Finale.updateFx (particle part); `src/finale.js:1565` Finale.drawFx (particle part); `src/finale.js:497` Finale.burst (NOT a duplicate: spawns the zombie horde out of the lift)
- **Intent:** Spawn n randomised particles at a point and integrate/draw them each frame.
- **Differences:** Coordinates: renderer is top-down (x, z, h; vx, vz, vh) projected via sy(z) - h*K*u; finale is side-on (x, depth d, h; only vx, vh) projected via gy(d) - h*PX*ds(d). Physics: renderer linear drag max(0,1-drag*dt) on all axes, particles land and slide (h clamped to 0, vx*=0.6); finale exponential drag exp(-drag*dt), gravity-only on vh, particles die on landing (blood spawns splats). Spawning: renderer speed*(0.3..1), life*(0.6..1.2), size*(0.6..1.4), up = o.up*speed*rand; finale speed*rand(0.3,1), life*(0.6..1.2), size*(0.7..1.3), vh = sin(a)*v + up*rand(0.5,1). Pooling: renderer recycles a slot at cap (MAX_PARTICLES scaled by quality), finale keeps a free list, cap 900. Shapes: renderer {circle/square, leaf, spark, streak, glow pass}; finale kinds {f flame shrinking, F outlined fireball, g additive glow, s smoke, r rotating debris rect, b blood, w shockwave ellipse}. Renderer.burst vs Finale.burst: unrelated (finale.burst is a scripted horde-spawn event); the real counterpart is burstAt.
- **Recommendation:** Do not merge the systems (projections and looks differ). If anything, extract a projection-agnostic core in src/render/particles.js: class Particles { spawn(o), burst(pos, n, cols, speed, life, size, o), step(dt, onLand) } with the projection and per-kind draw left to each caller. Realistic payoff is small; keep separate unless the cutscene grows. Rename Finale.burst to e.g. hordeBurst to remove the misleading collision.
- **Risk:** High if merged: drag model and landing behaviour would change particle trails/lifetimes in both the game and the cutscene.
- **Lines removable:** 25

#### R10 — Explosion recipe implemented twice: Renderer 'boom' event vs Finale.explode

- **Members:** `src/render/renderer.js:2271` Renderer.handleEvent case 'boom'; `src/finale.js:685` Finale.explode (drawing part)
- **Intent:** Fireball + smoke + shock ring + screen flash/shake + scorch decal.
- **Differences:** Renderer: flat ring (#ffb050), 14 glowing fire motes (#ffb030/#ff6a1a/#ffe070) with grow, 7 grey smoke, light flash (#ffa040) via glow sprite, scorch splat #1e1a16 a 0.35, shake capped by camera distance. Finale: glow core, 9 outlined 'F' fireballs, 8 flat sparks, 9 purple-grey smoke, 9 debris rects, 'w' shockwave ellipse, full-screen white flash, unclamped shake +10*power, scorch #2a2224; finale also applies gameplay knockback to zombies. Palettes differ (finale smoke is purple-tinted to fit the dawn grade).
- **Recommendation:** Keep separate; at most share a palette const (FIRE_COLS) in sprites.js. Merging requires R9 first.
- **Risk:** Any merge visibly changes the cutscene's cartoon fireballs (outlined 'F' kind has no renderer equivalent).
- **Lines removable:** 0

#### R11 — Offscreen canvas create+cache pattern repeated (no shared helper)

- **Members:** `src/finale.js:783` Finale.sprite; `src/render/renderer.js:2021` Renderer.glowSprite; `src/render/renderer.js:317` Renderer.splatSprite; `src/render/renderer.js:651` Renderer.buildSprite; `src/render/sprites.js:102` gunSprite (gunCache); `src/render/sprites.js:459` portraitURL (portraitCache); `src/render/sprites.js:182` gunIconURL (iconCache)
- **Intent:** Look up a key in a Map; on miss create a canvas of a given size, draw into it once, store it.
- **Differences:** Finale.sprite is the most general: (key, w, h, draw) with HiDPI scale S, lineJoin/lineCap round, returns {c,w,h}. glowSprite fixed 128px radial gradient. splatSprite 64px blob. buildSprite sizes from the solid and temporarily swaps this.ctx; also tracks .u/.used for eviction. gunSprite/portrait add data-URL conversion.
- **Recommendation:** sprites.js export function cachedCanvas(cache, key, w, h, draw, scale = 1) returning the canvas (setting lineJoin/lineCap round). Use it for Finale.sprite, glowSprite, splatSprite, portraitURL; leave buildSprite (eviction metadata) and gunSprite (custom return shape) as is.
- **Risk:** Low; only if lineJoin/lineCap defaults are applied where they were not before (glow/splat fills are unaffected).
- **Lines removable:** 15

#### R12 — Star / sparkle polygon paths in three files

- **Members:** `src/finale.js:1627` star; `src/render/sprites.js:701` drawSparkle; `src/hud.js:518` Hud.drawMap (inline 5-point objective star)
- **Intent:** Trace an n-point star (alternating outer/inner radius) path.
- **Differences:** finale.star: 5 points, inner 0.45r, starts at -90deg, fills with current fillStyle. hud: 5 points, outer 7 inner 3 (0.43), starts at -90deg, stroked+filled by caller. drawSparkle: 4 points, inner 0.35s, starts at 0deg, rotates over time and draws a 1.8x halo at 0.3 alpha. finale and hud stars are the same shape at different sizes.
- **Recommendation:** sprites.js export function starPath(ctx, x, y, points, rOuter, rInner, rot = -Math.PI/2) (beginPath+closePath only). finale.star -> starPath(...);c.fill(). hud marker -> starPath(g, px, pz, 5, 7, 3). drawSparkle can use it for both passes.
- **Risk:** None if the exact radii/rotations are passed (finale inner 0.45, hud 3/7).
- **Lines removable:** 12

#### R13 — Two-pass 'outlined stroke' (wide dark stroke then narrower colour stroke) repeated

- **Members:** `src/render/sprites.js:348` drawPerson.drawArms; `src/render/sprites.js:576` drawZombieExtras (abomination arms); `src/render/renderer.js:1161` Renderer.drawFence (rails); `src/finale.js:1339` Finale.drawTruss; `src/finale.js:1379` Finale.drawRail; `src/finale.js:1530` Finale.drawFx (bolt glow+core); `src/render/renderer.js:1912` Renderer.drawEffects (bolt glow+core)
- **Intent:** Stroke the current path twice: an outline/glow colour at width w1, then the body colour at width w2.
- **Differences:** Sprites/renderer use OUT outline with width body+2lw or 0.13u vs 0.08u; finale uses EDGE 16/10 and 12/7 and rebuilds the path inside the loop; bolts use translucent glow + bright core.
- **Recommendation:** sprites.js export function stroke2(ctx, outer, w1, inner, w2) that strokes the existing path twice. Finale truss/rail would build the path once and call stroke2 instead of rebuilding it per pass (also a small perf win).
- **Risk:** None for straight extraction.
- **Lines removable:** 12

#### R14 — finale.js hand-rolls fill+stroke 26 times instead of using sprites.fillStroke

- **Members:** `src/render/sprites.js:48` fillStroke; `src/finale.js:982` Finale.midChunk / drawLift / drawCar / drawWallPiece / drawTruss / drawRail / drawTruck (26 'c.fill(); c.stroke();' pairs)
- **Intent:** Fill the current path with a colour and stroke it with the outline.
- **Differences:** finale sets lineWidth/strokeStyle once (EDGE, 4-5px) and relies on that state; fillStroke sets fill, stroke colour and width on every call. Some finale sites temporarily change strokeStyle (boarded windows, fence posts) and must restore it.
- **Recommendation:** Import fillStroke in finale.js and replace 'c.fillStyle = X; c.fill(); c.stroke();' with fillStroke(c, X, EDGE, 5). Removes the fragile shared-state restores (e.g. midChunk lines 1047-1048, 1080-1081).
- **Risk:** Low; lineWidth must be passed per site (4 in midChunk, 5 elsewhere) or outlines thicken.
- **Lines removable:** 30

#### R15 — Occlusion fade decision duplicated: Renderer.fadeFor vs inline fade calls in drawSolid/drawCottage

- **Members:** `src/render/renderer.js:674` Renderer.fadeFor; `src/render/renderer.js:804` Renderer.drawSolid (tree, wall/concrete/lab, silo, tower inline fades); `src/render/renderer.js:1086` Renderer.drawCottage (inline fade)
- **Intent:** Pick the occlusion footprint for a solid so it turns translucent when the local player is behind it.
- **Differences:** Same footprints (tree: x-0.8, z-0.8, 2.6, 1.8, 3.4; walls/buildings: own box). drawSolid's inline calls only matter on the uncached path (noFade=true inside buildSprite); windmill (s.h+1.5) is only inline because it is ANIMATED.
- **Recommendation:** Have drawSolid apply this.fadeFor(s) once at the top (adding windmill to fadeFor) and drop the per-case fade calls; keeps one source of truth.
- **Risk:** Low; must preserve tree passing alpha into drawTree rather than globalAlpha (same visual).
- **Lines removable:** 8

#### R16 — Floating gun sprite / light-beam gradient blits repeated in Renderer

- **Members:** `src/render/renderer.js:1249` Renderer.drawStatic forge (gun hover); `src/render/renderer.js:1478` Renderer.drawBox (gun hover); `src/render/renderer.js:1669` Renderer.drawPickup weapon (gun hover + beam); `src/render/renderer.js:1692` Renderer.drawPickup item (beam)
- **Intent:** Draw S.gunSprite centred at a point; draw a vertical fading colour beam above a pickup.
- **Differences:** Gun scales 1.2u/1.3u/1.4u; pickup also rotates. Beams: weapon 0.5u x 3u at alpha 0.4, item 0.6u x 5u at alpha 0.45.
- **Recommendation:** Renderer helpers drawGunAt(wid, lvl, scale, X, Y) and beam(X, Y, w, h, col, a).
- **Risk:** None.
- **Lines removable:** 8

#### R17 — Military olive vehicle palette duplicated: finale truck literals vs trailer HELI constant

- **Members:** `src/finale.js:1409` Finale.drawTruck; `src/trailer.js:227` HELI / drawHeli
- **Intent:** Colour the extraction vehicle (body, dark panel, glass, cream stripe).
- **Differences:** Identical values: body #6f7d3c, dark #56632c, stripe #f2e6c4, glass #9fd3f0 (finale uses it as rgba(159,211,240,0.55)). Edge differs (#2a1d16 vs #24170f). Shapes are unrelated (side-on truck vs top-down heli) so only the palette is shared.
- **Recommendation:** Export const ARMY = { body, dark, glass, stripe } from sprites.js; use it in both.
- **Risk:** None.
- **Lines removable:** 1

#### R26 — Engine vs rotor sound synth (audio, not rendering; cross-reference for the audio reviewer)

- **Members:** `src/finale.js:1638` engineSound; `src/trailer.js:333` rotorSound
- **Intent:** Looped low-passed noise chopped by a square LFO into the sfx bus, with set(level) / stop().
- **Differences:** engine: lp 320Hz, chop 0.6, LFO 16Hz depth 0.35, plus a sawtooth growl (46Hz -> lp 170 -> 0.35), set(v, rev) also sweeps LFO and growl, stop guarded by 'stopped'. rotor: lp 420Hz, chop 0.55, LFO 11Hz depth 0.45, no growl, set(v, tc), stop unguarded.
- **Recommendation:** audio.js export function chopNoise(A, {lp, chop, lfo, depth, growl?}) returning {out, lfo, growl, set, stop}; both become a few lines.
- **Risk:** None if parameters preserved; rotor stop() would gain the idempotence guard.
- **Lines removable:** 20

#### R27 — Math helpers rand / wrap / smooth duplicated between finale.js and trailer.js (cross-reference)

- **Members:** `src/finale.js:19` rand; `src/finale.js:24` wrap; `src/finale.js:22` smooth; `src/trailer.js:53` rand; `src/trailer.js:54` wrap; `src/trailer.js:56` smooth
- **Intent:** Uniform random in [a,b); wrap angle to (-pi, pi]; smoothstep.
- **Differences:** rand and wrap byte-identical. smooth differs: finale clamps t to [0,1] first, trailer does not (trailer callers clamp with Math.min(1, ...) themselves, and all inputs are >= 0).
- **Recommendation:** Shared src/util/math.js (likely already flagged by the utils reviewer); use the clamping smoothstep.
- **Risk:** None.
- **Lines removable:** 3

## LOW confidence

### simulation

#### S05 — finale.js updateZombies / explode / airstrike vs Game methods of the same name (REJECT)

- **Members:** `src/finale.js:397` Finale.updateZombies; `src/game/sim.js:1589` Game.updateZombies; `src/finale.js:685` Finale.explode; `src/game/sim.js:575` Game.explode; `src/finale.js:537` Finale.airstrike; `src/game/sim.js:866` Game.airstrike
- **Intent:** Name collision only: finale versions drive a scripted side-on 2.5D cutscene; sim versions are the authoritative top-down gameplay.
- **Differences:** Finale.updateZombies is a 1-D x/depth/height state machine (run/blocked/leap/bed/fly/dead/fall) keyed to a truck, Math.random driven, no grid, no flow field, no damage to players. Finale.explode is particles + shake + knock-back (kill(z) and ballistic fly), no falloff damage. Finale.airstrike queues 4 fixed-offset shells relative to the truck; Game.airstrike samples seeded disc positions and pushes damaging strikes. No shared logic beyond trivial helpers; sim must stay DOM-free and finale must not use the seeded rng.
- **Recommendation:** Keep both. Optional: rename finale methods (e.g. updateHorde, blast, callShells) to avoid confusion in search. Inside finale, the ballistic integrate step (h += vh*dt; vh -= g*dt; rot += vrot*dt) is repeated 4x (lines 452-455, 471-473, 748-751, 742) and could be a local helper.
- **Risk:** n/a
- **Lines removable:** 0

#### S06 — mapgen ctx.free vs trailer steer() free (REJECT)

- **Members:** `src/game/mapgen.js:126` ctx.free; `src/trailer.js:120` free (closure in Survivor.steer)
- **Intent:** Unrelated: ctx.free checks a w x d cell rectangle is in-bounds, empty AND not reserved during map building; trailer free(t) tests whether a circle 0.8m ahead at angle t is unblocked (physics.circleBlocked).
- **Differences:** Different inputs (cells vs angle), different data (reserved mask vs sgrid). No overlap.
- **Recommendation:** Keep both.
- **Risk:** n/a
- **Lines removable:** 0

#### S07 — finale pick vs session pick (REJECT); real duplicate is rng.pick

- **Members:** `src/finale.js:20` pick; `src/session.js:140` Session.pick; `src/game/rng.js:12` rng.pick
- **Intent:** finale.pick = random array element (Math.random); Session.pick(i) = player chose level-up card i (UI/network handler).
- **Differences:** Session.pick has nothing in common. finale.pick has the same shape as seeded rng.pick but uses Math.random (|0 vs Math.floor, equivalent for these ranges).
- **Recommendation:** Keep Session.pick. Move finale.pick into the shared cosmetic helper module (S02).
- **Risk:** n/a
- **Lines removable:** 0

#### S26 — Segment sampling: clearPath vs structBetween

- **Members:** `src/game/physics.js:114` clearPath; `src/game/sim.js:1788` structBetween; `src/game/physics.js:106` hasLOS (DDA, different method)
- **Intent:** Walk a segment in fixed steps testing each sample.
- **Differences:** clearPath step 0.35, samples i=1..steps INCLUDING the endpoint, tests circleBlocked (grid + sgrid). structBetween step 0.3, samples i=1..n-1 EXCLUDING the endpoint, returns the struct object. hasLOS is exact DDA over bullet-blocking cells only.
- **Recommendation:** Probably keep; a generic walkSegment(x1,z1,x2,z2,step,fn,includeEnd) would save ~4 lines but obscure intent.
- **Risk:** Endpoint handling would change zombie behaviour if unified carelessly.
- **Lines removable:** 4

#### S28 — maps.js build() functions: shared idioms, not near-identical builders

- **Members:** `src/data/maps.js:55` map 1 build; `src/data/maps.js:208` map 2 build; `src/data/maps.js:375` map 3 build; `src/data/maps.js:498` map 4 build; `src/data/maps.js:623` map 5 build
- **Intent:** Each builder lays out a unique map; the five are NOT near-identical.
- **Differences:** Repeated idioms: barrel-or-crate scatter (333, 456, 672), lootCar scatter guarded by c.free(x-1,z,5,2) (280, 320, and vertical variant 321), rock scatter with rng.int sizes (166, 453, 578), 5-point playerSpawn cluster (154, 327, 444, 565, 675; offsets differ slightly per map), perk/box/forge/boonshop spot blocks on every map. All draw from the per-map seeded rng (mapgen.js:20), so any helper must make the same rng calls in the same order or every later feature, zombie spawn point and test result moves.
- **Recommendation:** Optional ctx helpers in mapgen.js: c.junk(n, area), c.parkedCars(n, horizontal, area), c.spots(type, [[x,z],...]), c.perks({tough:[x,z],...}). Keep layouts as-is.
- **Risk:** Medium if RNG order changes (world layout shifts); none if helpers wrap the exact same closures.
- **Lines removable:** 15

#### S29 — mapgen 3x3 free-neighbourhood check duplicated (one copy is dead)

- **Members:** `src/game/mapgen.js:264` finalizeSpots zspawn check; `src/game/mapgen.js:277` randomFreeCells check
- **Intent:** All 9 cells around (x,z) are free.
- **Differences:** Identical loops. randomFreeCells has no callers (see dead list), so deleting it removes the duplicate.
- **Recommendation:** Delete randomFreeCells; nothing to merge afterwards.
- **Risk:** None.
- **Lines removable:** 0

#### S30 — Grid pathfinding: Game.gridPath (BFS) vs FlowField (Dijkstra)

- **Members:** `src/game/sim.js:2402` Game.gridPath; `src/game/flowfield.js:17` FlowField
- **Intent:** Shortest walkable route over the grid.
- **Differences:** gridPath: single-source 4-neighbour BFS ignoring sgrid, then LOS string-pulling to corners; used once for the escort drone. FlowField: multi-source 8-neighbour Dijkstra with structure and narrow-gap costs, incremental. Replacing would change the escort route length/timing.
- **Recommendation:** Keep.
- **Risk:** n/a
- **Lines removable:** 0

#### S31 — finale.chaserType hand-rolled weighted pick vs rng.weighted

- **Members:** `src/finale.js:293` chaserType; `src/game/rng.js:20` rng.weighted
- **Intent:** Weighted random choice.
- **Differences:** finale uses Math.random, compares (r -= w) < 0 (rng.weighted uses <= 0), falls back to 'runner'. rng.weighted is bound to a seeded instance.
- **Recommendation:** Optionally export a standalone weighted(rnd, items, weightOf) from rng.js and have rng.weighted delegate; finale passes Math.random. Low value.
- **Risk:** None for the sim if rng.weighted's body is unchanged.
- **Lines removable:** 3

#### S32 — Mystery Box gun roll vs container gun roll

- **Members:** `src/game/sim.js:1306` updateBox spin result; `src/game/sim.js:1372` openContainer weapon roll
- **Intent:** rollRarity then rng.weighted over guns available at that rarity.
- **Differences:** Box: luck 1 + wave*0.06, min 1, excludes guns the user holds (fallback to gunsFor), weight boxWeight. Container: luck def.luck + wave*0.06, min def.minRarity, weight 3 for this map's guns else 1. Same RNG order (rarity, then gun).
- **Recommendation:** Optional rollGun(luck, min, weightOf, exclude); gunsFor already shared. Small gain.
- **Risk:** None if call order preserved.
- **Lines removable:** 2

#### S33 — Distance / angle-to idioms re-inlined (Math.hypot x22 in sim, x13 trailer; atan2 to target x14)

- **Members:** `src/game/sim.js:47` dist2 (local, used ~30x); `src/game/sim.js:493` Math.hypot(z.x - p.x, z.z - p.z) and similar (see 535, 581, 585, 589, 670, 809, 1885, 1937, 1938, 1958, 2080, 2305); `src/game/sim.js:1820` Math.atan2(tgt.z - z.z, tgt.x - z.x) (also 1824, 1841, 1849, 1927, 1944, 1963, 2065, 2115, 923, 1358); `src/trailer.js:92` Math.hypot(...) bot distance checks
- **Intent:** Euclidean distance / heading between two {x,z} points.
- **Differences:** dist2 is module-private to sim.js. Several hypot comparisons against a radius could be dist2 < r*r, but sqrt-vs-square rounding can flip exact-boundary cases, so for zero-drift keep hypot.
- **Recommendation:** src/game/mathutil.js exporting dist2, dist(a,b), angleTo(a,b), angDiff; pure, imported by sim, physics, trailer.
- **Risk:** None if formulas kept; tiny seeded drift if hypot->dist2 conversions are done.
- **Lines removable:** 0

#### S34 — Projectile object literals (7 sites) and small emit/reset snippets

- **Members:** `src/game/sim.js:477` lob shell; `src/game/sim.js:484` projectile gun; `src/game/sim.js:692` frag; `src/game/sim.js:1821` spit; `src/game/sim.js:1942` rock; `src/game/sim.js:1950` volley; `src/game/sim.js:1965` hook; `src/game/sim.js:722` 'nope' sfx emit (also 732, 766, 792, 953); `src/game/sim.js:400` weapon swap reset (also forge take 1079-1085)
- **Intent:** Boilerplate creation of projectiles / UI feedback.
- **Differences:** Field sets differ per projectile; nope/swap snippets identical.
- **Recommendation:** Optional spawnProj(props) with defaults {y, vy:0, g:0}, nope(p), equipSlot(p, slot).
- **Risk:** None.
- **Lines removable:** 6

#### S35 — Story zone membership checks

- **Members:** `src/game/sim.js:638` killZombie souls zone; `src/game/sim.js:2499` deliver; `src/game/sim.js:2505` escort near; `src/game/sim.js:2530` defend; `src/game/sim.js:2552` extract
- **Intent:** dist2(p, zone) < zone.r^2 (alive players).
- **Differences:** escort uses step.radius and ss.pos instead of a zone object.
- **Recommendation:** inZone(p, zone) helper.
- **Risk:** None.
- **Lines removable:** 0

### tests

#### T20 — Human-like trailer bot (Survivor) vs test bots

- **Members:** `src/trailer.js:62` Survivor (pickTarget/newWaypoint/steer/input); `src/stresslive.js:40` teamBot; `test/bosstest.mjs:30` inline orbit-the-boss input
- **Intent:** Drive a player for automation.
- **Differences:** Survivor deliberately differs: LOS-only targets, eased aim with sway, burst fire, waypoint roaming with wall steering, stuck detection, ability on crowd. bosstest orbits the boss at a sinusoidal range without firing. Only the 'nearest zombie' scan overlaps.
- **Recommendation:** Keep separate; at most reuse T4's nearest() inside pickTarget's loop (it scores, not just distance, so probably not).
- **Risk:** n/a
- **Lines removable:** 0

#### T21 — Double build in CI and per-script build prefix

- **Members:** `.github/workflows/release.yml:44` Test step: npm test (runs node build.js); `.github/workflows/release.yml:48` Build exes: npm run dist (runs node build.js again); `package.json:10` every script prefixes `node build.js &&`; `stress` = last part of `test`
- **Intent:** Build then run something.
- **Differences:** CI builds the bundle twice (~seconds, esbuild). `npm run stress` == the coopstress tail of `npm test`. Each harness script (smoke/perf/trailer/finale/crashtest) is `node build.js && node scripts/run.js --flag`.
- **Recommendation:** Optional: `"prebuild-free"` pattern: make test scripts not build and add `pretest`: `node build.js`; or in CI call `node build.js` once then `npm run test:only` and `electron-builder` directly. `stress` alias can stay as a convenience. Note: CI never runs smoke/stress:live/perf (Electron, display needed), so the renderer harnesses are only run manually.
- **Risk:** None material.
- **Lines removable:** 0

### app

#### APP-16 — $ DOM helper defined in both hud.js and main.js

- **Members:** `src/hud.js:9` $ (root, sel) => root.querySelector(sel); `src/main.js:22` $ (s) => document.querySelector(s)
- **Intent:** querySelector shorthand.
- **Differences:** Confirmed same intent but different signature: hud's is root-scoped and is used exactly once, to define the local `q` closure (hud.js:45); main's is document-scoped and used ~100 times. session.js uses document.getElementById('hud'/'game') 5 times instead.
- **Recommendation:** Not worth a shared module. Delete hud.js's `$` and write `const q = (s) => root.querySelector(s);` (removes 1 line). If a dom util is ever added, `$(sel, root = document)` covers both.
- **Risk:** None.
- **Lines removable:** 1

#### APP-17 — Input.setBinds vs Session.setBinds (name collision) and Session.start re-doing setBinds

- **Members:** `src/input.js:83` Input.setBinds(binds); `src/session.js:42` Session.setBinds(keys); `src/session.js:73` Session.start (lines 73-75); `src/hud.js:177` Hud.setKeys
- **Intent:** Apply rebound controls.
- **Differences:** Rejected as a duplicate: Session.setBinds takes profile overrides, resolves them, and delegates to Input.setBinds (builds the code->act lookup) and Hud.setKeys (labels). Layered, not duplicated. Minor: Session.start lines 73-75 repeat Session.setBinds' body inline; Hud constructor calls setKeys(resolveBinds()) and Input's default param resolveBinds() although the only callers always pass binds right after.
- **Recommendation:** Keep both. Optionally in Session.start construct Input/Hud and then call `this.setBinds(this.app.profile.settings.keys)` once; drop Hud constructor's `this.setKeys(resolveBinds())` (and its resolveBinds import) if Session stays the only constructor.
- **Risk:** None.
- **Lines removable:** 2

#### APP-18 — Error-to-string normalisation repeated across renderer and main

- **Members:** `src/main.js:159` reportError: (err && (err.stack || err.message)) || String(err); `src/perf.js:112` String((err && err.stack) || err); `src/net.js:66` friendly default: String((err && err.message) || err || 'Connection failed'); `electron/main.js:40` uncaughtException: String(e && e.message), String(e && e.stack); `electron/relay.js:29` String(err.message || err)
- **Intent:** Turn an unknown thrown value into text.
- **Differences:** Some prefer stack, some message; different runtimes. Error REPORTING itself is not duplicated: electron saveCrash -> pending-crash.json -> crash:take -> App.reportError -> logError -> bugreport.sendReport is a single chain; Session's rAF try/catch and window error/unhandledrejection all funnel into App.reportError.
- **Recommendation:** Keep; optionally a 1-line `errText(e)` in main.js used by reportError and perf.
- **Risk:** None.
- **Lines removable:** 0

#### APP-19 — Overlay show/hide via raw classList calls (13 sites) with '#overlay-pause' hide repeated 4x

- **Members:** `src/main.js:303` openGameSettings; `src/main.js:626` onDisconnected; `src/main.js:902` quitToMenu; `src/main.js:964` onGameEnd; `src/main.js:114` hideScreens (vs show())
- **Intent:** Toggle overlay/screen visibility.
- **Differences:** hideScreens is show() with no matching id and none of show()'s side effects (music, backdrop, render) - which is why it exists. Overlays use .show, screens .active.
- **Recommendation:** Optional `overlay(name, on)` helper; endSession() could hide #overlay-pause itself, removing the explicit hide in onGameEnd/quitToMenu/onDisconnected. Keep hideScreens.
- **Risk:** Low.
- **Lines removable:** 3

#### APP-20 — Event-list accumulation before a snapshot send in Session (netEvents) and Net (heldEvents)

- **Members:** `src/session.js:214` frame host branch (netEvents, SNAP_INTERVAL); `src/net.js:294` Net.sendSnap (heldEvents)
- **Intent:** Buffer one-off sim events so they ride along with the next snapshot actually sent.
- **Differences:** Session buffers between 50 ms send ticks (global, uncapped, flushed every tick); Net buffers per connection while that connection is congested (capped at 400). Two different reasons; the snapshot wire shape {t:'snap', s:{...snap, E}} is built in session.js and rebuilt in sendSnap. Snapshot encoding is otherwise not split: Game.snapshot() builds it, Session.onNet decodes it.
- **Recommendation:** Keep. (See APP-01 for the relay, which has neither buffer per client.)
- **Risk:** n/a
- **Lines removable:** 0

#### APP-21 — Electron launcher boilerplate in scripts/run.js and scripts/stress.js

- **Members:** `scripts/run.js:6` clean env + spawn(electron, ['.', ...]); `scripts/stress.js:7` clean env + spawn(electron, ['.', '--stress=' + role])
- **Intent:** Launch Electron with ELECTRON_RUN_AS_NODE removed.
- **Differences:** stress.js captures stdout for SMOKE REPORT; run.js inherits stdio.
- **Recommendation:** Optional `scripts/electron-env.js` exporting `spawnElectron(args, opts)`; 3 lines each. Low value.
- **Risk:** None.
- **Lines removable:** 3

### audio

#### AUD-14 — Detuned oscillator stacks (unison voices) repeated across instruments

- **Members:** `src/music.js:321` Music.strings; `src/music.js:331` Music.horn; `src/music.js:357` Music.synth; `src/music.js:367` Music.choir; `src/rock.js:156` Rock.chord
- **Intent:** Several sawtooth oscillators at small detune offsets into a filter for width.
- **Differences:** Detune sets differ (+-6, +-8, -9/0/9, rock -7/+7 plus fifth and octave), filters differ (lowpass, swept lowpass, resonant q7, two formant bandpasses), envelopes differ.
- **Recommendation:** Optional tiny helper unison(ctx, type, f, t, end, dest, detunes=[-6, 6]) to replace the repeated osc pairs; keep the instruments as separate voices.
- **Risk:** None if detune lists are preserved.
- **Lines removable:** 4

#### AUD-15 — Random-noise buffer generators: Audio.init noise vs Music.impulse

- **Members:** `src/audio.js:26` Audio.init (noise buffer lines 26-29); `src/music.js:90` Music.impulse
- **Intent:** Fill an AudioBuffer with white noise.
- **Differences:** Audio: 2 s mono flat white noise shared by all SFX/music/rock/finale/trailer. Music.impulse: 2.4 s STEREO noise shaped by (1-i/len)^3 decay, used as reverb impulse response, cached on audio.reverbIR. Rock and Music correctly reuse audio.noise - no third copy.
- **Recommendation:** Keep both; optionally share noiseBuffer(ctx, sec, channels, shape = () => 1). Consider moving impulse() to Audio (it caches on audio anyway) since it is per-context not per-song. Also consider lengthening audio.noise or looping long hits (see AUD-05 truncation).
- **Risk:** None.
- **Lines removable:** 3

#### AUD-16 — Dynamics compressor setup: Audio.init sfx compressor vs Rock limiter

- **Members:** `src/audio.js:21` Audio.init (compressor); `src/rock.js:41` Rock constructor (limiter)
- **Intent:** Insert a DynamicsCompressorNode before master.
- **Differences:** Audio uses default compressor params as SFX bus glue; Rock configures a brick-wall limiter (threshold -3 dB, knee 4, ratio 20, attack 3 ms, release 150 ms) for the cutscene score.
- **Recommendation:** Keep separate - different purposes. Not a merge candidate.
- **Risk:** n/a
- **Lines removable:** 0

#### AUD-17 — Name collision only: Audio.setIntensity vs Music.setIntensity

- **Members:** `src/audio.js:125` Audio.setIntensity; `src/music.js:113` Music.setIntensity
- **Intent:** Audio.setIntensity is the facade (switches to/from the shared 'boss' song with a 6 s hang time, remembers areaSong) and then delegates to Music.setIntensity, which ramps the current song's bass/drum/arp bus gains.
- **Differences:** Layered responsibilities, not duplicates; Audio's version calls Music's. Note src/trailer.js:460 stubs A.setIntensity and src/trailer.js:652 calls A.music.setIntensity(1) directly.
- **Recommendation:** Keep both (REJECT as duplicate). Optionally rename Music.setIntensity to setLayers for clarity.
- **Risk:** n/a
- **Lines removable:** 0

#### AUD-18 — Name collision only: Audio.play vs Rock.play; Rock.play is the analogue of Music.schedule

- **Members:** `src/audio.js:87` Audio.play; `src/rock.js:123` Rock.play; `src/music.js:176` Music.schedule
- **Intent:** Audio.play triggers a named SFX; Rock.play renders one 16th step of a pattern-string section. Rock.play and Music.schedule both render a single sequencer step.
- **Differences:** Audio.play vs Rock.play: unrelated (REJECT). Rock.play vs Music.schedule: same role, different data model (Rock: x/c/m pattern strings; Music: per-style code in STYLES).
- **Recommendation:** Rename Rock.play to Rock.renderStep to avoid confusion. Merging Rock into Music as a 'rock' style is possible but needs design (Rock bypasses musicBus, uses its own limiter, section gates and catch-up); not recommended now.
- **Risk:** n/a for rename.
- **Lines removable:** 0

### rendering

#### R18 — Name collisions sx / sy / resize / draw: same names, different projections (keep)

- **Members:** `src/render/renderer.js:192` Renderer.sx; `src/render/renderer.js:195` Renderer.sy; `src/finale.js:775` Finale.sx; `src/finale.js:778` Finale.sy; `src/render/renderer.js:115` Renderer.resize; `src/finale.js:800` Finale.resize; `src/render/renderer.js:531` Renderer.draw; `src/finale.js:812` Finale.draw
- **Intent:** World->screen transform, backing-store sizing, frame draw.
- **Differences:** Renderer.sx/sy: top-down (x - cam.x)*u + W/2, (z - cam.z)*u + H/2 with u = 42*zoom*dpr. Finale.sx/sy: side-on (x - cam)*108 + 960 and gy(d) - h*108*ds(d) in a 1920x1080 virtual space. Renderer.resize: dpr capped at 2 and at a 1920x1080 pixel budget, times adaptive quality, CSS size set. Finale.resize: letterbox-fit of 1920x1080 virtual canvas, cap 3840x2160, recomputes S/ox/oy and clears its sprite cache, early-out if unchanged. draw(): completely different scenes.
- **Recommendation:** Keep. Different cameras and different resolution policies by design. Rejected as duplicates.
- **Risk:** n/a
- **Lines removable:** 0

#### R19 — drawZombie name collision: both are thin wrappers over sprites.drawPerson (keep; finale already reuses the shared art)

- **Members:** `src/render/renderer.js:1570` Renderer.drawZombie; `src/finale.js:1197` Finale.drawZombie; `src/finale.js:1209` Finale.drawSurvivor; `src/render/renderer.js:1488` Renderer.drawPlayer
- **Intent:** Draw a zombie/survivor at a screen point via S.drawPerson.
- **Differences:** Renderer.drawZombie adds egg sprite, rising-from-ground clip and dirt mound, stun shake + sparkles, boss wind-up dot, drawZombieExtras, HP bar. Finale.drawZombie only rotates the body when flying/falling (no extras; none of the finale's chaser types have extras). Finale.drawSurvivor vs Renderer.drawPlayer + drawKnife: both draw a melee swish arc but finale's is a simple white arc (no blade), renderer's has a blade sprite.
- **Recommendation:** Keep. Finale already imports drawPerson/playerLook/zombieLook/drawTree/drawBush correctly. If finale ever spawns a boss type it should call S.drawZombieExtras.
- **Risk:** n/a
- **Lines removable:** 0

#### R20 — splat / drawDecals name collision: same intent, different rendering (keep)

- **Members:** `src/render/renderer.js:312` Renderer.splat; `src/render/renderer.js:336` Renderer.drawDecals; `src/finale.js:709` Finale.splat; `src/finale.js:1154` Finale.drawDecals
- **Intent:** Record a ground stain and draw all stains under the actors.
- **Differences:** Renderer: cap 400, decals expire after 30s with 4s fade, drawn from 4 cached blob+droplet sprites per colour, per-decal alpha. Finale: cap 70 (shift), never expire, drawn live as two flattened ellipses (0.38 squash, alpha 0.55), skipped over the blown bridge span.
- **Recommendation:** Keep. Optionally finale could use the renderer-style cached blob sprite (export splatSprite logic from sprites.js) for nicer blood, but that is a visual change, not a dedup.
- **Risk:** Visible if unified (blob vs ellipse shapes).
- **Lines removable:** 0

#### R21 — Ground shadow ellipse: sprites.shadow vs inline copies in finale.drawTruck

- **Members:** `src/render/sprites.js:65` shadow; `src/finale.js:1415` Finale.drawTruck (inline shadow); `src/trailer.js:238` drawHeli (silhouette shadow)
- **Intent:** Soft dark ellipse under an object.
- **Differences:** sprites.shadow fills rgba(20,25,30,a) (cool). Truck uses rgba(20,14,10,0.28) (warm). Heli shadow is the body silhouette, offset by altitude, not an ellipse.
- **Recommendation:** Add optional colour param shadow(ctx, x, y, rx, ry, a, rgb='20,25,30') and use it in drawTruck; leave heli.
- **Risk:** None if the warm colour is passed.
- **Lines removable:** 2

#### R22 — Radial glow gradients built in several places

- **Members:** `src/render/renderer.js:2021` Renderer.glowSprite; `src/finale.js:874` Finale.drawSky (sunglow sprite); `src/finale.js:845` Finale.draw (vignette sprite); `src/render/groundpaint.js:24` paintGround (colour blotches)
- **Intent:** Radial gradient fill used as a light/glow or vignette.
- **Differences:** Different stops, inner radii and alpha curves in each (glowSprite 0->1 linear, sunglow 3 stops, vignette inverted).
- **Recommendation:** Keep; at most share a radialSprite(stops) builder via cachedCanvas (R11).
- **Risk:** n/a
- **Lines removable:** 0

#### R23 — Wheels drawn twice inside finale (wreck car sprite vs truck)

- **Members:** `src/finale.js:1292` Finale.drawCar (wheels); `src/finale.js:1470` Finale.drawTruck (wheels)
- **Intent:** Dark tyre circle with a lighter hub.
- **Differences:** Car: tyre #2a2a2e r34, hub #6a6a70 r13 (0.38), no outline on hub, static. Truck: arch, tyre #2a2a2e, hub #8a8f7a (0.45r) outlined, 3 rotating spokes.
- **Recommendation:** Keep (different looks); a wheel(c, cx, cy, r, hub, hubK) helper would save only ~4 lines.
- **Risk:** n/a
- **Lines removable:** 4

#### R24 — Vehicles: Renderer.drawVehicle vs Finale.drawCar/drawTruck vs trailer drawHeli (different views, keep)

- **Members:** `src/render/renderer.js:1128` Renderer.drawVehicle; `src/finale.js:1269` Finale.drawCar; `src/finale.js:1409` Finale.drawTruck; `src/trailer.js:229` drawHeli
- **Intent:** Draw a vehicle.
- **Differences:** drawVehicle is a 3/4 top-down rounded box with 4 wheels and windshield; drawCar/drawTruck are side-on silhouettes; drawHeli is top-down with rotors in unit space via ctx.scale. No shared geometry.
- **Recommendation:** Keep. Only the palette is shared (see R17).
- **Risk:** n/a
- **Lines removable:** 0

#### R25 — Minimap pre-render (Hud.setWorld) re-paints world decor already painted by paintGround

- **Members:** `src/hud.js:80` Hud.setWorld; `src/render/groundpaint.js:6` paintGround
- **Intent:** Rasterise the map's trails, roads, floors, ponds and solids to a canvas.
- **Differences:** Hud: 4 px/unit flat colours, also draws solids, perks, shop diamond, forge square. paintGround: 32 px/unit detailed textures, no solids. Renderer frees the paintGround canvas after tiling.
- **Recommendation:** Keep; the minimap deliberately uses a simplified flat style.
- **Risk:** n/a
- **Lines removable:** 0

## Dead / redundant code

- [simulation] **file:** src/game/mapgen.js · **line:** 271 · **name:** randomFreeCells (export) · **evidence:** grep -rn randomFreeCells src scripts test electron -> only src/game/mapgen.js:271 (definition). No importer of it anywhere. · **lines:** 15
- [simulation] **file:** src/data/weapons.js · **line:** 197 · **name:** WEAPONS[*].ammoCost (13 fields) + buildStats ammoCost (line 314) · **evidence:** grep -rn ammoCost src test scripts electron -> only weapons.js definitions and buildStats line 314; nothing reads .ammoCost (HUD/renderer/sim included). Leftover from removed wall-buy ammo feature. · **lines:** 14
- [simulation] **file:** src/data/zombies.js · **line:** 30 · **name:** screamer scream.speedMult · **evidence:** grep -rn speedMult -> only zombies.js:30. sim.js:1718 hard-codes the same 1.45 (`z.buff > 0 ? 1.45 : 1`). Either read def-driven value or delete the field (duplicate constant). · **lines:** 0
- [simulation] **file:** src/game/mapgen.js · **line:** 154 · **name:** loot spot property `face` (also 160, 161) · **evidence:** grep for `.face` outside data -> no reader (renderer uses px/pz/box/car only; matches in renderer.js:821/sprites.js:692 are comments). The `face` parameter is still needed to compute sx/sz, just not stored. · **lines:** 0
- [simulation] **file:** src/game/physics.js · **line:** 6 · **name:** export keyword on cellBlocked / bulletBlocked · **evidence:** grep cellBlocked -> physics.js only (def + internal use at 24); grep bulletBlocked -> physics.js only (def + 52, 70). Functions are live, exports unused externally (S20 would give them sim callers). · **lines:** 0
- [simulation] **file:** src/game/sim.js · **line:** 17 · **name:** export keyword on PLAYER_R / BASE_SPEED · **evidence:** grep PLAYER_R / BASE_SPEED -> only sim.js (17/92/173 and 18/20/78). No importer in session/renderer/tests. · **lines:** 0
- [simulation] **file:** src/game/sim.js · **line:** 255 · **name:** Game.maxGrenades(p) parameter / indirection · **evidence:** Body is `return MAX_GRENADES;` - p unused; pickBoon (299) already uses MAX_GRENADES directly. Redundant rather than dead (4 internal callers). · **lines:** 3
- [simulation] **file:** src/game/sim.js · **line:** 1218 · **name:** giveWeapon reserve expression · **evidence:** `Math.min(st.reserve, Math.max(nw.reserve, st.reserve))` is always st.reserve - redundant computation. · **lines:** 0
- [simulation] **file:** src/game/sim.js · **line:** 716 · **name:** useAbility `{ ...ch.stats(p.lvl) }` spread · **evidence:** Each stats() call already returns a fresh object literal (characters.js), so the copy is redundant. · **lines:** 0
- [simulation] **file:** src/game/flowfield.js · **line:** 67 · **name:** FlowField.compute (test-only, KEEP) · **evidence:** Only callers: test/simtest.mjs:96 and test/coopstress.mjs:382; sim uses begin/run. Not dead - test API. · **lines:** 0
- [tests] **file:** src/perf.js · **line:** 23 · **name:** opts.seconds option of runPerf · **evidence:** Only caller src/main.js:88 `runPerf(this, { vector: args.vector })`; grep -rn 'seconds:' src -> no caller passes seconds. Always defaults to 8. · **action:** Inline constant SECONDS = 8 or wire a --perf-seconds flag.
- [tests] **file:** electron/main.js · **line:** 135 · **name:** `dev` field of app:args reply · **evidence:** grep -rn 'args.dev\|\.dev\b' src -> no hits; renderer (src/main.js:86-92) reads only smoke/perf/vector/crashtest/stress/finale/trailer. · **action:** Drop `dev: isDev` from the reply (isDev itself is still used in main.js for devtools/logging).
- [tests] **file:** src/smoke.js · **line:** 382 · **name:** `void b;` statement · **evidence:** b is already used at 368/375; the void expression is a no-op leftover (likely a lint silencer). · **action:** Delete.
- [tests] **file:** test/coopstress.mjs · **line:** 28 · **name:** `px: undefined` in bot's revive-walk input · **evidence:** idle() never sets px, so spreading px: undefined is a no-op. · **action:** Delete the property.
- [tests] **file:** src/smoke.js, src/perf.js, src/trailer.js, src/stresslive.js · **line:** 0 · **name:** All harness modules (not dead, but dead weight in production) · **evidence:** src/main.js:11-16 static imports; dist/bundle.js section sizes: smoke 592 + trailer 642 + stresslive 234 + perf 118 lines = ~1586/19618 lines shipped. package.json build.files includes dist/** (excludes only maps and sim.mjs). · **action:** Exclude from the shipped bundle (see notes) and gate electron harness flags on !app.isPackaged.
- [tests] **file:** catalog scan · **line:** 0 · **name:** No uncalled named functions in scope · **evidence:** All 96 catalog entries for the in-scope files were checked; each has at least one call site in its own file (e.g. featuretest guns:317 used at 318, story:412 used at 425/442/465, coopstress per:276 used at 277-278, trailer abilityReady:222 used at 215, openSpot:364 used at 523/528/530). · **action:** none
- [app] **file:** src/session.js · **line:** 38 · **name:** Session.stats / stats.maxWave · **kind:** write-only field · **evidence:** grep -rn maxWave src test scripts electron -> only src/session.js:38 (init) and src/session.js:291 (update). Nothing reads session.stats (main.js uses snap.wave and profile.stats instead). · **action:** delete lines 38 and 291
- [app] **file:** src/net.js · **line:** 77 · **name:** Net.id · **kind:** write-only field · **evidence:** grep -n 'this\.id\b' src/net.js -> 77, 215, 269 (all assignments); grep 'net\.id' across src/test/scripts/electron -> no hits. Callers use the resolved promise value (main.js:595 myId). · **action:** drop the field and its two assignments
- [app] **file:** electron/main.js · **line:** 135 · **name:** app:args result field `dev` · **kind:** unused IPC payload field · **evidence:** grep -rn 'args\.dev\|\.dev\b' src -> no hits; main.js:86-92 reads smoke, perf, vector, crashtest, stress, finale, trailer only. · **action:** remove `dev: isDev` from the args object
- [app] **file:** electron/relay.js · **line:** 29 · **name:** relay.start error payload `{ ok:false, error }` and `port` · **kind:** unused return data · **evidence:** net.js:95-99 only checks `res && res.ok`; grep 'res\.error' -> no hits. The real bind error (e.g. EADDRINUSE) is silently discarded and the lobby just shows no LAN line. · **action:** either surface res.error in Net.host (as a lanErr like codeErr) or drop the field
- [app] **file:** src/profile.js · **line:** 8 · **name:** defaultProfile().version · **kind:** never-read data · **evidence:** grep -rn '\.version\b\|version: 1' -> only src/profile.js:8. Migration uses settings.gfxV instead. · **action:** remove, or start using it for migrations instead of settings.gfxV
- [app] **file:** src/net.js · **line:** 36 · **name:** export makeCode · **kind:** unnecessary export (function itself is used) · **evidence:** grep -rn makeCode -> src/net.js:36 (def) and src/net.js:116 (internal call) only. · **action:** drop `export` (or reuse for newReportId, APP-14)
- [app] **file:** src/bugreport.js · **line:** 7 · **name:** export BUG_MIN · **kind:** unnecessary export · **evidence:** grep -rn BUG_MIN -> src/bugreport.js:7 and :57 only. · **action:** drop `export`
- [app] **file:** src/perf.js · **line:** 23 · **name:** runPerf opts.seconds · **kind:** never-passed option · **evidence:** only caller main.js:88 `runPerf(this, { vector: args.vector })`; grep 'seconds' finds no caller passing it -> always 8. · **action:** inline const SECONDS = 8 or keep as a knob
- [app] **file:** src/hud.js · **line:** 62 · **name:** Hud constructor `this.setKeys(resolveBinds())`; src/input.js:12 default param `binds = resolveBinds()` · **kind:** redundant defaults · **evidence:** grep 'new Hud' -> only session.js:70, followed by session.js:74 hud.setKeys(this.binds). grep 'new Input(' -> session.js:75 and smoke.js:83, both pass binds. · **action:** remove the constructor call (and hud.js's resolveBinds import) / the default param
- [app] **file:** src/main.js · **line:** 31 · **name:** App.errors (array of messages) · **kind:** over-built state · **evidence:** only read as errors.length (main.js:161) and reset by smoke.js:566 `app.errors.length = 0`; messages never read back. · **action:** optional: replace with a counter (smoke reset must change accordingly)
- [audio] **file:** src/audio.js · **line:** 18 · **name:** Audio.init: this.sfxBus.connect(this.master) followed by this.sfxBus.disconnect() at line 22 · **kind:** redundant code · **evidence:** Line 18 connects sfxBus to master; line 22 immediately disconnects it and line 23 reconnects to the compressor. Lines 18 and 22 cancel out; no code between them uses the connection. · **lines_removable:** 2
- [audio] **file:** src/audio.js · **line:** 13 · **name:** window.webkitAudioContext fallback · **kind:** dead branch · **evidence:** Electron/Chromium always exposes window.AudioContext; grep -rn webkitAudioContext src -> only src/audio.js:13. · **lines_removable:** 0
- [audio] **file:** src/rock.js · **line:** 93 · **name:** Rock.set: `if (!this.ctx) return;` · **kind:** unreachable guard · **evidence:** this.ctx = audio.ctx in the constructor (line 32) and the constructor already dereferences ctx (createGain); the only constructor call is src/finale.js:182 inside `if (A.ctx)` (line 179). · **lines_removable:** 1
- [audio] **file:** src/audio.js / src/music.js / src/rock.js · **line:** 0 · **name:** No dead functions found · **kind:** summary · **evidence:** Every method is reached. External callers: Audio.init/setVolumes/resume (main.js:50-53,121,855; smoke.js:178-194; trailer.js:410-457; finale.js:180), startMusic (main.js:54,104,932; session.js:80), stopMusic (session.js:99; finale.js:181), setIntensity (session.js:290), listener (session.js:282-283; trailer.js:619), play (session.js:309-390, finale.js, trailer.js:463 wrapper), noiseHit/tone (finale.js:491-492,768-769), noise buffer (finale.js:1641, trailer.js:336). Applyvolume/env are internal helpers called from init/setVolumes and noiseHit/tone. All 49 SOUNDS keys are referenced: 10 via data/weapons.js `sound:` fields, the rest via sim.js emit({k:'sfx', s:...}) dispatched at session.js:387-390 or direct .play('...') literals (incl. 'rocket'/'spit' at sim.js:1952, 'item' sim.js:2444, 'forge' sim.js:1347, 'down' sim.js:1276, 'box' sim.js:1286). Music: every instrument is used by at least one STYLES entry (pluck=menu, banjo=farm, epiano=city, strings/horn/tom=fort, bell=ice, synth/clank=lab, choir/taiko/crash=boss, sting=constructor); all SONGS keys reachable (menu, boss, map ids 1-5 from data/maps.js). Rock: all SECTIONS reached via finale.js:130,183,499,634,656 ('hit' -> 'rest'); all methods internal. No references in test/, scripts/ or electron/ (grep -rln 'audio|Audio' test scripts electron -> no matches). · **lines_removable:** 0
- [rendering] **file:** src/render/renderer.js · **line:** 265 · **name:** Renderer.project(x, y, z) · **evidence:** grep -rnw project src test scripts electron -> only the definition at src/render/renderer.js:265. No '.project(' call anywhere; its returned 'vis' field is also never read (grep '\.vis\b' src -> no hits). · **lines:** 3
- [rendering] **file:** src/render/sprites.js · **line:** 207 · **name:** drawGun: circle(ctx, u*0.12, 0, u*0.09) 'hands' path · **evidence:** The path is created inside save/restore but never filled or stroked; the caller (drawPerson lines 437-442) redraws the hand itself with fillStroke, and the facing-up branch never paints it. The fillStyle/strokeStyle/lineWidth assignments at sprites.js:433-435 before drawGun are also dead stores (overwritten by fillStroke before any paint). drawGun's return value (s) is ignored by both callers. · **lines:** 4
- [rendering] **file:** src/render/sprites.js · **line:** 597 · **name:** drawZombieExtras: 'void aim;' · **evidence:** aim is used at lines 532-534 (Math.cos(aim + wob), Math.cos(aim)), so the unused-param silencer is leftover. · **lines:** 1
- [rendering] **file:** src/render/sprites.js · **line:** 695 · **name:** drawBlock: '+ d * 0.0' · **evidence:** rr(ctx, x, y - hpx + d * 0.0, ...) - the term is always 0. · **lines:** 0
- [rendering] **file:** src/finale.js · **line:** 1338 · **name:** drawTruss: 'c.lineWidth = 16;' before the loop / drawRail 'c.strokeStyle = EDGE; c.lineWidth = 12;' (1376-1377) · **evidence:** Both loops immediately reassign strokeStyle and lineWidth from the [col, w] tuple before any stroke. · **lines:** 3
- [rendering] **file:** (all exports in scope) · **line:** 0 · **name:** no dead exports · **evidence:** Every export of sprites.js (hex, shade, rgba, rr, fillStroke, ellipse, circle, shadow, blob, gunSprite, gunIconURL, drawPerson, SIGNATURE_GUNS, portraitURL, playerLook, zombieLook, drawEgg, drawZombieExtras, drawTree, drawBush, drawRock, drawBlock, drawSparkle, rarityColor), renderer.js (Renderer, measureRefresh), groundpaint.js (paintGround, PX), gfx.js (GFX, GFX_VERSION, renderQuality), menubg.js (MenuBackdrop), finale.js (finalePlaying, stopFinale, playFinale), trailer.js (recordFinale, runTrailer) and hud.js (Hud, esc) has at least one importer/caller in src/ (e.g. drawRock -> renderer.js:812, drawEgg -> renderer.js:1575, gunIconURL -> hud.js:330, SIGNATURE_GUNS -> finale.js:7, stopFinale -> main.js:854). All Renderer methods other than project have callers. · **lines:** 0

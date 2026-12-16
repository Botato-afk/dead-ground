// Spawns each boss next to a pair of invulnerable players and checks that it uses
// its signature abilities without throwing.
import { result, done, makeGame, tick } from './helpers.mjs';
import { plainMap } from '../dist/testkit.mjs';

// each boss and its signature abilities, fought on an empty map: the players back away and close
// in to vary the range, and on a real map a tree in the way could keep them too close for a
// ranged ability (the Harvester's hook wants 6-17 m) and fail the check for the wrong reason
const BOSSES = [
  ['harvester', ['sweep', 'hook']],
  ['abomination', ['bile', 'devour']],
  ['general', ['barrage', 'rally', 'volley']],
  ['hivequeen', ['eggs']],
  ['patientzero', ['mirror', 'drain']],
];

for (const [type, signature] of BOSSES) {
  const game = makeGame({ map: plainMap(96), seed: 99, chars: ['brick', 'doc'], names: 'AB' });
  game.calmT = 1e9; // no regular spawns; we control them
  const sp = game.world.spots.playerSpawn[0];
  for (const p of game.players) [p.x, p.z] = [sp.x + p.id, sp.z];
  const boss = game.spawnZombie(type, sp.x + 9, sp.z, false);
  const used = {};
  let hatched = 0, yanks = 0;
  try {
    tick(game, {
      seconds: 90,
      until: () => boss.dead,
      before: (i) => {
        // keep a few minions around so devour / rally have targets
        if (i % 240 === 0) for (let k = 0; k < 4; k++) game.spawnZombie('walker', boss.x + Math.cos(k) * 3, boss.z + Math.sin(k) * 3, false);
        if (i === 1800) boss.hp = boss.maxHp * 0.4; // let the enrage / heal paths run
      },
      input: (p, i) => {
        p.invuln = 99;
        p.hp = p.maxHp;
        // shuffle around near the boss at varying ranges
        const want = 3 + 10 * (0.5 + 0.5 * Math.sin(i / 200 + p.id));
        const dx = p.x - boss.x, dz = p.z - boss.z, d = Math.hypot(dx, dz) || 1;
        return { mx: ((want - d) * dx) / d, mz: ((want - d) * dz) / d, ax: boss.x, az: boss.z, fire: false, use: false, acts: {} };
      },
      onTick: (i, events) => {
        for (const e of events) {
          if (e.k === 'tele') used[e.a] = (used[e.a] || 0) + 1;
          if (e.k === 'hatch') hatched++;
          if (e.k === 'yank') yanks++;
        }
        JSON.stringify(game.snapshot());
      },
    });
    const missing = signature.filter((a) => !used[a]);
    result(missing.length === 0, `${type.padEnd(12)} used=${JSON.stringify(used)} hatched=${hatched} yanks=${yanks}${missing.length ? ' missing=' + missing : ''}`);
  } catch (err) {
    result(false, `${type}: ${err.stack}`);
  }
}
done();

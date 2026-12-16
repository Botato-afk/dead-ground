// Tables from a playtest log (src/telemetry.js): npm run report [folder or log], the latest run by
// default. Objectives with their time, damage and XP, what did the damage, votes, skill picks,
// purchases, F8 marks with their notes, and frame rate.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'playtests');
const arg = process.argv[2];
let dir;
if (arg) dir = fs.statSync(arg).isDirectory() ? arg : path.dirname(arg);
else {
  const runs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, 'log.jsonl'))).sort() : [];
  if (!runs.length) {
    console.log('No playtest logs yet: play a run with npm start (logs go to playtests/).');
    process.exit(0);
  }
  dir = path.join(root, runs[runs.length - 1]);
}
const rows = fs.readFileSync(path.join(dir, 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const of = (k) => rows.filter((r) => r.k === k);
// (rounded to the second first, so 179.6 s reads 3:00, not 2:60)
const mmss = (s) => {
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
};
const table = (head, body) => {
  const all = [head, ...body].map((r) => r.map((c) => String(c ?? '')));
  const w = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  for (const [k, r] of all.entries()) {
    console.log('  ' + r.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  '));
    if (!k) console.log('  ' + w.map((n) => '-'.repeat(n)).join('  '));
  }
};
const start = of('start')[0] || {};
const end = of('end')[0] || of('quit')[0];
const names = Object.fromEntries((start.players || []).map((p) => [p.id, p.name]));

console.log(`\n${path.basename(dir)}`);
console.log(`  ${start.mode} on map ${start.map}, seed ${start.seed}, ${(start.players || []).length} player(s)`);
if (end) {
  console.log(`  ${end.k === 'quit' ? 'left the run' : end.result} after ${mmss(end.sec)}, ${end.objectives} objectives, threat ${end.threat}`);
  for (const p of end.P) console.log(`  ${names[p.id] || p.id}: level ${p.lv}, ${p.pts} skill points, ${p.kills} kills, ${p.downs} downs, ${p.xp} XP`);
} else console.log('  (no end yet: the run is still going, or the game closed without saying)');

const objs = of('objEnd');
if (objs.length) {
  console.log('\nObjectives');
  table(
    ['#', 'type', 'area', 'slot', 'time', 'threat', 'kills', 'dmg', 'shield', 'hits', 'iframed', 'downs', 'XP', 'pts'],
    // starts and ends come in the same order (the finale and evac share a number)
    objs.map((o, i) => {
      const s = of('obj')[i] || {};
      return [o.n, o.type, `${o.area} ${'◆'.repeat(o.tier)}`, s.slot || '', mmss(o.sec), o.threat, o.kills, o.dmg, o.shield, o.hits, o.blocked, o.downs, o.xp, o.pts.join('/')];
    }),
  );
}

const hits = of('hit'), blocked = of('blocked');
if (hits.length) {
  console.log('\nDamage taken by source');
  const by = {};
  for (const h of hits) {
    const b = (by[h.src || '?'] ||= { dmg: 0, sh: 0, n: 0, blocked: 0, downs: 0 });
    b.dmg += h.dmg;
    b.sh += h.sh;
    b.n++;
  }
  for (const h of blocked) (by[h.src || '?'] ||= { dmg: 0, sh: 0, n: 0, blocked: 0, downs: 0 }).blocked++;
  for (const d of of('down')) (by[d.src || '?'] ||= { dmg: 0, sh: 0, n: 0, blocked: 0, downs: 0 }).downs++;
  const total = hits.reduce((s, h) => s + h.dmg + h.sh, 0) || 1;
  table(
    ['source', 'hits', 'to HP', 'to shield', 'share', 'iframed', 'downs'],
    Object.entries(by).sort((a, b) => b[1].dmg + b[1].sh - (a[1].dmg + a[1].sh)).map(([k, b]) => [k, b.n, Math.round(b.dmg), Math.round(b.sh), Math.round(((b.dmg + b.sh) / total) * 100) + '%', b.blocked, b.downs]),
  );
}

const downs = of('down');
if (downs.length) {
  console.log('\nDowns');
  for (const d of downs) console.log(`  ${mmss(d.t)}  ${names[d.p] || d.p} by ${d.src || '?'} → ${d.self ? 'self-revive' : d.state}`);
}

const votes = of('voteEnd');
if (votes.length) {
  console.log('\nVotes');
  for (const v of votes) {
    const open = [...of('voteOpen')].reverse().find((o) => o.t <= v.t);
    const offers = open ? open.offers.map((o, i) => `${i === v.picked ? '[' : ' '}${o.slot}: ${o.card} (${o.area}${o.rewards.length ? ', ' + o.rewards.join('+') : ''})${i === v.picked ? ']' : ' '}`).join('  ') : '';
    console.log(`  ${mmss(v.t)}  ${offers}  ${v.left > 0 ? `decided with ${v.left}s left` : 'timed out'}`);
  }
}

const picks = of('pick');
if (picks.length) {
  console.log('\nSkill picks');
  const offers = of('offer');
  for (const p of picks) {
    const o = offers.find((x) => x.took === p.id && Math.abs(x.t - p.t) < 1);
    console.log(`  ${mmss(p.t)}  ${names[p.p] || p.p}: ${p.name}${o ? `  (${o.via}${o.via === 'quick' ? ', offered ' + o.offered.length : ''})` : ''}`);
  }
}

const uses = of('use'), loot = of('loot'), guns = of('gun');
if (uses.length || loot.length || guns.length) {
  console.log('\nEconomy');
  const count = (list, key) => Object.entries(list.reduce((m, x) => ((m[key(x)] = (m[key(x)] || 0) + 1), m), {})).map(([k, n]) => `${k} ×${n}`).join(', ');
  if (uses.length) console.log(`  bought / used: ${count(uses, (u) => u.what.split(':')[0])} (${uses.reduce((s, u) => s + u.cost, 0)} points spent)`);
  if (loot.length) console.log(`  searched ${loot.length} containers: ${count(loot, (l) => l.got)}`);
  if (guns.length) console.log(`  guns taken: ${guns.map((g) => g.wid + (g.rarity ? '+' + g.rarity : '')).join(', ')}`);
}
const drops = of('magDrop').length, mags = of('supply').filter((s) => s.kind === 'mag').length;
if (drops) console.log(`  zombies dropped ${drops} magazines, ${mags} picked up`);
const booms = of('kaboom');
if (booms.length) console.log(`  objective clear-outs: ${booms.map((b) => b.n).join(', ')} zombies`);

const marks = of('mark');
if (marks.length) {
  console.log('\nMarks (F8)');
  for (const m of marks) {
    const note = of('note').find((x) => x.n === m.n);
    console.log(`  ${mmss(m.t)}  mark-${m.n}.png  ${m.step} at threat ${m.threat}, near: ${Object.entries(m.near).map(([k, n]) => `${k} ×${n}`).join(', ') || 'nothing'}`);
    if (note) console.log(`         "${note.text}"`);
  }
}

const fps = of('s').map((s) => s.fps).filter((f) => f > 0).sort((a, b) => a - b);
if (fps.length) console.log(`\nFrame rate: median ${fps[fps.length >> 1]}, worst 5% ${fps[Math.floor(fps.length * 0.05)]}, lowest ${fps[0]}`);
console.log('');

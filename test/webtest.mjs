// Skill web integrity: the shape of the graph, the design rules, and "a node's text must match
// the code" (every stat key and every built behaviour is actually read by the sim).
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WEB, SKILLS, SKILL_IDS, quickPickOffer, laneOf } from '../dist/testkit.mjs';
import { check, done } from './helpers.mjs';

const { NODES, ADJ, BIG, BUILT, ROOT_ID, NODE_IDS, NODE_INDEX, blockReason, takeable, sumMods, isBuilt } = WEB;
const nodes = [...NODES.values()];
const simSrc = readFileSync(new URL('../dist/testkit.mjs', import.meta.url), 'utf8');

// ---------- shape
check('325 nodes', nodes.length === 325, `${nodes.length}`);
for (let i = 0; i < 6; i++) {
  const n = nodes.filter((x) => x.sector === i).length;
  check(`sector ${i} has 49 nodes`, n === 49, `${n}`);
}
for (let i = 0; i < 6; i++) check(`border ${i} has 5 nodes`, nodes.filter((x) => x.border === i).length === 5);
check('six roots, one per skill', SKILL_IDS.every((s) => NODES.get(ROOT_ID[s])?.root === s) && nodes.filter((x) => x.root).length === 6);
const seen = new Set(['hub']), q = ['hub'];
while (q.length) for (const m of ADJ.get(q.pop())) if (!seen.has(m)) { seen.add(m); q.push(m); }
check('every node connects to the hub', seen.size === nodes.length, `${seen.size}`);

// ---------- design rules
const touching = [];
for (const n of nodes) for (const m of ADJ.get(n.id)) if (n.id < m && BIG.has(n.kind) && BIG.has(NODES.get(m).kind)) touching.push(`${n.name}/${NODES.get(m).name}`);
check('no two big nodes touch', touching.length === 0, touching.join(', '));
const fxNodes = nodes.filter((n) => n.fx);
const dupNames = fxNodes.map((n) => n.name).filter((name, i, a) => a.indexOf(name) !== i);
check('behaviour node names are unique', dupNames.length === 0, dupNames.join(', '));
check('every node is a root, a stat node or a named behaviour', nodes.every((n) => n.kind === 'H' || n.root || n.mods || n.fx));
check('conditional minors are behaviours, not plain stats', nodes.filter((n) => n.cond).every((n) => n.fx && !n.mods));

// ---------- text must match the code
const modKeys = new Set();
for (const n of nodes) if (n.mods) Object.keys(n.mods).forEach((k) => modKeys.add(k));
for (const s of SKILL_IDS) Object.keys(SKILLS[s].mods).forEach((k) => modKeys.add(k));
const unread = [...modKeys].filter((k) => !simSrc.includes(`mods.${k}`));
check('every stat the web grants is read by the sim', unread.length === 0, unread.join(', '));
// the sim checks behaviours as fx.has('name') (the bundler may switch the quotes)
const unhandled = [...BUILT].filter((f) => !simSrc.includes(`fx.has('${f}')`) && !simSrc.includes(`fx.has("${f}")`));
check('every built behaviour is handled by the sim', unhandled.length === 0, unhandled.join(', '));
check('every BUILT name belongs to a node', [...BUILT].every((f) => fxNodes.some((n) => n.fx === f)));
// the design mockup is generated from web.js; it must not drift
const mock = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/mockup.js', import.meta.url)), '--check'], { encoding: 'utf8' });
check('docs mockup matches web.js', mock.status === 0, mock.stdout.trim());
// and every built behaviour has a check of its own in test/nodetest.mjs, named after the node
const nodeTests = readFileSync(new URL('./nodetest.mjs', import.meta.url), 'utf8');
const untested = fxNodes.filter((n) => BUILT.has(n.fx) && !nodeTests.includes(`check('${n.name.replace(/'/g, "\\'")}:`)).map((n) => n.name);
check('every built behaviour has a check in nodetest', untested.length === 0, [...new Set(untested)].join(', '));

// ---------- taking nodes
const held = new Set(['hub']);
check('before a pick only the six roots are takeable', takeable(held, null).length === 6);
check('a root needs a point', blockReason(held, null, 0, ROOT_ID.brick) !== '');
held.add(ROOT_ID.brick);
check('a second root is refused', blockReason(held, 'brick', 1, ROOT_ID.volt) !== '');
check('another sector is out of reach', blockReason(held, 'brick', 1, 'vo.c2') === 'Outside your sector');
check('a node must connect to what you hold', blockReason(held, 'brick', 1, 'br.L6') === 'Not connected yet');
const first = takeable(held, 'brick');
check('Brick opens on its three first minors', first.length === 3 && first.every((id) => NODES.get(id).mods), first.join(' '));
held.add('br.c2');
const sigs = ['br.sA', 'br.sB', 'br.sC'];
const sigOpen = sigs.filter((id) => isBuilt(NODES.get(id)));
if (sigOpen.length >= 2) {
  held.add(sigOpen[0]);
  check('signatures are pick 1 of 3', blockReason(held, 'brick', 1, sigOpen[1]).startsWith('You took'));
  held.delete(sigOpen[0]);
} else {
  check('unbuilt signatures are locked', blockReason(held, 'brick', 1, 'br.sA') === 'Not built yet' || isBuilt(NODES.get('br.sA')));
}
check('border clusters are in reach of both neighbours', NODES.get('b0.e1').border === 0 && WEB.inReach(NODES.get('b0.e1'), 0) && WEB.inReach(NODES.get('b0.e1'), 1) && !WEB.inReach(NODES.get('b0.e1'), 2));
const m = sumMods(['br.c2', 'br.l2', 'br.r2']);
check('stat mods add up', m.structHp === 0.1 && m.maxHp === 15 && m.thorns === 15, JSON.stringify(m));
check('wire indices round-trip', NODE_IDS.every((id) => NODE_IDS[NODE_INDEX.get(id)] === id));

// ---------- level-up quick pick
const offerOf = (ids, skill) => quickPickOffer(new Set(['hub', ...ids]), skill);
check('quick pick: the six roots before a skill', offerOf([], null).length === 6 && offerOf([], null).every((id) => NODES.get(id).root));
check('quick pick: everything when three or fewer are open', offerOf([ROOT_ID.brick], 'brick').length === 3);
// Rules checked at every step of scripted runs (which nodes are open changes as sectors get
// built, so fixed examples would go stale): each skill, taking card 1, 2 or 3 every level.
const broken = { legal: [], count: [], lanes: [], big: [], sigs: [], next: [], stable: [] };
for (const skill of SKILL_IDS) for (const card of [0, 1, 2]) {
  const h = new Set(['hub', ROOT_ID[skill]]);
  for (let step = 0; step < 40; step++) {
    const open = takeable(h, skill), o = quickPickOffer(h, skill);
    if (!open.length) break;
    const where = `${skill} card ${card + 1} step ${step}`;
    const last = [...h].pop();
    if (!o.every((id) => open.includes(id))) broken.legal.push(where);
    if (o.length !== Math.min(3, open.length) || new Set(o).size !== o.length) broken.count.push(where);
    const bigOpen = open.some((id) => BIG.has(NODES.get(id).kind));
    // lanes spread when it's all minors (big nodes come first, wherever they are)
    if (!bigOpen && new Set(o.map(laneOf)).size !== Math.min(o.length, new Set(open.map(laneOf)).size)) broken.lanes.push(where);
    // every open big node is offered before any minor (when there's room for them all)
    const bigs = open.filter((id) => BIG.has(NODES.get(id).kind));
    if (bigOpen && !BIG.has(NODES.get(o[0]).kind)) broken.big.push(where);
    if (bigs.length && !(bigs.length >= 3 ? o.every((id) => BIG.has(NODES.get(id).kind)) : bigs.every((id) => o.includes(id)))) broken.big.push(where);
    // an open signature set is offered whole
    const sigs = open.filter((id) => NODES.get(id).kind === 'S');
    if (sigs.length && !sigs.slice(0, 3).every((id) => o.includes(id))) broken.sigs.push(where);
    if (!bigOpen && open.some((id) => NODES.get(id).parents.includes(last)) && !NODES.get(o[0]).parents.includes(last)) broken.next.push(where);
    if (quickPickOffer(new Set(h), skill).join() !== o.join()) broken.stable.push(where);
    h.add(o[Math.min(card, o.length - 1)]);
  }
}
const first3 = (a) => a.slice(0, 3).join('; ');
check('quick pick: only nodes you could take', !broken.legal.length, first3(broken.legal));
check('quick pick: three different cards (fewer only when fewer are open)', !broken.count.length, first3(broken.count));
check('quick pick: as many directions as are open (all minors)', !broken.lanes.length, first3(broken.lanes));
check('quick pick: open big nodes come before any minor', !broken.big.length, first3(broken.big));
check('quick pick: an open signature set is offered whole', !broken.sigs.length, first3(broken.sigs));
check('quick pick: otherwise the node after your last pick comes first', !broken.next.length, first3(broken.next));
check('quick pick: the same web gives the same cards', !broken.stable.length, first3(broken.stable));
// a built big node is never hidden behind minors: walk up from one to a root, hold that path
const bigBuilt = nodes.find((n) => BIG.has(n.kind) && isBuilt(n));
if (bigBuilt) {
  const path = [];
  for (let n = NODES.get(bigBuilt.parents[0]); n && n.id !== 'hub'; n = NODES.get(n.parents[0])) path.push(n.id);
  const root = NODES.get(path[path.length - 1]);
  // hold the path plus every minor it opens, so plenty of other cards compete
  const pathHeld = new Set(['hub', ...path]);
  for (const id of takeable(pathHeld, root.root)) if (NODES.get(id).kind === 'M') pathHeld.add(id);
  pathHeld.delete(bigBuilt.id);
  const o = quickPickOffer(pathHeld, root.root);
  // other big nodes may be open too: the first card is one of them, and this one is on offer
  check(`quick pick: a big node comes first (${bigBuilt.name} open)`, BIG.has(NODES.get(o[0]).kind) && o.includes(bigBuilt.id), o.join(' '));
}

done();

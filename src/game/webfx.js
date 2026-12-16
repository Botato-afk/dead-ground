// Skill-web helpers shared by the client and the bots: what the level-up quick pick offers.
// The sim itself only needs web.js (rules) and the per-node behaviours in sim.js.
import { NODES, ROOT_ID, SKILL_ORDER, takeable } from '../data/web.js';

/**
 * The nodes the level-up quick pick shows, in order (keys 1, 2, 3...).
 * Before a starting skill is chosen this is the six roots. After that it is up to three nodes
 * the player could take right now. `held` is the Set of held node ids, oldest first (Set keeps
 * insertion order, so the last entry is the most recent pick).
 */
export function quickPickOffer(held, skill) {
  if (!skill) return SKILL_ORDER.map((s) => ROOT_ID[s]);
  const options = takeable(held, skill); // node ids you could take right now (already legal)
  const last = [...held].pop();
  // Rank: nodes that continue from your last pick first, then data order. Deterministic on
  // purpose: the offer is rebuilt every frame and must not flicker.
  const next = (id) => (NODES.get(id).parents.includes(last) ? 1 : 0);
  const ranked = options
    .map((id, i) => ({ id, i, score: next(id) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => r.id);
  const kind = (id) => NODES.get(id).kind;
  const offer = [], lanes = new Set();
  // Fill cards from a list one lane at a time, so a level-up shows different directions rather
  // than three steps down one branch; a lane repeats only when the list has no other.
  const fill = (list) => {
    for (const id of list) {
      if (offer.length === 3) return;
      if (offer.includes(id) || lanes.has(laneOf(id))) continue;
      lanes.add(laneOf(id));
      offer.push(id);
    }
    for (const id of list) if (offer.length < 3 && !offer.includes(id)) offer.push(id);
  };
  // 1) a signature set, whole: it's a pick-one-of-three, and someone who never opens the web
  //    should still see all three. 2) Other big nodes (notables, sidegrades, capstones) before
  //    any minor, so an exciting pick is never hidden. 3) Minors.
  for (const id of ranked) if (kind(id) === 'S' && offer.length < 3) offer.push(id), lanes.add(laneOf(id));
  fill(ranked.filter((id) => kind(id) !== 'S' && kind(id) !== 'M'));
  fill(ranked.filter((id) => kind(id) === 'M'));
  return offer;
}

// Which direction of the web a node lies in: a border cluster, or the sector's left (l / L),
// right (r / R) or centre lane (everything else: c, the signatures, the forks, the keystone).
export function laneOf(id) {
  const n = NODES.get(id);
  if (n.border >= 0) return 'b' + n.border;
  const c = id.slice(id.indexOf('.') + 1)[0].toLowerCase();
  return c === 'l' || c === 'r' ? c : 'c';
}

/**
 * What a bot takes next: its preferred starting skill first (tests and harnesses pass the old
 * character id, so per-skill coverage stays), then the first quick-pick card, like a player
 * pressing 1 every level. undefined when nothing is open.
 */
export function botPick(p, prefer) {
  if (!p.skill) return ROOT_ID[prefer] || ROOT_ID[SKILL_ORDER[0]];
  return quickPickOffer(p.web, p.skill)[0];
}

/** Spend every point a sim player has, straight on the Game (no input round trip). */
export function autoAllocate(game, p, prefer) {
  while (p.webPts > 0 && game.allocate(p, botPick(p, prefer)));
}

/** Short label for a node's kind, for the quick-pick cards and the web overlay. */
export function kindLabel(node) {
  if (node.kind === 'M') return node.cond ? 'Conditional minor' : 'Minor';
  return { R: 'Starting skill', N: 'Notable', S: 'Signature', F: 'Sidegrade', C: 'Capstone' }[node.kind] || '';
}

export { NODES };

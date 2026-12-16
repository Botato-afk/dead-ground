// --playtest=<skill> (npm run playtest, Volt by default): a solo run on map 1 that starts with
// that skill already picked and 40 points banked, so a sector can be tried without levelling up
// first. Esc puts away the first point card; K opens the web to spend the rest. Dev builds only.
//
// --playtest=<skill>:<node>,<node>,... also takes those nodes, and the shortest path to each, before
// the 40 points are banked: e.g. --playtest=sparks:dronemode,bulwarkmode (npm run playtest:drone).
// Names match ignoring case, spaces and punctuation; a minor that comes up more than once (Armor
// Plating) takes the nearest one not yet held, so naming it twice takes two.
import { WEB } from '../game/sim.js';

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// the shortest path of node ids from what p holds to one of `targets` (start excluded), or null
export function pathTo(p, si, targets) {
  const prev = new Map();
  const queue = [...p.web];
  for (const id of queue) prev.set(id, null);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (targets.has(id) && !p.web.has(id)) {
      const path = [];
      for (let at = id; !p.web.has(at); at = prev.get(at)) path.unshift(at);
      return path;
    }
    for (const n of WEB.ADJ.get(id)) {
      if (prev.has(n) || !WEB.inReach(WEB.NODES.get(n), si)) continue;
      prev.set(n, id);
      queue.push(n);
    }
  }
  return null;
}

export async function runPlaytest(app, arg) {
  const [skill, list = ''] = arg.split(':');
  const root = WEB.ROOT_ID[skill];
  if (!root) return console.warn(`--playtest: no starting skill "${skill}"`);
  app.openLobby('solo');
  app.lobbyStart();
  await new Promise((r) => setTimeout(r, 300));
  app.closeIntro();
  const g = app.session.game, p = g.players[0];
  p.webPts = 1;
  g.allocate(p, root);
  const si = WEB.SECTOR_INDEX[skill];
  for (const want of list.split(',').map(norm).filter(Boolean)) {
    const targets = new Set([...WEB.NODES.values()].filter((n) => norm(n.name || '') === want).map((n) => n.id));
    const path = targets.size ? pathTo(p, si, targets) : null;
    if (!path) {
      console.warn(`--playtest: no node "${want}" left to take in reach of ${skill}`);
      continue;
    }
    for (const id of path) {
      p.webPts = 1;
      if (!g.allocate(p, id)) {
        console.warn(`--playtest: can't take ${WEB.NODES.get(id).name} on the way to "${want}": ${WEB.blockReason(p.web, p.skill, 1, id)}`);
        break;
      }
    }
  }
  p.webPts = 40;
  p.points = 5000;
}

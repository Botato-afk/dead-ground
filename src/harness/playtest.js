// --playtest=<skill> (npm run playtest, Volt by default): a solo run on map 1 that starts with
// that skill already picked and 40 points banked, so a sector can be tried without levelling up
// first. Esc puts away the first point card; K opens the web to spend the rest. Dev builds only.
import { WEB } from '../game/sim.js';

export async function runPlaytest(app, skill) {
  const root = WEB.ROOT_ID[skill];
  if (!root) return console.warn(`--playtest: no starting skill "${skill}"`);
  app.openLobby('solo');
  app.lobbyStart();
  await new Promise((r) => setTimeout(r, 300));
  app.closeIntro();
  const g = app.session.game, p = g.players[0];
  p.webPts = 1;
  g.allocate(p, root);
  p.webPts = 40;
  p.points = 5000;
}

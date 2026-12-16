// Automated smoke test, only runs when Electron is launched with --smoke.
// Plays a run briefly in five areas of the map (one or two per tier) with a bot, takes
// screenshots, and exercises networking.
import { Game, autoAllocate, WEB, cullSnapshot } from './game/sim.js';
import { Net, PROTOCOL } from './net.js';
import { resolveBinds } from './keybinds.js';
import { Input } from './input.js';
import { GFX } from './gfx.js';
import { defaultProfile } from './profile.js';
import { hasVulgar, checkReport, sendReport, reportPayload } from './bugreport.js';
import { wait, shot, checker, nearestZombie, openIn } from './harness/util.mjs';

// the areas the bot plays in, safest first: each one's id is the old map number its checks came from
const STOPS = [
  { id: 1, key: 'farmstead', gun: 'smg' },
  { id: 2, key: 'downtown', gun: 'shotgun' },
  { id: 3, key: 'fort', gun: 'ar' },
  { id: 4, key: 'whiteout', gun: 'sniper' },
  { id: 5, key: 'groundzero', gun: 'raygun' },
];
function botInput(game, pid, t) {
  const p = game.players.find((q) => q.id === pid);
  const [best, bd] = nearestZombie(game, p);
  const acts = {};
  if (Math.random() < 0.004) acts.ability = true;
  if (Math.random() < 0.003) acts.grenade = true;
  return {
    mx: Math.cos(t * 0.7) * 0.6, mz: Math.sin(t * 0.7) * 0.6,
    ax: best ? best.x : p.x + 3, az: best ? best.z : p.z, fire: !!best && bd < 22, use: false, acts,
  };
}

export async function runSmoke(app) {
  app.smoke = true;
  const report = { ok: true, errors: [], fps: {}, checks: {} };
  const origErr = console.error;
  console.error = (...a) => {
    report.errors.push(a.map((x) => (x && x.stack) || String(x)).join(' '));
    origErr(...a);
  };
  app.reportError = (e) => report.errors.push(String((e && (e.stack || e.message)) || e));
  const check = checker(report);
  try {
    await wait(600);
    await shot('00-main');
    app.go('solo');
    await wait(300);
    await shot('01-lobby');
    // fullscreen setting round trip (smoke runs never save the profile)
    await app.setFullscreen(true);
    await wait(500);
    check('fullscreen-on', app.profile.settings.fullscreen === true && window.innerHeight >= screen.height - 2);
    await app.setFullscreen(false);
    await wait(500);
    check('fullscreen-off', app.profile.settings.fullscreen === false);
    // controls: a key already in use swaps; the map key is rebound for the run (smoke never saves)
    app.show('settings');
    app.rebind('reload', 'KeyQ');
    const kb = resolveBinds(app.profile.settings.keys);
    check('rebind-swaps', kb.reload === 'KeyQ' && kb.swap === 'KeyR');
    app.setSetting('keys', {});
    app.rebind('map', 'KeyN');
    await wait(200);
    await shot('02b-settings');
    // fullscreen is the default for new players
    check('fullscreen-default', defaultProfile().settings.fullscreen === true);
    // mouse side buttons: bindable like keys, and do nothing while unbound
    {
      const btn = document.querySelector('#set-keys [data-bind="reload"]');
      app.listenKey(btn);
      window.dispatchEvent(new MouseEvent('mousedown', { button: 3 }));
      const b = resolveBinds(app.profile.settings.keys);
      check('rebind-mouse4', b.reload === 'Mouse4' && document.querySelector('#set-keys [data-bind="reload"]').textContent === 'Mouse 4');
      const sideAct = (binds, button) => {
        const inp = new Input(window, binds);
        window.dispatchEvent(new MouseEvent('mousedown', { button }));
        const s = inp.sample(null);
        window.dispatchEvent(new MouseEvent('mouseup', { button }));
        const held = inp.keys.size;
        inp.dispose();
        return [s.acts, held];
      };
      const [acts, held] = sideAct(b, 3);
      check('mouse4-drives-action', acts.reload === true && held === 0);
      check('mouse5-unbound-does-nothing', Object.keys(sideAct(b, 4)[0]).length === 0);
      app.setSetting('keys', {});
      app.rebind('map', 'KeyN');
    }
    // graphics: Low / High, applied to the menu backdrop at once
    {
      const sel = document.getElementById('set-graphics'), before = app.profile.settings.graphics;
      check('gfx-two-options', [...sel.options].map((o) => o.value).join() === GFX.join() && sel.value === before);
      for (const target of [before === 'low' ? 'high' : 'low', before]) {
        sel.value = target;
        sel.dispatchEvent(new Event('change'));
        await wait(200);
        check(`gfx-live-${target}`, app.profile.settings.graphics === target && app.backdrop.renderer.quality === (target === 'low' ? 0.6 : 1));
      }
    }
    // Reset settings to defaults: everything on the Settings screen back at once, the co-op address kept
    {
      const join = app.profile.settings.lastJoin, before = app.profile.settings.graphics;
      app.setSetting('master', 0.2);
      app.setSetting('shake', false);
      app.rebind('reload', 'Mouse5');
      app.setSetting('graphics', 'low');
      document.getElementById('set-defaults').click();
      await wait(300);
      const s = app.profile.settings, def = defaultProfile().settings;
      check('settings-reset', s.master === def.master && s.shake === def.shake && Object.keys(s.keys).length === 0 && s.graphics === def.graphics && s.fullscreen === true && s.lastJoin === join && app.backdrop.renderer.quality === 1 && +document.getElementById('set-master').value === def.master);
      await app.setFullscreen(false);
      app.setSetting('graphics', before);
      app.rebind('map', 'KeyN');
    }
    // bug reports: the filter, limits, cooldown and editing (app.smoke skips the real send)
    const bad = ['what the fuck', 'this is BULLSHIT', 'sh1t gun', 'f*ck', 'f u c k', 'fuuuuck', 'a$$', 'you ass'];
    const fine = ['the class menu', 'assassin bug in Scunthorpe', 'cockpit glitch', 'I hit a shot, it passed through', 'round 15 crash!'];
    check('bug-filter-blocks', bad.every(hasVulgar));
    check('bug-filter-allows', !fine.some(hasVulgar));
    app.profile.bugReports = [];
    app.go('bugs');
    const box = document.querySelector('#bug-text');
    const submit = async (text) => {
      box.value = text;
      box.dispatchEvent(new Event('input'));
      await app.sendBug();
      return document.querySelector('#bug-status').textContent;
    };
    check('bug-rejects-vulgar', /clean/.test(await submit('the gun is shit and broke')) && !app.profile.bugReports.length);
    check('bug-rejects-short', /at least/.test(await submit('bad')));
    check('bug-maxlength', box.maxLength === 1000);
    await submit('Zombies walk through the fence on Harvest Farm round 4.');
    const sent = app.profile.bugReports[0];
    check('bug-saved', app.profile.bugReports.length === 1 && sent.edits === 0);
    app.editBug(sent.id);
    check('bug-cooldown', /wait/.test(await submit(sent.text + ' Also the barn.')));
    sent.sent -= 31000;
    await submit(sent.text + ' Also the barn.');
    const edited = app.profile.bugReports[0];
    check('bug-edit', app.profile.bugReports.length === 1 && edited.id === sent.id && edited.edits === 1 && /barn/.test(edited.text));
    box.value = 'The minimap flickers when the big map closes.';
    app.bugCount();
    await wait(200);
    await shot('02c-bugs');
    // the lobby: the map's nine areas by tier, and the seed box
    app.openLobby('solo');
    check('lobby-shows-the-map', document.querySelectorAll('#run-map .run-area').length === 9 && !!document.getElementById('lobby-seed'));
    // the finale cutscene: its lobby button only shows once Patient Zero has been beaten,
    // then it plays and can be skipped
    const finaleSeen = app.profile.finale;
    const btn = document.getElementById('watch-finale');
    app.profile.finale = false;
    app.renderLobby();
    const lockedHidden = btn.hidden;
    app.profile.finale = true;
    app.renderLobby();
    check('finale-button-unlocks', lockedHidden && !btn.hidden);
    await wait(200);
    await shot('02e-lobby-finale');
    // laptop widths: the lobby must not scroll sideways
    const lobby = document.getElementById('screen-lobby');
    for (const w of [1366, 1280, 1024]) {
      lobby.style.right = 'auto';
      lobby.style.width = w + 'px';
      await wait(50);
      check('lobby-fits-' + w, lobby.scrollWidth <= lobby.clientWidth + 1);
      if (w === 1280) await shot('02f-lobby-1280');
    }
    lobby.style.right = lobby.style.width = '';
    // its rock score plays even with the music slider at 0 (effects muted too, so all that's heard is the score)
    const A = app.audio, vol = { ...A.vol };
    A.init();
    A.resume();
    A.setVolumes({ music: 0, sfx: 0, master: 0.8 });
    const meter = A.ctx.createAnalyser();
    A.master.connect(meter);
    btn.click();
    await wait(2500);
    const buf = new Float32Array(meter.fftSize);
    let loud = 0;
    for (let k = 0; k < 6; k++, await wait(150)) {
      meter.getFloatTimeDomainData(buf);
      loud = Math.max(loud, Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length));
    }
    report.checks.finaleLoudness = +loud.toFixed(3);
    check('finale-music-ignores-volume', loud > 0.02);
    A.master.disconnect(meter);
    A.setVolumes(vol);
    check('finale-plays', !!document.querySelector('#finale canvas'));
    await shot('02d-finale');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
    await wait(1200);
    check('finale-skips', !document.getElementById('finale') && !app.finalePlaying);
    // and plays through to its end on its own, without errors (about 35 s)
    const errsBefore = report.errors.length;
    btn.click();
    for (let t = 0; t < 45000 && (app.finalePlaying || !t); t += 500) await wait(500);
    check('finale-ends', !app.finalePlaying && !document.getElementById('finale') && report.errors.length === errsBefore);
    app.profile.finale = finaleSeen;
    app.show('main');
    await wait(150);
    await shot('00b-main-bugtab');

    const chars = ['brick', 'sparks', 'mags', 'rook', 'volt'];
    for (const m of STOPS) {
      app.openLobby('solo');
      app.lobbyStart();
      await wait(400);
      if (m.id === 1) await shot('03-intro');
      app.closeIntro();
      const s = app.session;
      const g = s.game;
      g.calmT = 0.3;
      const p = g.players[0];
      Object.assign(p, openIn(g.world, m.key));
      // a run opens with its first vote, and while it's open number keys vote: take the first
      // objective, so the keys below pick skill cards
      if (g.run && g.run.vote) g.vote(p, 0), g.vote(p, 0);
      p.weapons[1] = g.makeWeapon(m.gun, false, m.id - 1);
      p.cur = 1;
      p.points = 20000;
      let frames = 0;
      // the bot takes this map's skill at its first level-up, then card 1 every level
      let autoPick = m.id !== 1; // map 1 checks the starting-skill cards first
      const t0 = performance.now();
      s.input.sample = () => {
        frames++;
        p.hp = p.maxHp;
        if (autoPick && p.webPts > 0) autoAllocate(g, p, chars[m.id - 1]);
        return botInput(g, 0, (performance.now() - t0) / 1000);
      };
      if (m.id === 1) {
        // first level-up: the six starting skills, and the world waits while you choose
        p.webPts = 1;
        await wait(400);
        const t1 = g.time;
        await shot('03b-starting-skill-pick');
        await wait(300);
        check('starting-skill-cards', s.offer.length === 6 && s.offer.every((id) => WEB.NODES.get(id).root));
        check('starting-skill-pauses-solo', g.time === t1);
        // K before the pick: the web shows only the hub and the six starting skills, and Esc
        // closes it back to the cards
        window.dispatchEvent(new KeyboardEvent('keydown', { code: s.input.binds.skills }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: s.input.binds.skills }));
        await wait(300);
        const shown0 = [...document.querySelectorAll('.webview .n:not(.gone)')].map((e) => e.dataset.id);
        check('web-before-pick-shows-roots', s.web.open && shown0.length === 7 && shown0.every((id) => id === 'hub' || WEB.NODES.get(id).root) && s.hud.offer.length === 0);
        await shot('03c-web-before-pick');
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' }));
        await wait(300);
        check('web-esc-closes-first', !s.web.open && s.offer.length === 6 && !s.paused);
        // one press picks a card out, a second takes it
        const digit = 1 + s.offer.indexOf(WEB.ROOT_ID[chars[0]]);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit' + digit }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit' + digit }));
        await wait(300);
        check('starting-skill-first-press-arms', !p.skill && s.pickArmed === WEB.ROOT_ID[chars[0]] && !!document.querySelector('#hud .lu-card.armed'));
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit' + digit }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit' + digit }));
        await wait(300);
        check('starting-skill-taken', p.skill === chars[0] && p.char === chars[0] && s.offer.length === 0);
        autoPick = true;
      }
      // a few levels' worth, so every map shows a little of its skill's web (map 1 keeps its
      // starting skill bare: its card checks below need Brick's first three minors still open)
      if (m.id !== 1) p.webPts += 4;
      await wait(7000);
      report.fps[m.key] = Math.round((frames / (performance.now() - t0)) * 1000);
      await shot(m.key);
      check(`${m.key}-zombies-spawned`, g.totalKills + g.zombies.length > 0);
      if (m.id === 3) {
        // Mags tosses a supply bag toward the cursor
        p.abilityCd = 0;
        const sample = s.input.sample;
        s.input.sample = () => ({ ...sample(), ax: p.x + 4, az: p.z + 1, acts: { ability: true } });
        await wait(100);
        s.input.sample = sample;
        await wait(500);
        await shot('fort-supply-bag');
        check('supply-bag-dropped', g.pickups.some((k) => k.kind === 'supply'));
        // forged (X) gun: the same aura in violet
        p.weapons[1] = g.makeWeapon('ar', 1, 2);
        for (let i = 0; i < 4; i++) g.spawnZombie('walker', p.x + 6, p.z - 1.5 + i, false);
        await wait(900);
        await shot('fort-forge-x');
        // fully forged (XX) gun: crimson finish, sparkling dust, red shots
        p.weapons[1] = g.makeWeapon('ar', 2, 2);
        for (let i = 0; i < 4; i++) g.spawnZombie('walker', p.x + 6, p.z - 1.5 + i, false);
        await wait(900);
        await shot('fort-forge-xx');
        // XX Storm Caller: red chain lightning
        p.weapons[1] = g.makeWeapon('tesla', 2, 2);
        for (let i = 0; i < 4; i++) g.spawnZombie('walker', p.x + 5, p.z - 1.5 + i, false);
        await wait(180);
        await shot('fort-forge-xx-tesla');
      }
      if (m.id === 2) {
        // the upgrade machine and its prompt
        const shop = g.world.spots.shops.find((q) => q.area === 'downtown') || g.world.spots.shops[0];
        p.x = shop.x;
        p.z = shop.z + 3.5;
        await wait(400);
        await shot('downtown-upgrade-machine');
        p.x = shop.x;
        p.z = shop.z + 0.5;
        // stand still for the check: the bot's wandering could carry us out of reach
        const sample = s.input.sample;
        s.input.sample = () => ({ ...sample(), mx: 0, mz: 0 });
        await wait(200);
        s.input.sample = sample;
        check('upgrade-machine-prompt', /Upgrade Machine/.test(p.prompt));
        // the full map opens on the rebound map key and closes on a second press
        const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyN' }));
        key('keydown');
        key('keyup');
        await wait(300);
        await shot('downtown-bigmap');
        check('bigmap-opens', s.hud.showMap);
        key('keydown');
        key('keyup');
        await wait(100);
        check('bigmap-closes', !s.hud.showMap);
      }
      if (m.id === 1) {
        // swapping works while two movement keys are held: real key and wheel events through Input
        const bot = s.input.sample;
        delete s.input.sample; // back to the real keyboard / mouse state for a moment
        if (!p.weapons[1]) p.weapons[1] = g.makeWeapon('smg');
        const keys = s.input.binds;
        const press = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
        press('keydown', keys.up);
        press('keydown', keys.left);
        await wait(100);
        const c0 = p.cur;
        press('keydown', keys.swap);
        await wait(100);
        press('keyup', keys.swap);
        const c1 = p.cur;
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
        await wait(100);
        check('swap-while-moving', c1 !== c0 && p.cur === c0);
        press('keyup', keys.up);
        press('keyup', keys.left);
        s.input.sample = bot;
        // skill-point cards: they pause solo, 1 takes a card, Esc saves the point for later
        autoPick = false;
        p.webPts = 2;
        await wait(500);
        await shot('farmstead-skill-point-pick');
        const tPick = g.time, offered = s.offer.slice();
        await wait(200);
        check('skill-point-cards', offered.length > 0 && offered.length <= 3);
        check('skill-point-pauses-solo', g.time === tPick);
        press('keydown', 'Digit1');
        press('keyup', 'Digit1');
        await wait(300);
        check('skill-point-first-press-only-arms', !p.web.has(offered[0]) && p.webPts === 2);
        await shot('farmstead-skill-point-armed');
        press('keydown', 'Digit1');
        press('keyup', 'Digit1');
        await wait(300);
        check('skill-point-taken', p.web.has(offered[0]) && p.webPts === 1);
        press('keydown', 'Escape');
        press('keyup', 'Escape');
        await wait(300);
        check('esc-saves-the-point', p.webPts === 1 && s.offer.length === 0 && !s.paused && !document.getElementById('overlay-pause').classList.contains('show') && g.time > tPick);
        // the skill web (K): your sector and its two borders only, pauses solo, click a glowing
        // node to take it; an unbuilt node says so and can't be taken
        autoPick = false;
        press('keydown', keys.skills);
        press('keyup', keys.skills);
        await wait(400);
        const tWeb = g.time;
        const si = WEB.SECTOR_INDEX[p.skill];
        const want = [...WEB.NODES.values()].filter((n) => n.kind === 'H' || WEB.inReach(n, si)).length;
        const shown = [...document.querySelectorAll('.webview .n:not(.gone)')];
        check('web-shows-own-sector', s.web.open && shown.length === want && shown.every((e) => e.dataset.id === 'hub' || WEB.inReach(WEB.NODES.get(e.dataset.id), si)));
        await shot('farmstead-skill-web');
        await wait(200);
        check('web-pauses-solo', g.time === tWeb);
        const unbuilt = document.querySelector('.webview .n.unbuilt:not(.gone)');
        if (unbuilt) {
          unbuilt.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
          unbuilt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await wait(200);
          check('web-unbuilt-locked', !p.web.has(unbuilt.dataset.id) && p.webPts === 1 && /Not built yet/.test(document.querySelector('.wv-status').textContent));
          await shot('farmstead-skill-web-unbuilt');
        } else {
          // the whole sector is built (Brick's is): then nothing on show may be unbuilt
          check('web-unbuilt-locked', shown.every((e) => WEB.isBuilt(WEB.NODES.get(e.dataset.id))));
        }
        const reach = document.querySelector('.webview .n.reach:not(.gone)');
        const rid = reach && reach.dataset.id;
        // a real mouse click on the node's centre (a synthetic click event would skip the pointer
        // events the web view drags with, and once hid a bug where real clicks did nothing)
        if (reach) {
          const r = reach.getBoundingClientRect();
          await window.native.smokeClick(r.left + r.width / 2, r.top + r.height / 2);
        }
        await wait(400);
        check('web-click-takes', !!rid && p.web.has(rid) && p.webPts === 0 && document.querySelector(`.webview .n[data-id="${rid}"]`).classList.contains('on'));
        press('keydown', 'Escape');
        press('keyup', 'Escape');
        await wait(300);
        check('web-esc-closes', !s.web.open && !s.paused && g.time > tWeb);
        autoPick = true;
        await wait(300);
        // walk up to a container and search it
        const cont = g.containers.find((c) => c.kind === 'rack') || g.containers[0];
        p.x = cont.x;
        p.z = cont.z + 0.3;
        s.input.sample = () => ({ mx: 0, mz: 0, ax: cont.x, az: cont.z - 2, fire: false, use: true, acts: {} });
        await wait(700);
        await shot('farmstead-search');
        await wait(1200);
        for (const [wid, r, dx] of [['smg', 4, 1.6], ['shotgun', 3, -1.6], ['revolver', 2, 0]]) {
          g.pickups.push({ id: g.nextId++, kind: 'weapon', wid, rarity: r, x: p.x + dx, z: p.z + 1.8, t: 100 });
        }
        await wait(600);
        await shot('farmstead-loot');
        check('container-searched', !cont.full);
        // Settings from the pause menu: opens over the paused game without the progress reset, Esc
        // goes back to the pause menu, and graphics / controls changed there apply to the game at once
        {
          app.togglePause(true);
          document.getElementById('pause-settings').click();
          await wait(200);
          const scr = document.getElementById('screen-settings');
          check('pause-settings-opens', app.inGameSettings && scr.classList.contains('active') && getComputedStyle(document.getElementById('set-reset')).display === 'none' && app.session === s && s.paused);
          await shot('02h-settings-in-game');
          const before = app.profile.settings.graphics, other = before === 'low' ? 'high' : 'low';
          const sel = document.getElementById('set-graphics');
          sel.value = other;
          sel.dispatchEvent(new Event('change'));
          check('pause-settings-graphics-live', s.renderer.quality === (other === 'low' ? 0.6 : 1));
          app.rebind('reload', 'KeyT');
          check('pause-settings-keys-live', s.input.actByCode.KeyT === 'reload' && s.binds.reload === 'KeyT');
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
          await wait(200);
          check('pause-settings-esc-back', !app.inGameSettings && !scr.classList.contains('active') && document.getElementById('overlay-pause').classList.contains('show'));
          sel.value = before;
          sel.dispatchEvent(new Event('change'));
          app.setSetting('keys', {});
          app.rebind('map', 'KeyN');
          app.togglePause(false);
          await wait(300);
          check('pause-settings-resumed', !s.paused && s.renderer.quality === (before === 'low' ? 0.6 : 1));
        }
        s.input.sample = () => botInput(g, 0, performance.now() / 1000);
        // spawn the boss right next to us for a screenshot, then force a win to see the end screen
        const b = g.spawnZombie('harvester', p.x + 3.5, p.z - 1, false);
        // force its signature scythe sweep so the screenshot shows the telegraph
        b.cds = { sweep: 0, hook: 99, charge: 99, summon: 99 };
        // one projectile of every kind in flight (a hook carries its boss's id where others carry a forge level)
        for (const kind of ['frag', 'grenade', 'ray', 'bolt', 'spit', 'rock', 'rocket', 'hook']) {
          g.projs.push({ id: g.nextId++, kind, owner: 'z', zid: b.id, forged: 0, x: p.x - 6, y: 1, z: p.z - 6, vx: 0, vy: 0, vz: 0, g: 0, dmg: 0, life: 0.3, r: 0.2 });
        }
        await wait(450);
        await shot('farmstead-boss');
        check('boss-sweep', b.pending === 'sweep');
        g.result = 'win';
        g.emit({ k: 'end', r: 'win' });
        await wait(3600);
        await shot('04-end');
        check('end-screen', app.screen === 'end');
        check('end-salvage-table', !!document.querySelector('#end-reward .salv-table') && /Seed \d+/.test(document.getElementById('end-reward').textContent));
        check('salvage-banked', app.profile.best >= 0 && app.profile.stats.games > 0);
      } else {
        app.endSession();
      }
    }

    // ---------------- a run from a typed seed: the vote panel, voting with a number key, the objective it starts
    {
      app.openLobby('solo');
      const seedBox = document.getElementById('lobby-seed');
      seedBox.value = 'x4 242';
      seedBox.dispatchEvent(new Event('change'));
      check('seed-typed', app.lobby.seed === '4242');
      app.lobbyStart();
      check('run-uses-the-seed', app.session.opts.seed === 4242);
      await wait(400);
      await shot('03d-run-intro');
      app.closeIntro();
      const s = app.session, g = s.game;
      s.input.sample = () => ({ mx: 0, mz: 0, ax: g.players[0].x + 3, az: g.players[0].z, fire: false, use: false, acts: {} });
      await wait(500);
      const panel = document.querySelector('#hud .vote');
      check('run-vote-panel-shows', !!panel && panel.classList.contains('show') && panel.querySelectorAll('.vote-card').length === 3);
      await shot('run-vote');
      const want = g.run.vote.offers[1];
      // one press picks, a second confirms
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit2' }));
      await wait(300);
      check('run-vote-first-press-picks', !!g.run.vote && g.run.vote.votes[g.players[0].id] === 1 && !!panel.querySelector('.vote-card.mine'));
      await shot('run-vote-picked');
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit2' }));
      await wait(400);
      check('run-vote-by-number-key', !g.run.vote && g.run.offer === want && !panel.classList.contains('show'));
      check('run-objective-title', /Objective 1/.test(document.querySelector('#hud .obj-title').textContent), document.querySelector('#hud .obj-title').textContent);
      await shot('run-objective');
      app.endSession();
    }

    // ---------------- the map's areas, each with its own look
    {
      app.openLobby('solo');
      app.lobbyStart();
      await wait(300);
      app.closeIntro();
      const s = app.session, g = s.game, r = s.renderer, p = g.players[0];
      s.input.sample = () => {
        p.hp = p.maxHp;
        p.invuln = 9;
        return { mx: 0, mz: 0, ax: p.x + 3, az: p.z, fire: false, use: false, acts: {} };
      };
      // the Farmstead (south-west) and Downtown beside it
      const farm = g.world.regions[6], city = g.world.regions[7];
      // on their border: grass and pavement fade into each other
      Object.assign(p, openIn(g.world, 'farmstead'), { x: farm.x1 + 0.5 });
      await wait(1200);
      await shot('area-border');
      check('props-take-their-area-look', g.world.solids.some((q) => q.th === farm.theme) && g.world.solids.some((q) => q.th === city.theme));
      // corner to corner: tiles are painted near the camera and the far ones dropped
      for (let k = 0; k <= 12; k++) {
        p.x = 8 + (k * (g.world.W - 16)) / 12;
        p.z = 8 + (k * (g.world.H - 16)) / 12;
        await wait(120);
      }
      await wait(400);
      check('ground-tiles-capped', r.tiles.size <= 72 && r.ground.painted > r.tiles.size, `${r.ground.painted} painted, ${r.tiles.size} kept of ${r.tilesX * r.tilesY}`);
      await shot('far-corner');
      app.endSession();
    }

    app.setSetting('keys', {});

    // ---------------- host networking over a real socket
    app.profile.settings.port = 27016;
    await app.hostLobby();
    check('host-started', app.lobby && app.lobby.kind === 'host');
    const msgs = [];
    const ws = new WebSocket('ws://127.0.0.1:27016');
    ws.onmessage = (e) => msgs.push(JSON.parse(e.data));
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ t: 'hello', role: 'client', d: { name: 'NetBot', v: PROTOCOL } }));
    await wait(400);
    check('client-welcomed', msgs.some((m) => m.t === 'welcome'));
    check('lobby-broadcast', msgs.some((m) => m.t === 'h' && m.d.t === 'lobby' && m.d.players.length === 2));
    // a second guest joins with the game code over WebRTC (needs internet for signaling)
    const guestMsgs = [];
    let guest = null;
    if (app.lobby.code) {
      guest = new Net();
      try {
        await guest.joinCode(app.lobby.code, { name: 'CodeBot', v: PROTOCOL });
        guest.handler = (m) => guestMsgs.push(m);
        await wait(600);
        check('code-join', app.lobby.players.some((q) => q.name === 'CodeBot'));
        check('code-lobby-broadcast', guestMsgs.some((m) => m.t === 'h' && m.d.t === 'lobby' && m.d.players.length === 3));
      } catch (e) {
        check('code-join', false);
        report.errors.push('code join: ' + e.message);
        guest = null;
      }
    } else report.checks.codeSkipped = app.lobby.codeErr || 'no code';
    await shot('05-host-lobby');
    // the host can't start until every guest has readied up
    app.lobbyStart();
    check('start-waits-for-ready', !app.session && document.getElementById('lobby-start').disabled);
    ws.send(JSON.stringify({ d: { t: 'ready', on: true } }));
    if (guest) guest.toHost({ t: 'ready', on: true });
    await wait(500);
    check('guests-ready', app.notReady.length === 0 && !document.getElementById('lobby-start').disabled);
    await shot('05b-host-lobby-ready');
    app.lobbyStart();
    app.closeIntro();
    await wait(600);
    const g = app.session.game;
    const remote = g.players.find((q) => q.id === 1);
    check('remote-player-in-game', !!remote);
    const startX = remote.x, startZ = remote.z;
    let k = 0;
    const iv = setInterval(() => {
      k++;
      ws.send(JSON.stringify({ d: { t: 'in', mx: 1, mz: 0, ax: startX + 10, az: startZ, fire: true, use: false, acts: k === 5 ? { ability: true } : {}, px: startX + Math.min(4, k * 0.1), pz: startZ, moving: true } }));
    }, 33);
    g.calmT = 0.2;
    app.session.input.sample = () => botInput(g, 0, performance.now() / 1000);
    await wait(4000);
    clearInterval(iv);
    const snaps = msgs.filter((m) => m.t === 'h' && m.d.t === 'snap');
    check('snapshots-received', snaps.length > 40);
    check('remote-moved', Math.abs(remote.x - (startX + 4)) < 0.2);
    check('snapshot-has-all-players', snaps.length && snaps[snaps.length - 1].d.s.P.length === (guest ? 3 : 2));
    if (guest) {
      check('code-guest-started', guestMsgs.some((m) => m.t === 'h' && m.d.t === 'start'));
      check('code-guest-snapshots', guestMsgs.filter((m) => m.t === 'h' && m.d.t === 'snap').length > 40);
      guest.close();
      await wait(800);
      check('code-guest-left', !g.players.some((q) => q.name === 'CodeBot'));
    }
    report.checks.snapBytes = snaps.length ? JSON.stringify(snaps[snaps.length - 1]).length : 0;
    g.hurtPlayer(remote, 9999); // downed teammate shows on the minimap
    await wait(300);
    await shot('06-host-game');
    // off screen, the downed teammate is still pointed out on screen and on the minimap
    remote.x = Math.min(g.world.W - 4, remote.x + 30);
    await wait(300);
    await shot('06b-downed-offscreen');
    app.quitToMenu();
    await wait(300);
    check('client-told-to-lobby', msgs.some((m) => m.t === 'h' && m.d.t === 'toLobby'));
    check('quit-clears-ready', app.notReady.some((q) => q.name === 'NetBot'));
    ws.send(JSON.stringify({ d: { t: 'ready', on: true } }));
    await wait(300);
    app.setSeed(app.lobby.seed); // the same seed again: nothing changed, so ready stays
    await wait(300);
    check('ready-kept-same-seed', !app.notReady.some((q) => q.name === 'NetBot'));
    ws.close();
    await wait(200);
    check('leave-handled', app.lobby.players.length === 1);
    app.leaveLobby();

    // ---------------- client session against an in-page fake host
    const players = [
      { id: 0, name: 'HostBot', skill: 'sparks' },
      { id: 7, name: 'Me', skill: 'rook', points: 1 },
    ];
    const hostGame = new Game({ mapId: 1, mode: 'run', seed: 77, players });
    hostGame.calmT = 0.2;
    const fakeNet = { toHost: (d) => hostGame.setInput(7, d), toClients() {}, close() {} };
    app.startSession({ role: 'client', net: fakeNet, localId: 7, mapId: 1, mode: 'run', seed: 77, players });
    app.closeIntro();
    const cs = app.session;
    let t = 0;
    const tick = setInterval(() => {
      for (let i = 0; i < 3; i++) {
        for (const hp of hostGame.players) hp.hp = hp.maxHp;
        hostGame.setInput(0, botInput(hostGame, 0, t));
        hostGame.update(1 / 60);
        t += 1 / 60;
      }
      // what a real host sends: culled to what's near the players (see netsnap.js)
      const s = cullSnapshot(hostGame.snapshot());
      s.E = hostGame.drainEvents();
      cs.onNet({ t: 'h', d: { t: 'snap', s } });
    }, 50);
    const me0 = hostGame.players[1];
    const sx = me0.x;
    cs.input.sample = (aim) => ({ mx: -1, mz: 0, ax: aim ? aim.x : 0, az: aim ? aim.z : 0, fire: true, use: false, acts: {} });
    await wait(5000);
    // co-op guest: Settings from the pause menu leave the match running (snapshots keep coming),
    // a graphics change applies mid-match, and Back returns to the pause menu
    {
      app.togglePause(true);
      document.getElementById('pause-settings').click();
      const at0 = cs.snapAt, before = app.profile.settings.graphics, other = before === 'low' ? 'high' : 'low';
      const sel = document.getElementById('set-graphics');
      sel.value = other;
      sel.dispatchEvent(new Event('change'));
      await wait(600);
      check('coop-settings-game-continues', app.inGameSettings && cs.snapAt > at0 && !cs.paused && cs.renderer.quality === (other === 'low' ? 0.6 : 1));
      sel.value = before;
      sel.dispatchEvent(new Event('change'));
      document.querySelector('#screen-settings [data-go="main"]').click();
      check('coop-settings-back', !app.inGameSettings && document.getElementById('overlay-pause').classList.contains('show'));
      app.togglePause(false);
    }
    clearInterval(tick);
    await shot('07-client-view');
    check('client-predicted-move', cs.pred && Math.abs(cs.pred.x - sx) > 2);
    // a joined player's skill and points come through the snapshot, and the quick pick shows
    check('client-sees-own-skill', cs.snap.P.find((q) => q.id === 7).sk === 'rook' && cs.offer.length > 0);
    check('host-sees-client-move', Math.abs(me0.x - sx) > 2);
    app.endSession();
    app.show('main');
  } catch (e) {
    report.ok = false;
    report.errors.push('SMOKE EXCEPTION: ' + (e.stack || e));
  }
  if (report.errors.length) report.ok = false;
  window.native.smokeDone(report);
}

// Error and crash reporting test (npm run crashtest). Causes real errors and a real crash of the
// game's page, and checks each is logged in My reports, sent once, and noted on the error popup.
// Nothing is emailed, unless launched with --crashtest=live: then the first error and the crash
// report are really sent (two emails).
export async function runCrashTest(app, live) {
  app.smoke = true; // the profile isn't saved
  const KEY = 'dg-crashtest';
  const sent = [];
  app.sendStub = async (r, player) => {
    sent.push({ ...r, player });
    if (app.offline) throw new Error('offline');
    if (live && (sent.length === 1 || /crashed/.test(r.text))) await sendReport(r, player);
  };
  let stage = null;
  try {
    stage = JSON.parse(localStorage.getItem(KEY));
  } catch {}
  const report = stage ? stage.report : { ok: true, live: !!live, checks: {} };
  const check = checker(report);
  const popup = () => document.getElementById('overlay-error').classList.contains('show');
  const note = () => document.getElementById('error-logged').textContent;
  const close = () => {
    document.getElementById('overlay-error').classList.remove('show');
    app.errors.length = 0; // the popup only shows the first few errors of a session
  };
  const settled = async () => {
    for (let i = 0; i < 100 && /Logging/.test(note()); i++) await wait(200);
  };
  if (!stage) {
    await wait(800);
    // 1) something in the game throws
    setTimeout(() => {
      throw new Error('Simulated test error (crash test)');
    });
    await wait(300);
    await settled();
    check('error-popup-shown', popup());
    check('popup-says-logged', /automatically logged and is being investigated/.test(note()));
    check('error-report-sent', sent.length === 1 && sent[0].auto && /Simulated test error/.test(sent[0].text) && /Where: /.test(sent[0].text));
    check('in-my-reports', app.profile.bugReports[0] && sent[0] && app.profile.bugReports[0].id === sent[0].id && !app.profile.bugReports[0].pending);
    report.errorReport = sent[0] && sent[0].text;
    // the inbox and the dashboard show the subject and the message's first line: both name the error
    const pay = sent[0] && reportPayload(sent[0], sent[0].player);
    check('message-starts-with-the-error', sent[0] && sent[0].text.split('\n')[0] === 'Error: Simulated test error (crash test)');
    check('subject-names-the-error', pay && pay.subject === `Dead Ground error #${sent[0].id}: Error: Simulated test error (crash test)` && pay.error === 'Error: Simulated test error (crash test)');
    report.subject = pay && pay.subject;
    report.errorNote = note();
    await shot('09-error-popup');
    close();
    // 2) the same error again is logged once
    setTimeout(() => {
      throw new Error('Simulated test error (crash test)');
    });
    await wait(500);
    check('repeat-not-sent-twice', sent.length === 1);
    close();
    // 3) a promise nobody handled fails
    Promise.reject(new Error('Simulated rejection (crash test)'));
    await wait(600);
    check('rejection-reported', sent.length === 2 && /Simulated rejection/.test(sent[1].text));
    close();
    // 4) offline: the report is kept and goes out once the connection is back
    app.offline = true;
    app.reportError(new Error('Simulated offline error (crash test)'));
    await wait(400);
    const waiting = app.profile.bugReports.find((r) => /offline error/.test(r.text));
    check('offline-report-kept', waiting && waiting.pending);
    check('offline-popup-note', /back online/.test(note()));
    close();
    app.offline = false;
    await app.retryPending();
    check('sent-once-back-online', waiting && !waiting.pending);
    // 5) at most AUTO_MAX different errors are sent per session
    const before = sent.length;
    app.reportError(new Error('Simulated extra error (crash test)'));
    await wait(300);
    check('session-cap', sent.length === before && /automatically logged/.test(note()));
    close();
    // 6) automatic reports don't make the player wait to send their own
    check('own-reports-not-held-up', checkReport('The minimap flickers sometimes.', app.profile.bugReports) === null);
    // 7) My reports lists them
    app.show('bugs');
    await wait(300);
    check('listed-as-automatic', document.getElementById('bug-list').textContent.includes('automatic error report'));
    await shot('09b-my-reports');
    // 8) the game's page really crashes: the window restarts and reports it (continues below)
    localStorage.setItem(KEY, JSON.stringify({ report }));
    await wait(300);
    await window.native.testCrash();
    return;
  }
  // after the restart
  localStorage.removeItem(KEY);
  await wait(1000);
  await settled();
  const crash = sent.find((r) => /crashed/.test(r.text));
  check('crash-reported-after-restart', !!crash && crash.auto);
  check('crash-sent-once', !!crash && sent.filter((r) => r.id === crash.id).length === 1);
  report.crashSubject = crash && reportPayload(crash, crash.player).subject;
  check('crash-popup-says-logged', popup() && /automatically logged and is being investigated/.test(note()));
  report.crashNote = note();
  report.crashReport = crash && crash.text;
  await shot('09c-crash-popup');
  window.native.smokeDone(report);
}

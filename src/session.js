// One running match. Roles:
//   solo   - local sim, no network
//   host   - local sim, broadcasts snapshots to clients, applies their inputs
//   client - renders host snapshots, predicts its own movement locally
import { Game, createWorld, getMap, stepMovement, playerSpeed, WIDS, mergeActs, swapTarget, CRAWL } from './game/sim.js';
import { WEAPONS } from './data/weapons.js';
import { Renderer } from './render/renderer.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { resolveBinds } from './keybinds.js';
import { renderQuality } from './gfx.js';
import { heldFromWire, modsFor } from './data/web.js';
import { cullSnapshot, expandSnapshot } from './game/netsnap.js';
import { quickPickOffer } from './game/webfx.js';
import { WebView } from './ui/webview.js';
import { Telemetry, telemetryOn } from './telemetry.js';

const STEP = 1 / 60;
const SNAP_INTERVAL = 50; // ms
const INPUT_INTERVAL = 33; // ms
// 1-3 pick weapon slots or quick-pick cards; 4-6 only matter for the six starting skills
const DIGITS = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, Numpad1: 1, Numpad2: 2, Numpad3: 3, Numpad4: 4, Numpad5: 5, Numpad6: 6 };

export class Session {
  constructor(app, opts) {
    this.app = app;
    this.role = opts.role;
    this.net = opts.net;
    this.localId = opts.localId;
    this.map = getMap(opts.mapId);
    this.opts = opts;
    this.paused = false;
    this.ended = false;
    this.acc = 0;
    this.netEvents = [];
    this.lastSnapSend = 0;
    this.lastInputSend = 0;
    this.pendingActs = {};
    this.clientEvents = [];
    this.snap = null;
    this.groanT = 2;
    this.localFireCd = 0; // client: predicted gunfire, so our own shots sound instantly
    this.localFireT = -1;
    this.stats = { maxThreat: 0 };
    // skill-web quick pick: the node ids on offer (empty = hidden), and the point count it was
    // dismissed at with Esc (it comes back when another point arrives)
    this.offer = [];
    this.pickArmed = null; // the card a first press picked out (a second press takes it)
    this.offerKey = '';
    this.offerHiddenAt = -1;
    this.webKey = '';
    this.webMods = {};
    this.held = new Set(['hub']);
    this.webViewKey = '';
  }

  // controls rebound from the pause menu
  setBinds(keys) {
    this.binds = resolveBinds(keys);
    this.input.setBinds(this.binds);
    this.hud.setKeys(this.binds);
    this.web.setKeys(this.hud.keys);
  }

  start() {
    const container = document.getElementById('game');
    container.innerHTML = '';
    container.style.display = 'block';
    if (this.role === 'client') {
      this.world = createWorld(this.map);
      this.sgrid = new Int32Array(this.world.W * this.world.H);
      this.pred = null;
    } else {
      this.game = new Game({
        mapId: this.opts.mapId, mode: this.opts.mode, seed: this.opts.seed, players: this.opts.players,
      });
      this.world = this.game.world;
      this.snap = this.game.snapshot();
      // dev playtests are recorded (src/telemetry.js)
      if (telemetryOn(this.app, this.role)) this.tele = new Telemetry(this);
    }
    this.renderer = new Renderer(container);
    this.renderer.shakeEnabled = this.app.profile.settings.shake;
    // Low: fewer pixels and particles; High adapts the resolution if frames run slow
    this.renderer.setGraphics(renderQuality(this.app.profile.settings.graphics));
    this.renderer.loadWorld(this.world, this.map);
    const hudRoot = document.getElementById('hud');
    hudRoot.style.display = 'block';
    this.hud = new Hud(hudRoot);
    this.hud.setWorld(this.world, this.map);
    this.hud.onPick = (i) => this.pick(i);
    this.hud.onVote = (i) => this.castVote(i);
    this.web = new WebView(hudRoot, { onTake: (id) => this.takeNode(id) });
    this.binds = resolveBinds(this.app.profile.settings.keys);
    this.hud.setKeys(this.binds);
    this.web.setKeys(this.hud.keys);
    this.input = new Input(window, this.binds);
    this.input.onWheel = (s) => (this.renderer.zoom = Math.max(0.65, Math.min(1.5, this.renderer.zoom + s * 0.08)));
    this.input.onKey = (e, code) => this.onKey(e, code);
    this.last = performance.now();
    this.running = true;
    this.app.audio.startMusic(this.map.id);
    const loop = (t) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      try {
        this.frame(t);
      } catch (err) {
        console.error(err);
        this.app.reportError(err);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    if (this.tele) this.tele.close();
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.input) this.input.dispose();
    if (this.renderer) this.renderer.dispose();
    this.app.audio.stopMusic();
    document.getElementById('hud').style.display = 'none';
    document.getElementById('hud').innerHTML = '';
    document.getElementById('game').style.display = 'none';
  }

  // code: e.code with left/right modifiers merged (see keybinds.js). Called on keydown and keyup.
  onKey(e, code) {
    const down = e.type === 'keydown';
    // F8 (dev playtests): mark this moment, with a screenshot and a note
    if (code === 'F8' && this.tele) {
      if (down && !e.repeat) this.tele.mark();
      return true;
    }
    if (code === 'Escape' && down && !e.repeat) {
      // Esc closes the skill web or the big map first, then sets the quick pick aside (the point
      // stays banked), then works as pause
      const me = this.snap && this.snap.P.find((p) => p.id === this.localId);
      if (this.web.open) this.web.setOpen(false);
      else if (this.hud.showMap) this.hud.showMap = false;
      else if (this.offer.length && me) this.offerHiddenAt = me.wp;
      else this.app.togglePause();
      return true;
    }
    if (code === this.binds.score) {
      this.hud.showScore = down;
      return true;
    }
    if (code === this.binds.map) {
      if (down && !e.repeat) {
        this.hud.showMap = !this.hud.showMap;
        if (this.hud.showMap) this.web.setOpen(false);
      }
      return true;
    }
    if (code === this.binds.skills) {
      if (down && !e.repeat) {
        this.web.setOpen(!this.web.open);
        if (this.web.open) this.hud.showMap = false;
      }
      return true;
    }
    const digit = DIGITS[code];
    if (digit && down && !e.repeat) {
      // a run vote takes the number keys while it's open
      const V = this.snap && this.snap.V;
      if (V && !this.web.open) {
        if (digit <= V.o.length) this.castVote(digit);
        return true;
      }
      if (this.offer.length && !this.web.open) {
        if (digit <= this.offer.length) this.pick(digit);
        return true;
      }
      // the sim picks the slot against its own current weapon; checking the (older) snapshot here dropped presses
      if (digit <= 2 && this.input.enabled) {
        this.input.acts.slot = digit;
        delete this.input.acts.swap;
      }
      return true;
    }
    return false;
  }

  // vote for run offer i (1-based, as it's sent: acts drop falsy values)
  castVote(i) {
    if (this.role === 'client') this.pendingActs.vote = i;
    else {
      const p = this.game.players.find((q) => q.id === this.localId);
      if (p) this.game.vote(p, i - 1);
    }
    this.app.audio.play('pickup');
  }

  // take quick-pick card i (1-based)
  // the first press arms it, a second press of the same card takes it (a stray number key or
  // click mid-fight only arms one)
  pick(i) {
    const id = this.offer[i - 1];
    if (!id) return;
    if (this.pickArmed === id) this.takeNode(id);
    else {
      this.pickArmed = id;
      this.app.audio.play('pickup');
    }
  }

  // spend a point on a web node (quick pick or the web overlay)
  takeNode(id) {
    if (this.role === 'client') this.pendingActs.alloc = (this.pendingActs.alloc || []).concat(id);
    else {
      const p = this.game.players.find((q) => q.id === this.localId);
      if (p) this.game.allocate(p, id);
    }
    if (this.tele) this.tele.offerTaken(this.offer, id);
    this.pickArmed = null;
    // hide the cards until a snapshot shows the pick landed, so a double press can't spend twice
    this.offer = [];
    this.pickedAt = { web: this.webKey, t: performance.now() };
    this.app.audio.play('perk');
  }

  // Rebuild the quick-pick offer and the local player's stat bonuses when the web changes.
  updateWeb(me) {
    if (!me || !me.wb) {
      this.offer = [];
      return;
    }
    const webKey = me.sk + ':' + me.wb.join(',');
    if (webKey !== this.webKey) {
      this.webKey = webKey;
      this.held = heldFromWire(me.wb);
      this.webMods = modsFor(me.sk, this.held);
    }
    // the web overlay redraws only when what it shows changes
    if (webKey + ':' + me.wp !== this.webViewKey) {
      this.webViewKey = webKey + ':' + me.wp;
      this.web.update(this.held, me.sk || null, me.wp);
    }
    // waiting on a pick: until the web changes (or a second passes, if the host refused it)
    if (this.pickedAt) {
      if (this.pickedAt.web === webKey && performance.now() - this.pickedAt.t < 1000) return;
      this.pickedAt = null;
      this.offerKey = '';
    }
    // Esc set the offer aside: it stays away until another point arrives
    if (this.offerHiddenAt >= 0 && me.wp > this.offerHiddenAt) this.offerHiddenAt = -1;
    const show = me.wp > 0 && me.s !== 2 && this.offerHiddenAt < 0;
    const key = show ? webKey + ':' + me.wp : '';
    if (key === this.offerKey) return;
    this.offerKey = key;
    this.offer = show ? quickPickOffer(this.held, me.sk) : [];
    this.pickArmed = null;
  }

  setPaused(p) {
    // only solo games actually freeze the simulation
    this.paused = p && this.role === 'solo';
    this.input.enabled = !p;
  }

  // ---------------------------------------------------------------- network
  onNet(msg) {
    if (this.role === 'host' && msg.t === 'c' && msg.d && msg.d.t === 'in') {
      this.game.setInput(msg.from, msg.d);
    } else if (this.role === 'client' && msg.t === 'h' && msg.d && msg.d.t === 'snap') {
      const s = expandSnapshot(msg.d.s);
      this.prevSnap = this.snap;
      this.snapAt = performance.now();
      this.snap = s;
      if (s.E) this.clientEvents.push(...s.E);
      // structures for local collision prediction
      this.sgrid.fill(0);
      // a Gatehouse gate is stored as -id: players pass, zombies don't
      for (const st of s.S) st.c.forEach(([x, z], i) => (this.sgrid[z * this.world.W + x] = i === st.gt ? -st.id : st.id));
    }
  }

  // ---------------------------------------------------------------- frame
  frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const r = this.renderer;
    const aim = r.groundPoint(this.input.mouse.x, this.input.mouse.y);
    let snap, events, view;
    if (this.role !== 'client') {
      const inp = this.input.sample(aim);
      this.game.setInput(this.localId, inp);
      // solo: the world pauses while the skill-web quick pick or the web overlay is up
      // (not while a run vote hides the quick pick: the vote's timer has to run)
      const choosing = this.role === 'solo' && ((this.offer.length > 0 && !(this.snap && this.snap.V)) || this.web.open);
      let n = 0;
      if (!this.paused && !choosing) {
        this.acc += dt;
        while (this.acc >= STEP && n < 4) {
          // the state just before the last step is where this frame's interpolation starts
          if (n > 0 && this.acc < STEP * 2) this.snap = this.game.snapshot();
          this.game.update(STEP);
          this.acc -= STEP;
          n++;
        }
        if (n === 4) this.acc = 0;
      }
      // the world is drawn between the last two sim steps (acc / STEP of the way), so motion is
      // smooth at any refresh rate; a snapshot is only built when the sim actually stepped
      if (n > 0) {
        this.prevSnap = this.snap;
        this.snap = this.game.snapshot();
      } else if (this.paused || choosing) {
        this.prevSnap = null;
        this.snap = this.game.snapshot();
      }
      snap = this.snap;
      events = this.game.drainEvents();
      if (this.tele) this.tele.frame(events, dt);
      if (this.role === 'host') {
        this.netEvents.push(...events);
        if (now - this.lastSnapSend >= SNAP_INTERVAL) {
          this.lastSnapSend = now;
          // guests get only what is near some player (see netsnap.js)
          this.net.toClients({ t: 'snap', s: { ...cullSnapshot(snap), E: this.netEvents } });
          this.netEvents = [];
        }
      }
      view = { localId: this.localId, smooth: false, prev: this.prevSnap, alpha: this.acc / STEP };
    } else {
      snap = this.snap;
      if (!snap) return;
      events = this.clientEvents;
      this.clientEvents = [];
      const inp = this.input.sample(aim);
      mergeActs(this.pendingActs, inp.acts);
      const me = snap.P.find((p) => p.id === this.localId);
      if (me) {
        // show a weapon swap right away; the host's snapshot takes over once it agrees (or after 0.6 s)
        if (inp.acts.swap || inp.acts.slot) {
          const cw = swapTarget(this.cwPred ? this.cwPred.cw : me.cw, inp.acts);
          if (me.w[cw]) {
            this.cwPred = { cw, until: now + 600 };
            this.localFireCd = Math.max(this.localFireCd, 0.35);
          }
        }
        if (this.cwPred) {
          // a snapshot is reused until the next one arrives, so keep the host's own value to compare against
          if (me.hcw === undefined) me.hcw = me.cw;
          if (me.hcw === this.cwPred.cw || now > this.cwPred.until) this.cwPred = null;
          else me.cw = this.cwPred.cw;
        }
        if (!this.pred || this.pred.tp !== me.tp || Math.hypot(this.pred.x - me.x, this.pred.z - me.z) > 6) {
          this.pred = { x: me.x, z: me.z, tp: me.tp, perks: {}, mods: {}, moving: false, ally: true };
        }
        this.pred.perks = Object.fromEntries(me.pk.map((k) => [k, true]));
        this.updateWeb(me);
        this.pred.mods = this.webMods; // web speed bonuses, so prediction matches the host
        this.pred.spdBuff = me.sb || 0; // Arc Leap
        if (me.s === 0) {
          const w = me.w[me.cw] || me.w[0];
          this.predictFire(inp, me, w, dt, now);
          stepMovement(this.world, this.sgrid, this.pred, inp, dt, playerSpeed(this.pred, w ? w[0] : 'pistol'));
        } else if (me.s === 1 && !me.sr) {
          // downed: crawl (the host moves us at the same pace)
          const w = me.w[me.cw] || me.w[0];
          stepMovement(this.world, this.sgrid, this.pred, inp, dt, playerSpeed(this.pred, w ? w[0] : 'pistol') * CRAWL);
          this.pred.moving = false;
        } else {
          this.pred.x = me.x;
          this.pred.z = me.z;
          this.pred.moving = false;
        }
        if (now - this.lastInputSend >= INPUT_INTERVAL) {
          this.lastInputSend = now;
          const sent = this.net.toHost({
            t: 'in', mx: inp.mx, mz: inp.mz, ax: inp.ax, az: inp.az, fire: inp.fire, use: inp.use,
            acts: this.pendingActs, px: this.pred.x, pz: this.pred.z, tp: this.pred.tp, moving: this.pred.moving,
          });
          if (sent) this.pendingActs = {};
        }
        view = {
          localId: this.localId, smooth: true, localPos: this.pred, localMoving: this.pred.moving,
          localAng: aim ? Math.atan2(aim.z - this.pred.z, aim.x - this.pred.x) : me.a,
        };
      } else {
        view = { localId: this.localId, smooth: true };
      }
      // projectiles and hazards glide between the host's snapshots instead of jumping 20x a second
      view.prev = this.prevSnap;
      view.alpha = (now - this.snapAt) / SNAP_INTERVAL;
    }
    this.snap = snap;
    const me = snap.P.find((p) => p.id === this.localId);
    this.updateWeb(me);
    // the overlay replaces the cards while it's open, and a run vote comes first
    this.hud.offer = this.web.open || (this.snap && this.snap.V) ? [] : this.offer;
    this.hud.offerArmed = this.pickArmed;
    const pos = view.localPos || me;
    if (pos) {
      this.app.audio.listener.x = pos.x;
      this.app.audio.listener.z = pos.z;
    }
    r.update(snap, events, dt, view);
    this.hud.handleEvents(events, this.localId);
    this.hud.update(snap, me ? (view.localPos ? { ...me, x: view.localPos.x, z: view.localPos.z } : me) : null, dt, this.input.mouse);
    this.playSounds(events, snap, dt);
    // any boss (or mini-boss) on the map brings in the battle music
    this.app.audio.setIntensity(snap.BS.length ? 2 : snap.Z.length > 4 ? 1 : 0);
    this.stats.maxThreat = Math.max(this.stats.maxThreat, snap.th);
    if (snap.res && !this.ended) {
      this.ended = true;
      setTimeout(() => this.app.onGameEnd(this, snap), 3000);
    }
  }

  // Joined players hear their own shots immediately instead of a network round trip
  // later. Mirrors the host's fire-rate rule; the host's echo of the shot is muted.
  predictFire(inp, me, w, dt, now) {
    this.localFireCd -= dt;
    if (!inp.fire || !w || w[2] <= 0 || me.rl >= 0 || this.localFireCd > 0) return;
    const def = WEAPONS[w[0]];
    let rate = def.rate;
    if (me.pk.includes('rapid')) rate *= 1.33;
    rate *= 1 + (this.webMods.fireRate || 0);
    this.localFireCd = 1 / rate;
    this.localFireT = now;
    this.app.audio.play(def.sound, this.pred.x, this.pred.z, 0.8);
  }

  playSounds(events, snap, dt) {
    const a = this.app.audio;
    for (const e of events) {
      switch (e.k) {
        case 'fire': {
          // already played locally (see predictFire), unless we haven't predicted a shot lately
          if (this.role === 'client' && e.p === this.localId && performance.now() - this.localFireT < 600) break;
          const w = WEAPONS[WIDS[e.w]];
          a.play(w.sound, e.x, e.z, e.p === this.localId ? 0.8 : 0.5);
          break;
        }
        case 'boom':
          a.play('boom', e.x, e.z);
          break;
        case 'spawn':
          a.play(e.big ? 'roar' : 'spawn', e.x, e.z, e.big ? 1 : 0.5);
          break;
        case 'die':
          a.play('die', e.x, e.z, 0.6);
          break;
        case 'h':
          a.play('hit', e.x, e.z, 0.4);
          break;
        case 'zap':
          a.play('zap', e.pts[0], e.pts[1]);
          break;
        case 'heal':
          a.play('heal', e.x, e.z);
          break;
        case 'strike':
          a.play('strike', e.x, e.z);
          break;
        case 'slam':
          a.play('slam', e.x, e.z);
          break;
        case 'blink':
          a.play('blink', e.x, e.z);
          break;
        case 'melee':
          a.play('melee', e.x, e.z);
          break;
        case 'hitwall':
          a.play('hit', e.x, e.z, 0.6);
          break;
        case 'power':
          a.play('power');
          break;
        case 'nuke':
          a.play('boom');
          break;
        case 'kaboom':
          if (e.f) a.play('boom');
          break;
        case 'roam':
          a.play('wave');
          break;
        case 'threat':
          a.play('waveEnd');
          break;
        case 'levelup':
          if (e.p === this.localId) a.play('levelup');
          break;
        case 'loot':
          a.play(e.r >= 3 ? 'rare' : 'open', e.x, e.z);
          break;
        case 'stepdone':
          a.play('done');
          break;
        case 'soul':
          a.play('pickup', e.x2, e.z2, 0.5);
          break;
        case 'hurt':
          if (e.p === this.localId) a.play('hurt');
          break;
        case 'sfx':
          if (e.s === 'nope' || e.s === 'empty') {
            if (e.p === this.localId) a.play(e.s);
          } else if (e.s === 'box' || e.s === 'boxmove' || e.s === 'perk') a.play(e.s, e.x || undefined, e.z || undefined);
          else a.play(e.s, e.x, e.z, e.p === this.localId ? 1 : 0.7);
          break;
      }
    }
    this.groanT -= dt;
    if (this.groanT <= 0 && snap.Z.length) {
      this.groanT = 1 + Math.random() * 2.5;
      const z = snap.Z[Math.floor(Math.random() * snap.Z.length)];
      a.play('groan', z[2], z[3], 0.8);
    }
  }
}

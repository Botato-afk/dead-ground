import { getMap } from './data/maps.js';
import { AREAS } from './data/areas.js';
import { CHARACTERS } from './data/characters.js';
import { ZOMBIES } from './data/zombies.js';
import { loadProfile, saveProfile, defaultProfile } from './profile.js';
import { Audio } from './audio.js';
import { Net, DEFAULT_PORT, PROTOCOL, normalizeCode } from './net.js';
import { Session } from './session.js';
import { measureRefresh } from './render/renderer.js';
import { esc } from './hud.js';
import { SCORE_PARTS } from './game/run.js';

// the one map; every game is a run on it
const MAP_ID = 1;
// what a run is, for the lobby and the intro
const RUN_BLURB =
  'A run: after each objective your team votes on the next one: stay in the area you are in, move next door, or head somewhere dangerous for better rewards. From the fifth objective on you can face the final boss; beat it and the way out opens, or stay for overtime and a bigger Salvage multiplier.';
// test / automation harnesses (also perf, finalerec, stresslive below): used only under __HARNESS__,
// so release builds leave them out
import { runSmoke, runCrashTest } from './smoke.js';
import { BINDS, RESERVED, MOUSE_BUTTONS, resolveBinds, keyName, normCode } from './keybinds.js';
import { GFX, GFX_VERSION, renderQuality } from './gfx.js';
import { runPerf } from './perf.js';
import { recordFinale } from './finalerec.js';
import { runStress } from './stresslive.js';
import { runPlaytest } from './harness/playtest.js';
import { playFinale, finalePlaying, stopFinale } from './finale.js';

import { MenuBackdrop } from './menubg.js';
import { BUG_MAX, BUG_KEEP, AUTO_MAX, checkReport, newReportId, sendReport, errorReportText } from './bugreport.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// player names (also untrusted ones from guests)
const cleanName = (s) => String(s || '').trim().slice(0, 16) || 'Survivor';
// a typed seed: digits only, up to 9 of them (a 32-bit seed); '' = a random one at the start
const cleanSeed = (s) => String(s || '').replace(/\D/g, '').slice(0, 9).replace(/^0+(?=\d)/, '');
// the end screen's Salvage breakdown rows (SCORE_PARTS order in the snapshot's SC)
const SCORE_ROWS = { kills: 'Kills', objectives: 'Objectives', bosses: 'Bosses', win: 'Escaped' };
// a player's look and name: a plain Survivor until their first level-up picks a skill
const charOf = (id) => CHARACTERS[id] || CHARACTERS.survivor;

class App {
  constructor() {
    this.audio = new Audio();
    this.net = null;
    this.session = null;
    this.lobby = null;
    this.errors = [];
    this.loggedErrors = new Map(); // first line of an error -> the report it was logged as (this session)
  }

  async init() {
    this.profile = await loadProfile();
    // Graphics: Low (best performance) or High (full detail). Saves from before these two tiers
    // (Auto / High / Low) are moved over once - Auto becomes High - and the game became
    // fullscreen by default then.
    const st = this.profile.settings;
    if (this.profile.isNew) st.gfxV = GFX_VERSION;
    if (st.gfxV !== GFX_VERSION) {
      st.graphics = st.graphics === 'low' ? 'low' : 'high';
      st.fullscreen = true;
      st.gfxV = GFX_VERSION;
      this.save();
    }
    delete this.profile.isNew;
    if (!GFX.includes(st.graphics)) st.graphics = 'high';
    this.audio.setVolumes(this.profile.settings);
    document.addEventListener('pointerdown', () => {
      this.audio.init();
      this.audio.resume();
      if (!this.session && !finalePlaying()) this.audio.startMusic('menu');
    });
    measureRefresh();
    this.backdrop = new MenuBackdrop(document.getElementById('menu-bg'), renderQuality(st.graphics));
    this.backdrop.start();
    document.addEventListener('keydown', (e) => {
      if (e.code === 'F11') {
        e.preventDefault();
        this.setFullscreen();
      }
    });
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => this.go(b.dataset.go)));
    $('#lobby-seed').addEventListener('change', (e) => this.setSeed(e.target.value));
    $('#lobby-start').addEventListener('click', () => (this.lobby && this.lobby.kind === 'client' ? this.toggleReady() : this.lobbyStart()));
    $('#watch-finale').addEventListener('click', () => this.watchFinale());
    $('#join-go').addEventListener('click', () => this.joinGame());
    $('#join-ip-go').addEventListener('click', () => this.joinGame(true));
    $('#join-code').addEventListener('input', (e) => (e.target.value = normalizeCode(e.target.value)));
    $('#join-code').addEventListener('keydown', (e) => e.key === 'Enter' && this.joinGame());
    $('#pause-resume').addEventListener('click', () => this.togglePause(false));
    $('#pause-settings').addEventListener('click', () => this.openGameSettings());
    $('#pause-quit').addEventListener('click', () => this.quitToMenu());
    $('#pause-master').addEventListener('input', (e) => this.setSetting('master', +e.target.value));
    $('#intro-go').addEventListener('click', () => this.closeIntro());
    $('#error-close').addEventListener('click', () => $('#overlay-error').classList.remove('show'));
    $('#error-copy').addEventListener('click', () => this.copy($('#error-text').textContent, 'Error copied'));
    this.bindSettings();
    this.bindBugs();
    this.show('main');
    const args = (this.args = window.native ? await window.native.args() : {});
    // false in release builds (build.js --release): esbuild drops this and the harness modules
    if (__HARNESS__) {
      if (args.smoke) runSmoke(this);
      if (args.perf) runPerf(this, { vector: args.vector });
      if (args.crashtest) runCrashTest(this, args.crashtest === 'live');
      if (args.playtest) runPlaytest(this, args.playtest);
      if (args.stress) runStress(this, args.stress);
      else if (args.finale) recordFinale(this);
    }
    const crash = window.native && (await window.native.takeCrash());
    if (crash) this.reportError(`${crash.kind} (${crash.reason}${crash.exitCode !== undefined ? ', exit code ' + crash.exitCode : ''}) and restarted.${crash.detail ? '\n' + crash.detail : ''}`, 'Crash');
    this.retryPending();
  }

  // ---------------------------------------------------------------- navigation
  show(name) {
    $$('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
    this.screen = name;
    if (this.keyListen) this.keyListen();
    if (!this.session && !finalePlaying()) {
      this.audio.startMusic('menu');
      if (this.backdrop) this.backdrop.start();
    }
    if (name === 'main') this.renderMain();
    if (name === 'settings') this.renderSettings();
    if (name === 'howto') this.renderHowto();
    if (name === 'bugs') this.renderBugs();
    if (name === 'lobby') this.renderLobby();
  }

  hideScreens() {
    $$('.screen').forEach((s) => s.classList.remove('active'));
  }

  go(where) {
    // Back from the settings opened in a game returns to the pause menu
    if (where === 'main' && this.inGameSettings) return this.closeGameSettings();
    this.audio.init();
    this.audio.play('swap');
    switch (where) {
      case 'solo':
        this.openLobby('solo');
        break;
      case 'host':
        this.hostLobby();
        break;
      case 'join':
        $('#join-name').value = this.profile.name;
        $('#join-code').value = '';
        $('#join-addr').value = this.profile.settings.lastJoin || '';
        $('#join-port').value = this.profile.settings.port || DEFAULT_PORT;
        $('#join-status').textContent = '';
        this.show('join');
        $('#join-code').focus();
        break;
      case 'leave-lobby':
        this.leaveLobby();
        break;
      case 'quit':
        window.native ? window.native.quit() : window.close();
        break;
      default:
        this.show(where);
    }
  }

  toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), 2500);
  }

  copy(text, msg) {
    (window.native ? window.native.copyText(text) : navigator.clipboard.writeText(text)).then(() => this.toast(msg));
  }

  reportError(err, kind = 'Error') {
    const msg = (err && (err.stack || err.message)) || String(err);
    this.errors.push(msg);
    if (this.errors.length > 3) return;
    $('#error-text').textContent = msg;
    const note = $('#error-logged');
    note.textContent = 'Logging this error…';
    $('#overlay-error').classList.add('show');
    this.logError(msg, kind)
      .then((res) => {
        note.textContent =
          res.status === 'pending'
            ? "This error was automatically logged and will be sent for investigation as soon as you're back online."
            : 'This error was automatically logged and is being investigated.';
        if (res.id) note.textContent += ` (report #${res.id})`;
      })
      .catch(() => (note.textContent = ''));
  }

  // where the player was when something went wrong, for the error report
  errorWhere() {
    const s = this.session;
    if (!s) return `${this.screen} screen`;
    const snap = s.snap;
    return `in game: ${s.map.name}, ${s.opts.mode}, ${s.role}, ${snap ? snap.P.length : '?'} players, threat ${snap ? snap.th : '?'}`;
  }

  // Saves an error as a bug report ("My reports" lists it) and sends it. Repeats of the same error
  // are logged once, and at most AUTO_MAX per session; one that can't be sent waits for next launch.
  async logError(msg, kind) {
    const sig = String(msg).split('\n')[0].slice(0, 200);
    if (this.loggedErrors.has(sig)) return { status: 'logged', id: this.loggedErrors.get(sig) };
    if (this.loggedErrors.size >= AUTO_MAX) return { status: 'logged' };
    const r = { id: newReportId(), text: errorReportText(kind, msg, this.errorWhere()), edits: 0, auto: true, pending: true, sent: Date.now() };
    this.loggedErrors.set(sig, r.id);
    this.profile.bugReports = [r, ...this.profile.bugReports].slice(0, BUG_KEEP);
    this.save();
    try {
      await this.deliver(r);
      r.pending = false;
      this.save();
      return { status: 'sent', id: r.id };
    } catch (e) {
      console.warn('error report not sent yet', e);
      return { status: 'pending', id: r.id };
    } finally {
      if (this.screen === 'bugs') this.renderBugs();
    }
  }

  // send a report: tests can swap the sender (sendStub); smoke runs never email otherwise
  async deliver(r) {
    this.sending = this.sending || new Set(); // reports on their way right now (never sent twice)
    this.sending.add(r.id);
    try {
      if (this.sendStub) return await this.sendStub(r, this.profile.name);
      if (this.smoke) return;
      return await sendReport(r, this.profile.name);
    } finally {
      this.sending.delete(r.id);
    }
  }

  // error reports that couldn't be sent last time (offline) go out now; one already on its way
  // (a crash being reported as the game starts) is left to finish
  async retryPending() {
    const waiting = this.profile.bugReports.filter((r) => r.auto && r.pending && !(this.sending && this.sending.has(r.id)));
    for (const r of waiting) {
      try {
        await this.deliver(r);
        r.pending = false;
      } catch {
        return; // still offline: try again next launch
      }
    }
    if (waiting.length) this.save();
  }

  renderMain() {
    const p = this.profile;
    $('#main-name').innerHTML = `Survivor: <b>${esc(p.name)}</b>`;
    $('#main-salvage').innerHTML = `Salvage: <b>${p.salvage}</b>`;
    $('#main-progress').innerHTML = `Best run: <b>${p.best.toLocaleString()}</b> · Runs: <b>${p.stats.games}</b>`;
  }

  async save() {
    if (this.smoke) return; // smoke tests never touch the real save file
    await saveProfile(this.profile);
  }

  // ---------------------------------------------------------------- settings
  bindSettings() {
    $('#set-name').addEventListener('change', (e) => {
      this.profile.name = cleanName(e.target.value);
      this.save();
    });
    for (const k of ['master', 'sfx', 'music']) $('#set-' + k).addEventListener('input', (e) => this.setSetting(k, +e.target.value));
    $('#set-shake').addEventListener('change', (e) => this.setSetting('shake', e.target.checked));
    $('#set-graphics').addEventListener('change', (e) => this.setSetting('graphics', e.target.value));
    $('#set-fullscreen').addEventListener('change', (e) => this.setFullscreen(e.target.checked));
    $('#set-keys').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bind]');
      if (btn) this.listenKey(btn);
    });
    $('#set-keys-reset').addEventListener('click', () => {
      this.setSetting('keys', {});
      this.renderKeys();
      this.toast('Controls reset to defaults');
    });
    $('#set-reset').addEventListener('click', () => {
      if (!confirm('Reset your Salvage, best run and stats? This cannot be undone.')) return;
      const keep = this.profile.settings;
      const name = this.profile.name;
      this.profile = defaultProfile();
      this.profile.settings = keep;
      this.profile.name = name;
      this.save();
      this.toast('Progress reset');
    });
    $('#set-defaults').addEventListener('click', () => this.resetSettings());
  }

  // Every setting on the Settings screen back to its default, applied at once (progress, the
  // player's name and the remembered co-op address and port are kept)
  resetSettings() {
    const s = this.profile.settings, def = defaultProfile().settings;
    this.profile.settings = { ...def, lastJoin: s.lastJoin, port: s.port, gfxV: GFX_VERSION };
    this.audio.setVolumes(this.profile.settings);
    this.setSetting('graphics', def.graphics);
    this.setFullscreen(def.fullscreen);
    if (this.session) {
      this.session.setBinds(def.keys);
      this.session.renderer.shakeEnabled = def.shake;
    }
    this.renderSettings();
    this.save();
    this.toast('Settings reset to defaults');
  }

  // The Settings screen over a paused game (solo or co-op). The game stays paused (solo) or keeps
  // running without this player's input (co-op) until they leave the pause menu.
  openGameSettings() {
    if (!this.session) return;
    this.inGameSettings = true;
    this.screenBefore = this.screen;
    $('#overlay-pause').classList.remove('show');
    document.body.classList.add('ingame-settings');
    this.show('settings');
  }

  // back to the pause menu (or, when the game is ending, just close)
  closeGameSettings(ending) {
    this.inGameSettings = false;
    if (this.keyListen) this.keyListen();
    document.body.classList.remove('ingame-settings');
    this.hideScreens();
    this.screen = this.screenBefore;
    if (ending) return;
    $('#pause-master').value = this.profile.settings.master;
    $('#overlay-pause').classList.add('show');
  }

  renderSettings() {
    const s = this.profile.settings;
    $('#set-name').value = this.profile.name;
    $('#set-master').value = s.master;
    $('#set-sfx').value = s.sfx;
    $('#set-music').value = s.music;
    $('#set-shake').checked = s.shake;
    $('#set-fullscreen').checked = s.fullscreen;
    $('#set-graphics').value = s.graphics;
    this.renderKeys();
  }

  // ---------------------------------------------------------------- controls
  renderKeys() {
    const binds = resolveBinds(this.profile.settings.keys);
    $('#set-keys').innerHTML = BINDS.map((b) => `<span>${b.label}</span><button data-bind="${b.id}">${esc(keyName(binds[b.id]))}</button>`).join('');
  }

  // wait for the next key press (or mouse side button) and bind it to the button's action
  listenKey(btn) {
    if (this.keyListen) this.keyListen();
    btn.classList.add('listening');
    btn.textContent = 'Press a key or side button…';
    const id = btn.dataset.bind;
    const onDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const code = normCode(e.code);
      stop();
      if (code === 'Escape') return;
      if (RESERVED.has(code)) return this.toast(`${keyName(code)} can't be rebound`);
      this.rebind(id, code);
    };
    const onMouse = (e) => {
      const code = MOUSE_BUTTONS[e.button];
      if (!code) return;
      e.preventDefault();
      e.stopPropagation();
      stop();
      this.rebind(id, code);
    };
    const stop = () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('mousedown', onMouse, true);
      this.keyListen = null;
      this.renderKeys();
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('mousedown', onMouse, true);
    this.keyListen = stop;
  }

  // a key already used by another action swaps the two; only changes from the defaults are saved
  rebind(id, code) {
    const binds = resolveBinds(this.profile.settings.keys);
    const other = BINDS.find((b) => b.id !== id && binds[b.id] === code);
    if (other) binds[other.id] = binds[id];
    binds[id] = code;
    const keys = {};
    for (const b of BINDS) if (binds[b.id] !== b.def) keys[b.id] = binds[b.id];
    this.setSetting('keys', keys);
    this.renderKeys();
    if (other) this.toast(`${other.label} moved to ${keyName(binds[other.id])}`);
  }

  // How to Play shows the player's current keys
  renderHowto() {
    const names = resolveBinds(this.profile.settings.keys);
    for (const td of $$('[data-k]')) {
      td.textContent = td.dataset.k.split(',').map((id) => keyName(names[id])).join(' ') + (td.dataset.kSuffix || '');
    }
  }

  // ---------------------------------------------------------------- bug reports
  bindBugs() {
    const box = $('#bug-text');
    box.maxLength = BUG_MAX;
    box.addEventListener('input', () => this.bugCount());
    $('#bug-send').addEventListener('click', () => this.sendBug());
    $('#bug-cancel').addEventListener('click', () => this.editBug(null));
    $('#bug-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit]');
      if (btn) this.editBug(btn.dataset.edit);
    });
    this.editBug(null);
  }

  renderBugs() {
    this.bugStatus('');
    const list = this.profile.bugReports;
    $('#bug-list').innerHTML = list.length
      ? list
          .map((r) => {
            const when = new Date(r.sent).toLocaleDateString();
            const snip = r.text.length > 140 ? r.text.slice(0, 140) + '…' : r.text;
            return `<div class="bug-item${r.id === this.bugEditing ? ' editing' : ''}"><div class="bug-meta">#${r.id} · ${when}${r.auto ? ' · automatic error report' : ''}${r.pending ? ' · waiting to send' : ''}${r.edits ? ` · edited ${r.edits}×` : ''}</div><button data-edit="${r.id}">Edit</button><div class="bug-snip">${esc(snip)}</div></div>`;
          })
          .join('')
      : '<p class="hint">Reports you send show up here so you can edit them later.</p>';
  }

  // id: a saved report to edit, or null for a new report
  editBug(id) {
    const r = id && this.profile.bugReports.find((q) => q.id === id);
    this.bugEditing = r ? r.id : null;
    $('#bug-text').value = r ? r.text : '';
    $('#bug-head').textContent = r ? `Editing report #${r.id}` : 'Report a bug or share feedback';
    $('#bug-send').textContent = r ? 'Save changes' : 'Submit';
    $('#bug-cancel').style.display = r ? '' : 'none';
    this.bugCount();
    if (this.screen === 'bugs') {
      this.renderBugs();
      $('#bug-text').focus();
    }
  }

  bugCount() {
    const n = $('#bug-text').value.length;
    const el = $('#bug-count');
    el.textContent = `${n} / ${BUG_MAX}`;
    el.classList.toggle('near', n > BUG_MAX * 0.9);
  }

  bugStatus(text, ok = false) {
    const el = $('#bug-status');
    el.textContent = text;
    el.className = 'hint ' + (ok ? 'ok' : 'err');
  }

  async sendBug() {
    if (this.bugBusy) return;
    const text = $('#bug-text').value.trim();
    const reports = this.profile.bugReports;
    const old = this.bugEditing && reports.find((r) => r.id === this.bugEditing);
    if (old && old.text === text) return this.bugStatus('Nothing has changed yet.');
    const err = checkReport(text, reports);
    if (err) return this.bugStatus(err);
    const r = old ? { ...old, text, edits: old.edits + 1 } : { id: newReportId(), text, edits: 0 };
    this.bugBusy = true;
    $('#bug-send').disabled = true;
    this.bugStatus('Sending…', true);
    try {
      await this.deliver(r);
    } catch (e) {
      console.warn('bug report failed', e);
      return this.bugStatus("Couldn't send the report. Check your internet connection and try again.");
    } finally {
      this.bugBusy = false;
      $('#bug-send').disabled = false;
    }
    r.sent = Date.now();
    r.pending = false;
    this.profile.bugReports = [r, ...reports.filter((q) => q.id !== r.id)].slice(0, BUG_KEEP);
    this.save();
    this.editBug(null);
    this.bugStatus(old ? 'Changes sent. Thanks!' : 'Sent. Thanks!', true);
  }

  // on: true/false, or undefined to toggle (F11). Remembered for the next launch.
  async setFullscreen(on) {
    if (!window.native) return;
    const state = await window.native.setFullscreen(on);
    this.setSetting('fullscreen', state);
    $('#set-fullscreen').checked = state;
  }

  setSetting(k, v) {
    this.profile.settings[k] = v;
    this.audio.setVolumes(this.profile.settings);
    if (k === 'shake' && this.session) this.session.renderer.shakeEnabled = v;
    if (k === 'keys' && this.session) this.session.setBinds(v);
    // graphics apply at once: the running game (if any) and the menu backdrop
    if (k === 'graphics') {
      if (this.session) this.session.renderer.setGraphics(renderQuality(v));
      if (this.backdrop) this.backdrop.setQuality(renderQuality(v));
    }
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.save(), 400);
  }

  // ---------------------------------------------------------------- lobby
  openLobby(kind, extra = {}) {
    const p = this.profile;
    this.lobby = {
      kind, seed: '', // the host's seed for the next run ('' = random)
      players: [{ id: 0, name: p.name, host: true }],
      ...extra,
    };
    $('#lobby-title').textContent = kind === 'solo' ? 'Play Solo' : kind === 'host' ? 'Host Co-op' : 'Co-op Lobby';
    this.show('lobby');
  }

  async hostLobby() {
    if (this.hosting) return;
    this.hosting = true;
    const port = this.profile.settings.port || DEFAULT_PORT;
    if (this.net) this.net.close();
    this.net = new Net();
    this.net.handler = (m) => this.onHostMsg(m);
    this.toast('Starting game...');
    let res;
    try {
      res = await this.net.host(port, this.profile.name);
    } catch (e) {
      this.net = null;
      this.toast('Could not host: ' + e.message);
      return;
    } finally {
      this.hosting = false;
    }
    const ips = window.native ? await window.native.localIPs() : [];
    this.openLobby('host', { code: res.code, codeErr: res.codeErr, port: res.port, ips });
  }

  copyCode() {
    const code = this.lobby && this.lobby.code;
    if (code) this.copy(code, 'Code copied: ' + code);
  }

  // byIP: direct connection to the host's LAN relay instead of the game code
  async joinGame(byIP = false) {
    if (this.joining) return;
    const name = cleanName($('#join-name').value);
    const code = normalizeCode($('#join-code').value);
    const addr = $('#join-addr').value.trim();
    const port = +$('#join-port').value || DEFAULT_PORT;
    if (byIP && !addr) return ($('#join-status').textContent = 'Enter the host address.');
    if (!byIP && code.length !== 6) return ($('#join-status').textContent = 'Enter the 6-character game code from the host.');
    this.profile.name = name;
    if (byIP) this.profile.settings.lastJoin = addr;
    this.save();
    $('#join-status').textContent = 'Connecting...';
    this.joining = true;
    if (this.net) this.net.close();
    this.net = new Net();
    const hello = { name, v: PROTOCOL };
    try {
      const myId = byIP ? await this.net.join(addr, port, hello) : await this.net.joinCode(code, hello);
      this.myId = myId;
      this.net.handler = (m) => this.onClientMsg(m);
      this.net.onClose = () => this.onDisconnected('Connection to host lost.');
      this.lobby = { kind: 'client', seed: '', players: [] };
      $('#lobby-title').textContent = 'Co-op Lobby';
      this.show('lobby');
    } catch (e) {
      this.net = null;
      $('#join-status').textContent = byIP ? e.message + '. Check the address/port and that the host is in the lobby.' : e.message + '.';
    } finally {
      this.joining = false;
    }
  }

  leaveLobby() {
    if (this.session) this.endSession(); // never leave a game running in the background
    if (this.net) {
      this.net.close();
      this.net = null;
    }
    this.lobby = null;
    $('#overlay-pause').classList.remove('show');
    $('#overlay-intro').classList.remove('show');
    this.show('main');
  }

  onDisconnected(reason) {
    this.leaveLobby();
    this.toast(reason);
  }

  get myLobbyId() {
    return this.lobby && this.lobby.kind === 'client' ? this.myId : 0;
  }

  lobbyPlayer(id) {
    return this.lobby ? this.lobby.players.find((q) => q.id === id) : undefined;
  }

  // the host (or a solo player) types a seed to replay a run; guests see it
  setSeed(text) {
    if (!this.lobby || this.lobby.kind === 'client') return;
    const seed = cleanSeed(text);
    if (seed === this.lobby.seed) return this.renderLobby();
    this.lobby.seed = seed;
    this.syncLobby(true);
  }

  // guests only: tell the host we're ready (or not)
  toggleReady() {
    const me = this.lobbyPlayer(this.myLobbyId);
    if (me) this.net.toHost({ t: 'ready', on: !me.ready });
  }

  // host: the guests still to ready up (the host readies by pressing Start)
  get notReady() {
    // only a hosted co-op lobby waits; the host is always player 0
    return this.lobby && this.lobby.kind === 'host' ? this.lobby.players.filter((q) => q.id !== 0 && !q.ready) : [];
  }

  // host: a change everyone should see before starting (the seed, back from a game) clears ready
  clearReady() {
    if (this.lobby) for (const q of this.lobby.players) q.ready = false;
  }

  broadcastLobby() {
    if (this.lobby && this.lobby.kind === 'host' && this.net) {
      const { seed, players } = this.lobby;
      this.net.toClients({ t: 'lobby', seed, players });
    }
  }

  // host: after a lobby change, send it to the guests and redraw (unready: a change that needs a new ready)
  syncLobby(unready = false) {
    if (unready) this.clearReady();
    this.broadcastLobby();
    if (!this.session) this.renderLobby();
  }

  renderLobby() {
    const L = this.lobby;
    if (!L) return;
    const isClient = L.kind === 'client';
    const m = getMap(MAP_ID);
    // the map: its areas laid out as they are, coloured by danger tier
    const cols = [...new Set(m.areas.map((a) => a.at[0]))].sort((a, b) => a - b), rows = [...new Set(m.areas.map((a) => a.at[1]))].sort((a, b) => a - b);
    const cells = rows.flatMap((z) => cols.map((x) => m.areas.find((a) => a.at[0] === x && a.at[1] === z)));
    $('#run-map').innerHTML = `<h4>${m.name}</h4>` + cells.map((c) => {
      const a = c && AREAS[c.area];
      return a ? `<div class="run-area t${a.tier}">${esc(a.name)}<span class="tier">DANGER ${a.tier}</span></div>` : '<div></div>';
    }).join('');
    const seed = $('#lobby-seed');
    if (document.activeElement !== seed) seed.value = L.seed || '';
    seed.disabled = isClient;
    seed.placeholder = isClient ? 'the host picks' : 'random';
    // the finale cutscene can be rewatched once a run is won against Patient Zero
    $('#watch-finale').hidden = !this.profile.finale;
    const bosses = ['harvester', 'abomination', 'general', 'hivequeen', 'patientzero'];
    $('#map-detail').innerHTML = `<h4>A run</h4>
      <div>${RUN_BLURB}</div>
      <div class="chips">${bosses.map((b) => `<span class="chip boss">${ZOMBIES[b].name}</span>`).join('')}</div>
      <div class="md-sub">One of these five is drawn as each run's final boss.</div>`;
    const me = this.lobbyPlayer(this.myLobbyId);
    // players
    const solo = L.kind === 'solo';
    $('#lobby-players').innerHTML = L.players.map((p) => `<div class="lp ${p.ready ? 'ready' : ''}"><div><b>${esc(p.name)}</b>${p.host ? '<span class="host-tag">HOST</span>' : ''}
        ${solo || p.host ? '' : `<span class="ready-tag">${p.ready ? '✔ READY' : 'NOT READY'}</span>`}</div></div>`).join('');
    const net = $('#lobby-net');
    if (L.kind === 'host') {
      const lan = L.port ? `<div class="lan">Same network, no internet: join by IP <b>${(L.ips || []).join('</b> / <b>') || 'your IP'}</b> port ${L.port}</div>` : '';
      net.innerHTML = L.code
        ? `Game code <span class="code">${L.code}</span><button id="copy-code">Copy</button><div class="lan">Friends click <b>Join Co-op</b> and enter this code</div>${lan}`
        : `<div>Online code unavailable: ${esc(L.codeErr || 'no internet')}</div>${lan}`;
      const cb = $('#copy-code');
      if (cb) cb.addEventListener('click', () => this.copyCode());
    } else net.innerHTML = '';
    const start = $('#lobby-start');
    const meReady = !!(me && me.ready), waiting = L.kind === 'host' ? this.notReady.length : 0;
    start.textContent = isClient ? (meReady ? 'Not Ready' : 'Ready Up') : waiting ? `Waiting for ${waiting} to ready up` : 'Start Run';
    start.disabled = waiting > 0;
    start.classList.toggle('is-ready', meReady);
    $('#lobby-hint').textContent = isClient
      ? meReady ? 'Ready! Waiting for the host to start the game...' : 'Ready Up when you are set.'
      : L.kind === 'host'
        ? `${L.players.length}/4 survivors. More players = more zombies, tougher zombies.${L.players.length > 1 ? ' Everyone has to ready up before you can start.' : ''}`
        : '';
  }

  onHostMsg(msg) {
    const L = this.lobby;
    if (msg.t === 'join') {
      if (!L || this.session || L.players.length >= 4) {
        this.net.toClients({ t: 'kick', reason: this.session ? 'Game already in progress' : 'Lobby is full' }, msg.id);
        return;
      }
      const d = msg.d || {};
      if (d.v !== PROTOCOL) {
        this.net.toClients({ t: 'kick', reason: 'Different game version: everyone needs the same version of Dead Ground' }, msg.id);
        return;
      }
      L.players.push({ id: msg.id, name: cleanName(d.name) });
      this.toast((d.name || 'A survivor') + ' joined');
      this.syncLobby();
    } else if (msg.t === 'leave') {
      if (L) {
        const p = this.lobbyPlayer(msg.id);
        L.players = L.players.filter((q) => q.id !== msg.id);
        if (p) this.toast(p.name + ' left');
        this.syncLobby();
      }
      if (this.session && this.session.game) this.session.game.removePlayer(msg.id);
    } else if (msg.t === 'c') {
      const d = msg.d || {};
      if (d.t === 'ready' && L && !this.session) {
        const p = this.lobbyPlayer(msg.from);
        if (p) {
          p.ready = !!d.on;
          this.syncLobby();
        }
      } else if (this.session) this.session.onNet(msg);
    }
  }

  onClientMsg(msg) {
    if (msg.t === 'hostgone') return this.onDisconnected('The host closed the game.');
    if (msg.t !== 'h') return;
    const d = msg.d;
    if (!this.lobby) return; // left already; anything still in flight is stale
    if (d.t === 'lobby') {
      Object.assign(this.lobby, { seed: d.seed || '', players: d.players });
      if (!this.session && this.screen === 'lobby') this.renderLobby();
    } else if (d.t === 'kick') {
      this.onDisconnected(d.reason || 'Removed from lobby');
    } else if (d.t === 'start') {
      this.startSession({ role: 'client', net: this.net, localId: this.myId, mapId: d.mapId, mode: d.mode, seed: d.seed, players: d.players });
    } else if (d.t === 'toLobby') {
      if (this.session) this.endSession();
      this.show('lobby');
    } else if (this.session) this.session.onNet(msg);
  }

  lobbyStart() {
    const L = this.lobby;
    if (!L || L.kind === 'client') return;
    if (this.notReady.length) return this.toast('Waiting for ' + this.notReady.map((q) => q.name).join(', ') + ' to ready up.');
    // a typed seed replays that run; otherwise a fresh one
    const seed = L.seed ? +L.seed : (Math.random() * 1e9) | 0;
    const players = L.players.map((p) => ({ id: p.id, name: p.name }));
    const opts = { mapId: MAP_ID, mode: 'run', seed, players };
    if (L.kind === 'host') this.net.toClients({ t: 'start', ...opts });
    this.startSession({ role: L.kind === 'host' ? 'host' : 'solo', net: this.net, localId: 0, ...opts });
  }

  // ---------------------------------------------------------------- session
  startSession(opts) {
    stopFinale();
    this.audio.init();
    this.hideScreens();
    this.backdrop.stop();
    this.session = new Session(this, opts);
    this.session.start();
    this.showIntro(opts);
  }

  endSession() {
    if (this.inGameSettings) this.closeGameSettings(true);
    if (this.session) this.session.stop();
    this.session = null;
  }

  showIntro(opts) {
    const m = getMap(opts.mapId);
    $('#intro-sub').textContent = m.subtitle;
    $('#intro-title').textContent = m.name;
    $('#intro-text').textContent = RUN_BLURB;
    $('#intro-steps').innerHTML = '';
    $('#intro-extra').textContent = `${m.areas.length} areas · the final boss is drawn each run · seed ${opts.seed}`;
    $('#intro-go').textContent = this.session.role === 'solo' ? 'Begin' : 'Close';
    $('#overlay-intro').classList.add('show');
    this.session.setPaused(true);
    if (this.session.role !== 'solo') this.introT = setTimeout(() => this.closeIntro(), 12000);
  }

  closeIntro() {
    clearTimeout(this.introT);
    $('#overlay-intro').classList.remove('show');
    if (this.session) this.session.setPaused(false);
  }

  togglePause(force) {
    if (!this.session) return;
    if (this.inGameSettings) return this.closeGameSettings(); // Esc in the settings: back to the pause menu
    if ($('#overlay-intro').classList.contains('show')) return this.closeIntro();
    const ov = $('#overlay-pause');
    const show = force !== undefined ? force : !ov.classList.contains('show');
    ov.classList.toggle('show', show);
    $('#pause-title').textContent = this.session.role === 'solo' ? 'Paused' : 'Menu (game continues)';
    $('#pause-quit').textContent = this.session.role === 'client' ? 'Leave Game' : this.session.role === 'host' ? 'End Game for Everyone' : 'Quit to Menu';
    $('#pause-master').value = this.profile.settings.master;
    this.session.setPaused(show);
  }

  quitToMenu() {
    $('#overlay-pause').classList.remove('show');
    const role = this.session && this.session.role;
    this.endSession();
    if (role === 'host') this.toLobby();
    else if (role === 'client') this.leaveLobby();
    else this.show('main');
  }

  // replay the finale cutscene from the lobby, with the survivors picked there (yours first)
  get finalePlaying() {
    return finalePlaying();
  }

  async watchFinale() {
    if (finalePlaying() || !this.profile.finale) return;
    const team = this.lobby ? this.lobby.players : [], id = this.myLobbyId;
    // a guest watching isn't ready: the host can't start a game they can't see
    const me = this.lobbyPlayer(id);
    if (this.lobby && this.lobby.kind === 'client' && me && me.ready) this.net.toHost({ t: 'ready', on: false });
    this.backdrop.stop();
    // skills are picked in the run, so the lobby replay shows the crew in the classic looks
    const looks = ['brick', 'sparks', 'doc', 'rook'];
    await playFinale(this, [...team.filter((q) => q.id === id), ...team.filter((q) => q.id !== id)].map((q, i) => looks[i % looks.length]));
    if (!this.session) {
      this.audio.startMusic('menu');
      this.backdrop.start();
    }
  }

  // ---------------------------------------------------------------- end of game
  async onGameEnd(session, snap) {
    if (this.session !== session) return;
    const win = snap.res === 'win';
    const m = session.map;
    const me = snap.P.find((p) => p.id === session.localId);
    const p = this.profile;
    // Salvage is the run's score: the whole team's, banked by everyone
    const sc = snap.SC || [0];
    const salvage = sc[0];
    const best = salvage > p.best;
    p.salvage += salvage;
    p.best = Math.max(p.best, salvage);
    p.stats.kills += me ? me.k : 0;
    p.stats.games++;
    if (win) p.stats.wins++;
    // the finale cutscene plays after a win against Patient Zero, and can be rewatched from then on
    const finale = win && snap.rn && snap.rn.fz === 'patientzero';
    if (finale) p.finale = true;
    this.save();

    $('#overlay-pause').classList.remove('show');
    this.endSession();
    if (finale && !this.smoke) {
      // the getaway cutscene, with this team's survivors (yours first)
      const screen = this.screen;
      await playFinale(this, [me, ...snap.P.filter((q) => q !== me)].filter(Boolean).map((q) => q.c));
      if (this.session) return; // the host started the next game meanwhile
      // the host sent everyone to the lobby meanwhile: show it again now, so its music and
      // backdrop (held back during the cutscene) come back
      if (this.screen !== screen) return this.show(this.screen);
    }
    const title = $('#end-title');
    title.className = win ? 'win' : 'lose';
    title.textContent = win ? (finale ? 'YOU SURVIVED' : 'ESCAPED!') : 'YOU DIED';
    const rn = snap.rn || { n: 0, ot: 0 };
    const ot = rn.ot ? ` and ${rn.ot} overtime objective${rn.ot > 1 ? 's' : ''}` : '';
    $('#end-text').textContent = win
      ? `You got out of ${m.name} after ${snap.steps} objectives${ot}, at threat ${Math.floor(snap.th)}.`
      : `The horde overran your team at threat ${Math.floor(snap.th)}, after ${snap.steps} objectives.`;
    $('#end-stats').innerHTML = `<table><tr><th>Survivor</th><th>Skill</th><th>Kills</th><th>Points earned</th><th>Downs</th><th>Revives</th></tr>
      ${snap.P.map((q) => `<tr><td>${esc(q.n)}</td><td>${charOf(q.c).name}</td><td>${q.k}</td><td>${q.er}</td><td>${q.dn}</td><td>${q.rvs}</td></tr>`).join('')}</table>`;
    // the breakdown: each part's count and Salvage (SCORE_PARTS order), then the total
    const rows = SCORE_PARTS.map((k, i) => [SCORE_ROWS[k], sc[1 + i * 2] || 0, sc[2 + i * 2] || 0]).filter(([, n]) => n > 0);
    $('#end-reward').innerHTML = `<table class="salv-table">${rows.map(([label, n, v]) => `<tr><td>${label}${n > 1 ? ' ×' + n : ''}</td><td>${v.toLocaleString()}</td></tr>`).join('')}
      <tr class="total"><td>Salvage</td><td>${salvage.toLocaleString()}</td></tr></table>
      ${best && salvage > 0 ? '<div>New best run!</div>' : `<div>Best run: ${p.best.toLocaleString()}</div>`}
      <div class="end-seed">Seed ${session.opts.seed}</div>`;
    const buttons = [];
    const role = session.role;
    if (role === 'client') {
      buttons.push(['Back to Lobby', () => this.show('lobby')]);
      buttons.push(['Leave', () => this.leaveLobby()]);
    } else {
      const guests = this.lobby && this.lobby.players.length > 1;
      if (!guests) {
        buttons.push(['New Run', () => {
          this.lobby.seed = '';
          this.toLobby();
          this.lobbyStart();
        }]);
        buttons.push(['Replay Seed', () => {
          this.lobby.seed = String(session.opts.seed);
          this.toLobby();
          this.lobbyStart();
        }]);
      } else buttons.push(['Replay Seed', () => {
        this.lobby.seed = String(session.opts.seed);
        this.toLobby();
      }]);
      buttons.push(['Lobby', () => this.toLobby()]);
      buttons.push(['Main Menu', () => this.leaveLobby()]);
    }
    $('#end-buttons').innerHTML = '';
    buttons.forEach(([label, fn], i) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (i === 0) b.className = 'big';
      b.addEventListener('click', fn);
      $('#end-buttons').appendChild(b);
    });
    this.show('end');
  }

  toLobby() {
    if (this.lobby.kind === 'host') {
      this.clearReady(); // everyone readies up again for the next game
      this.net.toClients({ t: 'toLobby' });
      this.broadcastLobby();
    }
    this.show('lobby');
  }
}

const app = new App();
window.addEventListener('error', (e) => app.reportError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => app.reportError(e.reason));
app.init();
window.app = app;

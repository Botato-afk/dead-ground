// Playtest telemetry: dev runs (npm start, npm run playtest; never an installed build or a test
// harness) record every solo or hosted game into playtests/<when>_<mode>_seed<seed>/log.jsonl,
// one JSON object per line: { t: sim seconds, k: kind, ...data }. scripts/playtest-report.mjs turns
// a log into tables. Kinds:
//   start      the run: map, mode, seed, players
//   s          a sample every SAMPLE seconds: threat, zombies, fps, each player's state
//   obj / objEnd  an objective starting, and its totals when it ends (time, kills, damage, XP …)
//   voteOpen / voteEnd  a run vote's offers, then what won and how each player voted
//   level, pick, offer  level-ups, skill-web nodes taken, and what the quick pick offered
//   hit, blocked, down  damage to players (from what, through shields), hits I-frames stopped, downs
//   use, loot, gun      Upgrade Machine and other purchases, containers searched, guns picked up
//   mark, note  F8: the state right then, a screenshot (mark-N.png) and the note typed for it
//   end        the result, or quit if the run was left
import { areaAt } from './game/run.js';

const SAMPLE = 2; // seconds of game time between samples
const FLUSH = 2000; // ms between writes to disk
const r1 = (v) => Math.round(v * 10) / 10;
const STATE = { alive: 0, down: 1, dead: 2 };

export function telemetryOn(app, role) {
  return !!(app.args && app.args.telemetry && role !== 'client' && window.native && window.native.teleStart);
}

export class Telemetry {
  constructor(session) {
    this.s = session;
    const g = (this.g = session.game);
    const d = new Date(), pad = (n) => String(n).padStart(2, '0');
    this.name = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}_${g.mode}_seed${g.seed}`;
    this.buf = [];
    this.ready = window.native.teleStart(this.name);
    this.lastFlush = performance.now();
    this.nextSample = 0;
    this.frames = 0;
    this.frameT = 0;
    this.marks = 0;
    this.stepIdx = -1;
    this.cur = null; // the objective being played and its running totals
    this.vote = null; // the open vote, as last seen
    this.done = false;
    this.xp = {};
    g.tele = (k, data) => this.log(k, data);
    // XP isn't logged per kill: it's summed here and reported per objective
    const gain = g.gainXp.bind(g);
    g.gainXp = (p, amount) => {
      if (p) this.xp[p.id] = (this.xp[p.id] || 0) + amount;
      if (p && this.cur) this.cur.xp += amount;
      gain(p, amount);
    };
    this.log('start', {
      at: d.toISOString(), map: g.map.id, mode: g.mode, seed: g.seed, role: session.role,
      players: g.players.map((p) => ({ id: p.id, name: p.name })),
    });
  }

  log(k, data = {}) {
    this.buf.push(JSON.stringify({ t: r1(this.g.time), k, ...data }));
    const c = this.cur;
    if (!c) return;
    if (k === 'hit') {
      c.dmg += data.dmg;
      c.shield += data.sh;
      c.hits++;
    } else if (k === 'blocked') c.blocked++;
    else if (k === 'down') c.downs++;
  }

  // once a frame, after the game stepped: dt in real seconds, events the game emitted
  frame(events, dt) {
    const g = this.g;
    this.frames++;
    this.frameT += dt;
    for (const e of events) if (e.k === 'levelup') this.log('level', { p: e.p, r: e.r });
    if (g.stepIdx !== this.stepIdx && g.step) {
      this.endObjective();
      this.stepIdx = g.stepIdx;
      const st = g.step, a = g.world.areas.find((x) => x.key === st.area);
      this.cur = {
        n: g.run ? g.run.n + 1 : this.stepIdx + 1, type: st.type, card: st.card || '', area: st.area || '', tier: a ? a.tier : 0,
        slot: g.run && g.run.offer ? g.run.offer.slot : '', t0: g.time, threat0: g.threat,
        kills0: g.players.reduce((s, p) => s + p.kills, 0), dmg: 0, shield: 0, hits: 0, blocked: 0, downs: 0, xp: 0,
      };
      this.log('obj', { n: this.cur.n, type: st.type, card: this.cur.card, area: this.cur.area, tier: this.cur.tier, slot: this.cur.slot, threat: r1(g.threat) });
    }
    this.watchVote();
    if (g.time >= this.nextSample) {
      this.nextSample = g.time + SAMPLE;
      this.sample();
    }
    if (g.result && !this.done) this.finish('end', { result: g.result });
    if (performance.now() - this.lastFlush > FLUSH) this.flush();
  }

  watchVote() {
    const g = this.g, v = g.run && g.run.vote;
    if (v && !this.vote) {
      // a vote opens when an objective is done: its clock stops here, not when the next one starts
      this.endObjective();
      this.log('voteOpen', {
        offers: v.offers.map((o) => {
          const a = g.world.areas.find((x) => x.key === o.area);
          return { slot: o.slot, area: o.area, tier: a ? a.tier : 0, card: o.step.card, type: o.step.type, rewards: o.rewards };
        }),
      });
    }
    if (v) this.vote = { votes: { ...v.votes }, sure: { ...v.sure }, left: r1(v.t), offers: v.offers };
    else if (this.vote) {
      const o = g.run.offer, i = this.vote.offers.indexOf(o);
      this.log('voteEnd', { picked: i, slot: o && o.slot, card: o && o.step.card, votes: this.vote.votes, sure: this.vote.sure, left: this.vote.left });
      this.vote = null;
    }
  }

  sample() {
    const g = this.g;
    const fps = this.frameT > 0 ? Math.round(this.frames / this.frameT) : 0;
    this.frames = this.frameT = 0;
    this.log('s', {
      th: r1(g.threat), zs: g.zombies.length, fps, step: g.step ? g.step.type : '',
      P: g.players.map((p) => {
        const a = areaAt(g.world, p.x, p.z);
        return {
          id: p.id, st: STATE[p.state], hp: Math.round(p.hp), mh: p.maxHp, sh: Math.round(p.shield), lv: p.rank, wp: p.webPts,
          sk: p.skill || '', pts: p.points, kills: p.kills, area: a ? a.key : '', x: Math.round(p.x), z: Math.round(p.z),
        };
      }),
    });
  }

  endObjective(how = 'done') {
    const c = this.cur, g = this.g;
    if (!c) return;
    this.cur = null;
    this.log('objEnd', {
      n: c.n, type: c.type, area: c.area, tier: c.tier, how, sec: r1(g.time - c.t0), threat: r1(g.threat), kills: g.players.reduce((s, p) => s + p.kills, 0) - c.kills0,
      dmg: Math.round(c.dmg), shield: Math.round(c.shield), hits: c.hits, blocked: c.blocked, downs: c.downs, xp: Math.round(c.xp),
      lv: g.players.map((p) => p.rank), pts: g.players.map((p) => p.web.size - 1 + p.webPts),
    });
  }

  // the quick pick (or the web overlay) took a node: what was on offer
  offerTaken(offer, id) {
    this.log('offer', { p: this.s.localId, offered: [...offer], took: id, via: offer.includes(id) ? 'quick' : 'web' });
  }

  // F8: the state right now, a screenshot, then a line of notes
  async mark() {
    if (this.noteEl) return;
    const g = this.g, n = ++this.marks;
    const me = g.players.find((p) => p.id === this.s.localId) || g.players[0];
    const near = {};
    for (const z of g.zombies) if (Math.hypot(z.x - me.x, z.z - me.z) < 20) near[z.type] = (near[z.type] || 0) + 1;
    this.log('mark', {
      n, threat: r1(g.threat), step: g.step ? g.step.type : '', card: g.step ? g.step.card : '', near,
      P: g.players.map((p) => ({ id: p.id, st: STATE[p.state], hp: Math.round(p.hp), mh: p.maxHp, sh: Math.round(p.shield), lv: p.rank, sk: p.skill || '', web: [...p.web], gun: (g.curWeapon(p) || {}).id })),
    });
    this.flush();
    await this.ready;
    await window.native.teleShot(this.name, 'mark-' + n);
    this.askNote(n);
  }

  askNote(n) {
    const s = this.s, wasPaused = s.paused;
    s.setPaused(true);
    const box = (this.noteEl = document.createElement('div'));
    box.className = 'tele-note';
    box.innerHTML = `<div>Mark ${n} saved. What happened? <span>Enter saves · Esc skips</span></div><input type="text" maxlength="300">`;
    document.getElementById('hud').appendChild(box);
    const input = box.querySelector('input');
    const close = (save) => {
      if (save && input.value.trim()) this.log('note', { n, text: input.value.trim() });
      this.flush();
      box.remove();
      this.noteEl = null;
      if (!wasPaused) s.setPaused(false);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') close(true);
      else if (e.key === 'Escape') close(false);
    });
    setTimeout(() => input.focus(), 0);
  }

  get noteOpen() {
    return !!this.noteEl;
  }

  finish(k, data) {
    if (this.done) return;
    this.done = true;
    this.endObjective(k === 'end' ? (data.result === 'win' ? 'done' : 'lost') : 'quit');
    const g = this.g;
    this.log(k, {
      ...data, sec: r1(g.time), threat: r1(g.threat), objectives: g.run ? g.run.n : g.stepIdx,
      P: g.players.map((p) => ({ id: p.id, lv: p.rank, pts: p.web.size - 1 + p.webPts, kills: p.kills, downs: p.downs, xp: Math.round(this.xp[p.id] || 0), web: [...p.web] })),
      ...(g.run ? { score: g.score } : {}),
    });
    this.flush();
  }

  flush() {
    this.lastFlush = performance.now();
    if (!this.buf.length) return;
    const text = this.buf.join('\n') + '\n';
    this.buf = [];
    this.ready.then(() => window.native.teleWrite(this.name, text));
  }

  // the session is going away: a run left before it ended is logged as quit
  close() {
    if (this.noteEl) this.noteEl.remove();
    this.finish('quit', {});
  }
}

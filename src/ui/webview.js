// The in-game skill web overlay (K): a port of the mockup's in-game view (docs/skill-web-mockup.html).
// Before the first pick it shows the hub and the six starting skills; after it, only your skill's
// sector and its two border clusters, turned so your sector points straight up. Every node's
// state comes from web.js's blockReason, the same rules the host checks when you take it.
import { NODES, EDGES, SECT, BORD, RAD, SZ, WEDGE, BSPREAD, SECTOR_INDEX, blockReason, isBuilt, inReach } from '../data/web.js';
import { kindLabel } from '../game/webfx.js';
import { esc } from '../hud.js';

const GREY = '#a39a8f'; // plain minors, so big nodes and conditional minors stand out
const f1 = (v) => v.toFixed(1);
const pol = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
};
const mix = (a, b) => '#' + [1, 3, 5].map((i) => Math.round((parseInt(a.substr(i, 2), 16) + parseInt(b.substr(i, 2), 16)) / 2).toString(16).padStart(2, '0')).join('');
const BCOL = BORD.map((b, i) => mix(SECT[i].col, SECT[(i + 1) % 6].col));
const colOf = (n) => (n.sector >= 0 ? SECT[n.sector].col : n.border >= 0 ? BCOL[n.border] : '#f2c14e');
const ownerText = (n) => (n.sector >= 0 ? SECT[n.sector].name : n.border >= 0 ? `${BORD[n.border].name} border` : 'Start');
const nodes = [...NODES.values()];

function shape(n) {
  const s = SZ[n.kind], X = f1(n.x), Y = f1(n.y);
  let b;
  if (n.kind === 'S') b = `<polygon class="b" points="${X},${f1(n.y - s)} ${f1(n.x + s)},${Y} ${X},${f1(n.y + s)} ${f1(n.x - s)},${Y}"/>`;
  else if (n.kind === 'F') b = `<rect class="b" x="${f1(n.x - s)}" y="${f1(n.y - s)}" width="${2 * s}" height="${2 * s}" rx="3"/>`;
  else b = `<circle class="b" cx="${X}" cy="${Y}" r="${s}"/>`;
  const ring = n.kind === 'C' || n.kind === 'R' || n.kind === 'H' ? `<circle class="b2" cx="${X}" cy="${Y}" r="${s - 5}"/>` : '';
  const dot = n.cond ? `<circle class="cd" cx="${X}" cy="${Y}" r="2.6"/>` : '';
  const col = n.kind === 'M' && !n.cond ? GREY : colOf(n);
  return `<g class="n k${n.kind}" data-id="${n.id}" style="--c:${col}"><circle class="hit" cx="${X}" cy="${Y}" r="${Math.max(s + 6, 13)}"/>${b}${ring}${dot}</g>`;
}

const wedge = (r0, r1, a0, a1) => {
  const [p, q] = pol(r0, a0), [u, v] = pol(r1, a0), [w, z] = pol(r1, a1), [s, t] = pol(r0, a1);
  return `M${p} ${q}L${u} ${v}A${r1} ${r1} 0 0 1 ${w} ${z}L${s} ${t}A${r0} ${r0} 0 0 0 ${p} ${q}Z`;
};

export class WebView {
  // onTake(id): spend a point on node id (the session sends it to the host)
  constructor(root, { onTake }) {
    this.onTake = onTake;
    this.open = false;
    this.held = new Set(['hub']);
    this.skill = null;
    this.points = 0;
    this.pending = null; // a node clicked but not yet confirmed by a snapshot
    this.hover = null;
    this.rot = 0;
    this.vb = { x: -300, y: -300, w: 600, h: 600 };
    const el = (this.el = document.createElement('div'));
    el.className = 'webview';
    el.innerHTML = `
      <div class="wv-head"><span class="wv-title"></span><span class="wv-pts"></span><span class="wv-hint"></span></div>
      <div class="wv-body">
        <div class="wv-fig"><svg class="wv-svg" role="img"></svg><button class="wv-fit">Fit</button></div>
        <div class="wv-card"><div class="wv-kind"></div><div class="wv-name"></div><div class="wv-desc"></div><div class="wv-status"></div></div>
      </div>`;
    root.appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, { svg: q('.wv-svg'), title: q('.wv-title'), ptsEl: q('.wv-pts'), hintEl: q('.wv-hint') });
    this.card = { kind: q('.wv-kind'), name: q('.wv-name'), desc: q('.wv-desc'), status: q('.wv-status') };
    this.build();
    // the game's own mouse handling (shooting, weapon wheel) never sees clicks on the overlay
    // (mouseup still reaches it, so a shot held from outside the overlay can't stick)
    for (const t of ['mousedown', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
    q('.wv-fit').addEventListener('click', () => this.fit());
    this.bindPointer();
    new ResizeObserver(() => this.setVB()).observe(this.svg);
  }

  build() {
    const rings = [2, 4, 6, 8, 10, 12].map((r) => `<circle class="ring" r="${RAD(r)}"/>`).join('');
    const wedges = SECT.map((s, i) => `<path class="wd" data-s="${i}" style="--c:${s.col}" d="${wedge(RAD(0.55), RAD(12.8), s.th - WEDGE - 2, s.th + WEDGE + 2)}"/>`).join('') +
      BORD.map((b, i) => `<path class="wd" data-b="${i}" style="--c:${BCOL[i]}" d="${wedge(RAD(5.4), RAD(12.8), b.th - BSPREAD - 2, b.th + BSPREAD + 2)}"/>`).join('');
    const edges = EDGES.map(([a, b], i) => {
      const A = NODES.get(a), B = NODES.get(b);
      return `<line class="e" data-i="${i}" style="--c:${colOf(B)}" x1="${f1(A.x)}" y1="${f1(A.y)}" x2="${f1(B.x)}" y2="${f1(B.y)}"/>`;
    }).join('');
    // starting skills carry their character's name too, like the quick-pick cards
    const label = (n) => (n.kind === 'R' ? `${SECT[n.sector].name} · ${n.name}` : n.name);
    const labels = nodes.filter((n) => n.kind !== 'M').map((n) => `<text data-id="${n.id}">${esc(label(n))}</text>`).join('');
    const names = SECT.map((s) => `<text style="fill:${s.col}">${esc(s.name)}<tspan class="sk" dy="1.05em" font-size="0.72em">${esc(s.skill)}</tspan></text>`).join('');
    const bnames = BORD.map((b, i) => `<text style="fill:${BCOL[i]}">${esc(b.name)}</text>`).join('');
    this.svg.innerHTML = `<g class="rot"><g>${rings}</g><g>${wedges}</g><g>${edges}</g><g>${nodes.map(shape).join('')}</g></g>` +
      `<g class="labels">${labels}</g><g class="names">${names}</g><g class="bnames">${bnames}</g>`;
    const all = (s) => [...this.svg.querySelectorAll(s)];
    this.gEl = new Map(all('.n').map((g) => [g.dataset.id, g]));
    this.lEl = new Map(all('.labels text').map((t) => [t.dataset.id, t]));
    this.eEl = all('.e');
    this.wEl = all('.wd');
    this.ringEl = all('.ring');
    this.rotG = this.svg.querySelector('.rot');
    this.labelsG = this.svg.querySelector('.labels');
    this.namesG = this.svg.querySelector('.names');
    this.bnamesG = this.svg.querySelector('.bnames');
  }

  // The latest from the snapshot: held node ids (a Set, hub included), starting skill, points.
  update(held, skill, points) {
    const changed = skill !== this.skill;
    this.held = held;
    this.skill = skill;
    this.points = points;
    if (this.pending && held.has(this.pending)) this.pending = null;
    if (this.open) {
      this.refresh();
      if (changed) this.fit();
    }
  }

  setOpen(on) {
    if (on === this.open) return;
    this.open = on;
    this.el.classList.toggle('show', on);
    this.hover = null;
    if (on) {
      this.pending = null;
      this.refresh();
      this.fit();
    }
  }

  setKeys(keys) {
    this.hintEl.textContent = `${keys.skills} or Esc to close · scroll to zoom · drag to move`;
  }

  get si() {
    return this.skill ? SECTOR_INDEX[this.skill] : -1;
  }

  visible(n) {
    if (n.kind === 'H') return true;
    return this.si < 0 ? n.kind === 'R' : inReach(n, this.si);
  }

  // { c: css class, t: status line } for node n
  state(n) {
    if (n.kind === 'H') return { c: 'on', t: 'Where every run starts' };
    if (this.held.has(n.id) || this.pending === n.id) return { c: 'on', t: 'Taken' };
    const why = blockReason(this.held, this.skill, 1, n.id); // the rules, as if a point were free
    if (!why) return this.points > 0 ? { c: 'reach', t: 'Click to take it · 1 point' } : { c: 'reach nopts', t: 'Reachable · no points to spend yet' };
    if (why === 'Not built yet' || !isBuilt(n)) return { c: 'unbuilt', t: 'Not built yet: coming in a later update' };
    if (why === 'Not connected yet') return { c: 'no', t: 'Not connected yet: take a neighbouring node first' };
    return { c: 'lock', t: why };
  }

  refresh() {
    const S = new Map(nodes.map((n) => [n.id, this.state(n)]));
    for (const n of nodes) {
      const st = S.get(n.id), vis = this.visible(n);
      this.gEl.get(n.id).setAttribute('class', `n k${n.kind} ${st.c}${vis ? '' : ' gone'}${this.hover === n.id ? ' sel' : ''}`);
      const l = this.lEl.get(n.id);
      if (l) l.classList.toggle('show', vis && (st.c === 'on' || st.c.startsWith('reach') || n.kind === 'C' || n.kind === 'R' || this.hover === n.id));
    }
    EDGES.forEach(([a, b], i) => {
      const A = S.get(a).c === 'on', B = S.get(b).c === 'on', ra = S.get(a).c.startsWith('reach'), rb = S.get(b).c.startsWith('reach');
      const vis = this.visible(NODES.get(a)) && this.visible(NODES.get(b));
      this.eEl[i].setAttribute('class', 'e' + (A && B ? ' on' : (A && rb) || (B && ra) ? ' reach' : '') + (vis ? '' : ' gone'));
    });
    const si = this.si, myBorder = (i) => si >= 0 && (i === si || i === (si + 5) % 6);
    for (const w of this.wEl) {
      const mine = si >= 0 && (w.dataset.s !== undefined ? +w.dataset.s === si : myBorder(+w.dataset.b));
      w.setAttribute('class', 'wd' + (mine ? ' mine' : ' gone'));
    }
    [...this.namesG.children].forEach((t, i) => t.classList.toggle('gone', i !== si));
    [...this.bnamesG.children].forEach((t, i) => t.classList.toggle('gone', !myBorder(i)));
    for (const c of this.ringEl) c.classList.toggle('gone', si >= 0);
    const rot = si >= 0 ? -90 - SECT[si].th : 0;
    if (rot !== this.rot || !this.placed) {
      this.rot = rot;
      this.placeText();
    }
    this.title.textContent = si < 0 ? 'Skill web: choose a starting skill' : `Skill web: ${SECT[si].name} · ${SECT[si].skill}`;
    this.ptsEl.textContent = `${this.points} skill point${this.points === 1 ? '' : 's'} to spend`;
    this.ptsEl.classList.toggle('none', this.points <= 0);
    this.renderCard(S);
  }

  // shapes turn as one group; text is placed separately so it stays upright
  rp(x, y) {
    const a = (this.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return [x * c - y * s, x * s + y * c];
  }

  placeText() {
    this.placed = true;
    this.rotG.setAttribute('transform', `rotate(${this.rot})`);
    this.lEl.forEach((t, id) => {
      const n = NODES.get(id), [x, y] = this.rp(n.x, n.y);
      t.setAttribute('x', f1(x));
      t.setAttribute('y', f1(y + SZ[n.kind]));
      t.setAttribute('dy', '1.15em');
    });
    [...this.namesG.children].forEach((t, i) => {
      const [x, y] = pol(RAD(13.4), SECT[i].th + this.rot);
      t.setAttribute('x', f1(x));
      t.setAttribute('y', f1(y));
      t.querySelector('tspan').setAttribute('x', f1(x));
    });
    [...this.bnamesG.children].forEach((t, i) => {
      const [x, y] = pol(RAD(13), BORD[i].th + this.rot);
      t.setAttribute('x', f1(x));
      t.setAttribute('y', f1(y));
    });
  }

  renderCard(S) {
    const c = this.card;
    const n = this.hover && NODES.get(this.hover);
    if (!n) {
      c.kind.textContent = this.si < 0 ? 'Your first point' : 'How it works';
      c.name.textContent = this.si < 0 ? 'Pick a starting skill' : `${this.points} point${this.points === 1 ? '' : 's'} to spend`;
      c.desc.textContent = this.si < 0
        ? 'Your skill for the rest of the run. Each later level, and each Upgrade Machine purchase, gives a point to grow it.'
        : 'Glowing nodes are next to what you hold: click one to take it. Dashed nodes are not built yet.';
      c.status.textContent = '';
      c.status.className = 'wv-status';
      return;
    }
    const st = S.get(n.id);
    c.kind.textContent = `${n.kind === 'H' ? 'Start' : kindLabel(n)} · ${ownerText(n)}`;
    c.name.textContent = n.name;
    c.desc.textContent = n.kind === 'R' ? n.desc.replace(/\s*Look:.*$/, '') : n.desc;
    c.status.textContent = st.t;
    c.status.className = 'wv-status ' + st.c;
  }

  take(id) {
    const n = NODES.get(id);
    if (!n || this.pending || this.points <= 0) return false;
    if (blockReason(this.held, this.skill, this.points, id)) return false;
    // shown as taken until the snapshot confirms it, or for a second if the host refused it
    this.pending = id;
    this.onTake(id);
    this.refresh();
    setTimeout(() => {
      if (this.pending !== id) return;
      this.pending = null;
      if (this.open) this.refresh();
    }, 1000);
    return true;
  }

  // ---------------------------------------------------------------- view: fit, pan, zoom
  setVB() {
    const { svg, vb } = this;
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    const W = svg.clientWidth || 1, H = svg.clientHeight || 1;
    const k = (this.k = Math.max(vb.w / W, vb.h / H)); // svg units per screen pixel
    this.labelsG.setAttribute('font-size', (13 * k).toFixed(2));
    this.labelsG.setAttribute('stroke-width', (3.5 * k).toFixed(2));
    this.namesG.setAttribute('font-size', (19 * k).toFixed(2));
    this.bnamesG.setAttribute('font-size', (13 * k).toFixed(2));
  }

  // frame what the view shows: the six starting skills, or your sector, its borders and the hub
  fit() {
    const pts = nodes.filter((n) => this.visible(n)).map((n) => this.rp(n.x, n.y));
    if (this.si >= 0) {
      pts.push(pol(RAD(13.4), SECT[this.si].th + this.rot));
      BORD.forEach((b, i) => {
        if (i === this.si || i === (this.si + 5) % 6) pts.push(pol(RAD(13), b.th + this.rot));
      });
    }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) - 20, y1 = Math.max(...ys) + 30;
    const pad = this.si < 0 ? 70 : 45, w = Math.max(380, x1 - x0 + pad * 2, y1 - y0 + pad * 2);
    this.vb = { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - w / 2, w, h: w };
    this.setVB();
  }

  toSvg(cx, cy) {
    const m = this.svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  zoomAt(p, f) {
    const { vb } = this, w = Math.min(1550, Math.max(180, vb.w * f)), s = w / vb.w;
    this.vb = { x: p.x - (p.x - vb.x) * s, y: p.y - (p.y - vb.y) * s, w, h: vb.h * s };
    this.setVB();
  }

  bindPointer() {
    const svg = this.svg;
    let drag = null;
    // The node is noted on press, before pointer capture: once the svg captures the pointer, the
    // browser sends the release and the click to the svg itself, not the node under the mouse.
    svg.addEventListener('pointerdown', (e) => {
      const g = e.button === 0 && e.target.closest('.n');
      drag = { x: e.clientX, y: e.clientY, vb: { ...this.vb }, moved: false, node: g ? g.dataset.id : null };
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {}
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 6) drag.moved = true;
      if (drag.moved) {
        this.vb.x = drag.vb.x - dx * this.k;
        this.vb.y = drag.vb.y - dy * this.k;
        this.setVB();
      }
    });
    // a press and release on the same node, without dragging in between, takes it
    svg.addEventListener('pointerup', (e) => {
      const d = drag;
      drag = null;
      if (!d || d.moved || !d.node) return;
      const over = document.elementFromPoint(e.clientX, e.clientY);
      const g = over && over.closest('.n');
      if (g && g.dataset.id === d.node) this.take(d.node);
    });
    svg.addEventListener('pointercancel', () => (drag = null));
    svg.addEventListener('pointerover', (e) => {
      const g = e.target.closest('.n');
      if (g && this.hover !== g.dataset.id) {
        this.hover = g.dataset.id;
        this.refresh();
      }
    });
    svg.addEventListener('pointerout', (e) => {
      const g = e.target.closest('.n');
      if (g && this.hover === g.dataset.id && !(e.relatedTarget && g.contains(e.relatedTarget))) {
        this.hover = null;
        this.refresh();
      }
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(this.toSvg(e.clientX, e.clientY), Math.exp(e.deltaY * 0.0015));
    }, { passive: false });
  }
}

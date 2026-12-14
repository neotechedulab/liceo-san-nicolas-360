// Minimapa topológico (NO es un plano arquitectónico): nodos = escenas, aristas = conexiones por hotspots de navegación.
// Disposición serpenteante automática a partir del orden sugerido; no representa distancias ni la distribución física real.
import { t } from '../core/i18n.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };

export function layout(scenes, cols = 5, dx = 46, dy = 44, pad = 20) {
  const pos = new Map();
  scenes.forEach((s, i) => {
    const r = Math.floor(i / cols), c0 = i % cols, c = r % 2 === 0 ? c0 : cols - 1 - c0;
    pos.set(s.id, { x: pad + c * dx, y: pad + r * dy });
  });
  const rows = Math.ceil(scenes.length / cols);
  return { pos, w: pad * 2 + (cols - 1) * dx, h: pad * 2 + (rows - 1) * dy };
}

export class MiniMap {
  constructor(host, model, { onSelect, industriaId }) {
    this.model = model; this.onSelect = onSelect; this.industriaId = industriaId; this.nodes = new Map(); this.edges = [];
    const { pos, w, h } = layout(model.scenes);
    this.svg = el('svg', { class: 'map', viewBox: `0 0 ${w} ${h}`, role: 'group', 'aria-label': t('map.aria') });
    const seen = new Set();
    for (const s of model.scenes) for (const t of model.neighbors(s.id)) {
      const key = [s.id, t].sort().join('|'); if (seen.has(key)) continue; seen.add(key);
      const a = pos.get(s.id), b = pos.get(t); if (!a || !b) continue;
      const ln = el('line', { class: 'edge', x1: a.x, y1: a.y, x2: b.x, y2: b.y }); ln.dataset.a = s.id; ln.dataset.b = t;
      this.svg.append(ln); this.edges.push(ln);
    }
    model.scenes.forEach((s, i) => {
      const p = pos.get(s.id);
      const g = el('g', { class: 'node' + (s.id === industriaId || s.category === 'industria40' ? ' ind' : ''), tabindex: '0', role: 'button', 'aria-label': `${i + 1}. ${s.name}`, transform: `translate(${p.x} ${p.y})` });
      g.append(el('circle', { class: 'halo', r: 11 }), el('circle', { class: 'c', r: 10 }), el('text', { y: 2.6 }, String(i + 1)), el('title', {}, s.name));
      g.addEventListener('click', () => this.onSelect(s.id));
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onSelect(s.id); } });
      this.svg.append(g); this.nodes.set(s.id, g);
    });
    host.replaceChildren(this.svg);
  }
  /** Cambio de idioma: renombra nodos y descripción del mapa. */
  relabel() {
    this.svg.setAttribute('aria-label', t('map.aria'));
    this.model.scenes.forEach((s, i) => { const g = this.nodes.get(s.id); if (!g) return; g.setAttribute('aria-label', `${i + 1}. ${s.name}`); const ti = g.querySelector('title'); if (ti) ti.textContent = s.name; });
  }
  setCurrent(id) {
    const near = new Set(this.model.neighbors(id));
    for (const [sid, g] of this.nodes) { g.classList.toggle('cur', sid === id); g.classList.toggle('near', near.has(sid)); if (sid === id) g.setAttribute('aria-current', 'true'); else g.removeAttribute('aria-current'); }
    for (const ln of this.edges) ln.classList.toggle('on', ln.dataset.a === id || ln.dataset.b === id);
  }
}

// Exploración tecnológica de Industria 4.0 (v1.1.0): ficha del equipo (panel lateral / hoja inferior), catálogo con filtros,
// progreso de exploración y navegación guiada a cada equipo. Todo el contenido viene de data/equipment.json; los hotspots
// (type 'equip') solo referencian el id. El contenido se inserta como TEXTO (sin innerHTML).
import { h, icon, localStorage_get, localStorage_set, qsa } from '../core/util.js';
import { isSafeUrl } from '../core/validate.js';
import { t } from '../core/i18n.js';

const KEY = 'lsn360.explored';
const kindLabel = k => t(`eq.kind.${k}`);
const statusNote = s => t(`eq.note.${s}`);
const srcKind = k => { const key = `eq.srckind.${String(k).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-')}`; const r = t(key); return r === key ? k : r; };
const STATUS_TONE = { confirmed: 'ok', type_confirmed: 'ok', probable: 'warn', needs_human: 'warn' };
const isMobile = () => matchMedia('(max-width:700px)').matches;

export class EquipmentUI {
  /**
   * @param {{model:object, getViewer:()=>object, goToScene:(id:string)=>void, closePanels:()=>void, openCatalogPanel:()=>void,
   *          toast:(m:string)=>void, announce:(m:string)=>void, isReduced:()=>boolean}} o
   */
  constructor(o) {
    Object.assign(this, o);
    this.eqs = o.model.equipment?.equipment ?? [];
    this.cats = o.model.equipment?.categories ?? {};
    this.filter = 'all'; this.openId = null; this.cameFromCatalog = false; this._pending = null; this._returnFocus = null;
    this.root = document.getElementById('ficha'); this.body = document.getElementById('ficha-body');
    this.byEq = new Map();
    for (const s of o.model.scenes) for (const hs of o.model.hotspotsOf(s.id)) {
      if (hs.type !== 'equip') continue;
      if (!this.byEq.has(hs.equipment)) this.byEq.set(hs.equipment, []);
      this.byEq.get(hs.equipment).push(hs);
    }
    document.getElementById('ficha-close').addEventListener('click', () => this.close());
    document.getElementById('ficha-back').addEventListener('click', () => { this.close({ restoreFocus: false }); this.openCatalogPanel(); });
  }

  // ---------- progreso (almacenado solo en este navegador; sin datos personales) ----------
  explored() {
    let raw = []; try { raw = JSON.parse(localStorage_get(KEY) || '[]'); } catch { raw = []; }
    return new Set(Array.isArray(raw) ? raw.filter(id => this.model.equipById.has(id)) : []);
  }
  mark(id) { const s = this.explored(); if (s.has(id)) return; s.add(id); localStorage_set(KEY, JSON.stringify([...s])); this.refresh(); }
  reset() { localStorage_set(KEY, '[]'); this.refresh(); this.toast(t('eq.reset-done')); }
  get total() { return this.eqs.length; }

  /** Actualiza marcas en hotspots, contador, barra y catálogo. */
  refresh() {
    const seen = this.explored();
    qsa('.hs--equip[data-eq]').forEach(el => el.classList.toggle('hs--seen', seen.has(el.dataset.eq)));
    const n = seen.size, tot = this.total;
    const txt = tot ? t('eq.progress', { n, t: tot }) : t('eq.none');
    const label = document.getElementById('eq-progress-text'); if (label) label.textContent = txt;
    const bar = document.getElementById('eq-progress'); if (bar) { bar.setAttribute('aria-valuenow', String(n)); bar.setAttribute('aria-valuemax', String(tot)); bar.setAttribute('aria-valuetext', txt); bar.firstElementChild.style.width = tot ? `${(n / tot) * 100}%` : '0'; }
    const cta = document.getElementById('eq-cta-count'); if (cta) cta.textContent = tot ? `${n}/${tot}` : '';
    this.renderList();
  }

  // ---------- catálogo ----------
  buildCatalog() {
    const used = [...new Set(this.eqs.map(e => e.category))];
    const f = document.getElementById('eq-filters');
    f.replaceChildren(...['all', ...used].map(c => {
      const count = c === 'all' ? this.eqs.length : this.eqs.filter(e => e.category === c).length;
      return h('button', { type: 'button', 'aria-pressed': String(c === this.filter), dataset: { c }, onclick: () => { this.filter = c; qsa('button', f).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === c))); this.renderList(); } },
        c === 'all' ? t('eq.all') : [icon(this.cats[c]?.icon ?? 'info', 14), ' ', this.cats[c]?.label ?? c], h('span', { class: 'cnt', text: String(count) }));
    }));
    if (!this._resetBound) { this._resetBound = true; document.getElementById('eq-reset').addEventListener('click', () => this.reset()); }
    this.refresh();
  }

  renderList() {
    const list = document.getElementById('eq-list'); if (!list) return;
    const seen = this.explored();
    const items = this.eqs.filter(e => this.filter === 'all' || e.category === this.filter);
    list.replaceChildren(...items.map(e => {
      const done = seen.has(e.id), tone = STATUS_TONE[e.validation.status], vlabel = this.model.statusLabel(e);
      return h('li', {}, h('button', { class: 'eq-item', type: 'button', dataset: { eq: e.id, seen: String(done) }, 'aria-label': `${e.name}. ${vlabel}. ${done ? t('eq.explored-yes') : t('eq.explored-no')}`, onclick: () => this.explore(e.id) },
        h('img', { src: e.image, alt: '', loading: 'lazy', width: 96, height: 58 }),
        h('div', {}, h('b', { text: e.name }),
          h('span', { class: 'eq-meta' }, icon(this.cats[e.category]?.icon ?? 'info', 14), ' ', this.cats[e.category]?.label ?? e.category),
          h('span', { class: `chip chip--${tone} eq-st`, text: vlabel })),
        h('span', { class: 'eq-mark', title: done ? t('eq.explored') : t('eq.explored-no') }, done ? icon('check', 16) : null)));
    }));
    if (!items.length) list.append(h('li', { class: 'field-note', text: t('eq.empty-cat') }));
  }

  /** Cambio de idioma: reconstruye catálogo y, si hay una ficha abierta, la vuelve a dibujar en el mismo sitio. */
  relabel() {
    const open = this.openId && this.model.equipById.get(this.openId);
    const keep = open ? [...this.body.querySelectorAll('details.fx')].map(d => d.open) : null;
    const top = this.body.scrollTop;
    this.buildCatalog();
    if (open && this.isOpen) {
      this.body.replaceChildren(...this.content(open, this._openHs ?? null));
      this.body.querySelectorAll('details.fx').forEach((d, i) => { if (keep[i] != null) d.open = keep[i]; });
      this.body.scrollTop = top;
      document.getElementById('ficha-title')?.setAttribute('tabindex', '-1');
    }
  }

  // ---------- navegación al equipo ----------
  /** Elige el hotspot del equipo: el de la escena actual si existe; si no, el principal (menor prioridad, primera referencia). */
  hotspotFor(id) {
    const hs = this.byEq.get(id) ?? []; if (!hs.length) return null;
    const cur = this.getViewer().current;
    const sorted = [...hs].sort((a, b) => (a.priority ?? 1) - (b.priority ?? 1));
    const primary = hs.find(x => x.id === this.model.equipById.get(id)?.primaryHotspot);
    return sorted.find(x => x.scene === cur) ?? primary ?? sorted[0];
  }

  vfov(hfov) { const el = document.getElementById('pano'); const r = el.clientHeight / Math.max(1, el.clientWidth); return (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) * r) * 180) / Math.PI; }

  /** Orienta la cámara con suavidad hacia el hotspot dejándolo visible junto a la ficha (arriba en móvil, a la izquierda en escritorio). */
  aim(hs, hfov = 62) {
    const v = this.getViewer(); const vf = this.vfov(hfov);
    const pitch = Math.max(-80, Math.min(80, hs.pitch - (isMobile() ? vf * 0.24 : 0)));
    const yaw = hs.yaw + (isMobile() ? 0 : hfov * 0.1);
    v.lookAt(pitch, yaw, hfov);
  }

  explore(id) {
    const hs = this.hotspotFor(id); if (!hs) { this.toast(t('eq.no-location')); return; }
    this.focusHotspot(hs);
  }

  focusHotspot(hs, { open = true } = {}) {
    this.closePanels(); const v = this.getViewer();
    const reveal = () => { this.aim(hs); if (open) setTimeout(() => { if (this.getViewer().current === hs.scene) this.open(hs.equipment, { hs, fromCatalog: true }); }, this.isReduced() ? 0 : 700); };
    if (v.current === hs.scene) reveal();
    else { this._pending = { scene: hs.scene, run: reveal }; this.goToScene(hs.scene); }
  }

  /** Lo llama tour.js al terminar de cargar cada escena. */
  onSceneLoaded(sceneId) {
    this.refresh();
    const p = this._pending; if (!p) return; this._pending = null;
    if (p.scene === sceneId) setTimeout(p.run, 120);
  }

  // ---------- ficha ----------
  open(id, { hs = null, fromCatalog = false } = {}) {
    const e = this.model.equipById.get(id); if (!e) return;
    this._returnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    this.closePanels();
    this.openId = id; this.cameFromCatalog = fromCatalog; this._openHs = hs;
    this.body.replaceChildren(...this.content(e, hs));
    document.getElementById('ficha-back').hidden = !fromCatalog;
    this.root.setAttribute('aria-hidden', 'false'); this.root.classList.add('open'); document.getElementById('app').classList.add('ficha-open');
    this.body.scrollTop = 0;
    this.mark(id);
    this.announce(t('eq.announce', { name: e.name, label: this.model.statusLabel(e) }));
    // El panel entra con una transición: se reintenta el foco hasta que el título sea enfocable (máx. ~2 s).
    let tries = 0; const focusTitle = () => { const t = document.getElementById('ficha-title'); if (!t || this.openId !== id) return; t.focus({ preventScroll: true }); if (document.activeElement !== t && ++tries < 20) setTimeout(focusTitle, 100); };
    setTimeout(focusTitle, 60);
  }

  close({ restoreFocus = true } = {}) {
    if (!this.root.classList.contains('open')) return;
    this.root.classList.remove('open'); this.root.setAttribute('aria-hidden', 'true'); document.getElementById('app').classList.remove('ficha-open');
    this.openId = null;
    if (restoreFocus && this._returnFocus?.isConnected) this._returnFocus.focus({ preventScroll: true });
    this._returnFocus = null;
  }
  get isOpen() { return this.root.classList.contains('open'); }

  section(title, iconName, children, open = false) {
    return h('details', { class: 'fx', open }, h('summary', {}, icon(iconName, 18), h('span', { text: title }), icon('chevron-down', 18, 'ico fx__chev')), h('div', { class: 'fx__body' }, ...children));
  }
  list(items) { return h('ul', { class: 'fx-list' }, ...items.map(t => h('li', { text: t }))); }

  content(e, hs) {
    const cat = this.cats[e.category] ?? {}, v = e.validation, tone = STATUS_TONE[v.status], vlabel = this.model.statusLabel(e);
    const refs = (this.byEq.get(e.id) ?? []);
    const out = [];
    out.push(h('figure', { class: 'fx-photo' }, h('img', { src: e.image, alt: e.imageAlt, width: 960, height: 576 }),
      h('figcaption', { text: t('eq.caption') })));
    out.push(h('div', { class: 'fx-head' },
      h('span', { class: 'chip chip--glass fx-cat' }, icon(cat.icon ?? 'info', 16), ' ', cat.label ?? e.category),
      h('h2', { id: 'ficha-title', tabindex: '-1', text: e.name }),
      h('p', { class: 'fx-sum', text: e.summary })));
    out.push(h('div', { class: `fx-status fx-status--${tone}`, role: 'note' }, h('b', { text: vlabel }), h('span', { text: statusNote(v.status) })));
    // Dónde verlo: múltiples referencias espaciales de una misma ficha
    const where = h('div', { class: 'fx-where' }, h('h3', { text: t('eq.where') }),
      h('div', { class: 'fx-where__btns' }, ...refs.map(r => h('button', { type: 'button', class: 'btn-lite', 'aria-current': String(hs?.id === r.id), onclick: () => { this.getViewer().current === r.scene ? this.aim(r) : this.focusHotspot(r, { open: false }); } },
        icon('crosshair', 15), ' ', this.model.byId.get(r.scene)?.name ?? r.scene))));
    out.push(where);

    // 1. Identificación
    const idRows = [[t('eq.f.name'), e.name], [t('eq.f.category'), cat.label ?? e.category], [t('eq.f.brand'), e.brand ?? t('eq.brand-none')], [t('eq.f.model'), e.model ?? t('eq.model-pending')], [t('eq.f.status'), vlabel], [t('eq.f.confidence'), v.confidence],
      [t('eq.f.review'), v.reviewedBy ? `${v.reviewedBy}${v.reviewedAt ? ' · ' + v.reviewedAt : ''}` : t('eq.review-none')]];
    out.push(this.section(t('eq.s.id'), 'scan-line', [h('dl', { class: 'fx-dl' }, ...idRows.flatMap(([k, val]) => [h('dt', { text: k }), h('dd', { text: val })])), h('p', { class: 'fx-evid' }, h('b', { text: t('eq.evidence') }), v.evidence)], true));
    out.push(this.section(t('tj.what'), 'info', [h('p', { text: e.what })], true));
    out.push(this.section(t('tj.how'), 'cog', [h('p', { text: e.principle })]));
    out.push(this.section(t('eq.s.use'), 'factory', [this.list(e.industrialUses)]));
    // Educación: propuestas (no confirmadas) + contenido pedagógico de la categoría
    const edu = [h('p', { class: 'fx-tag' }, t('eq.ped-note')), this.list(e.educationalProposals)];
    if (cat.stem) {
      edu.push(h('div', { class: 'fx-cards' },
        this.card(t('eq.c.industrial'), cat.industrial), this.card(t('eq.c.stem'), cat.stem),
        this.card(t('eq.c.reflection'), cat.reflection), this.card(t('eq.c.challenge'), cat.challenge)));
    }
    out.push(this.section(t('eq.s.edu'), 'graduation-cap', edu));
    // Especificaciones: solo verificadas/observadas; lo demás queda explícitamente pendiente
    out.push(this.section(t('eq.s.specs'), 'gauge', [
      h('dl', { class: 'fx-dl fx-specs' }, ...e.specs.flatMap(s => [h('dt', { text: s.label }), h('dd', {}, s.value, ' ', h('span', { class: `chip fx-k fx-k--${s.kind}`, text: kindLabel(s.kind) }))])),
      h('p', { class: 'field-note', text: t('eq.specs-note') })]));
    out.push(this.section(t('eq.s.i40'), 'cpu', [this.list(e.industry40)]));
    out.push(this.section(t('eq.s.comp'), 'brain-circuit', [h('div', { class: 'fx-chips' }, ...e.competencies.map(c => h('span', { class: 'chip chip--glass', text: c }))), h('p', { class: 'field-note', text: t('eq.comp-note') })]));
    const src = e.sources.map(sid => this.model.equipment.sources[sid]).filter(Boolean);
    out.push(this.section(t('eq.s.src'), 'book-open', [src.length ? h('ul', { class: 'fx-list fx-src' }, ...src.map(s => h('li', {}, isSafeUrl(s.url) ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title, icon('external-link', 14)) : s.title, h('span', { class: 'fx-srck', text: ` · ${srcKind(s.kind)}` })))) : h('p', { text: t('eq.no-src') }),
      h('p', { class: 'field-note', text: t('eq.ext-note') })]));
    return out;
  }
  card(title, txt) { return h('div', { class: 'fx-card' }, h('h4', { text: title }), h('p', { text: txt }), h('span', { class: 'tag-ped', text: t('eq.proposal') })); }
}

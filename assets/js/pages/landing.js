import { h, icon, qs, prefersReducedMotion } from '../core/util.js';
import { loadModel } from '../core/data.js';
import { detectCapabilities } from '../core/xr-detect.js';
import { t, has, onLangChange, plural } from '../core/i18n.js';

const zone = c => has(`zone.${c}`) ? t(`zone.${c}`) : c;

function countUp(el, to) {
  if (prefersReducedMotion() || to < 2) { el.textContent = to; return; }
  const t0 = performance.now(), D = 1100;
  const step = t => { const p = Math.min(1, (t - t0) / D); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function stat(label, value, id) {
  const dd = h('dd', { id }, '0');
  return h('div', { class: 'stat' }, h('dt', { text: label }), dd);
}

async function main() {
  const { model, validation } = await loadModel();
  const caps = await detectCapabilities();
  render(model, validation, caps, true);
  onLangChange(() => render(model, validation, caps, false)); // reescribe los textos en su lugar, sin recargar
}

function render(model, validation, caps, first) {
  const c = model.counts();
  const zones = [...new Set(model.scenes.map(s => s.category))];

  // Indicadores (solo datos reales del proyecto)
  const stats = qs('#stats');
  stats.replaceChildren(stat(t('lj.stat-scenes'), c.scenes, 'st-scenes'), stat(t('lj.stat-zones'), zones.length, 'st-zones'), stat(t('lj.stat-hs'), c.info + c.edu, 'st-hs'));
  if (first) { countUp(qs('#st-scenes'), c.scenes); countUp(qs('#st-zones'), zones.length); countUp(qs('#st-hs'), c.info + c.edu); }
  else { qs('#st-scenes').textContent = c.scenes; qs('#st-zones').textContent = zones.length; qs('#st-hs').textContent = c.info + c.edu; }

  const list = qs('#status-list');
  list.replaceChildren(
    h('li', {}, icon('route', 18), h('span', {}, h('strong', { text: t('lj.status') }), t('lj.status-v', { v: c.validated, n: c.scenes }))),
    h('li', {}, icon('smartphone', 18), h('span', {}, h('strong', { text: t('lj.device') }), [caps.touch ? t('lj.touch') : t('lj.mouse'), caps.webgl ? t('lj.webgl') : t('lj.nowebgl'), caps.immersiveVR ? t('lj.vr') : t('lj.novr')].join(' · '))),
    h('li', {}, icon('glasses', 18), h('span', {}, h('strong', { text: t('lj.headsets') }), t('lj.headsets-v')))
  );

  // Espacios destacados
  const feat = (model.config.landing?.featuredScenes ?? []).map(id => model.byId.get(id)).filter(Boolean);
  const grid = qs('#spaces-grid');
  grid.replaceChildren(...feat.map((s, i) => {
    const star = s.id === model.config.tour.industriaEntryScene;
    return h('a', { class: 'space-card reveal' + (star ? ' space-card--star' : ''), href: `tour.html?scene=${encodeURIComponent(s.id)}`, 'aria-label': t('lj.visit', { name: s.name }) },
      h('img', { src: s.thumbnail, alt: '', loading: i < 2 ? 'eager' : 'lazy', width: 640, height: 360 }),
      h('div', { class: 'space-card__body' },
        h('span', { class: 'chip chip--glass', text: zone(s.category) }),
        h('h3', { text: s.name }), h('p', { text: s.description }),
        h('span', { class: 'go' }, t('lj.visit-space'), icon('arrow-right', 18))));
  }));
  grid.querySelectorAll('.reveal').forEach(el => requestAnimationFrame(() => el.classList.add('in')));
  qs('#pillars')?.querySelectorAll('.reveal').forEach(el => el.classList.add('in'));

  // Institucional
  const inst = model.institutional;
  qs('#vision').textContent = inst.vision;
  qs('#mission').textContent = inst.mission;
  qs('#values').replaceChildren(...inst.values.map(v => h('span', { class: 'chip chip--glass', text: v })));
  qs('#pillars').replaceChildren(...inst.pillars.map(p => h('article', { class: 'pillar reveal' }, h('div', { class: 'ico-wrap' }, icon(p.icon, 22)), h('h3', { text: p.title }), h('p', { text: p.text }))));
  qs('#timeline').replaceChildren(...inst.history.map(x => h('li', {}, h('strong', { text: x.year }), x.text)));

  // Industria teaser
  qs('#tech-tags').replaceChildren(...model.industria.concepts.slice(0, 8).map(k => h('span', { class: 'chip chip--glass' }, icon(k.icon, 14), k.title)));

  // Dedicatoria
  const d = inst.dedication;
  qs('#dedication-text').replaceChildren(...d.paragraphs.map(par => h('p', { text: par })));
  qs('#dedication-disclaimer').textContent = d.disclaimer;

  // QR: solo si hay URL pública https validada
  const slot = qs('#qr-slot'); const pub = model.config.publication;
  const noQr = () => slot.replaceChildren(icon('qr-code', 44), h('p', { text: t('lj.qr-none') }), h('p', { class: 'sr-only', text: t('lj.qr-none-sr') }));
  if (pub.publicUrl && /^https:\/\//.test(pub.publicUrl)) {
    fetch('assets/qr/qr.svg', { method: 'HEAD' }).then(r => r.ok).catch(() => false)
      .then(ok => ok ? slot.replaceChildren(h('img', { src: 'assets/qr/qr.svg', alt: t('lj.qr-alt', { url: pub.publicUrl }), width: 200, height: 200 })) : noQr());
  } else noQr();
  if (first && !validation.ok) console.warn('Validación del recorrido con errores:', validation.errors);
}
main().catch(err => { console.error(err); qs('#stats')?.replaceChildren(h('p', { text: t('lj.load-error') })); });

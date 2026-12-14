import { h, icon, qs } from '../core/util.js';
import { loadModel } from '../core/data.js';
import { t, onLangChange } from '../core/i18n.js';

// Escena de la sala asociada a cada concepto SOLO si el equipo/elemento se ve en la fotografía.
const VISIT = {
  'fabricacion-digital': 'industria-40-fabricacion',
  'impresion-3d': 'industria-40-fabricacion',
  'programacion': 'industria-40-computacion'
};

async function main() {
  const { model } = await loadModel();
  render(model, true);
  onLangChange(() => render(model, false));
}

function render(model, first) {
  const { concepts, competencias21 } = model.industria;

  qs('#concept-nav').replaceChildren(...concepts.map(k => h('a', { href: `#c-${k.id}` }, icon(k.icon, 16), k.title)));

  qs('#concepts').replaceChildren(...concepts.map(k => {
    const sceneId = VISIT[k.id];
    const scene = sceneId && model.byId.get(sceneId);
    const col = (n, title, txt) => h('div', { class: 'concept__col' }, h('h4', {}, h('span', { class: 'n', text: String(n) }), title), h('p', { text: txt }));
    return h('article', { class: 'concept reveal', id: `c-${k.id}` },
      h('div', { class: 'concept__head' }, h('div', { class: 'ico-wrap' }, icon(k.icon, 26)), h('h3', { text: k.title })),
      h('div', { class: 'concept__cols' },
        col(1, t('tj.what'), k.que), col(2, t('tj.how'), k.como),
        h('div', { class: 'concept__col' }, h('h4', {}, h('span', { class: 'n', text: '3' }), t('ij.apply')), h('p', { text: k.educacion }), h('span', { class: 'concept__tag', text: t('ij.proposal') }))),
      scene ? h('div', { class: 'visit' }, h('a', { class: 'btn btn--outline', href: `tour.html?scene=${encodeURIComponent(scene.id)}` }, t('ij.see360', { name: scene.name }), icon('arrow-right', 18))) : null);
  }));

  const galleryIds = model.config.landing?.industriaGallery ?? model.scenes.filter(s => s.category === 'industria40').map(s => s.id);
  qs('#gallery').replaceChildren(...galleryIds.map(id => model.byId.get(id)).filter(Boolean).map((s, i) =>
    h('a', { href: `tour.html?scene=${encodeURIComponent(s.id)}`, 'aria-label': t('ij.open360', { name: s.name }) },
      h('img', { src: s.thumbnail, alt: s.altText ?? '', width: 640, height: 360, loading: i < 3 ? 'eager' : 'lazy' }), h('span', { text: s.name }))));

  qs('#skills').replaceChildren(...competencias21.map(c => h('article', { class: 'skill' }, h('h3', { text: c.title }), h('p', { text: c.text }))));

  if (!first) return;
  // Resaltar el concepto visible en la barra
  const links = [...document.querySelectorAll('#concept-nav a')];
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.hash === `#${e.target.id}`)); }), { rootMargin: '-40% 0px -55% 0px' });
    document.querySelectorAll('.concept').forEach(el => io.observe(el));
  }
  document.querySelectorAll('.reveal').forEach(el => requestAnimationFrame(() => el.classList.add('in')));
}
main().catch(err => { console.error(err); qs('#concepts')?.replaceChildren(h('p', { class: 'note-box', text: t('ij.load-error') })); });

// Comportamiento común: cabecera, menú móvil, revelado al hacer scroll e idioma.
import { qs, qsa } from './core/util.js';
import { initI18n, languageSwitcher } from './core/i18n.js';

// Idioma: se aplica antes de cualquier otra cosa y el selector se inserta en el menú (que en móvil es el menú desplegable).
initI18n().then(() => {
  const nav = qs('#site-nav');
  if (nav && !qs('.lang-switch', nav)) nav.append(languageSwitcher({ id: 'lang-site' }));
});

const header = qs('.site-header');
if (header) {
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 24);
  onScroll(); addEventListener('scroll', onScroll, { passive: true });
}
const btn = qs('.menu-btn'), nav = qs('#site-nav');
if (btn && nav) {
  const set = open => { nav.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', () => set(!nav.classList.contains('open')));
  nav.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); btn.focus(); } });
}
const items = qsa('.reveal');
if ('IntersectionObserver' in window && items.length) {
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: .08 });
  items.forEach(el => io.observe(el));
} else items.forEach(el => el.classList.add('in'));

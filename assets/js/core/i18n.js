// Internacionalización local (es-CL por defecto · en-GB · fr-FR). Sin servicios externos ni traducción en tiempo de ejecución.
//  · Interfaz: locales/<lang>/ui.json (claves planas «area.clave», con {variables}).
//  · Contenido: locales/<lang>/content/*.json superpone solo los campos traducibles de data/*.json (esquema en locales/_schema.json).
//  · El texto fuente en español vive en data/*.json y en locales/es/ui.json; es también el idioma de respaldo.
// Cambiar de idioma NO recarga la página: se reescriben los textos del modelo en el mismo objeto y se avisa a los suscriptores.
import { localStorage_get, localStorage_set } from './util.js';

export const LANGS = [
  { code: 'es', tag: 'es-CL', name: 'Español', short: 'ES' },
  { code: 'en', tag: 'en-GB', name: 'English', short: 'EN' },
  { code: 'fr', tag: 'fr-FR', name: 'Français', short: 'FR' }
];
export const DEFAULT_LANG = 'es';
const KEY = 'lsn360.lang';
const CONTENT_FILES = ['config', 'scenes', 'hotspots', 'institutional', 'industria40', 'equipment', 'frances'];
const codes = LANGS.map(l => l.code);

const state = { lang: DEFAULT_LANG, ui: { es: {} }, overlays: {}, leaves: null, listeners: new Set(), missing: new Set(), schema: null };

// Las rutas son relativas a la raíz del sitio, no a la página que importa el módulo (también las usa el editor en /tools/editor/).
const SITE_ROOT = new URL('../../../', import.meta.url);
const getJSON = async url => { const r = await fetch(new URL(url, SITE_ROOT), { cache: 'no-cache' }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); };

export const normalize = v => { const c = String(v ?? '').toLowerCase().slice(0, 2); return codes.includes(c) ? c : null; };
export const getLang = () => state.lang;
export const langInfo = (c = state.lang) => LANGS.find(l => l.code === c) ?? LANGS[0];
export const locale = () => langInfo().tag;
export const missingKeys = () => [...state.missing];

/** Idioma inicial: ?lang= en la URL > preferencia guardada > español. */
export function detectLang() {
  const url = normalize(new URLSearchParams(location.search).get('lang'));
  if (url) return url;
  return normalize(localStorage_get(KEY)) ?? DEFAULT_LANG;
}

const uiLoads = {};
function loadUI(lang) {   // una sola petición por idioma, aunque se pida varias veces a la vez
  return uiLoads[lang] ??= (async () => {
    try { state.ui[lang] = await getJSON(`locales/${lang}/ui.json`); }
    catch (e) { console.warn('i18n: no se pudo cargar la interfaz', lang, e.message); state.ui[lang] = {}; }
  })();
}
const overlayLoads = {};
function loadOverlay(lang) {   // una sola carga por idioma; se adelanta al arranque para no encadenar peticiones
  if (lang === DEFAULT_LANG) return Promise.resolve();
  return overlayLoads[lang] ??= (async () => {
    const out = new Map();
    await Promise.all(CONTENT_FILES.map(async f => {
      try { flatten(await getJSON(`locales/${lang}/content/${f}.json`), f, out); }
      catch (e) { console.warn('i18n: contenido', lang, f, e.message); }
    }));
    state.overlays[lang] = out;
  })();
}
let schemaLoad = null;
const loadSchema = () => (schemaLoad ??= getJSON('locales/_schema.json').then(sc => (state.schema = sc)));
function flatten(o, p, out) {
  if (Array.isArray(o)) o.forEach((v, i) => flatten(v, `${p}/${i}`, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) flatten(v, `${p}/${k}`, out);
  else if (typeof o === 'string') out.set(p, o);
}

/** t('clave', {var}) con respaldo en español y detección de claves faltantes. */
export function t(key, vars) {
  let s = state.ui[state.lang]?.[key];
  if (s == null) {
    if (state.lang !== DEFAULT_LANG && !state.missing.has(`${state.lang}:${key}`)) { state.missing.add(`${state.lang}:${key}`); if (state.ui.es?.[key] != null) console.debug('i18n: falta', state.lang, key); }
    s = state.ui.es?.[key];
  }
  if (s == null) { state.missing.add(`es:${key}`); return key; }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s;
}
export const has = key => state.ui[state.lang]?.[key] != null || state.ui.es?.[key] != null;
export const plural = (n, key) => t(`${key}.${n === 1 ? 'one' : 'other'}`, { n: fmtNumber(n) });

export const fmtNumber = (n, opts) => new Intl.NumberFormat(locale(), opts).format(n);
export const fmtDate = (d, opts = { year: 'numeric', month: 'long', day: 'numeric' }) => new Intl.DateTimeFormat(locale(), opts).format(d instanceof Date ? d : new Date(d));

/** Aplica los atributos data-i18n / data-i18n-attr al DOM (solo texto; nunca HTML). */
export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => {
    if (el._pad === undefined) { const m = el.textContent.match(/^(\s*)[\s\S]*?(\s*)$/); el._pad = [m[1], m[2]]; } // conserva espacios de borde del HTML
    el.textContent = el._pad[0] + t(el.dataset.i18n) + el._pad[1];
  });
  root.querySelectorAll('[data-i18n-attr]').forEach(el => {
    for (const pair of el.dataset.i18nAttr.split(';')) { const [a, k] = pair.split(':').map(x => x.trim()); if (a && k) el.setAttribute(a, t(k)); }
  });
  document.documentElement.lang = langInfo().tag;
  const tk = document.documentElement.dataset.i18nTitle; if (tk) document.title = t(tk);
}

// ---------- contenido de data/*.json ----------
/** Recorre el modelo igual que tools/i18n/extract.py y devuelve las hojas traducibles {ruta, objeto, clave, es}. */
function collectLeaves(live) {
  const S = state.schema, skip = new Set(S.skip), cont = new Set(S.containers), leaves = [];
  const isStrList = v => Array.isArray(v) && v.length && v.every(x => typeof x === 'string');
  const walk = (o, path, parent) => {
    if (Array.isArray(o)) {
      const idArr = o.length && o.every(x => x && typeof x === 'object' && !Array.isArray(x) && S.idArrayKey in x);
      o.forEach((x, i) => {
        if (idArr && S.skipItemTypes.includes(x.type)) return;
        const seg = idArr ? x[S.idArrayKey] : i;
        if (typeof x === 'string') { if (x.trim()) leaves.push({ path: `${path}/${seg}`, obj: o, key: i, es: x }); }
        else walk(x, `${path}/${seg}`, parent);
      });
    } else if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        if (skip.has(k) && !(cont.has(k) && typeof v === 'object' && v && !isStrList(v))) continue;
        if (k === 'sources') continue;
        if (k === 'concepts' && isStrList(v)) continue;
        if (k === 'label' && parent === S.skipLabelUnder) continue;
        if (typeof v === 'string') { if (v.trim()) leaves.push({ path: `${path}/${k}`, obj: o, key: k, es: v }); }
        else walk(v, `${path}/${k}`, k);
      }
    }
  };
  for (const [f, data] of Object.entries(live)) walk(data, f, null);
  return leaves;
}

/** Registra los datos vivos (los mismos objetos que usa el modelo) y toma la foto del texto fuente en español. */
export async function bindContent(live) {
  await loadSchema();
  const keyOf = { config: 'config', scenes: 'scenes', hotspots: 'hotspots', institutional: 'institutional', industria: 'industria40', equipment: 'equipment', frances: 'frances' };
  const named = {}; for (const [k, v] of Object.entries(live)) if (keyOf[k] && v) named[keyOf[k]] = v;
  state.leaves = collectLeaves(named);
  await loadOverlay(state.lang);
  applyContent();
}
function applyContent() {
  if (!state.leaves) return;
  const ov = state.lang === DEFAULT_LANG ? null : state.overlays[state.lang];
  for (const l of state.leaves) l.obj[l.key] = ov?.get(l.path) ?? l.es;
}
export const contentLeaves = () => state.leaves ?? [];
/** Para el editor de traducciones: carga el esquema y recorre cualquier conjunto de datos con las mismas reglas que el visor. */
export async function leavesOf(named) { await loadSchema(); return collectLeaves(named); }
export { flatten as flattenOverlay };

// ---------- ciclo de vida ----------
export function onLangChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }

let initPromise = null;
/** Idempotente: todas las páginas/módulos pueden esperar el mismo arranque. */
export function initI18n() {
  initPromise ??= (async () => {
    state.lang = detectLang();
    if (normalize(new URLSearchParams(location.search).get('lang'))) localStorage_set(KEY, state.lang); // elegir idioma por URL también lo recuerda
    if (state.lang !== DEFAULT_LANG) loadOverlay(state.lang);   // en paralelo con los datos (bindContent espera la misma promesa)
    loadSchema().catch(() => {});
    await Promise.all([loadUI('es'), loadUI(state.lang)]);
    applyDom();
    return state.lang;
  })();
  return initPromise;
}

/** Cambia el idioma sin recargar: guarda la preferencia, refleja ?lang= en la URL y avisa a los suscriptores. */
export async function setLang(code) {
  const c = normalize(code); if (!c || c === state.lang) return state.lang;
  await Promise.all([loadUI(c), loadOverlay(c)]);
  state.lang = c;
  localStorage_set(KEY, c);
  try { const u = new URL(location.href); u.searchParams.set('lang', c); history.replaceState(history.state, '', u); } catch { /* sin history */ }
  applyContent();
  applyDom();
  for (const fn of state.listeners) { try { fn(c); } catch (e) { console.error('i18n listener', e); } }
  return c;
}

/** Selector accesible de idioma (3 botones). Devuelve el contenedor; se puede insertar donde convenga. */
export function languageSwitcher({ id, compact = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'lang-switch' + (compact ? ' lang-switch--compact' : '');
  wrap.setAttribute('role', 'group'); if (id) wrap.id = id;
  const paint = () => {
    wrap.setAttribute('aria-label', t('lang.label'));
    wrap.querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)); b.title = t('lang.switchTo', { lang: langInfo(b.dataset.lang).name }); });
  };
  for (const l of LANGS) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.lang = l.code; b.lang = l.tag; b.textContent = l.short;
    b.setAttribute('aria-label', l.name);
    b.addEventListener('click', () => setLang(l.code));
    wrap.append(b);
  }
  paint(); onLangChange(paint);
  return wrap;
}

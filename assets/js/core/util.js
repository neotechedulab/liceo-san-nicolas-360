// Utilidades compartidas. Todo contenido dinámico se inserta como TEXTO (textContent), nunca como HTML.
import { isSafeUrl } from './validate.js';

/** Crea un elemento. attrs: class, text, dataset, aria-*, on*: handlers. children: nodos o strings (se insertan como texto). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'href' || k === 'src') { if (isSafeUrl(v)) el.setAttribute(k, v); }
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

/** Icono Lucide desde el sprite local. */
export function icon(name, size = 20, cls = 'ico') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', cls); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', new URL(`../../icons/lucide-sprite.svg#i-${name}`, import.meta.url).href);
  svg.append(use);
  return svg;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];

export async function loadJSON(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`No se pudo cargar ${path} (HTTP ${r.status})`);
  const text = await r.text();
  if (text.charCodeAt(0) === 0xFEFF) throw new Error(`${path} contiene BOM`);
  return JSON.parse(text);
}

export function prefersReducedMotion() {
  const pref = localStorage_get('lsn360.reducedMotion');
  if (pref === '1') return true;
  if (pref === '0') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// localStorage tolerante a fallos (modo privado, bloqueado, etc.)
export function localStorage_get(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function localStorage_set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin persistencia */ } }

/** Texto de uso en el sprite de iconos para hotspot por tipo */
export const HS_ICON = { nav: 'chevron-up', info: 'info', edu: 'lightbulb', media: 'image', equip: 'info' };
export const HS_LABEL = { nav: 'Navegación', info: 'Información', edu: 'Educativo', media: 'Multimedia', equip: 'Equipo tecnológico' };

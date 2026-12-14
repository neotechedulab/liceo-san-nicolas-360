// Diagnóstico explícito del motor panorámico. Nunca se muestra una foto plana como si fuera un tour 360°:
// si el visor esférico falla, se informa la causa y se ofrece (rotulada) la alternativa textual.
import { h } from './util.js';
import { t } from './i18n.js';

const D = (code, vars) => ({ code, title: t(`diag.${code}.title`), detail: t(`diag.${code}.detail`, vars), hint: t(`diag.${code}.hint`) });

/** Clasifica un mensaje de error del motor en un código de diagnóstico (los mensajes internos están en español; la salida, en el idioma activo). */
export function classifyError(msg = '', ctx = {}) {
  const m = String(msg);
  const file = ctx.file ? ` «${ctx.file}»` : '';
  if (ctx.noWebGL || /webgl/i.test(m) && /not support|no soporta|no admite|unavailable/i.test(m)) return D('WEBGL');
  if (ctx.noPannellum || /pannellum no se carg|dependenc/i.test(m)) return D('DEPENDENCIA');
  if (/no terminó de cargar/i.test(m)) return D('CARGA_INCOMPLETA', { file });
  if (/could not be accessed|404|not found|no se encontr|cors|failed to fetch|network/i.test(m) || ctx.status === 404) return D('PANORAMA_NO_ENCONTRADA', { file });
  if (/too big|texture|max.?texture|out of memory|memoria/i.test(m)) return D('TEXTURA');
  if (/equirectangular|aspect|incompatible|unsupported image|decode|invalid image|not a valid/i.test(m)) return D('IMAGEN_INCOMPATIBLE');
  return { ...D('INICIALIZACION'), detail: m || t('diag.INICIALIZACION.unknown') };
}

/** Muestra el panel de diagnóstico dentro del contenedor y devuelve el diagnóstico. */
export function showDiagnostic(host, diag, { onText } = {}) {
  host.querySelector('.diag')?.remove();
  const panel = h('div', { class: 'diag', role: 'alert', 'data-diag': diag.code },
    h('h2', { text: diag.title }),
    h('p', { text: diag.detail }),
    h('p', { class: 'diag__hint', text: diag.hint }),
    h('p', { class: 'diag__code', text: t('diag.code', { code: diag.code }) }),
    onText ? h('button', { type: 'button', class: 'diag__btn', onclick: onText }, t('diag.open-text')) : null);
  host.append(panel);
  return diag;
}

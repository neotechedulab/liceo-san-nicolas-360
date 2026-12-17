import { h, icon, qs, qsa, localStorage_get, localStorage_set, prefersReducedMotion, loadJSON } from '../core/util.js';
import { t, has, getLang, langInfo, onLangChange, languageSwitcher, plural } from '../core/i18n.js';
import { loadModel, pickQuality } from '../core/data.js';
import { detectCapabilities } from '../core/xr-detect.js';
import { PanoViewer } from '../tour/viewer.js';
import { MiniMap } from '../tour/map.js';
import { isSafeUrl } from '../core/validate.js';
import { classifyError, showDiagnostic } from '../core/diagnostics.js';
import { EquipmentUI } from '../tour/equipment.js';
import { AmbientAudio } from '../tour/ambient.js';

const zone = c => has(`zone.${c}`) ? t(`zone.${c}`) : c;
const params = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);

// Iconos de la maqueta estática
qsa('i[data-icon]').forEach(i => i.replaceWith(icon(i.dataset.icon, Number(i.dataset.size) || 22)));

const state = { model: null, viewer: null, caps: null, map: null, guide: { on: false, i: 0 }, narrate: false, filter: 'all', quality: '4096', rotating: false, equip: null };

function toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms); }
function announce(msg) { const l = $('live'); l.textContent = ''; setTimeout(() => { l.textContent = msg; }, 50); }

// ---------- Narración (Web Speech API) ----------
function speak(text) {
  if (!('speechSynthesis' in window)) { toast(t('tj.no-speech')); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices(), tag = langInfo().tag.toLowerCase(), lg = getLang();
  const v = voices.find(x => x.lang.toLowerCase().replace('_', '-') === tag) || voices.find(x => x.lang.toLowerCase().startsWith(lg));
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = langInfo().tag;
  duckWhileSpeaking(u);
  speechSynthesis.speak(u);
}
/** Baja la música ambiental mientras habla la narración y la restaura al terminar o cancelarse. */
function duckWhileSpeaking(u) { const on = v => () => state.amb?.duck(v); u.onstart = on(true); u.onend = on(false); u.onerror = on(false); }
const sceneSpeech = s => `${s.name}. ${s.altText || s.description}`;
const speechOK = () => 'speechSynthesis' in window;
/** Pronunciación opcional en francés (Web Speech fr-FR). Nunca se inicia sola; siempre hay texto y se puede detener. */
function speakFrench(text) {
  if (!speechOK()) { toast(t('tj.no-speech')); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = speechSynthesis.getVoices().find(x => /^fr[-_]FR$/i.test(x.lang)) || speechSynthesis.getVoices().find(x => /^fr/i.test(x.lang));
  if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = 'fr-FR'; toast(t('fr.no-voice')); }
  u.rate = 0.85;
  duckWhileSpeaking(u);
  speechSynthesis.speak(u);
}

// ---------- Diálogos ----------
function openDialog(d) { if (!d.open) d.showModal(); }
qsa('dialog.dlg').forEach(d => {
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  qsa('[data-dclose]', d).forEach(b => b.addEventListener('click', () => d.close()));
});

function showHotspot(hs) {
  if (hs.type === 'equip') { state.equip.open(hs.equipment, { hs }); return; }
  fillInfo(hs); openDialog($('dlg-info'));
}
/** Rellena el diálogo de información (también se vuelve a llamar al cambiar de idioma con el diálogo abierto). */
function fillInfo(hs) {
  state.openHs = hs;
  const m = state.model;
  $('dlg-info-kind').textContent = t(`hs.${hs.type}`);
  $('dlg-info-title').textContent = hs.title;
  const body = $('dlg-info-body'); body.replaceChildren(h('p', { text: hs.description }));
  if (hs.type === 'edu') {
    if (hs.equipment) body.append(h('h3', { text: t('tj.observed') }), h('p', {}, hs.equipment, ' ', h('span', { class: 'chip ' + (hs.validation === 'photo-supported' ? 'chip--ok' : 'chip--warn'), text: hs.validation === 'photo-supported' ? t('tj.photo-supported') : t('tj.to-confirm') })));
    const topic = hs.topic && m.frances?.topics.find(x => x.id === hs.topic);
    if (topic) body.append(...topicCard(topic, hs));
    for (const cid of hs.concepts ?? []) {
      const c = m.industria.concepts.find(x => x.id === cid); if (!c) continue;
      body.append(h('h3', {}, c.title), h('div', { class: 'three' },
        h('div', {}, h('h4', { text: t('tj.what') }), h('p', { text: c.que })),
        h('div', {}, h('h4', { text: t('tj.how') }), h('p', { text: c.como })),
        h('div', {}, h('h4', { text: t('tj.apply') }), h('p', { text: c.educacion }), h('span', { class: 'tag-ped', text: t('tj.ped-example') }))));
    }
    if (hs.concepts?.length) body.append(h('p', { style: 'margin-top:1.4rem' }, h('a', { class: 'btn', href: 'industria-4-0.html' }, t('tj.see-all'), icon('arrow-right', 18))));
  }
  for (const l of hs.links ?? []) if (isSafeUrl(l.url)) body.append(h('p', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.label || l.url })));
}

/** Tarjeta cultural de un hotspot de la Sala de Francés (contexto, uso educativo, vocabulario y estado de validación). */
function topicCard(topic, hs) {
  const speakBtn = fr => h('button', { type: 'button', class: 'btn-lite', 'aria-label': t('fr.listen-word', { word: fr }), onclick: () => speakFrench(fr) }, icon('volume-2', 14), ' ', t('fr.listen'));
  return [
    h('h3', { text: topic.title }),
    h('p', { text: topic.culturalContext }),
    h('h4', { text: t('tj.edu-use') }), h('p', { text: topic.educationalUse }),
    h('h4', { text: t('tj.vocab') }),
    h('ul', { class: 'fx-list fr-vocab' }, ...topic.vocabulary.map(v => h('li', {}, h('b', { lang: 'fr', text: v.fr }), ' — ', v.text, ' ', speechOK() ? speakBtn(v.fr) : null))),
    h('p', { class: 'field-note' }, h('b', { text: t('tj.source') }), ' ', topic.source),
    h('span', { class: 'chip ' + (hs.validation === 'photo-supported' ? 'chip--ok' : 'chip--warn'), text: hs.validation === 'photo-supported' ? t('tj.photo-supported') : t('tj.to-confirm') }),
    h('p', { class: 'field-note', text: t('tj.fr-review') })
  ];
}

// ---------- Escenas ----------
function updateChrome(id) {
  const m = state.model, s = m.byId.get(id); if (!s) return;
  try { state.amb?.onScene(id); } catch (e) { console.debug('audio ambiental', e); }
  const idx = m.scenes.indexOf(s);
  $('scene-title').textContent = s.name;
  $('scene-zone').textContent = zone(s.category);
  document.title = `${s.name} · ${t('tour.liceo-san-nicolas-360')}`;
  $('d-pos').textContent = `${idx + 1} / ${m.scenes.length}`;
  $('prov-chip').hidden = s.validation?.status === 'validated';
  state.map?.setCurrent(id);
  qsa('.scene-item').forEach(b => b.setAttribute('aria-current', String(b.dataset.id === id)));
  renderHere(id);
  updateCta(id);
  const u = new URL(location.href); u.searchParams.set('scene', id); u.searchParams.delete('yaw'); u.searchParams.delete('pitch');
  history.replaceState(null, '', u);
  announce(t('tj.announce-scene', { i: idx + 1, n: m.scenes.length, name: s.name, desc: s.description }));
  if (state.narrate) speak(sceneSpeech(s));
  updateGuide();
}

function updateCta(id) {
  const cta = $('eq-cta'); if (!cta) return;
  cta.hidden = !(state.model.hotspotsOf(id).some(x => x.type === 'equip') && state.model.equipById.size);
}

function goTo(id, view) { if (id === state.viewer.current && !view) return; state.viewer.goTo(id, view); }
function step(dir) { const m = state.model, i = m.scenes.findIndex(s => s.id === state.viewer.current); const n = m.scenes[i + dir]; if (n) goTo(n.id); else toast(dir > 0 ? t('tj.last-scene') : t('tj.first-scene')); }

function buildSceneList() {
  const m = state.model;
  const cats = ['all', ...new Set(m.scenes.map(s => s.category))];
  const f = $('filters');
  f.replaceChildren(...cats.map(c => h('button', { type: 'button', 'aria-pressed': String(c === state.filter), dataset: { c }, text: c === 'all' ? t('tj.all') : zone(c), onclick: () => { state.filter = c; qsa('button', f).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === c))); renderSceneList(); } })));
  renderSceneList();
}
function renderSceneList() {
  const m = state.model;
  $('scene-list').replaceChildren(...m.scenes.map((s, i) => [s, i]).filter(([s]) => state.filter === 'all' || s.category === state.filter).map(([s, i]) =>
    h('li', {}, h('button', { class: 'scene-item', type: 'button', dataset: { id: s.id }, 'aria-current': String(s.id === state.viewer?.current), onclick: () => { goTo(s.id); if (matchMedia('(max-width:700px)').matches) closePanel('p-scenes'); } },
      h('img', { src: s.thumbnail, alt: '', loading: 'lazy', width: 96, height: 54 }),
      h('div', {}, h('b', {}, h('span', { class: 'n', text: String(i + 1).padStart(2, '0') }), s.name), h('span', { text: zone(s.category) }))))));
}
function renderHere(id) {
  let box = $('here'); const body = qs('#p-scenes .panel__body');
  if (!box) { box = h('section', { id: 'here', 'aria-label': t('tj.scene-points'), style: 'margin-bottom:1rem' }); body.prepend(box); }
  const list = state.model.hotspotsOf(id);
  box.replaceChildren(h('h3', { style: 'font-size:.74rem;letter-spacing:.14em;text-transform:uppercase;color:var(--yellow);margin:0 0 .5rem', text: t('tj.here') }),
    h('ul', { class: 'scene-list' }, ...list.map(hs => h('li', {}, h('button', { class: 'scene-item', type: 'button', style: 'grid-template-columns:1fr;padding:.6rem .8rem', onclick: () => { if (hs.type === 'equip') { state.equip.focusHotspot(hs); return; } state.viewer.lookAt(hs.pitch, hs.yaw); if (hs.type !== 'nav') showHotspot(hs); else goTo(hs.target); } },
      h('div', {}, h('b', { text: hs.type === 'nav' ? (state.model.byId.get(hs.target)?.name ?? hs.title) : (hs.type === 'equip' ? (state.model.equipById.get(hs.equipment)?.name ?? hs.title) : hs.title) }), h('span', { text: t(`hs.${hs.type}`) })))))));
}

// ---------- Paneles ----------
const panels = ['p-scenes', 'p-a11y', 'p-equip', 'p-fr'];
const PANEL_BTN = { 'p-scenes': 'b-scenes', 'p-a11y': 'b-a11y', 'p-equip': 'b-equip', 'p-fr': 'b-fr' };
function openPanel(id) { state.equip?.close({ restoreFocus: false }); panels.filter(p => p !== id).forEach(closePanel); const p = $(id); p.classList.add('open'); $(PANEL_BTN[id]).setAttribute('aria-expanded', 'true'); p.querySelector('.xbtn, button')?.focus({ preventScroll: true }); }
function closePanel(id) { const p = $(id); if (!p.classList.contains('open')) return; p.classList.remove('open'); $(PANEL_BTN[id]).setAttribute('aria-expanded', 'false'); }
function togglePanel(id) { $(id).classList.contains('open') ? (closePanel(id), $(PANEL_BTN[id]).focus()) : openPanel(id); }
qsa('[data-close]').forEach(b => b.addEventListener('click', () => { closePanel(b.dataset.close); $(PANEL_BTN[b.dataset.close]).focus(); }));

// ---------- Guía ----------
function steps() { return state.model.config.tour.guidedRoute.steps.filter(s => state.model.byId.has(s.scene)); }
function setGuide(on, i = 0) {
  state.guide.on = on; state.guide.i = i;
  $('guide').classList.toggle('on', on); $('b-guide').setAttribute('aria-pressed', String(on));
  if (!on) { state.viewer.setNextTarget(null); $('arrow-l').classList.remove('show'); $('arrow-r').classList.remove('show'); }
  else { const st = steps()[i]; if (st) goTo(st.scene); }
  updateGuide();
}
function updateGuide() {
  if (!state.guide.on) return;
  const st = steps(), cur = state.viewer.current;
  const idx = st.findIndex(x => x.scene === cur);
  if (idx >= 0) state.guide.i = idx;
  const i = state.guide.i, s = st[i];
  $('guide-step').textContent = t('tj.guide-step', { i: i + 1, n: st.length });
  $('guide-text').textContent = idx >= 0 ? s.text : t('tj.off-route');
  $('guide-bar').style.width = `${((i + 1) / st.length) * 100}%`;
  $('g-prev').disabled = i === 0; $('g-next').disabled = i >= st.length - 1;
  const nxt = st[i + 1];
  const hs = nxt && idx >= 0 ? state.model.hotspotsOf(cur).find(x => x.type === 'nav' && x.target === nxt.scene) : null;
  state._guideHs = hs ?? null;
  state.viewer.setNextTarget(hs?.id ?? null);
}
$('g-next').addEventListener('click', () => { const st = steps(); const i = Math.min(st.length - 1, state.guide.i + 1); goTo(st[i].scene); });
$('g-prev').addEventListener('click', () => { const st = steps(); const i = Math.max(0, state.guide.i - 1); goTo(st[i].scene); });
$('g-exit').addEventListener('click', () => setGuide(false));
$('b-guide').addEventListener('click', () => state.guide.on ? setGuide(false) : setGuide(true, 0));
setInterval(() => { // indicador de dirección sin mover la cámara a la fuerza
  const L = $('arrow-l'), R = $('arrow-r'); if (!state.guide.on || !state._guideHs || !state.viewer?.viewer) { L.classList.remove('show'); R.classList.remove('show'); return; }
  const d = state.viewer.yawDiff(state._guideHs.yaw), lim = state.viewer.hfov / 2 - 6;
  L.classList.toggle('show', d < -lim); R.classList.toggle('show', d > lim);
}, 250);

// ---------- Accesibilidad ----------
function applyTextScale(v) { document.documentElement.setAttribute('data-text-scale', v); localStorage_set('lsn360.textScale', v); qsa('#seg-text button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v)))); }
function buildA11y(relabelOnly = false) {
  const steps = state.model.config.accessibility.textScaleSteps;
  const cur = localStorage_get('lsn360.textScale') || '100';
  $('seg-text').replaceChildren(...steps.map(v => h('button', { type: 'button', dataset: { v }, 'aria-pressed': String(String(v) === cur), 'aria-label': t('tj.text-pct', { v }), text: `${v}%`, onclick: () => applyTextScale(v) })));
  if (relabelOnly) return;
  const sw = (id, on, fn) => { const b = $(id); b.setAttribute('aria-checked', String(on)); b.addEventListener('click', () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); fn(v); }); };
  sw('sw-rm', prefersReducedMotion(), v => { localStorage_set('lsn360.reducedMotion', v ? '1' : '0'); document.documentElement.classList.toggle('reduced-motion', v); state.viewer.reduced = v; try { const c = state.viewer.viewer.getConfig(); c.sceneFadeDuration = v ? 0 : state.model.config.viewer.fadeDurationMs; } catch { /* sin efecto */ } if (v && state.rotating) toggleRotate(false); toast(v ? t('tj.rm-on') : t('tj.rm-off')); });
  sw('sw-hc', localStorage_get('lsn360.hc') === '1', v => { localStorage_set('lsn360.hc', v ? '1' : '0'); document.documentElement.classList.toggle('hc', v); });
  if (localStorage_get('lsn360.hc') === '1') document.documentElement.classList.add('hc');
  sw('sw-nar', false, v => { state.narrate = v; if (v) speak(sceneSpeech(state.model.byId.get(state.viewer.current))); else speechSynthesis?.cancel(); });
  $('b-read').addEventListener('click', () => speak(sceneSpeech(state.model.byId.get(state.viewer.current))));
  if (!('speechSynthesis' in window)) { $('sw-nar').disabled = true; $('b-read').disabled = true; $('nar-note').textContent = t('tj.no-speech-note'); }
}

// ---------- Versión textual ----------
function buildText() {
  const m = state.model;
  $('tx-list').replaceChildren(...m.scenes.map((s, i) => {
    const conns = m.neighbors(s.id).map(id => h('button', { type: 'button', onclick: () => { $('dlg-text').close(); goTo(id); }, text: t('tj.goto', { name: m.byId.get(id).name }) }));
    const pts = m.hotspotsOf(s.id).filter(x => x.type !== 'nav');
    return h('li', { class: 'tx-item' }, h('img', { src: s.thumbnail, alt: s.altText, loading: 'lazy', width: 320, height: 180 }),
      h('div', {}, h('h3', {}, `${i + 1}. ${s.name}`), h('p', { text: s.altText }),
        pts.length ? h('p', {}, h('strong', { text: t('tj.poi') }), pts.map(x => x.title).join(' · ')) : null,
        h('div', { class: 'links' }, h('button', { type: 'button', onclick: () => { $('dlg-text').close(); goTo(s.id); }, text: t('tj.view360') }), conns)));
  }));
}

// ---------- Controles ----------
function toggleRotate(on = !state.rotating) { state.rotating = state.viewer.toggleAutorotate(on); $('b-rotate').setAttribute('aria-pressed', String(state.rotating)); if (on && !state.rotating) toast(t('tj.rotate-off')); }
function fullscreen() {
  const app = $('app'), isFs = document.fullscreenElement || document.webkitFullscreenElement;
  if (isFs) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  else if (app.requestFullscreen || app.webkitRequestFullscreen) (app.requestFullscreen || app.webkitRequestFullscreen).call(app);
  else toast(t('tj.fs-unsupported'));
}
document.addEventListener('fullscreenchange', () => { $('b-full').setAttribute('aria-pressed', String(!!document.fullscreenElement)); state.viewer?.resize(); });

function bindControls() {
  $('b-home').addEventListener('click', () => goTo(state.model.config.tour.startScene));
  $('b-scenes').addEventListener('click', () => togglePanel('p-scenes'));
  $('b-a11y').addEventListener('click', () => togglePanel('p-a11y'));
  $('b-equip').addEventListener('click', () => togglePanel('p-equip'));
  $('b-fr').addEventListener('click', () => togglePanel('p-fr'));
  $('eq-cta').addEventListener('click', () => openPanel('p-equip'));
  $('b-map').addEventListener('click', () => { const c = $('mapcard'); const hide = !c.classList.contains('hidden'); c.classList.toggle('hidden', hide); $('b-map').setAttribute('aria-pressed', String(!hide)); });
  // Teléfonos: con 27 escenas el mapa ocupa casi media pantalla y tapa los puntos centrales; arranca oculto (se abre con el botón o con «M»).
  if (matchMedia('(max-width: 600px)').matches) { $('mapcard').classList.add('hidden'); $('b-map').setAttribute('aria-pressed', 'false'); }
  $('b-rotate').addEventListener('click', () => toggleRotate());
  $('b-full').addEventListener('click', fullscreen);
  $('b-text').addEventListener('click', () => openDialog($('dlg-text')));
  $('b-help').addEventListener('click', () => openDialog($('dlg-help')));
  $('d-prev').addEventListener('click', () => step(-1)); $('d-next').addEventListener('click', () => step(1));
  $('d-zin').addEventListener('click', () => state.viewer.zoom(-10)); $('d-zout').addEventListener('click', () => state.viewer.zoom(10));
  $('q-start').addEventListener('click', () => goTo(state.model.config.tour.startScene));
  $('q-ind').addEventListener('click', () => goTo(state.model.config.tour.industriaEntryScene));
  const gyro = $('b-gyro');
  if (state.caps.touch && state.caps.deviceOrientation) {
    gyro.hidden = false;
    gyro.addEventListener('click', async () => { const on = await state.viewer.toggleGyro(); gyro.setAttribute('aria-pressed', String(on)); toast(on ? t('tj.gyro-on') : t('tj.gyro-off')); });
  }
  const vr = $('b-vr');
  const vrStatus = () => { $('vr-status').textContent = state.caps.immersiveVR ? t('tj.vr-immersive') : (state.caps.webxr ? t('tj.vr-no-immersive') : t('tj.vr-none')); };
  vrStatus(); onLangChange(vrStatus);
  if (state.caps.immersiveVR) vr.addEventListener('click', () => { location.href = `xr.html?scene=${encodeURIComponent(state.viewer.current)}`; });
  else { vr.setAttribute('aria-disabled', 'true'); vr.classList.add('is-disabled'); vr.addEventListener('click', () => { openDialog($('dlg-help')); }); vr.dataset.i18n = 'tj.vr-unavailable'; vr.querySelector('.tip').dataset.i18n = 'tj.vr-unavailable'; vr.querySelector('.tip').textContent = t('tj.vr-unavailable'); }

  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (state.equip?.isOpen) { state.equip.close(); return; } panels.forEach(closePanel); return; }
    if (document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    const map = { '[': () => step(-1), ']': () => step(1), e: () => togglePanel('p-scenes'), c: () => togglePanel('p-equip'), l: () => togglePanel('p-fr'), m: () => $('b-map').click(), g: () => $('b-guide').click(), r: () => toggleRotate(), f: fullscreen, t: () => $('b-text').click(), h: () => $('b-home').click(), '?': () => $('b-help').click() };
    if (map[k]) { e.preventDefault(); map[k](); }
  });
}

// ---------- Descubre el francés (cápsulas) ----------
function buildFrench() {
  const f = state.model.frances; if (!f) return;
  const body = qs('#p-fr .panel__body');
  const cards = f.capsules.map(c => h('article', { class: 'fr-card' },
    h('h3', { lang: 'fr', text: c.fr }),
    h('p', { class: 'fr-ipa' }, h('span', { class: 'sr-only', text: t('fr.pron') + ' ' }), h('span', { text: c.ipa })),
    h('p', { class: 'fr-meaning', text: c.meaning }),
    h('p', { class: 'field-note', text: c.usage }),
    h('p', { class: 'fr-ex' }, h('i', { lang: 'fr', text: c.example.fr }), ' — ', c.example.text),
    speechOK() ? h('div', { class: 'fr-btns' },
      h('button', { type: 'button', class: 'btn-lite', 'aria-label': t('fr.listen-word', { word: c.fr }), onclick: () => speakFrench(c.fr) }, icon('volume-2', 14), ' ', t('fr.listen')),
      h('button', { type: 'button', class: 'btn-lite', onclick: () => speechSynthesis.cancel() }, icon('x', 14), ' ', t('fr.stop'))) : null));
  body.replaceChildren(
    h('p', { class: 'field-note', style: 'margin-top:0', text: t('fr.intro') }),
    h('p', { class: 'field-note', text: f.sala.institutionalNote }),
    h('div', { class: 'fr-grid' }, ...cards),
    h('p', { class: 'field-note', text: speechOK() ? t('fr.audio-note') : t('fr.no-audio') }),
    h('p', { class: 'field-note', text: f.sala.validationNote }));
}

// ---------- Idioma ----------
function mountLanguage() {
  const bar = $('toolbar');
  if (!bar.querySelector('.lang-switch')) bar.append(h('span', { class: 'sep', 'aria-hidden': 'true' }), languageSwitcher({ id: 'lang-tour', compact: true }));
  const eqBody = qs('#p-equip .panel__body'); if (eqBody && !eqBody.querySelector('.lang-switch')) eqBody.prepend(languageSwitcher({ compact: true }));
  onLangChange(() => { try { refreshLanguage(); } catch (e) { console.error('refreshLanguage', e); } });
}
/** Reescribe en el mismo lugar todo lo que depende del idioma, sin recargar ni mover la cámara, la escena ni el progreso. */
function refreshLanguage() {
  if (speechOK()) { speechSynthesis.cancel(); state.amb?.duck(false); }
  const cur = state.viewer?.current ?? state.model.config.tour.startScene, s = state.model.byId.get(cur), m = state.model;
  if (s) {
    $('scene-title').textContent = s.name; $('scene-zone').textContent = zone(s.category);
    document.title = `${s.name} · ${t('tour.liceo-san-nicolas-360')}`;
    $('d-pos').textContent = `${m.scenes.indexOf(s) + 1} / ${m.scenes.length}`;
    renderHere(cur);
  }
  $('map-count').textContent = plural(m.scenes.length, 'tj.scenes-count');
  state.map?.relabel();
  buildSceneList(); buildText(); buildFrench(); buildA11y(true);
  state.viewer?.relabel();
  state.equip?.relabel();
  updateGuide();
  if ($('dlg-info').open && state.openHs) fillInfo(state.openHs);
  announce(t('tj.lang-changed', { lang: langInfo().name }));
}

// ---------- Arranque ----------
async function main() {
  const { model, validation } = await loadModel();
  state.model = model; state.caps = await detectCapabilities();
  if (!validation.ok) console.warn('Errores de validación:', validation.errors);
  state.quality = pickQuality(model.config);
  state.amb = new AmbientAudio({ model, host: $('app'), data: await loadJSON('data/audio.json').catch(() => null) });
  buildA11y();
  const startId = model.byId.has(params.get('scene')) ? params.get('scene') : model.config.tour.startScene;
  $('map-count').textContent = plural(model.scenes.length, 'tj.scenes-count');

  if (!state.caps.webgl) { // sin WebGL: versión textual
    $('loader').classList.add('hide'); buildText(); buildSceneList(); bindControls();
    $('app').dataset.state = 'error'; window.__tour = state;
    showDiagnostic($('app'), classifyError('', { noWebGL: true }), { onText: () => openDialog($('dlg-text')) }); return;
  }
  state.viewer = new PanoViewer({
    container: $('pano'), model, quality: state.quality, reduced: prefersReducedMotion(),
    onScene: id => updateChrome(id), onHotspot: hs => hs.type === 'nav' ? goTo(hs.target) : showHotspot(hs),
    onError: msg => {
      console.error('Visor:', msg);
      const cur = state.viewer?.current && state.model.byId.get(state.viewer.current);
      const d = classifyError(msg, { noPannellum: !window.pannellum, file: cur ? state.model.panorama(cur, state.quality) : '' });
      $('loader').classList.add('hide'); $('app').dataset.state = 'error';
      showDiagnostic($('app'), d, { onText: () => openDialog($('dlg-text')) }); announce(`${d.title}. ${d.detail}`);
    }
  });
  state.viewer.onLoaded = () => { $('loader').classList.add('hide'); $('app').dataset.state = 'ready'; state.viewer.setNextTarget(state._guideHs?.id ?? null); state.equip?.onSceneLoaded(state.viewer.current); };
  state.map = new MiniMap($('map-host'), model, { onSelect: id => goTo(id), industriaId: model.config.tour.industriaEntryScene });
  state.equip = new EquipmentUI({ model, getViewer: () => state.viewer, goToScene: id => goTo(id), closePanels: () => panels.forEach(closePanel), openCatalogPanel: () => openPanel('p-equip'), toast, announce, isReduced: () => state.viewer.reduced });
  state.equip.buildCatalog();
  buildSceneList(); buildText(); bindControls(); buildFrench();
  mountLanguage();
  const yaw = parseFloat(params.get('yaw')), pitch = parseFloat(params.get('pitch'));
  state.viewer.start(startId, Number.isFinite(yaw) && Number.isFinite(pitch) ? { yaw, pitch } : null);
  if (params.get('modo') === 'guiado') setGuide(true, 0);
  if (params.get('modo') === 'texto') openDialog($('dlg-text'));
  window.__tour = state; // útil para pruebas automatizadas
}
main().catch(e => { console.error(e); $('loader').classList.add('hide'); $('app').dataset.state = 'error'; showDiagnostic($('app'), classifyError(`Error de inicialización: ${e.message ?? e}`)); });

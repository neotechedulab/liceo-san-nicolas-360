// Controlador reutilizable de audio ambiental por zonas (v1.2.2).
// Lee data/audio.json. Una zona = ambiente asociado a un grupo de escenas (campo `groupField`, p. ej. "space" = sala-frances).
// Nunca depende del número de escena: usa identificadores estables. Una sola instancia de reproducción a la vez.
import { h, icon } from '../core/util.js';
import { t, onLangChange } from '../core/i18n.js';

const clamp01 = v => Math.min(1, Math.max(0, v));

export class AmbientAudio {
  /** @param {{model:object, data:object, host:HTMLElement}} o */
  constructor({ model, data, host }) {
    this.model = model; this.host = host;
    const pre = data?.preferences?.storagePrefix ?? 'lsn360.amb.';
    this.pre = pre; this.duckFactor = data?.preferences?.duckFactor ?? 0.25;
    this.ambients = (data?.ambients ?? []).filter(a => a.enabled && a.src);
    this.defaultVolume = data?.preferences?.volume ?? 0.35;
    this.volume = clamp01(parseFloat(this._get('volume')) || this.defaultVolume);
    this.muted = this._get('muted') === '1';
    this.optOut = this._get('optout') === '1';     // el visitante pausó/desactivó: no se inicia sola
    this.minimized = this._get('min') === '1';
    this.audio = null; this.active = null; this.zone = null; this.ducked = false; this.ramp = 0; this._fade = 0; this.blocked = false; this.failed = new Set();
    this.ui = null;
    if (this.ambients.length) { this._build(); onLangChange(() => this._relabel()); }
  }

  _get(k) { try { return localStorage.getItem(this.pre + k); } catch { return null; } }
  _set(k, v) { try { localStorage.setItem(this.pre + k, v); } catch { /* sin almacenamiento */ } }

  /** Ambiente que corresponde a una escena (por grupo), o null. */
  zoneOf(sceneId) {
    const s = this.model.byId.get(sceneId); if (!s) return null;
    return this.ambients.find(a => !this.failed.has(a.id) && s[a.groupField ?? 'space'] === a.sceneGroup) ?? null;
  }

  /** Llamar en cada cambio de escena. */
  onScene(sceneId) {
    if (!this.ambients.length) return;
    const z = this.zoneOf(sceneId);
    if (!z) { this._leave(); return; }
    this.zone = z; this._relabel(); this._show(true);
    if (this.active === z) return;                      // misma zona: sigue sonando, no se reinicia
    if (this._leaving === z) { this._leaving = null; this.active = z; this._rampTo(1, z.fadeInMs ?? 1500); return; } // volvió durante el fundido de salida
    if (sceneId === z.entryScene && !this.optOut) this._start(z);
    else this._syncUi();
  }

  // ---------- reproducción ----------
  _element(z) {
    if (!this.audio || this.audio._zone !== z.id) {
      this._kill();
      const a = new Audio(); a.preload = 'none'; a.loop = z.loop !== false; a._zone = z.id; a.volume = 0; a.muted = this.muted;
      a.addEventListener('error', () => this._unavailable(z));
      a.addEventListener('play', () => this._syncUi()); a.addEventListener('pause', () => this._syncUi());
      this.audio = a;
    }
    return this.audio;
  }
  _kill() { if (this.audio) { try { this.audio.pause(); } catch { /* */ } this.audio.removeAttribute('src'); this.audio = null; } cancelAnimationFrame(this._fade); }
  _unavailable(z) { this.failed.add(z.id); this._kill(); this.active = null; this._show(false); }

  async _start(z, userGesture = false) {
    const a = this._element(z);
    if (!a.src) a.src = new URL(z.src, document.baseURI).href;
    this.active = z; this.blocked = false; this.ramp = a.paused ? 0 : this.ramp; this._apply();
    try { await a.play(); this._rampTo(1, z.fadeInMs ?? 1500); }
    catch (e) {
      if (this.active !== z) return;
      if (e?.name === 'NotAllowedError') { this.blocked = true; this.active = null; }       // autoplay bloqueado: se ofrece el botón
      else if (e?.name !== 'AbortError') this._unavailable(z);
    }
    this._syncUi();
  }
  _leave() {
    this._show(false);
    if (!this.active || !this.audio) { this.active = null; this.blocked = false; return; }
    const z = this.active, a = this.audio; this._leaving = z; this.active = null;
    this._rampTo(0, z.fadeOutMs ?? 1500, () => { if (this._leaving === z) { this._leaving = null; try { a.pause(); a.currentTime = 0; } catch { /* */ } } });
  }
  _rampTo(target, ms, done) {
    cancelAnimationFrame(this._fade);
    const from = this.ramp, t0 = performance.now();
    const step = now => {
      const k = ms <= 0 ? 1 : Math.min(1, (now - t0) / ms); this.ramp = from + (target - from) * k; this._apply();
      if (k < 1) this._fade = requestAnimationFrame(step); else done?.();
    };
    this._fade = requestAnimationFrame(step);
  }
  _apply() { if (this.audio) this.audio.volume = clamp01(this.volume * this.ramp * (this.ducked ? this.duckFactor : 1)); }

  /** Baja la música mientras habla la narración (Web Speech) y la restaura al terminar. */
  duck(on) { this.ducked = !!on; this._apply(); }

  // ---------- acciones del visitante ----------
  toggle() {
    const z = this.zone; if (!z) return;
    const playing = this.audio && !this.audio.paused && this.active === z;
    if (playing) { this.optOut = true; this._set('optout', '1'); this._rampTo(0, 400, () => { this.audio?.pause(); }); this.active = null; }
    else { this.optOut = false; this._set('optout', '0'); this._leaving = null; this._start(z, true); }
    this._syncUi();
  }
  setMuted(m) { this.muted = m; this._set('muted', m ? '1' : '0'); if (this.audio) this.audio.muted = m; this._syncUi(); }
  setVolume(v) { this.volume = clamp01(v); this._set('volume', String(this.volume)); if (this.volume > 0 && this.muted) this.setMuted(false); this._apply(); this._syncUi(); }
  setMinimized(m) { this.minimized = m; this._set('min', m ? '1' : '0'); this._syncUi(); }

  // ---------- interfaz ----------
  _build() {
    const u = this.ui = {};
    u.root = h('section', { class: 'glass amb', id: 'amb', hidden: '', role: 'group' });
    u.mini = h('button', { type: 'button', class: 'tbtn amb__mini', onclick: () => this.setMinimized(false) }, icon('music', 20));
    u.play = h('button', { type: 'button', class: 'tbtn amb__play', onclick: () => this.toggle() });
    u.mute = h('button', { type: 'button', class: 'tbtn amb__mute', onclick: () => this.setMuted(!this.muted) });
    u.vol = h('input', { type: 'range', class: 'amb__vol', min: '0', max: '100', step: '5', oninput: e => this.setVolume(e.target.value / 100) });
    u.min = h('button', { type: 'button', class: 'tbtn amb__hide', onclick: () => this.setMinimized(true) }, icon('chevron-down', 18));
    u.label = h('span', { class: 'amb__label' });
    u.bars = h('span', { class: 'amb__bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    u.enable = h('button', { type: 'button', class: 'btn amb__enable', onclick: () => { const z = this.zone; if (z) { this.optOut = false; this._set('optout', '0'); this._start(z, true); } } });
    u.panel = h('div', { class: 'amb__panel' }, u.bars, u.label, u.play, u.mute, u.vol, u.min);
    u.credit = h('span', { class: 'amb__credit' });
    u.root.append(u.credit, u.panel, u.mini, u.enable);
    this.host.append(u.root); this._relabel();
  }
  _show(on) { if (!this.ui) return; this.ui.root.hidden = !on; if (on) this._syncUi(); }
  _relabel() {
    const u = this.ui; if (!u) return;
    u.root.setAttribute('aria-label', t('amb.title')); u.label.textContent = t('amb.title');
    u.mini.setAttribute('aria-label', t('amb.expand')); u.mini.title = t('amb.title');
    u.min.setAttribute('aria-label', t('amb.minimize')); u.min.title = t('amb.minimize');
    u.vol.setAttribute('aria-label', t('amb.volume')); u.vol.title = t('amb.volume');
    u.enable.textContent = t('amb.enable');
    const ck = this.zone?.credit?.i18nKey ?? this.ambients[0]?.credit?.i18nKey; u.credit.textContent = ck ? t(ck) : ''; u.credit.hidden = !ck; this._syncUi();
  }
  _syncUi() {
    const u = this.ui; if (!u) return;
    const playing = !!this.audio && !this.audio.paused && !!this.active;
    u.play.replaceChildren(icon(playing ? 'pause' : 'play', 20)); u.play.setAttribute('aria-label', playing ? t('amb.pause') : t('amb.play')); u.play.title = playing ? t('amb.pause') : t('amb.play'); u.play.setAttribute('aria-pressed', String(playing));
    u.mute.replaceChildren(icon(this.muted ? 'volume-x' : 'volume-2', 20)); u.mute.setAttribute('aria-label', this.muted ? t('amb.unmute') : t('amb.mute')); u.mute.title = u.mute.getAttribute('aria-label');
    u.vol.value = String(Math.round(this.volume * 100));
    u.root.classList.toggle('is-playing', playing); u.root.classList.toggle('is-min', this.minimized); u.root.classList.toggle('is-blocked', this.blocked && !playing);
    u.enable.hidden = !(this.blocked && !playing);
    u.panel.hidden = this.minimized || (this.blocked && !playing); u.mini.hidden = !this.minimized || (this.blocked && !playing);
    u.root.dataset.state = playing ? 'playing' : this.blocked ? 'blocked' : 'paused';
  }
}

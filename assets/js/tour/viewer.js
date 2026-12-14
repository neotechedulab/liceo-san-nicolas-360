// Motor panorámico: envoltorio sobre Pannellum (proyección equirectangular real en WebGL).
// El núcleo no conoce las escenas concretas: todo viene de data/*.json mediante el modelo.
import { h, icon, HS_ICON } from '../core/util.js';
import { t } from '../core/i18n.js';

const norm = a => ((a + 540) % 360) - 180;

export class PanoViewer {
  /**
   * @param {{container:HTMLElement, model:object, quality:string, reduced:boolean,
   *          onScene:(id:string)=>void, onHotspot:(hs:object)=>void, onError:(e:string)=>void}} o
   */
  constructor(o) {
    Object.assign(this, o);
    this.viewer = null; this.current = null; this.preloaded = new Set(); this._lastClick = 0; this.nextTarget = null;
    this._q = o.quality;
  }

  get fade() { return this.reduced ? 0 : this.model.config.viewer.fadeDurationMs; }

  /** Equipo asociado a un hotspot type='equip' (la ficha vive en data/equipment.json; el hotspot solo guarda su id). */
  _equipOf(hs) { return hs.type === 'equip' ? this.model.equipById.get(hs.equipment) : null; }

  _hotspotConfig(hs) {
    const model = this.model, eq = this._equipOf(hs);
    const cat = eq ? model.equipment.categories?.[eq.category] : null;
    const status = eq?.validation?.status;
    const cls = ['hs', `hs--${hs.type}`];
    if (hs.validation === 'pending') cls.push('hs--pending');
    if (eq) { cls.push(`hs--cat-${eq.category}`, `hs--prio${hs.priority ?? 1}`); if (status && status !== 'confirmed') cls.push('hs--unverified'); }
    return {
      pitch: hs.pitch, yaw: hs.yaw, type: 'info', cssClass: cls.join(' '), id: hs.id,
      createTooltipFunc: (div) => {
        div.classList.add(`hs-id-${hs.id}`);
        div.dataset.hsId = hs.id;
        if (eq) div.dataset.eq = eq.id;
        const { label, aria } = this._labels(hs);
        const ic = eq ? (cat?.icon ?? 'info') : (HS_ICON[hs.type] ?? 'info');
        const btn = h('button', { type: 'button', class: 'hs__btn', 'aria-label': aria },
          icon(ic, hs.type === 'nav' ? 26 : 22), h('span', { class: 'hs__label', text: label }));
        div.append(btn);
      },
      clickHandlerFunc: () => {
        const now = performance.now();
        if (now - this._lastClick < 350) return; // evita doble disparo click+touchend
        this._lastClick = now;
        this.onHotspot(hs);
      }
    };
  }

  /** Rótulo visible y nombre accesible de un hotspot en el idioma activo. */
  _labels(hs) {
    const model = this.model, eq = this._equipOf(hs);
    const label = hs.type === 'nav' ? (model.byId.get(hs.target)?.name ?? hs.title) : (eq?.name ?? hs.title);
    const aria = hs.type === 'nav' ? t('viewer.goto', { name: label }) : eq ? t('viewer.equip', { name: label, status: model.statusLabel(eq) }) : t('viewer.hs', { type: t(`hs.${hs.type}`), title: hs.title });
    return { label, aria };
  }

  /** Cambio de idioma: actualiza en el sitio los hotspots ya dibujados (sin recargar la escena ni mover la cámara). */
  relabel() {
    const byId = new Map(); for (const s of this.model.scenes) for (const hs of this.model.hotspotsOf(s.id)) byId.set(hs.id, hs);
    this.container.querySelectorAll('[data-hs-id]').forEach(div => {
      const hs = byId.get(div.dataset.hsId); if (!hs) return;
      const { label, aria } = this._labels(hs);
      const btn = div.querySelector('.hs__btn'); btn?.setAttribute('aria-label', aria);
      const lab = div.querySelector('.hs__label'); if (lab) lab.textContent = label;
    });
  }

  _sceneConfig(scene) {
    const v = scene.initialView, vc = this.model.config.viewer;
    return {
      type: 'equirectangular',
      panorama: this.model.panorama(scene, this._q),
      preview: this.model.panorama(scene, '2048'),
      autoLoad: true, showControls: false, keyboardZoom: true, mouseZoom: true, draggable: true,
      yaw: v.yaw, pitch: v.pitch, hfov: v.hfov ?? vc.hfovDefault, minHfov: vc.hfovMin, maxHfov: vc.hfovMax,
      minPitch: -90, maxPitch: 90, compass: false, friction: 0.12,
      hotSpots: this.model.hotspotsOf(scene.id).map(hs => this._hotspotConfig(hs))
    };
  }

  start(sceneId, view) {
    const scenes = {};
    for (const s of this.model.scenes) scenes[s.id] = this._sceneConfig(s);
    if (view) Object.assign(scenes[sceneId], view);
    if (!window.pannellum) { this.onError('Pannellum no se cargó'); return; }
    this.viewer = window.pannellum.viewer(this.container, {
      default: { firstScene: sceneId, sceneFadeDuration: this.fade, author: '', autoLoad: true },
      scenes
    });
    this.current = sceneId;
    this.viewer.on('scenechange', id => { this.current = id; this.onScene(id); this._preloadNeighbors(id); });
    this.viewer.on('load', () => { this._arm(false); this.onLoaded?.(this.current); this._preloadNeighbors(this.current); });
    this.viewer.on('error', msg => { this._arm(false); this.onError(String(msg)); });
    this._arm(true);
    this.viewer.on('errorcleared', () => {});
    this._zoomTimer = setInterval(() => this._syncZoomClass(), 200);
    this.onScene(sceneId);
  }

  /** Presentación progresiva: con el campo de visión amplio solo se ven los hotspots de equipo prioritarios; al acercar aparecen el resto. */
  _syncZoomClass() {
    try { const wide = this.viewer.getHfov() > (this.model.config.viewer.equipDetailHfov ?? 80); this.container.classList.toggle('hfov-wide', wide); } catch { /* visor aún no listo */ }
  }

  goTo(sceneId, view) {
    const s = this.model.byId.get(sceneId); if (!s || !this.viewer) return;
    const v = { ...s.initialView, ...(view ?? {}) };
    this.viewer.setUpdate?.(true);
    this._arm(true);
    this.viewer.loadScene(sceneId, v.pitch, v.yaw, v.hfov);
  }

  /** Vigilante de carga: Pannellum no avisa cuando un JPEG llega corrupto (queda en silencio). Si no hay «load» a tiempo se informa. */
  _arm(on) {
    clearTimeout(this._wd);
    if (on) this._wd = setTimeout(() => this.onError('La panorámica no terminó de cargar: imagen dañada, incompatible o red demasiado lenta.'), 30000);
  }

  /** Precarga selectiva de escenas vecinas (solo con red libre y si la opción está activa). */
  _preloadNeighbors(id) {
    if (!this.model.config.viewer.preloadNeighbors) return;
    const conn = navigator.connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? '')) return;
    const q = this._q === '8192' ? '4096' : this._q; // el vecino se precarga ligero; se refina al entrar
    const ids = this.model.neighbors(id).slice(0, 3);
    for (const n of ids) {
      const url = this.model.panorama(this.model.byId.get(n), this._q);
      if (this.preloaded.has(url)) continue;
      this.preloaded.add(url);
      const img = new Image(); img.decoding = 'async'; img.src = url;
      void q;
    }
  }

  // --- controles ---
  get yaw() { return this.viewer.getYaw(); }
  get pitch() { return this.viewer.getPitch(); }
  get hfov() { return this.viewer.getHfov(); }
  zoom(delta) { const vc = this.model.config.viewer; this.viewer.setHfov(Math.min(vc.hfovMax, Math.max(vc.hfovMin, this.hfov + delta)), 250); }
  look(dYaw, dPitch) { this.viewer.setYaw(norm(this.yaw + dYaw), this.reduced ? false : 250); this.viewer.setPitch(Math.max(-85, Math.min(85, this.pitch + dPitch)), this.reduced ? false : 250); }
  lookAt(pitch, yaw, hfov) { this.viewer.lookAt(pitch, yaw, hfov, this.reduced ? false : 900); }
  toggleAutorotate(on) {
    if (on && !this.reduced) this.viewer.startAutoRotate(this.model.config.viewer.autoRotateSpeed, this.pitch);
    else this.viewer.stopAutoRotate();
    return !!on && !this.reduced;
  }
  get autorotating() { return !!this.viewer?.getConfig?.().autoRotate; }
  async toggleGyro() {
    if (this.viewer.isOrientationActive()) { this.viewer.stopOrientation(); return false; }
    this.viewer.startOrientation(); return true;
  }
  get gyroActive() { return !!this.viewer?.isOrientationActive?.(); }
  get gyroSupported() { return !!this.viewer?.isOrientationSupported?.(); }
  resize() { this.viewer?.resize?.(); }
  /** Diferencia angular (grados, -180..180) entre la mirada actual y un yaw destino */
  yawDiff(yaw) { return norm(yaw - this.yaw); }
  setNextTarget(hsId) {
    this.container.querySelectorAll('.hs--next').forEach(e => e.classList.remove('hs--next'));
    this.nextTarget = hsId;
    if (hsId) this.container.querySelector(`[data-hs-id="${CSS.escape(hsId)}"]`)?.closest('.pnlm-hotspot')?.classList.add('hs--next');
  }
}

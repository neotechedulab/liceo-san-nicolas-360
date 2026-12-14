// Modo WebXR: esfera equirectangular interior + hotspots 3D (control o mirada con temporizador).
// Convención: yaw 0 = -Z (frente), yaw positivo = a la derecha; pitch positivo = arriba.
import * as THREE from '../vendor/three/three.module.js';
import { VRButton } from '../vendor/three/VRButton.js';
import { loadModel } from '../core/data.js';
import { detectCapabilities } from '../core/xr-detect.js';
import { h } from '../core/util.js';
import { t, onLangChange, languageSwitcher } from '../core/i18n.js';

const R = 8, HS_R = 5, DWELL_MS = 1500, D2R = Math.PI / 180;
const dir = (yaw, pitch, r) => new THREE.Vector3(Math.sin(yaw * D2R) * Math.cos(pitch * D2R) * r, Math.sin(pitch * D2R) * r, -Math.cos(yaw * D2R) * Math.cos(pitch * D2R) * r);

function labelTexture(text, { bg = '#040c51', fg = '#ffffff', w = 512, hgt = 128 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = hgt;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.roundRect(4, 4, w - 8, hgt - 8, 28); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#fbf50c'; g.stroke();
  g.fillStyle = fg; g.font = '700 38px sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
  wrap(g, text, w / 2, hgt / 2, w - 48, 44);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function wrap(g, text, x, y, maxW, lh) {
  const words = String(text).split(/\s+/); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  lines.push(cur); const y0 = y - ((lines.length - 1) * lh) / 2;
  lines.slice(0, 3).forEach((l, i) => g.fillText(l, x, y0 + i * lh));
}

async function main() {
  const status = document.getElementById('xr-status'), desc = document.getElementById('xr-desc');
  const { model } = await loadModel();
  const caps = await detectCapabilities();
  const params = new URLSearchParams(location.search);
  let sceneId = model.byId.has(params.get('scene')) ? params.get('scene') : model.config.tour.industriaEntryScene;

  const canvas = document.getElementById('xr-canvas');
  if (!caps.webgl) { status.textContent = t('xj.nowebgl'); return; }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.xr.enabled = true;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x040c51);
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 50);
  const rig = new THREE.Group(); rig.add(camera); scene.add(rig);

  const world = new THREE.Group(); scene.add(world);           // se rota para orientar la vista inicial dentro del visor
  const sphereGeo = new THREE.SphereGeometry(R, 64, 40); sphereGeo.scale(-1, 1, 1);
  const sphere = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0xffffff })); sphere.rotation.y = -Math.PI / 2; world.add(sphere);
  const hsGroup = new THREE.Group(); world.add(hsGroup);
  const loader = new THREE.TextureLoader();
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.03, 32), new THREE.MeshBasicMaterial({ color: 0xfbf50c, depthTest: false, transparent: true, opacity: 0.9 }));
  reticle.position.z = -2; reticle.renderOrder = 10; camera.add(reticle);
  const dwellBar = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.045, 32, 1, 0, 0.0001), new THREE.MeshBasicMaterial({ color: 0x38bdf8, depthTest: false, side: THREE.DoubleSide }));
  dwellBar.position.z = -2; dwellBar.renderOrder = 11; camera.add(dwellBar);

  let infoPanel = null, targets = [], gazeTarget = null, gazeT = 0, loading = false;
  const q = '4096'; // tamaño prudente para GPUs de visores autónomos

  function clearHotspots() { hsGroup.children.slice().forEach(o => { o.material?.map?.dispose(); o.material?.dispose(); o.geometry?.dispose(); hsGroup.remove(o); }); targets = []; infoPanel = null; }

  function showInfo(hs) {
    if (infoPanel) { hsGroup.remove(infoPanel); infoPanel.material.map.dispose(); infoPanel = null; }
    const lt = labelTexture(`${hs.title}. ${hs.description ?? ''}`.slice(0, 220), { w: 1024, hgt: 512 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: lt, transparent: true, depthTest: false }));
    m.position.copy(dir(hs.yaw, Math.min(hs.pitch + 10, 45), HS_R - 0.4)); m.lookAt(0, 0, 0); m.renderOrder = 6;
    m.userData = { close: true }; infoPanel = m; hsGroup.add(m); targets.push(m);
    status.textContent = `${hs.title}: ${hs.description ?? ''}`;
  }

  function addHotspot(hs) {
    const isNav = hs.type === 'nav';
    const label = isNav ? (model.byId.get(hs.target)?.name ?? hs.title) : hs.title;
    const lt = labelTexture(label, { bg: isNav ? '#040c51' : '#0b5a7a', w: 512, hgt: 128 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshBasicMaterial({ map: lt, transparent: true, depthTest: false }));
    m.position.copy(dir(hs.yaw, hs.pitch, HS_R)); m.lookAt(0, 0, 0); m.renderOrder = 5;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24), new THREE.MeshBasicMaterial({ color: isNav ? 0xfbf50c : 0x38bdf8, depthTest: false }));
    dot.position.set(0, 0.42, 0); dot.renderOrder = 5; m.add(dot);
    m.userData = { hs }; hsGroup.add(m); targets.push(m);
  }

  async function load(id) {
    if (loading) return; loading = true;
    const s = model.byId.get(id); if (!s) { loading = false; return; }
    status.textContent = t('xj.loading', { name: s.name });
    try {
      const tex = await loader.loadAsync(model.panorama(s, q));
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      sphere.material.map?.dispose(); sphere.material.map = tex; sphere.material.color.set(0xffffff); sphere.material.needsUpdate = true;
      sceneId = id; clearHotspots();
      world.rotation.y = renderer.xr.isPresenting ? s.initialView.yaw * D2R : 0;
      if (!renderer.xr.isPresenting) { yawLook = -s.initialView.yaw * D2R; pitchLook = s.initialView.pitch * D2R; }
      model.hotspotsOf(id).filter(x => x.type !== 'equip').forEach(addHotspot); // las fichas de equipos (v1.1.0) solo existen en el visor convencional
      status.textContent = t('xj.ready', { name: s.name, s: (DWELL_MS / 1000).toFixed(1) });
      desc.textContent = s.altText ?? s.description ?? '';
      history.replaceState(null, '', `?scene=${encodeURIComponent(id)}`);
    } catch (e) { status.textContent = t('xj.load-error', { msg: e.message ?? e }); }
    loading = false;
  }

  function activate(obj) {
    if (!obj) return;
    if (obj.userData.close) { hsGroup.remove(obj); infoPanel = null; targets = targets.filter(t => t !== obj); return; }
    const hs = obj.userData.hs; if (!hs) return;
    if (hs.type === 'nav') load(hs.target); else showInfo(hs);
  }

  // --- Controles (en visor): rayo + gatillo ---
  const ray = new THREE.Raycaster(); const tmpM = new THREE.Matrix4();
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i); rig.add(c);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -6)]), new THREE.LineBasicMaterial({ color: 0xfbf50c }));
    c.add(line);
    c.addEventListener('select', () => { tmpM.identity().extractRotation(c.matrixWorld); ray.ray.origin.setFromMatrixPosition(c.matrixWorld); ray.ray.direction.set(0, 0, -1).applyMatrix4(tmpM); activate(ray.intersectObjects(targets, false)[0]?.object); });
  }

  // --- Fuera del visor: arrastrar para mirar y tocar para activar ---
  let yawLook = 0, pitchLook = 0, drag = null;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy); yawLook += dx * 0.005; pitchLook = Math.max(-1.4, Math.min(1.4, pitchLook + dy * 0.005)); });
  canvas.addEventListener('pointerup', e => {
    if (drag && drag.moved < 6) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)), camera); activate(ray.intersectObjects(targets, false)[0]?.object); }
    drag = null;
  });

  function resize() { const r = canvas.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  // --- Mirada con temporizador (visores sin control) ---
  const fwd = new THREE.Vector3(), cp = new THREE.Vector3();
  function gaze(dt) {
    camera.getWorldPosition(cp); camera.getWorldDirection(fwd); ray.set(cp, fwd);
    const hit = ray.intersectObjects(targets, false)[0]?.object ?? null;
    if (hit !== gazeTarget) { gazeTarget = hit; gazeT = 0; }
    else if (hit && renderer.xr.isPresenting) { gazeT += dt; if (gazeT >= DWELL_MS) { gazeT = 0; activate(hit); gazeTarget = null; } }
    const p = hit && renderer.xr.isPresenting ? Math.min(1, gazeT / DWELL_MS) : 0;
    dwellBar.geometry.dispose(); dwellBar.geometry = new THREE.RingGeometry(0.035, 0.045, 32, 1, 0, Math.max(0.0001, p * Math.PI * 2));
  }

  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = now - last; last = now;
    if (!renderer.xr.isPresenting) { camera.rotation.set(pitchLook, yawLook, 0, 'YXZ'); }
    gaze(dt); renderer.render(scene, camera);
  });
  renderer.xr.addEventListener('sessionstart', () => { world.rotation.y = model.byId.get(sceneId).initialView.yaw * D2R; camera.rotation.set(0, 0, 0); });
  renderer.xr.addEventListener('sessionend', () => { world.rotation.y = 0; resize(); });

  // --- Botones ---
  const actions = document.getElementById('xr-actions');
  if (caps.webxr && caps.immersiveVR && caps.secureContext) actions.append(VRButton.createButton(renderer));
  else actions.append(h('span', { class: 'chip chip--glass', text: !caps.secureContext ? t('xj.need-https') : !caps.webxr ? t('xj.no-webxr') : t('xj.no-headset') }));
  actions.append(h('a', { class: 'btn btn--ghost', href: `tour.html?scene=${encodeURIComponent(sceneId)}` }, t('xj.back')));
  actions.append(languageSwitcher({ compact: true }));
  onLangChange(() => { // en el visor VR se redibujan las etiquetas 3D del mismo punto de vista
    const cur = model.byId.get(sceneId); if (!cur) return;
    clearHotspots(); model.hotspotsOf(sceneId).filter(x => x.type !== 'equip').forEach(addHotspot);
    status.textContent = t('xj.ready', { name: cur.name, s: (DWELL_MS / 1000).toFixed(1) }); desc.textContent = cur.altText ?? cur.description ?? '';
    const back = actions.querySelector('a.btn'); if (back) back.textContent = t('xj.back');
  });

  window.__xr = { load, get scene() { return sceneId; }, targets: () => targets.length };   // gancho de pruebas automatizadas
  await load(sceneId);
}
main().catch(e => { document.getElementById('xr-status').textContent = t('xj.init-error', { msg: e.message ?? e }); console.error(e); });

// Carga y resolución del modelo del recorrido (JSON centralizado). Añadir escenas = editar data/*.json; no se toca el visor.
import { loadJSON } from './util.js';
import { validateTour, panoramaPath } from './validate.js';
import { initI18n, bindContent } from './i18n.js';

const FILES = { config: 'data/config.json', scenes: 'data/scenes.json', hotspots: 'data/hotspots.json', institutional: 'data/institutional.json', industria: 'data/industria40.json', equipment: 'data/equipment.json', frances: 'data/frances.json' };

export async function loadAll(only = Object.keys(FILES)) {
  const entries = await Promise.all(only.map(async k => [k, await loadJSON(FILES[k])]));
  return Object.fromEntries(entries);
}

/** Resuelve hotspots dentro de cada escena y devuelve utilidades. Solo escenas publicadas (published:true). */
export function buildModel(data) {
  const hsByScene = new Map();
  for (const hs of data.hotspots.hotspots) {
    if (!hsByScene.has(hs.scene)) hsByScene.set(hs.scene, []);
    hsByScene.get(hs.scene).push(hs);
  }
  const all = [...data.scenes.scenes].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const scenes = all.filter(s => s.published);
  const byId = new Map(scenes.map(s => [s.id, s]));
  const model = {
    config: data.config, institutional: data.institutional, industria: data.industria, equipment: data.equipment, frances: data.frances,
    equipById: new Map((data.equipment?.equipment ?? []).map(e => [e.id, e])),
    scenes, byId,
    statusLabel: eq => data.equipment?.statusLabels?.[eq.validation?.status] ?? eq.validation?.label ?? '',
    hotspotsOf: id => (hsByScene.get(id) ?? []).filter(h => h.type !== 'nav' || byId.has(h.target)),
    panorama: (scene, q) => panoramaPath(scene, q),
    neighbors: id => (byId.get(id)?.connectedScenes ?? []).filter(x => byId.has(x)),
    counts() {
      const hs = data.hotspots.hotspots.filter(h => byId.has(h.scene));
      return {
        scenes: scenes.length,
        spaces: new Set(scenes.map(s => s.category)).size,
        hotspots: hs.length,
        info: hs.filter(h => h.type === 'info').length,
        edu: hs.filter(h => h.type === 'edu').length,
        nav: hs.filter(h => h.type === 'nav').length,
        equip: hs.filter(h => h.type === 'equip').length,
        equipment: (data.equipment?.equipment ?? []).length,
        validated: scenes.filter(s => s.validation?.status === 'validated').length
      };
    }
  };
  return model;
}

export async function loadModel(only) {
  await initI18n();
  const data = await loadAll(only ?? ['config', 'scenes', 'hotspots', 'institutional', 'industria', 'equipment', 'frances']);
  // La validación se hace sobre el texto fuente (es-CL); después se superpone el idioma activo en los mismos objetos.
  const result = await validateTour({ config: data.config, scenes: data.scenes, hotspots: data.hotspots, industria: data.industria, equipment: data.equipment, frances: data.frances });
  await bindContent(data);
  return { model: buildModel(data), validation: result, data };
}

/** Elige la calidad de panorámica según GPU, memoria, red y pantalla. Permite forzar con ?q= */
export function pickQuality(config) {
  const forced = new URLSearchParams(location.search).get('q');
  if (['512', '1024', '2048', '4096', '8192'].includes(forced)) return forced;
  let maxTex = 4096;
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (gl) maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  } catch { /* usa 4096 */ }
  const conn = navigator.connection;
  const saveData = conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? '');
  const lowMem = (navigator.deviceMemory ?? 8) < 4;
  const smallScreen = Math.min(screen.width, screen.height) < 700 || matchMedia('(pointer:coarse)').matches;
  if (saveData || maxTex < 4096) return config.viewer.quality.preview;
  if (smallScreen || lowMem || maxTex < 8192) return config.viewer.quality.mobile;
  return config.viewer.quality.desktop;
}

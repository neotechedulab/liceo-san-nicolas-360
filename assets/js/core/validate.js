// Validación del modelo del recorrido. Módulo puro (sin DOM): se usa en el navegador (editor, visor) y en Node (tests).
// Convención de ángulos: yaw ∈ [-180, 180] (0 = centro de la equirectangular, + hacia la derecha); pitch ∈ [-90, 90] (+ hacia arriba).

export const HOTSPOT_TYPES = ['nav', 'info', 'edu', 'media', 'equip'];
export const EQUIP_STATUS = ['confirmed', 'type_confirmed', 'probable', 'needs_human'];
export const CATEGORIES = ['exterior', 'acceso', 'circulacion', 'industria40', 'idiomas', 'otro'];
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
export const HS_ID_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;
const MEDIA_KINDS = ['video', 'imagen', 'modelo3d', 'documento', 'audio', 'demo'];

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isStr = v => typeof v === 'string' && v.trim().length > 0;

/** URL permitida en contenido dinámico: ruta relativa, https:// o mailto:. Nunca javascript:, data: ni http: externo. */
export function isSafeUrl(u) {
  if (typeof u !== 'string' || !u.trim()) return false;
  const s = u.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^(https:|mailto:)/i.test(s);
  return !s.startsWith('//') && !s.includes('..\\') && !/^[\\/]/.test(s);
}

export function panoramaPath(scene, quality) {
  return scene.panorama.template.replace('{q}', quality);
}

/**
 * @param {{config:object, scenes:{scenes:object[]}, hotspots:{hotspots:object[]}, industria?:object}} data
 * @param {{fileExists?:(path:string)=>Promise<boolean>|boolean}} [opts]
 */
export async function validateTour(data, opts = {}) {
  const errors = [], warnings = [];
  const E = (code, msg, ref) => errors.push({ code, msg, ref });
  const W = (code, msg, ref) => warnings.push({ code, msg, ref });
  const scenes = data?.scenes?.scenes ?? [];
  const hotspots = data?.hotspots?.hotspots ?? [];
  const config = data?.config ?? {};
  const concepts = new Set((data?.industria?.concepts ?? []).map(c => c.id));
  const equipment = data?.equipment?.equipment ?? [];
  const topicIds = new Set((data?.frances?.topics ?? []).map(t => t.id));
  const equipIds = new Set(equipment.map(e => e.id));

  if (!Array.isArray(scenes) || scenes.length === 0) E('scenes.empty', 'No hay escenas definidas.');

  // --- escenas ---
  const sceneIds = new Set();
  const orders = new Map();
  for (const s of scenes) {
    const ref = s?.id ?? '(sin id)';
    if (!isStr(s.id) || !ID_RE.test(s.id)) E('scene.id', `ID de escena inválido: «${s.id}» (usa a-z, 0-9 y guiones).`, ref);
    if (sceneIds.has(s.id)) E('scene.dup', `ID de escena duplicado: «${s.id}».`, ref);
    sceneIds.add(s.id);
    if (!isStr(s.name)) E('scene.name', 'La escena no tiene nombre.', ref);
    if (!isStr(s.description)) W('scene.desc', 'La escena no tiene descripción.', ref);
    if (!isStr(s.altText)) W('scene.alt', 'La escena no tiene descripción textual alternativa (accesibilidad).', ref);
    if (!CATEGORIES.includes(s.category)) W('scene.category', `Categoría desconocida: «${s.category}».`, ref);
    if (!s.panorama || typeof s.panorama.template !== 'string' || !s.panorama.template.includes('{q}')) E('scene.pano', 'Falta panorama.template con «{q}».', ref);
    else if (!isSafeUrl(s.panorama.template)) E('scene.pano.url', 'Ruta de panorámica no permitida.', ref);
    if (!isStr(s.thumbnail)) E('scene.thumb', 'Falta la ruta de la miniatura.', ref);
    const v = s.initialView;
    if (!v || !isNum(v.yaw) || !isNum(v.pitch) || !isNum(v.hfov)) E('scene.view', 'Orientación inicial incompleta (yaw, pitch, hfov).', ref);
    else {
      if (v.yaw < -180 || v.yaw > 180) E('scene.view.yaw', `yaw inicial fuera de rango (${v.yaw}).`, ref);
      if (v.pitch < -90 || v.pitch > 90) E('scene.view.pitch', `pitch inicial fuera de rango (${v.pitch}).`, ref);
      if (v.hfov < 30 || v.hfov > 130) E('scene.view.hfov', `Campo visual fuera de rango (${v.hfov}).`, ref);
    }
    if (typeof s.published !== 'boolean') E('scene.published', 'published debe ser verdadero o falso.', ref);
    if (!Array.isArray(s.hotspots)) E('scene.hotspots', 'hotspots debe ser una lista de IDs.', ref);
    if (!Array.isArray(s.connectedScenes)) E('scene.connected', 'connectedScenes debe ser una lista.', ref);
    if (!isNum(s.order)) W('scene.order', 'La escena no tiene orden sugerido.', ref);
    else orders.set(s.order, [...(orders.get(s.order) ?? []), s.id]);
    if (s.validation?.status !== 'validated') W('scene.pending', 'Escena con ubicación/conexiones pendientes de validación.', ref);
  }
  for (const [o, ids] of orders) if (ids.length > 1) W('scene.order.dup', `Orden ${o} repetido en: ${ids.join(', ')}.`);

  // --- hotspots ---
  const byId = new Map();
  for (const h of hotspots) {
    const ref = h?.id ?? '(sin id)';
    if (!isStr(h.id) || !HS_ID_RE.test(h.id)) E('hs.id', `ID de hotspot inválido: «${h.id}».`, ref);
    if (byId.has(h.id)) E('hs.dup', `ID de hotspot duplicado: «${h.id}».`, ref);
    byId.set(h.id, h);
    if (!HOTSPOT_TYPES.includes(h.type)) E('hs.type', `Tipo de hotspot inválido: «${h.type}».`, ref);
    if (!sceneIds.has(h.scene)) E('hs.scene', `El hotspot apunta a una escena origen inexistente: «${h.scene}».`, ref);
    if (!isStr(h.title)) E('hs.title', 'El hotspot no tiene título.', ref);
    if (!isNum(h.yaw) || h.yaw < -180 || h.yaw > 180) E('hs.yaw', `yaw inválido (${h.yaw}).`, ref);
    if (!isNum(h.pitch) || h.pitch < -90 || h.pitch > 90) E('hs.pitch', `pitch inválido (${h.pitch}).`, ref);
    if (h.type === 'nav') {
      if (!isStr(h.target)) E('hs.target', 'Hotspot de navegación sin escena de destino.', ref);
      else if (!sceneIds.has(h.target)) E('hs.target.missing', `Destino inexistente: «${h.target}».`, ref);
      else if (h.target === h.scene) E('hs.target.self', 'El hotspot apunta a su propia escena.', ref);
    }
    if (h.type === 'equip') {
      if (!isStr(h.equipment)) E('hs.equip', 'Hotspot de equipo sin «equipment» (id de la ficha).', ref);
      else if (data?.equipment && !equipIds.has(h.equipment)) E('hs.equip.missing', `El hotspot referencia un equipo inexistente: «${h.equipment}».`, ref);
    }
    if (h.topic && data?.frances && !topicIds.has(h.topic)) E('hs.topic', `El hotspot referencia un tema cultural inexistente: «${h.topic}».`, ref);
    if (h.type === 'edu') {
      for (const c of h.concepts ?? []) if (concepts.size && !concepts.has(c)) E('hs.concept', `Concepto educativo inexistente: «${c}».`, ref);
      if (h.validation !== 'photo-supported' && h.validation !== 'validated' && !/pendiente|confirmar/i.test(`${h.equipment ?? ''} ${h.description ?? ''}`) && h.equipment)
        W('hs.equipment', 'Hotspot educativo con equipo sin respaldo fotográfico ni marca de «por confirmar».', ref);
    }
    for (const m of h.media ?? []) {
      if (!MEDIA_KINDS.includes(m.kind)) E('hs.media.kind', `Tipo multimedia desconocido: «${m.kind}».`, ref);
      if (!isSafeUrl(m.src)) E('hs.media.src', `URL multimedia no permitida: «${m.src}».`, ref);
    }
    for (const l of h.links ?? []) if (!isSafeUrl(l.url)) E('hs.link', `Enlace no permitido: «${l.url}».`, ref);
    if (/[<>]/.test(`${h.title ?? ''}${h.description ?? ''}`)) W('hs.markup', 'El texto contiene «<» o «>»; se mostrará como texto plano.', ref);
  }

  // --- fichas de equipamiento ---
  const eqSeen = new Set(), srcIds = new Set(Object.keys(data?.equipment?.sources ?? {})), catIds = new Set(Object.keys(data?.equipment?.categories ?? {}));
  for (const e of equipment) {
    const ref = e?.id ?? '(equipo sin id)';
    if (!isStr(e.id) || !HS_ID_RE.test(e.id)) E('eq.id', `ID de equipo inválido: «${e.id}».`, ref);
    if (eqSeen.has(e.id)) E('eq.dup', `ID de equipo duplicado: «${e.id}».`, ref);
    eqSeen.add(e.id);
    for (const k of ['name', 'category', 'summary', 'what', 'principle']) if (!isStr(e[k])) E('eq.field', `El equipo no tiene «${k}».`, ref);
    if (catIds.size && !catIds.has(e.category)) E('eq.cat', `Categoría inexistente: «${e.category}».`, ref);
    if (!EQUIP_STATUS.includes(e.validation?.status)) E('eq.status', `Estado de validación inválido: «${e.validation?.status}».`, ref);
    for (const sid of e.scenes ?? []) if (!sceneIds.has(sid)) E('eq.scene', `El equipo está asociado a una escena inexistente: «${sid}».`, ref);
    for (const sid of e.sources ?? []) if (srcIds.size && !srcIds.has(sid)) E('eq.source', `Fuente inexistente: «${sid}».`, ref);
    for (const sp of e.specs ?? []) if (sp.kind === 'verificado' && !sp.source) E('eq.spec', `Especificación «verificado» sin fuente: «${sp.label}».`, ref);
    if (e.image && !/^assets\/[A-Za-z0-9_\/.-]+$/.test(e.image)) E('eq.image', `Ruta de imagen no permitida: «${e.image}».`, ref);
    if (e.primaryHotspot && !hotspots.some(h => h.id === e.primaryHotspot && h.equipment === e.id)) E('eq.primary', `El punto principal «${e.primaryHotspot}» no existe o no pertenece al equipo.`, ref);
    if (!hotspots.some(h => h.type === 'equip' && h.equipment === e.id)) W('eq.nohs', `El equipo «${e.id}» no tiene hotspots en ninguna escena.`, ref);
  }

  // --- consistencia escena <-> hotspots ---
  const adj = new Map(scenes.map(s => [s.id, new Set()]));
  for (const s of scenes) {
    for (const hid of s.hotspots ?? []) {
      const h = byId.get(hid);
      if (!h) E('scene.hs.missing', `La escena lista un hotspot inexistente: «${hid}».`, s.id);
      else if (h.scene !== s.id) E('scene.hs.owner', `El hotspot «${hid}» pertenece a «${h.scene}», no a «${s.id}».`, s.id);
    }
    for (const c of s.connectedScenes ?? []) if (!sceneIds.has(c)) E('scene.conn.missing', `Conexión a escena inexistente: «${c}».`, s.id);
  }
  for (const h of hotspots) {
    const s = scenes.find(x => x.id === h.scene);
    if (s && !(s.hotspots ?? []).includes(h.id)) E('hs.unlisted', `El hotspot «${h.id}» no figura en la lista de hotspots de «${s.id}».`, h.id);
    if (h.type === 'nav' && sceneIds.has(h.target) && sceneIds.has(h.scene)) {
      adj.get(h.scene).add(h.target);
      if (!(s.connectedScenes ?? []).includes(h.target)) E('scene.conn.mismatch', `«${h.scene}» tiene un hotspot hacia «${h.target}» que no está en connectedScenes.`, h.id);
    }
  }
  for (const s of scenes) for (const c of s.connectedScenes ?? []) {
    const hasNav = hotspots.some(h => h.type === 'nav' && h.scene === s.id && h.target === c);
    if (!hasNav) W('scene.conn.nohs', `«${s.id}» declara conexión a «${c}» pero no hay hotspot de navegación que la represente.`, s.id);
  }

  // --- accesibilidad del grafo ---
  const start = config?.tour?.startScene;
  if (!start) E('cfg.start', 'config.tour.startScene no definido.');
  else if (!sceneIds.has(start)) E('cfg.start.missing', `startScene inexistente: «${start}».`);
  const seen = new Set();
  if (start && sceneIds.has(start)) {
    // Entradas independientes (v1.2.0): espacios cuya conexión física con el resto del liceo aún no está confirmada (p. ej. Sala de Francés).
    const extra = (config?.tour?.independentEntries ?? []).filter(id => sceneIds.has(id));
    for (const id of config?.tour?.independentEntries ?? []) if (!sceneIds.has(id)) E('cfg.entry.missing', `independentEntries: escena inexistente «${id}».`);
    const q = [start, ...extra]; q.forEach(id => seen.add(id));
    while (q.length) for (const n of adj.get(q.shift()) ?? []) if (!seen.has(n)) { seen.add(n); q.push(n); }
    for (const s of scenes) if (s.published && !seen.has(s.id)) E('graph.unreachable', `Escena inaccesible desde el inicio: «${s.id}».`, s.id);
  }
  // sin salida (callejón) — solo aviso
  for (const s of scenes) if ((adj.get(s.id)?.size ?? 0) === 0 && scenes.length > 1) W('graph.deadend', `La escena «${s.id}» no tiene salidas de navegación.`, s.id);
  // reciprocidad (informativo)
  for (const [a, set] of adj) for (const b of set) if (!(adj.get(b)?.has(a))) W('graph.oneway', `Conexión de un solo sentido: ${a} → ${b}.`, a);

  // --- ruta guiada ---
  const steps = config?.tour?.guidedRoute?.steps ?? [];
  steps.forEach((st, i) => {
    if (!sceneIds.has(st.scene)) E('route.scene', `Paso ${i + 1} de la ruta guiada usa una escena inexistente: «${st.scene}».`);
    else if (i > 0 && sceneIds.has(steps[i - 1].scene) && !(adj.get(steps[i - 1].scene)?.has(st.scene))) W('route.link', `Los pasos ${i} y ${i + 1} de la ruta guiada no están conectados por un hotspot (${steps[i - 1].scene} → ${st.scene}).`);
  });
  if (config?.tour?.industriaEntryScene && !sceneIds.has(config.tour.industriaEntryScene)) E('cfg.industria', 'industriaEntryScene inexistente.');

  // --- archivos ---
  if (opts.fileExists) {
    const quals = ['512', '1024', '2048', '4096', '8192'];
    for (const e of equipment) if (e.image && !(await opts.fileExists(e.image))) E('file.equip', `Falta la imagen del equipo: ${e.image}`, e.id);
    for (const s of scenes) {
      if (s.thumbnail && !(await opts.fileExists(s.thumbnail))) E('file.thumb', `Falta el archivo de miniatura: ${s.thumbnail}`, s.id);
      if (s.panorama?.template) for (const q of s.panorama.qualities ?? quals) {
        const p = panoramaPath(s, q);
        if (!(await opts.fileExists(p))) E('file.pano', `Falta el archivo de panorámica: ${p}`, s.id);
      }
    }
  }

  const adjacency = Object.fromEntries([...adj].map(([k, v]) => [k, [...v]]));
  return {
    ok: errors.length === 0, errors, warnings,
    graph: { adjacency, reachable: [...seen], nodes: scenes.length, edges: Object.values(adjacency).reduce((n, a) => n + a.length, 0) }
  };
}

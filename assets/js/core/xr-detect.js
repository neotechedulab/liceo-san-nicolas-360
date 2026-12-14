// Detección REAL de capacidades (no se asume compatibilidad con ningún visor concreto).
export async function detectCapabilities() {
  const r = { secureContext: window.isSecureContext, webgl: false, maxTexture: 0, webxr: 'xr' in navigator, immersiveVR: false, touch: matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0, deviceOrientation: 'DeviceOrientationEvent' in window, speech: 'speechSynthesis' in window, fullscreen: !!(document.fullscreenEnabled || document.webkitFullscreenEnabled) };
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (gl) { r.webgl = true; r.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE); }
  } catch { /* sin WebGL */ }
  if (r.webxr) { try { r.immersiveVR = await navigator.xr.isSessionSupported('immersive-vr'); } catch { r.immersiveVR = false; } }
  return r;
}

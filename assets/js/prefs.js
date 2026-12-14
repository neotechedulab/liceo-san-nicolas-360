// Se carga en <head> (bloqueante, mínimo) para aplicar preferencias de accesibilidad antes del primer pintado.
(function () {
  try {
    var d = document.documentElement;
    var s = localStorage.getItem('lsn360.textScale');
    if (s && ['100', '115', '130', '150'].indexOf(s) > -1) d.setAttribute('data-text-scale', s);
    var m = localStorage.getItem('lsn360.reducedMotion');
    var rm = m === '1' || (m !== '0' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (rm) d.classList.add('reduced-motion');
    if (localStorage.getItem('lsn360.hc') === '1') d.classList.add('hc');
  } catch (e) { /* sin almacenamiento: valores por defecto */ }
})();

// Vigilante de arranque (script clásico, sin módulos). Si los módulos ES no se ejecutan —por ejemplo, porque el
// servidor entrega .js como text/plain— la página quedaría en «Cargando…» sin explicación. Aquí se diagnostica.
(function () {
  var limit = 7000;
  // Mensajes mínimos en los tres idiomas (este script no depende de los módulos, que son justamente lo que puede fallar).
  var L = (function () { try { var l = (new URLSearchParams(location.search).get('lang') || localStorage.getItem('lsn360.lang') || 'es').slice(0, 2); return ['es', 'en', 'fr'].indexOf(l) > -1 ? l : 'es'; } catch (e) { return 'es'; } })();
  var M = {
    es: ['El recorrido no pudo iniciar', 'Los scripts del sitio no se ejecutaron. Causa más frecuente: el servidor entrega los archivos .js con un tipo MIME incorrecto (text/plain), como hace «python -m http.server» en algunos Windows, o el sitio se abrió con doble clic (file://).', 'Solución: inicia el sitio con start-local.ps1 (o start-local.bat) y abre la dirección local que muestra el script. Código de diagnóstico: MODULOS.', 'No se pudo iniciar el visor 360°.', 'Tipo MIME recibido para tour.js: ', '(sin tipo)'],
    en: ['The tour could not start', 'The site scripts did not run. Most common cause: the server delivers .js files with the wrong MIME type (text/plain), as “python -m http.server” does on some Windows setups, or the site was opened by double-click (file://).', 'Fix: start the site with start-local.ps1 (or start-local.bat) and open the local address the script shows. Diagnostic code: MODULOS.', 'The 360° viewer could not start.', 'MIME type received for tour.js: ', '(no type)'],
    fr: ['La visite n’a pas pu démarrer', 'Les scripts du site ne se sont pas exécutés. Cause la plus fréquente : le serveur renvoie les fichiers .js avec un type MIME incorrect (text/plain), comme le fait « python -m http.server » sur certains Windows, ou le site a été ouvert par double-clic (file://).', 'Solution : lancez le site avec start-local.ps1 (ou start-local.bat) et ouvrez l’adresse locale indiquée par le script. Code de diagnostic : MODULOS.', 'Le visualiseur 360° n’a pas pu démarrer.', 'Type MIME reçu pour tour.js : ', '(aucun type)']
  }[L];
  setTimeout(function () {
    var app = document.getElementById('app');
    if (!app || app.dataset.state !== 'loading' || window.__tour) return;
    var msg = document.getElementById('loader-msg');
    var panel = document.createElement('div');
    panel.className = 'diag'; panel.setAttribute('role', 'alert'); panel.setAttribute('data-diag', 'MODULOS');
    var h = document.createElement('h2'); h.textContent = M[0];
    var p = document.createElement('p'); p.textContent = M[1];
    var q = document.createElement('p'); q.className = 'diag__hint'; q.textContent = M[2];
    panel.appendChild(h); panel.appendChild(p); panel.appendChild(q);
    if (msg) msg.textContent = M[3];
    var loader = document.getElementById('loader');
    (loader || app).appendChild(panel);
    try {
      fetch('assets/js/pages/tour.js', { method: 'HEAD' }).then(function (r) {
        var t = r.headers.get('content-type') || M[5];
        var s = document.createElement('p'); s.className = 'diag__code'; s.textContent = M[4] + t; panel.appendChild(s);
      });
    } catch (e) { /* sin información adicional */ }
  }, limit);
})();

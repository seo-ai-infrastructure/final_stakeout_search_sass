/* Reading controls only. Capture selection, measurements and media stay with the original explorers. */
(function () {
  'use strict';
  const menu = document.querySelector('[data-reader-menu]');
  if (menu) {
    menu.addEventListener('click', function (event) {
      const link = event.target.closest('a[href^="#"]');
      if (!link) return;
      menu.open = false;
      const target = document.getElementById(link.getAttribute('href').slice(1));
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        requestAnimationFrame(function () { target.focus({ preventScroll: true }); });
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
    });
  }
  document.querySelectorAll('.population-table-wrap, .url-table-wrap').forEach(function (region) {
    region.setAttribute('tabindex', '0');
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', region.classList.contains('population-table-wrap') ? 'Industry comparison table; scroll horizontally for all columns' : 'Captured source URLs; scroll horizontally for all columns');
  });
})();

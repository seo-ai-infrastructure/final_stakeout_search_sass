// This fictional site makes no booking or contact requests.
(() => {
  const one = s => document.querySelector(s);
  const all = s => document.querySelectorAll(s);
  const toggle = one('#toggle'), nav = one('#nav'), menu = one('.menu');
  const closeNav = () => {
    toggle.setAttribute('aria-expanded','false');
    nav.classList.remove('open');
    menu.open = false;
  };
  toggle.addEventListener('click', () => {
    if (nav.classList.contains('open')) return closeNav();
    nav.classList.add('open');
    toggle.setAttribute('aria-expanded','true');
  });
  document.addEventListener('click', e => {
    if (!menu.contains(e.target)) menu.open = false;
    if (!e.target.closest('header') || e.target.closest('a, [data-open]')) closeNav();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    } else if (nav.classList.contains('open')) {
      closeNav();
      toggle.focus();
    }
  });
  document.addEventListener('focusin', e => {
    if (!e.target.closest('header')) closeNav();
    else if (!menu.contains(e.target)) menu.open = false;
  });
  all('[data-open]').forEach(b => b.addEventListener('click', () => {
    closeNav();
    document.getElementById(b.dataset.open).showModal();
  }));
  all('dialog').forEach(d => d.addEventListener('click', e => {
    if (e.target.closest('[data-close], a')) return d.close();
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  }));
  const update = () => {
    all('[data-place]').forEach(p => p.textContent = one('#area').value);
    all('[data-need]').forEach(el => el.hidden = one('#need').value !== el.dataset.need);
  };
  ['#area', '#need'].forEach(field => one(field).addEventListener('change',update));
  window.addEventListener('pageshow', update);
  all('.loglist button').forEach(b => b.addEventListener('click', () => {
    all('.loglist button').forEach(btn => btn.setAttribute('aria-pressed', String(btn === b)));
    all('.paper').forEach(p => p.hidden = p.id !== b.getAttribute('aria-controls'));
  }));
})();

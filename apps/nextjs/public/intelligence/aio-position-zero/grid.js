/* Stakeout Grid — dependency-free geographic plot of recorded capture coordinates. */
(function (global) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const LAYERS = new Set(['stuart', 'any_brand', 'local_rank']);
  const labels = {
    stuart: 'Stuart’s opening mention',
    any_brand: 'Any business in the opening',
    local_rank: 'Stuart’s local result rank'
  };
  let instanceCount = 0;
  function truth(v) { return v === true || v === 1 || v === '1' || v === 'true'; }
  function knownTruth(v) { return v === undefined || v === null || v === '' ? null : truth(v); }
  function el(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(k => n.setAttribute(k, String(attrs[k])));
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function html(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function normalize(p, i) {
    const rankInput = p.local_rank === undefined ? p.map_pack_rank : p.local_rank;
    const rank = rankInput === undefined || rankInput === null || rankInput === '' ? null : Number(rankInput);
    return Object.assign({}, p, {
      id: String(p.id || p.point_id || p.capture_id || p.pin || i),
      pin: String(p.pin || ('Point ' + (i + 1))),
      lat: Number(p.lat === undefined ? p.latitude : p.lat),
      lng: Number(p.lng === undefined ? p.longitude : p.lng),
      stuart_named: knownTruth(p.stuart_named),
      any_brand: knownTruth(p.any_brand === undefined ? p.any_brand_named : p.any_brand),
      local_rank: Number.isFinite(rank) && rank > 0 ? rank : null
    });
  }
  function status(p, layer) {
    if (layer === 'local_rank') {
      if (p.local_rank === null) return { key: 'unknown', mark: '–', label: 'Rank unavailable', color: 'var(--sg-unknown)' };
      return { key: p.local_rank <= 3 ? 'yes' : 'other', mark: String(p.local_rank), label: 'Local rank ' + p.local_rank, color: p.local_rank <= 3 ? 'var(--sg-yes)' : 'var(--sg-other)' };
    }
    const v = layer === 'stuart' ? p.stuart_named : p.any_brand;
    if (v === null) return { key: 'unknown', mark: '?', label: 'Opening outcome unknown', color: 'var(--sg-unknown)' };
    return { key: v ? 'yes' : 'no', mark: v ? '+' : '–', label: v ? (layer === 'stuart' ? 'Stuart’s named in opening' : 'Business named in opening') : (layer === 'stuart' ? 'Stuart’s not named in opening' : 'No business named in opening'), color: v ? 'var(--sg-yes)' : 'var(--sg-no)' };
  }
  function mount(container, options) {
    if (typeof container === 'string') container = document.querySelector(container);
    if (!container) throw new Error('StakeoutGrid requires a container.');
    const opts = options || {};
    const points = (opts.points || []).map(normalize).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (!points.length) { container.textContent = 'No recorded coordinates are available.'; return { setLayer() {}, setSelected() {}, exportCsv() { return ''; }, destroy() {} }; }
    const prefix = 'sg-' + (++instanceCount);
    const byId = new Map(points.map(p => [p.id, p]));
    const resolve = id => byId.get(String(id)) || points.find(p => p.pin === id || p.capture_id === id);
    let layer = LAYERS.has(opts.layer) ? opts.layer : 'stuart';
    let selected = resolve(opts.selectedId) || points.find(p => p.stuart_named) || points[0];
    let width = 0, height = 0, coords = new Map(), raf = 0, destroyed = false;
    container.classList.add('sg-component');
    container.replaceChildren();
    const map = html('div', 'sg-map');
    const svg = el('svg', { class: 'sg-svg', role: 'group', 'aria-label': 'Recorded scan locations. Select a pin to inspect its evidence.' });
    map.appendChild(svg);
    const legend = html('div', 'sg-legend');
    const controls = html('div', 'sg-controls');
    const field = html('label', 'sg-field');
    const fieldLabel = html('span', 'sg-field-label', 'Inspect a recorded pin');
    const select = html('select', 'sg-select');
    select.setAttribute('aria-label', 'Select a recorded pin');
    points.forEach(p => { const o = html('option', '', p.pin); o.value = p.id; select.appendChild(o); });
    field.append(fieldLabel, select);
    const steps = html('div', 'sg-step-controls');
    const previous = html('button', 'sg-step', 'Previous');
    const next = html('button', 'sg-step', 'Next');
    previous.type = next.type = 'button';
    previous.setAttribute('aria-label', 'Inspect previous recorded pin');
    next.setAttribute('aria-label', 'Inspect next recorded pin');
    steps.append(previous, next);
    controls.append(field, steps);
    const readout = html('div', 'sg-readout');
    readout.setAttribute('aria-live', 'polite');
    readout.setAttribute('aria-atomic', 'true');
    container.append(map, legend, controls, readout);

    function activate(p, origin, focus) {
      if (!p) return;
      selected = p;
      select.value = p.id;
      render();
      if (focus) svg.querySelector('[data-selected="true"]')?.focus({ preventScroll: true });
      if (typeof opts.onSelect === 'function') opts.onSelect(p, { origin: origin || 'grid' });
    }
    select.addEventListener('change', () => activate(resolve(select.value), 'select', false));
    previous.addEventListener('click', () => activate(points[(points.indexOf(selected) - 1 + points.length) % points.length], 'previous', false));
    next.addEventListener('click', () => activate(points[(points.indexOf(selected) + 1) % points.length], 'next', false));

    function directional(p, key) {
      const from = coords.get(p.id);
      const dirs = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const dir = dirs[key];
      if (!dir) return null;
      let best = null, bestScore = Infinity;
      points.forEach(candidate => {
        if (candidate.id === p.id) return;
        const pos = coords.get(candidate.id), dx = pos.x - from.x, dy = pos.y - from.y;
        const forward = dx * dir[0] + dy * dir[1];
        if (forward < 1) return;
        const cross = Math.abs(dx * dir[1] - dy * dir[0]);
        const score = Math.hypot(dx, dy) + cross * 1.8;
        if (score < bestScore) { bestScore = score; best = candidate; }
      });
      return best;
    }
    svg.addEventListener('click', event => {
      const rect = svg.getBoundingClientRect();
      const x = (event.clientX - rect.left) * width / rect.width;
      const y = (event.clientY - rect.top) * height / rect.height;
      let best, dist = 25;
      points.forEach(p => { const c = coords.get(p.id); const d = Math.hypot(c.x - x, c.y - y); if (d < dist) { dist = d; best = p; } });
      if (best) activate(best, 'map', false);
    });
    svg.addEventListener('keydown', event => {
      const id = event.target.getAttribute('data-point-id');
      const p = resolve(id) || selected;
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(p, 'keyboard', true); }
      else if (event.key.startsWith('Arrow')) { event.preventDefault(); activate(directional(p, event.key), 'keyboard', true); }
      else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); activate(event.key === 'Home' ? points[0] : points[points.length - 1], 'keyboard', true); }
    });

    function renderLegend() {
      legend.replaceChildren();
      const values = layer === 'local_rank' ? [['yes', '1–3', 'Top three'], ['other', '4+', 'Below top three'], ['unknown', '–', 'Unavailable']] : [['yes', '+', 'Named in opening'], ['no', '–', 'Not named'], ['unknown', '?', 'Unknown']];
      values.forEach(([key, mark, label]) => {
        const count = points.filter(p => status(p, layer).key === key).length;
        if (key === 'unknown' && !count) return;
        const item = html('span', 'sg-legend-item');
        item.append(html('span', 'sg-legend-dot sg-color-' + key, mark), html('span', '', label + ' · ' + count));
        legend.appendChild(item);
      });
    }
    function render() {
      if (destroyed) return;
      width = Math.max(280, Math.round(container.getBoundingClientRect().width || 700));
      height = Math.round(Math.min(630, Math.max(365, width * .83)));
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      svg.setAttribute('height', String(height));
      svg.replaceChildren();
      const title = el('title', { id: prefix + '-title' }, labels[layer]);
      const desc = el('desc', { id: prefix + '-desc' }, points.length + ' actual captured coordinates, north up. Marks use plus and minus symbols as well as color. Arrow keys navigate geographically. The selector below provides an alternative to map taps.');
      svg.append(title, desc);
      svg.setAttribute('aria-labelledby', prefix + '-title ' + prefix + '-desc');
      const mobile = width < 480;
      const pad = { l: mobile ? 32 : 47, r: mobile ? 23 : 35, t: 49, b: 44 };
      const latitudes = points.map(p => p.lat), longitudes = points.map(p => p.lng);
      const loLat = Math.min(...latitudes), hiLat = Math.max(...latitudes), loLng = Math.min(...longitudes), hiLng = Math.max(...longitudes);
      const midLat = (loLat + hiLat) / 2, midLng = (loLng + hiLng) / 2;
      const cosine = Math.cos(midLat * Math.PI / 180);
      const spanX = Math.max(.0001, (hiLng - loLng) * cosine), spanY = Math.max(.0001, hiLat - loLat);
      const availableW = width - pad.l - pad.r - 24, availableH = height - pad.t - pad.b - 24;
      const scale = Math.min(availableW / spanX, availableH / spanY);
      const cx = (width + pad.l - pad.r) / 2, cy = (height + pad.t - pad.b) / 2;
      coords = new Map(points.map(p => [p.id, { x: cx + (p.lng - midLng) * cosine * scale, y: cy - (p.lat - midLat) * scale }]));
      const left = cx - spanX * scale / 2, right = cx + spanX * scale / 2, top = cy - spanY * scale / 2, bottom = cy + spanY * scale / 2;
      svg.append(el('rect', { x: 0, y: 0, width, height, fill: 'var(--sg-background)' }));
      const grid = el('g', { class: 'sg-grid-lines', 'aria-hidden': 'true' });
      for (let i = 0; i < 5; i++) {
        const fraction = i / 4, x = left + (right - left) * fraction, y = top + (bottom - top) * fraction;
        grid.append(el('line', { x1: x, y1: top - 12, x2: x, y2: bottom + 12 }), el('line', { x1: left - 12, y1: y, x2: right + 12, y2: y }));
      }
      svg.appendChild(grid);
      svg.append(el('text', { x: 18, y: 25, class: 'sg-map-title' }, 'RECORDED LOCATIONS'));
      const north = el('g', { transform: 'translate(' + (width - 27) + ',21)', class: 'sg-north', 'aria-hidden': 'true' });
      north.append(el('text', { x: 0, y: 0, 'text-anchor': 'middle' }, 'N'), el('path', { d: 'M0 7 L0 26 M-4 12 L0 7 L4 12', fill: 'none' }));
      svg.appendChild(north);
      svg.append(el('text', { x: left, y: height - 14, class: 'sg-axis' }, Math.abs(loLng).toFixed(3) + '° W'));
      svg.append(el('text', { x: right, y: height - 14, class: 'sg-axis', 'text-anchor': 'end' }, Math.abs(hiLng).toFixed(3) + '° W'));
      svg.append(el('text', { x: 10, y: top - 14, class: 'sg-axis' }, hiLat.toFixed(3) + '° N'));
      const scaleKm = (right - left) > 240 ? 2 : 1;
      const scaleLength = scale * scaleKm / 111.32;
      const sy = height - 30;
      svg.append(el('path', { d: 'M' + (cx - scaleLength / 2) + ' ' + (sy - 4) + ' V' + sy + ' H' + (cx + scaleLength / 2) + ' V' + (sy - 4), class: 'sg-scale', fill: 'none' }));
      svg.append(el('text', { x: cx, y: sy - 8, class: 'sg-axis', 'text-anchor': 'middle' }, scaleKm + ' km'));
      const markers = el('g', { class: 'sg-markers' });
      const ordered = points.filter(p => p.id !== selected.id).concat(selected);
      ordered.forEach(p => {
        const pos = coords.get(p.id), s = status(p, layer), isSelected = p.id === selected.id;
        const g = el('g', { transform: 'translate(' + pos.x.toFixed(2) + ',' + pos.y.toFixed(2) + ')', class: 'sg-point sg-point-' + s.key + (isSelected ? ' is-selected' : ''), role: 'button', tabindex: isSelected ? 0 : -1, 'data-point-id': p.id, 'data-selected': isSelected, 'aria-pressed': isSelected, 'aria-label': p.pin + '. ' + s.label + '. ' + p.lat.toFixed(5) + ' north, ' + Math.abs(p.lng).toFixed(5) + ' west.' });
        g.append(el('circle', { r: 22, fill: 'transparent', class: 'sg-hit' }));
        if (isSelected) g.append(el('circle', { r: mobile ? 16 : 18, class: 'sg-selection-ring' }));
        g.append(el('circle', { r: mobile ? 9.5 : 11, class: 'sg-dot', fill: s.color }));
        g.append(el('text', { 'text-anchor': 'middle', dy: '.36em', class: 'sg-mark', 'aria-hidden': 'true' }, s.mark));
        if (isSelected) {
          const labelW = Math.max(53, p.pin.length * 7 + 19);
          const labelY = pos.y < top + 25 ? 23 : -42;
          g.append(el('rect', { x: -labelW / 2, y: labelY, width: labelW, height: 24, rx: 6, class: 'sg-selected-label-bg' }));
          g.append(el('text', { x: 0, y: labelY + 16, 'text-anchor': 'middle', class: 'sg-selected-label' }, p.pin));
        }
        markers.appendChild(g);
      });
      svg.appendChild(markers);
      select.value = selected.id;
      readout.replaceChildren(html('strong', '', selected.pin), html('span', '', status(selected, layer).label), html('span', 'sg-coordinates', selected.lat.toFixed(5) + ', ' + selected.lng.toFixed(5)));
      renderLegend();
    }
    const resize = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (observer) observer.observe(container); else window.addEventListener('resize', resize);
    render();
    return {
      setLayer(nextLayer) { if (!LAYERS.has(nextLayer)) return; layer = nextLayer; render(); },
      setSelected(id) { const p = resolve(id); if (p) { selected = p; render(); } },
      getSelected() { return selected; },
      exportCsv(filename) {
        const headers = ['point_id', 'pin', 'latitude', 'longitude', 'stuart_named_in_opening', 'any_brand_named_in_opening', 'local_rank'];
        const quote = v => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
        const content = [headers, ...points.map(p => [p.id, p.pin, p.lat, p.lng, p.stuart_named, p.any_brand, p.local_rank])].map(row => row.map(quote).join(',')).join('\r\n');
        if (filename) { const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
        return content;
      },
      destroy() { destroyed = true; cancelAnimationFrame(raf); observer?.disconnect(); window.removeEventListener('resize', resize); container.replaceChildren(); }
    };
  }
  global.StakeoutGrid = { mount };
})(window);

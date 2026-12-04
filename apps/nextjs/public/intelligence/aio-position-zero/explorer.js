/* Stakeout archive explorer. Receipts and opening audits are separate observations. */
(function (global) {
  'use strict';
  const instances = new WeakMap();
  const DEFAULT_SCAN = 'cmwuyriac0002nnr1ci7ry74i';
  const DEFAULT_CAPTURE = DEFAULT_SCAN + '__R3C3';
  const INDUSTRIES = { plumbing: 'Plumbing', legal: 'Legal', painting: 'Painting', security: 'Security', glass_and_windows: 'Glass & windows', hvac: 'HVAC', pressure_washing: 'Pressure washing', home_buying: 'Home buying', roofing: 'Roofing' };
  const LAYER_LABELS = { opening: 'Opening mention', ai_answer: 'AI answer', local_rank: 'Map rank' };
  let sequence = 0;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
  const list = value => Array.isArray(value) ? value : [];
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const first = (...values) => values.find(value => value !== null && value !== undefined && value !== '');
  function tri(value) {
    if (typeof value === 'string') value = value.trim().toLowerCase();
    if ([true, 1, '1', 'true', 'yes'].includes(value)) return true;
    if ([false, 0, '0', 'false', 'no'].includes(value)) return false;
    return null;
  }
  function number(value) {
    if (value == null || typeof value === 'boolean' || String(value).trim() === '') return null;
    const n = Number(value); return Number.isFinite(n) ? n : null;
  }
  function positive(value) { const n = number(value); return n !== null && n > 0 ? n : null; }
  function comma(value) { return new Intl.NumberFormat('en-US').format(Number(value) || 0); }
  function unique(values) { return [...new Set(values.filter(v => v != null && v !== '').map(String))]; }
  function friendlyIndustry(value) { return INDUSTRIES[value] || String(value || 'Unclassified').replace(/_/g, ' '); }
  function safeURL(value, mediaType) {
    if (typeof value !== 'string' || !value.trim()) return '';
    const url = value.trim();
    if (/^https?:\/\//i.test(url)) return url;
    if (mediaType && new RegExp('^data:' + mediaType + '\\/[a-z0-9.+-]+;base64,', 'i').test(url)) return url;
    if (mediaType && /^blob:/i.test(url)) return url;
    if (mediaType && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[\\/]{2}/.test(url) && !/[\r\n<>]/.test(url)) return url;
    return '';
  }
  function dateET(value, fallback) {
    if (!value) return fallback || 'Time unrecorded';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return fallback || 'Time unrecorded';
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) + ' ET';
  }
  function externalLink(url, label, cls) {
    const safe = safeURL(url);
    return safe ? '<a class="' + esc(cls || 'ar-link') + '" href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + '<span aria-hidden="true"> ↗</span></a>' : '';
  }
  function status(value, extra) {
    const v = tri(value);
    return '<span class="ar-status ar-status-' + (v === true ? 'yes' : v === false ? 'no' : 'unknown') + '"><span aria-hidden="true">' + (v === true ? '✓' : v === false ? '−' : '?') + '</span> ' + (v === true ? 'Yes' : v === false ? 'No' : 'Unrecorded') + (extra ? '<small>' + esc(extra) + '</small>' : '') + '</span>';
  }
  function row(label, content) { return '<div class="ar-fact"><dt>' + esc(label) + '</dt><dd>' + content + '</dd></div>'; }
  function entityName(item) { return typeof item === 'string' ? item : String(first(item && item.name, item && item.business_name, item && item.observed_business_name, item && item.title, item && item.business_id, item && item.entity_id, 'Business name unrecorded')); }
  function phoneText(item) { return typeof item === 'string' || typeof item === 'number' ? String(item) : String(first(item && item.phone, item && item.phone_number, item && item.number, item && item.text, item && item.value, 'Phone text unrecorded')); }
  function receipt(capture) { return capture && capture.receipt && typeof capture.receipt === 'object' ? capture.receipt : {}; }
  function isChrome(capture) { return capture.surface_key === 'google_search_chrome' || capture.eligible_chrome_capture === true; }
  function openingTarget(capture) { return tri(own(capture, 'target_opening_named') ? capture.target_opening_named : capture.target_exact_name_in_opening); }
  function reportAio(capture) {
    const r = receipt(capture);
    if (own(r, 'aio_present')) return tri(r.aio_present);
    return tri(own(capture, 'original_report_aio_flag') ? capture.original_report_aio_flag : capture.aio_triggered);
  }
  function normalizedPoint(capture) {
    const r = receipt(capture), placement = r.featured_placement || {};
    return Object.assign({}, capture, {
      id: capture.capture_id,
      target_opening_named: openingTarget(capture),
      report_aio_present: isChrome(capture) ? reportAio(capture) : null,
      target_featured: isChrome(capture) ? tri(r.featured_in_aio) : null,
      target_named_in_answer: isChrome(capture) ? tri(r.named_in_aio) : null,
      card_position: first(r.target_card_position, placement.card_position),
      after_expansion: tri(placement.after_expansion),
      map_rank: first(r.map_pack_rank, capture.map_pack_rank)
    });
  }
  function orderedList(items, empty, className) {
    if (!Array.isArray(items)) return '<p class="ar-unrecorded">' + esc(empty) + '</p>';
    if (!items.length) return '<p class="ar-unrecorded">No entries recorded.</p>';
    return '<ol class="ar-ordered ' + esc(className || '') + '">' + items.map((item, index) => {
      const position = typeof item === 'object' ? positive(first(item.rank, item.position, item.card_position)) : null;
      return '<li value="' + (position || index + 1) + '"><span>' + esc(entityName(item)) + '</span></li>';
    }).join('') + '</ol>';
  }
  function mount(container, data, media) {
    if (typeof container === 'string') container = document.querySelector(container);
    if (!container) throw new Error('StakeoutArchive requires a container.');
    if (!global.StakeoutMultiGrid) throw new Error('Load multi-scan-grid.js before archive-explorer.js.');
    if (instances.has(container)) instances.get(container).destroy();
    const source = data || {}, captures = list(source.captures), scans = list(source.scans), assets = media || {};
    const prefix = 'ar-' + (++sequence);
    const captureById = new Map(captures.map(c => [String(c.capture_id), c]));
    const capturesByScan = new Map();
    captures.forEach(c => { if (!capturesByScan.has(c.scan_id)) capturesByScan.set(c.scan_id, []); capturesByScan.get(c.scan_id).push(c); });
    capturesByScan.forEach(items => items.sort((a, b) => (number(a.row) || 0) - (number(b.row) || 0) || (number(a.column) || 0) - (number(b.column) || 0)));
    const nameByEntity = new Map();
    captures.forEach(c => list(c.cards).concat(list(c.opening_businesses)).forEach(item => {
      const id = first(item.business_id, item.entity_id), name = first(item.name, item.business_name, item.observed_business_name);
      if (id && name) nameByEntity.set(id, name);
    }));
    let selectedScan = scans.find(s => s.scan_id === DEFAULT_SCAN) || scans[0] || null;
    let selectedCapture = null, layer = 'ai_answer', layout = 'geo', receiptTab = 'overview', destroyed = false;
    const filters = { industry: '', target_business: '', keyword: '', search: '' };
    container.classList.add('ar-component');
    container.innerHTML = '<div class="ar-toolbar"><div><span class="ar-eyebrow">EXPLORE THE CAPTURE ARCHIVE</span><p class="ar-archive-size">' + comma(captures.length) + ' captures · ' + comma(scans.length) + ' scans · ' + comma(unique(scans.map(s => s.industry)).length) + ' industries</p></div><button type="button" class="ar-button ar-button-secondary" data-ar-action="download-archive">Download archive <span aria-hidden="true">↓</span></button></div>' +
      '<div class="ar-filters"><label class="ar-filter" for="' + prefix + '-industry"><span>Industry</span><select id="' + prefix + '-industry" data-ar-filter="industry"></select></label><label class="ar-filter" for="' + prefix + '-business"><span>Business</span><select id="' + prefix + '-business" data-ar-filter="target_business"></select></label><label class="ar-filter" for="' + prefix + '-keyword"><span>Keyword</span><select id="' + prefix + '-keyword" data-ar-filter="keyword"></select></label><label class="ar-filter ar-search" for="' + prefix + '-search"><span>Find a scan</span><input id="' + prefix + '-search" type="search" data-ar-filter="search" placeholder="City, date, business or scan ID" autocomplete="off"></label><label class="ar-filter ar-scan-filter" for="' + prefix + '-scan"><span>Recorded scan</span><select id="' + prefix + '-scan" data-ar-filter="scan"></select></label><button type="button" class="ar-reset" data-ar-action="reset">Reset filters</button></div>' +
      '<div class="ar-filter-summary" aria-live="polite"></div>' +
      '<div class="ar-workspace"><section class="ar-grid-panel" aria-labelledby="' + prefix + '-scan-heading"><div class="ar-scan-header"></div><div class="ar-layer-toolbar"><div class="ar-segment" role="group" aria-label="Point measurement">' + Object.entries(LAYER_LABELS).map(([key, label]) => '<button type="button" data-ar-layer="' + key + '" aria-pressed="' + (key === layer) + '">' + label + '</button>').join('') + '</div><div class="ar-layout-control" role="group" aria-label="Point arrangement"><button type="button" data-ar-layout="geo" aria-pressed="true">Geographic</button><button type="button" data-ar-layout="grid" aria-pressed="false">Grid</button></div></div><div class="ar-layer-explainer" id="' + prefix + '-layer-note"></div><div class="ar-plot"></div><div class="ar-scan-stats"></div><div class="ar-scan-footer"></div></section><section class="ar-receipt-panel" aria-labelledby="' + prefix + '-point-heading"><div class="ar-point-receipt"></div></section></div>' +
      '<p class="ar-boundary-note">The AI answer view describes the full recorded answer. Opening mention describes only the audited first two sentences. Source URLs are the sources retained in the receipt; they do not reveal every page Google may have retrieved.</p>' +
      '<dialog class="ar-image-dialog" aria-labelledby="' + prefix + '-image-title"><div class="ar-dialog-head"><h3 id="' + prefix + '-image-title">Evidence frame</h3><button type="button" class="ar-dialog-close" data-ar-action="close-image" aria-label="Close evidence image">×</button></div><div class="ar-dialog-body"></div><p class="ar-dialog-caption"></p></dialog>';
    const $ = selector => container.querySelector(selector);
    const all = selector => Array.from(container.querySelectorAll(selector));
    const selectNodes = { industry: $('[data-ar-filter="industry"]'), target_business: $('[data-ar-filter="target_business"]'), keyword: $('[data-ar-filter="keyword"]'), scan: $('[data-ar-filter="scan"]') };
    const scanHeader = $('.ar-scan-header'), receiptPanel = $('.ar-point-receipt'), scanStats = $('.ar-scan-stats'), scanFooter = $('.ar-scan-footer'), layerNote = $('.ar-layer-explainer'), filterSummary = $('.ar-filter-summary');
    const dialog = $('.ar-image-dialog');
    const grid = global.StakeoutMultiGrid.mount($('.ar-plot'), { points: [], targetName: '', layer, layout, onSelect(point) { selectCapture(point.capture_id || point.id, false); } });
    let mediaOpenTrigger = null;
    function fillSelect(select, values, current, allLabel, labelFn) {
      select.replaceChildren();
      if (allLabel) { const option = document.createElement('option'); option.value = ''; option.textContent = allLabel; select.appendChild(option); }
      values.forEach(value => { const option = document.createElement('option'); option.value = typeof value === 'object' ? value.scan_id : value; option.textContent = labelFn ? labelFn(value) : value; select.appendChild(option); });
      select.value = current || '';
    }
    function matchingScans() {
      return scans.filter(s => (!filters.industry || s.industry === filters.industry) && (!filters.target_business || s.target_business === filters.target_business) && (!filters.keyword || s.keyword === filters.keyword) && (!filters.search || [s.scan_id, s.target_business, s.keyword, s.city, s.state_code, s.scan_start_et, s.scan_start_utc, s.scan_surface].join(' ').toLowerCase().includes(filters.search)));
    }
    function renderFilters(preferredScan) {
      const industries = unique(scans.map(s => s.industry)).sort((a, b) => friendlyIndustry(a).localeCompare(friendlyIndustry(b)));
      if (filters.industry && !industries.includes(filters.industry)) filters.industry = '';
      fillSelect(selectNodes.industry, industries, filters.industry, 'All industries', friendlyIndustry);
      const businessScans = scans.filter(s => !filters.industry || s.industry === filters.industry);
      const businesses = unique(businessScans.map(s => s.target_business)).sort((a, b) => a.localeCompare(b));
      if (filters.target_business && !businesses.includes(filters.target_business)) filters.target_business = '';
      fillSelect(selectNodes.target_business, businesses, filters.target_business, 'All businesses');
      const keywordScans = businessScans.filter(s => !filters.target_business || s.target_business === filters.target_business);
      const keywords = unique(keywordScans.map(s => s.keyword)).sort((a, b) => a.localeCompare(b));
      if (filters.keyword && !keywords.includes(filters.keyword)) filters.keyword = '';
      fillSelect(selectNodes.keyword, keywords, filters.keyword, 'All keywords');
      const matches = matchingScans();
      const wanted = preferredScan || (selectedScan && selectedScan.scan_id);
      selectedScan = matches.find(s => s.scan_id === wanted) || matches[0] || null;
      fillSelect(selectNodes.scan, matches, selectedScan && selectedScan.scan_id, null, s => (s.scan_start_et || dateET(s.scan_start_utc)) + ' · ' + (s.keyword || 'Keyword unrecorded') + ' · ' + comma((capturesByScan.get(s.scan_id) || []).length) + ' points');
      if (!matches.length) { const option = document.createElement('option'); option.value = ''; option.textContent = 'No scans match these filters'; selectNodes.scan.appendChild(option); }
      selectNodes.scan.disabled = !matches.length;
      const matchCount = matches.reduce((sum, s) => sum + (capturesByScan.get(s.scan_id) || []).length, 0);
      filterSummary.innerHTML = '<span><strong>' + comma(matches.length) + '</strong> of ' + comma(scans.length) + ' scans · <strong>' + comma(matchCount) + '</strong> completed captures in this selection</span><span>Recorded observations · no new scans</span>';
      renderScan();
    }
    function renderScan() {
      const points = selectedScan ? capturesByScan.get(selectedScan.scan_id) || [] : [];
      const current = selectedCapture && points.find(p => p.capture_id === selectedCapture.capture_id);
      selectedCapture = current || points.find(p => p.capture_id === DEFAULT_CAPTURE) || points[0] || null;
      grid.setData(points.map(normalizedPoint), { targetName: selectedScan && selectedScan.target_business || 'Target business', selectedId: selectedCapture && selectedCapture.capture_id });
      if (!selectedScan) {
        scanHeader.innerHTML = '<span class="ar-eyebrow">NO MATCHING SCAN</span><h4 id="' + prefix + '-scan-heading">Adjust the filters to explore the archive.</h4>';
        scanStats.innerHTML = ''; scanFooter.innerHTML = ''; renderPoint(); renderLayerNote(); return;
      }
      const s = selectedScan, gridSize = positive(s.configured_grid_size), spacing = positive(s.spacing_km);
      const detail = [s.scan_start_et || dateET(s.scan_start_utc), gridSize ? gridSize + ' × ' + gridSize + ' configured grid' : '', spacing ? Number(spacing.toFixed(2)) + ' km spacing' : ''].filter(Boolean).join(' · ');
      scanHeader.innerHTML = '<span class="ar-eyebrow">' + esc(friendlyIndustry(s.industry)) + ' <span aria-hidden="true">/</span> ' + esc(first(s.city, 'Market unrecorded')) + (s.state_code ? ', ' + esc(s.state_code) : '') + '</span><h4 id="' + prefix + '-scan-heading">' + esc(s.keyword || 'Keyword unrecorded') + '</h4><p class="ar-target-name">' + esc(s.target_business || 'Target business unrecorded') + '</p><p class="ar-scan-meta">' + esc(detail) + '</p><div class="ar-scan-labels"><span>' + esc(s.scan_surface || 'Surface unrecorded') + '</span><span>' + comma(points.length) + ' completed points</span></div>';
      const chrome = points.filter(isChrome), known = chrome.filter(c => c.eligible_chrome_opening === true || ['brand_naming_opening', 'generic_opening_text', 'no_introductory_prose_observed'].includes(c.opening_state));
      const aioCount = chrome.filter(c => tri(c.aio_triggered) === true).length;
      const brandCount = known.filter(c => tri(c.opening_brand_named) === true).length;
      const phoneCount = known.filter(c => tri(c.opening_phone_printed) === true).length;
      scanStats.innerHTML = '<div><strong>' + (chrome.length ? aioCount + '<small>/' + chrome.length + '</small>' : '—') + '</strong><span>AIO recorded</span></div><div><strong>' + (known.length ? brandCount + '<small>/' + known.length + '</small>' : '—') + '</strong><span>Any brand in opening</span></div><div><strong>' + (known.length ? phoneCount + '<small>/' + known.length + '</small>' : '—') + '</strong><span>Phone in opening</span></div><p>Opening denominators include complete, known opening outcomes in this scan.</p>';
      scanFooter.innerHTML = externalLink(s.report_url, 'Open scan in Stakeout', 'ar-report-link') + '<button type="button" class="ar-text-button" data-ar-action="download-scan">Download scan data <span aria-hidden="true">↓</span></button>';
      renderLayerNote(); renderPoint();
    }
    function renderLayerNote() {
      const text = layer === 'opening' ? 'Was this business named in the first two sentences? This layer uses the audit’s normalized exact-name match; aliases may be missed.' : layer === 'ai_answer' ? 'Full-answer visibility from the point receipt: featured position, named status, or unrecorded. Card presence alone does not establish opening prose.' : 'Recorded map-pack rank for the target business. Missing or unranked summaries stay unnumbered.';
      layerNote.textContent = text;
      all('[data-ar-layer]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.arLayer === layer)));
      all('[data-ar-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.arLayout === layout)));
    }
    function selectedAsset(c) {
      const value = assets[c.capture_id] || assets[c.point_id] || {};
      if (typeof value === 'string') return { frame: value };
      return value || {};
    }
    function mediaHTML(c) {
      const asset = selectedAsset(c), frame = safeURL(first(asset.frame, asset.image, asset.frame_url, asset.image_url), 'image'), reportFrame = safeURL(asset.report_frame, 'image'), video = safeURL(first(asset.video, asset.video_url, asset.localvideo, asset.local_video), 'video');
      if (!frame && !video && !reportFrame) return '';
      const title = asset.title || (asset.kind === 'report' ? 'Original point receipt' : 'Recorded phone frame');
      const alt = asset.alt || title + ' · ' + c.pin;
      return '<section class="ar-evidence"><div class="ar-section-label"><h5>Visual evidence</h5><span>Included with this briefing</span></div>' + (frame ? '<button type="button" class="ar-evidence-image ' + (asset.kind === 'report' ? 'ar-evidence-report' : 'ar-evidence-phone') + '" data-ar-action="open-image" aria-label="Enlarge ' + esc(alt) + '"><img src="' + esc(frame) + '" alt="' + esc(alt) + '" loading="lazy"><span>Enlarge original frame <b aria-hidden="true">↗</b></span></button><p class="ar-media-caption">' + esc(title) + (asset.kind !== 'report' && number(first(asset.seek, c.frame_seconds)) !== null ? ' · ' + Number(first(asset.seek, c.frame_seconds)) + 's into recording' : '') + '</p>' : '') + (video ? '<details class="ar-video-details"><summary>Play included recording</summary><video controls playsinline preload="none"' + (frame ? ' poster="' + esc(frame) + '"' : '') + ' src="' + esc(video) + '">Your browser cannot play this recording.</video></details>' : '') + (reportFrame ? '<button type="button" class="ar-text-button ar-report-frame-button" data-ar-action="open-report-image">Open archived report screenshot ↗</button>' : '') + '</section>';
    }
    function cardsFor(c) {
      const raw = list(receipt(c).aio_cards), retained = list(c.cards), cards = raw.length ? raw : retained;
      return cards.map((card, index) => {
        const id = first(card.business_id, card.entity_id), name = first(card.name, card.business_name, nameByEntity.get(id));
        return { name: name || (id ? 'Unnamed business · ' + id : 'Business name unrecorded'), position: positive(first(card.card_position, card.position)), id, index };
      }).sort((a, b) => (a.position || Infinity) - (b.position || Infinity) || a.index - b.index);
    }
    function openingHTML(c) {
      let content = '';
      if (!isChrome(c)) content = '<p class="ar-unrecorded">Opening prose is not evaluated on this recorded surface.</p>';
      else if (c.opening_state === 'no_aio_recorded') content = '<p class="ar-unrecorded">No AI Overview was recorded in this audited capture.</p>';
      else if (c.opening_state === 'incomplete_or_unresolved') content = '<p class="ar-unrecorded">This opening could not be resolved from the retained evidence. It remains unknown.</p>';
      else if (c.opening_state === 'no_introductory_prose_observed') content = '<p class="ar-unrecorded">The audit observed no introductory prose above the answer content.</p>';
      else content = (c.opening_text ? '<blockquote>' + esc(c.opening_text) + '</blockquote>' : '<p class="ar-unrecorded">Opening text was not retained for this point.</p>');
      const businesses = list(c.opening_businesses), openingKnown = isChrome(c) && ['brand_naming_opening', 'generic_opening_text', 'no_introductory_prose_observed'].includes(c.opening_state);
      const entities = businesses.length ? '<div class="ar-opening-entities"><span class="ar-small-label">Entities attributed in the audited opening</span><ol>' + businesses.map(item => '<li><span class="ar-entity-name">' + esc(entityName(item)) + '</span><span class="ar-entity-meta">' + (positive(item.first_actual_sentence) ? 'Sentence ' + positive(item.first_actual_sentence) : 'Sentence unrecorded') + (positive(item.captured_aio_card_position) ? ' · Card ' + positive(item.captured_aio_card_position) : '') + '</span>' + (list(item.printed_phones).length ? '<span class="ar-entity-phones">' + list(item.printed_phones).map(phoneText).map(esc).join(' · ') + '</span>' : '<span class="ar-entity-phones ar-muted">No phone attributed in this opening</span>') + '</li>').join('') + '</ol></div>' : '';
      const outcomeLabel = ({ brand_naming_opening: 'Brand-naming opening', generic_opening_text: 'Generic opening', no_introductory_prose_observed: 'No introductory prose', no_aio_recorded: 'No AI Overview recorded', non_chrome_surface: 'Different recorded surface', incomplete_or_unresolved: 'Opening unresolved' })[c.opening_state] || 'Outcome unrecorded';
      return '<section class="ar-opening-section"><div class="ar-section-label"><h5>First two sentences</h5><span>Audited opening</span></div><dl class="ar-facts ar-opening-facts">' + row('Target exact-name match', status(openingTarget(c))) + row('Any business named', status(openingKnown ? c.opening_brand_named : null)) + row('Any phone printed', status(openingKnown ? c.opening_phone_printed : null)) + '</dl><div class="ar-opening-outcome">' + esc(outcomeLabel) + '</div>' + content + entities + (c.transcript_correction_note ? '<p class="ar-note">' + esc(c.transcript_correction_note) + '</p>' : '') + '<p class="ar-note">The target match is a normalized exact-name check. Linked and unlinked text both count; this is separate from card placement and source citation.</p></section>';
    }
    function sourcesHTML(c) {
      const r = receipt(c), domains = r.source_domains, unreferenced = r.unreferenced_source_domains, urls = r.source_web_urls;
      const domainRows = Array.isArray(domains) ? domains.length ? '<div class="ar-domains">' + domains.map(domain => '<span>' + esc(domain) + '</span>').join('') + '</div>' : '<p class="ar-unrecorded">No cited domains were recorded.</p>' : '<p class="ar-unrecorded">Cited domains were not retained for this point.</p>';
      const looseRows = Array.isArray(unreferenced) ? unreferenced.length ? '<div class="ar-domains ar-domains-secondary">' + unreferenced.map(domain => '<span>' + esc(domain) + '</span>').join('') + '</div>' : '<p class="ar-unrecorded">No unattached source domains were recorded.</p>' : '<p class="ar-unrecorded">Unattached source domains were not retained.</p>';
      function urlRows(items) { return Array.isArray(items) ? items.length ? '<ul class="ar-source-urls">' + items.map(item => {
        const url = typeof item === 'string' ? item : item.url, scope = typeof item === 'object' && item.scope ? String(item.scope).replace(/_/g, ' ') : '';
        return '<li>' + (safeURL(url) ? externalLink(url, url, 'ar-source-url') : '<span>' + esc(url || 'URL unrecorded') + '</span>') + (scope ? '<small>' + esc(scope) + (item.first_seen_phase ? ' · ' + esc(String(item.first_seen_phase).replace(/_/g, ' ')) : '') + '</small>' : '') + '</li>';
      }).join('') + '</ul>' : '<p class="ar-unrecorded">No source URLs were recorded in this group.</p>' : '<p class="ar-unrecorded">Source URLs were not retained for this point.</p>'; }
      const attachedURLs = Array.isArray(urls) ? urls.filter(item => typeof item === 'string' || !/unreferenced|unattached/i.test(item.scope || '')) : null;
      const unattachedURLs = Array.isArray(urls) ? urls.filter(item => typeof item === 'object' && /unreferenced|unattached/i.test(item.scope || '')) : null;
      return '<details class="ar-details ar-sources"><summary>Captured sources <span>' + (Array.isArray(domains) ? domains.length + ' domains' : 'Unrecorded') + '</span></summary><div class="ar-details-content"><h6>Domains captured during the recording</h6><p class="ar-note">Report-wide citation output, including later captured blocks. These domains do not necessarily support the opening sentences.</p>' + domainRows + '<h6>Unattached source domains</h6><p class="ar-note">Retained in the capture, without an attached sentence or site citation.</p>' + looseRows + '<details class="ar-nested-details"><summary>Attached source URLs <span>' + (attachedURLs ? attachedURLs.length : '—') + '</span></summary>' + urlRows(attachedURLs) + '</details><details class="ar-nested-details"><summary>Unattached source URLs <span>' + (unattachedURLs ? unattachedURLs.length : '—') + '</span></summary>' + urlRows(unattachedURLs) + '</details><p class="ar-note">This is the observed source set, not the complete retrieval pool. Capture and screenshot coverage differences are documented under receipt provenance.</p></div></details>';
    }
    function renderPoint() {
      const previousVideo = receiptPanel.querySelector('video'); if (previousVideo) previousVideo.pause();
      if (!selectedCapture) { receiptPanel.innerHTML = '<div class="ar-empty"><span class="ar-eyebrow">POINT RECEIPT</span><h4 id="' + prefix + '-point-heading">No point selected</h4><p>Select a scan to inspect its recorded points.</p></div>'; return; }
      const c = selectedCapture, r = receipt(c), placement = r.featured_placement || {}, chrome = isChrome(c);
      const pointTime = first(r.captured_at, c.captured_at_utc), displayedTime = pointTime ? dateET(pointTime) : c.scan_start_et || dateET(c.scan_start_utc);
      const pointTitle = [c.pin && c.pin.replace(/R(\d+)C(\d+)/, 'R$1·C$2'), c.city || (selectedScan && selectedScan.city)].filter(Boolean).join(' · ');
      const rank = positive(first(r.map_pack_rank, c.map_pack_rank));
      const cardPosition = positive(first(r.target_card_position, placement.card_position)), cardCount = number(first(r.aio_card_count, placement.card_count));
      const featureNote = cardPosition ? 'card #' + cardPosition + (cardCount !== null ? ' of ' + cardCount : '') + (tri(placement.after_expansion) === true ? ' · after expansion' : '') : (tri(r.featured_in_aio) === true ? 'placement unrecorded' : '');
      let website = status(r.website_cited), listing = status(r.google_listing_cited_as_source);
      if (String(r.website_citation_status).toLowerCase() === 'unverified') website = '<span class="ar-status ar-status-unknown"><span aria-hidden="true">?</span> Unverified</span>';
      if (String(first(r.google_listing_citation_status, r.google_listing_cited_as_source_status, r.google_listing_cited_status)).toLowerCase() === 'unverified') listing = '<span class="ar-status ar-status-unknown"><span aria-hidden="true">?</span> Unverified</span>';
      const answerFacts = chrome ? '<dl class="ar-facts">' + row('AI answer recorded', status(reportAio(c))) + row('Featured in answer', status(r.featured_in_aio, featureNote)) + row('Named in answer', status(r.named_in_aio)) + row('Google listing cited (recorded flag)', listing) + row('Listed in sources row', status(first(r.in_sources_row, r.target_in_sources_row))) + row('Website cited', website) + '</dl>' : '<p class="ar-unrecorded">This capture is from ' + esc(c.scan_surface || 'a non-Chrome surface') + '. Chrome AI Overview flags do not apply.</p>';
      const cards = cardsFor(c), coords = number(c.latitude) !== null && number(c.longitude) !== null ? Number(c.latitude).toFixed(6) + ', ' + Number(c.longitude).toFixed(6) : 'Coordinates unrecorded';
      const cardList = cards.length ? '<ul class="ar-card-list">' + cards.map(card => '<li><span class="ar-card-position">' + (card.position ? '#' + card.position : '?') + '</span><span>' + esc(card.name) + (card.position ? '' : '<small>Card position unrecorded</small>') + '</span></li>').join('') + '</ul>' : '<p class="ar-unrecorded">An ordered card roster was not retained for this point.</p>';
      const lists = '<details class="ar-details ar-rank-details"><summary>Map pack & AI order <span>' + (cards.length ? cards.length + ' retained cards' : 'Point-level lists') + '</span></summary><div class="ar-details-content"><h6>Map pack · top 3</h6>' + orderedList(r.map_pack_top3, 'The ordered map top three was not retained for this point.') + '<h6>AI answer · first 3 named</h6>' + orderedList(r.aio_first3_named, 'The first three named in the full answer were not retained. Card order is shown separately below.') + '<h6>Retained AI business cards</h6>' + cardList + '<p class="ar-note">These are separate lists. A retained card does not establish a first-two-sentence mention or initial featured placement.</p></div></details>';
      const narrative = r.captured_narrative_text ? '<details class="ar-details"><summary>Captured answer text <span>Full recording extraction</span></summary><div class="ar-details-content"><p class="ar-note">This report-wide extraction can concatenate multiple captured blocks and omit card labels. It is separate from the corrected opening transcript.</p><div class="ar-full-narrative">' + esc(r.captured_narrative_text) + '</div></div></details>' : '';
      const qualityNotes = unique(list(r.quality_notes));
      const provenance = '<details class="ar-details ar-provenance"><summary>Receipt provenance <span>IDs & coverage</span></summary><div class="ar-details-content"><dl class="ar-provenance-list">' + row('Capture ID', '<code>' + esc(c.capture_id) + '</code>') + row('Point ID', '<code>' + esc(c.point_id || r.point_id || 'Unrecorded') + '</code>') + row('Scan ID', '<code>' + esc(c.scan_id) + '</code>') + row('Surface', esc(c.scan_surface || 'Unrecorded')) + row('Coordinates', esc(coords)) + (c.coordinate_source ? row('Coordinate source', esc(c.coordinate_source)) : '') + row('Point timestamp', pointTime ? esc(dateET(pointTime)) : 'Unrecorded') + row('Scan started', esc(c.scan_start_et || dateET(c.scan_start_utc))) + '</dl>' + (qualityNotes.length ? '<ul class="ar-quality-notes">' + qualityNotes.map(note => '<li>' + esc(note) + '</li>').join('') + '</ul>' : '') + '<button type="button" class="ar-text-button" data-ar-action="download-point">Download point data ↓</button></div></details>';
      const sourceLinks = externalLink(c.report_url || (selectedScan && selectedScan.report_url), 'Open source report', 'ar-button ar-button-secondary') + externalLink(c.video_url, 'Open original recording', 'ar-button ar-button-secondary') + externalLink(c.receipt_url, 'Open evidence payload', 'ar-payload-link');
      const asset = selectedAsset(c), hasVideo = !!safeURL(first(asset.video, asset.video_url, asset.localvideo, asset.local_video), 'video');
      const excerptText = c.opening_text ? String(c.opening_text).trim() : '';
      const excerpt = excerptText.length > 260 ? excerptText.slice(0, 260).replace(/\s+\S*$/, '') + '…' : excerptText;
      const noOpeningText = ({ no_aio_recorded: 'No AI Overview was recorded in this audited capture.', no_introductory_prose_observed: 'No introductory prose was observed above the answer content.', non_chrome_surface: 'Opening prose is not evaluated on this recorded surface.', incomplete_or_unresolved: 'The retained evidence did not resolve this opening.' })[c.opening_state] || 'Opening text was not retained for this point.';
      const openingBrief = '<section class="ar-opening-brief"><div class="ar-section-label"><h5>Opening excerpt</h5><span>Audited first two sentences</span></div>' + (excerpt ? '<blockquote>' + esc(excerpt) + '</blockquote>' : '<p class="ar-unrecorded">' + esc(noOpeningText) + '</p>') + '<button type="button" class="ar-text-button" data-ar-receipt-tab="opening">Inspect opening & attributed entities →</button></section>';
      const tabs = [['overview', 'Overview'], ['opening', 'Opening'], ['media', 'Media'], ['sources', 'Sources']];
      const tabsHTML = '<div class="ar-receipt-tabs" role="tablist" aria-label="Point receipt details">' + tabs.map(([key, label]) => '<button type="button" role="tab" id="' + prefix + '-tab-' + key + '" aria-controls="' + prefix + '-panel-' + key + '" aria-selected="' + (receiptTab === key) + '" tabindex="' + (receiptTab === key ? '0' : '-1') + '" data-ar-receipt-tab="' + key + '"' + (key === 'media' && hasVideo ? ' aria-label="Media, included recording available"' : '') + '>' + label + (key === 'media' && hasVideo ? '<span class="ar-video-badge" aria-hidden="true">▶</span>' : '') + '</button>').join('') + '</div>';
      const contents = {
        overview: '<section class="ar-answer-section"><div class="ar-section-label"><h5>AI answer</h5><span>Full answer, including cards</span></div>' + answerFacts + '</section>' + lists + openingBrief + (hasVideo ? '<div class="ar-included-video"><button type="button" data-ar-receipt-tab="media"><span aria-hidden="true">▶</span> View included phone recording</button></div>' : ''),
        opening: openingHTML(c),
        media: mediaHTML(c) || '<div class="ar-empty ar-media-unavailable"><h5>No media is embedded for this point.</h5><p>Open the source report below to inspect its available evidence.</p></div>',
        sources: sourcesHTML(c).replace('<details class="ar-details ar-sources">', '<details class="ar-details ar-sources" open>') + narrative + provenance
      };
      const panels = tabs.map(([key]) => '<div class="ar-receipt-tabpanel" role="tabpanel" id="' + prefix + '-panel-' + key + '" aria-labelledby="' + prefix + '-tab-' + key + '" tabindex="0" data-ar-panel="' + key + '"' + (receiptTab === key ? '' : ' hidden') + '>' + contents[key] + '</div>').join('');
      receiptPanel.innerHTML = '<header class="ar-receipt-header"><span class="ar-eyebrow">POINT RECEIPT</span><h4 id="' + prefix + '-point-heading">' + esc(pointTitle || 'Recorded point') + '</h4><p class="ar-point-keyword">' + esc(c.keyword || '') + '</p><div class="ar-time-label"><span>' + (pointTime ? 'Point timestamp' : 'Scan started') + '</span><strong>' + esc(displayedTime) + '</strong></div><div class="ar-rank-strip"><span>Map pack</span><strong>' + (rank ? '#' + rank : '<span class="ar-rank-unrecorded">' + (c.map_rank_summary_available ? 'No rank in retained summary' : 'Unrecorded') + '</span>') + '</strong></div></header>' + tabsHTML + panels + '<div class="ar-receipt-links">' + sourceLinks + '<p>Original Stakeout evidence may require sign-in. Included media opens directly in the Media tab.</p></div>';
    }
    function activateReceiptTab(value, focus) {
      if (!['overview', 'opening', 'media', 'sources'].includes(value)) return;
      receiptTab = value;
      receiptPanel.querySelectorAll('[role="tab"][data-ar-receipt-tab]').forEach(button => {
        const active = button.dataset.arReceiptTab === value;
        button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
        if (active && focus) button.focus({ preventScroll: true });
      });
      receiptPanel.querySelectorAll('[data-ar-panel]').forEach(panel => { panel.hidden = panel.dataset.arPanel !== value; });
      if (value !== 'media') { const video = receiptPanel.querySelector('video'); if (video) video.pause(); }
    }
    function selectCapture(id, syncGrid) {
      const c = captureById.get(String(id));
      if (!c || !selectedScan || c.scan_id !== selectedScan.scan_id) return;
      const oldVideo = receiptPanel.querySelector('video'); if (oldVideo) oldVideo.pause();
      selectedCapture = c;
      if (syncGrid) grid.setSelected(c.capture_id);
      renderPoint();
    }
    function download(filename, payload) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function openImage(trigger, useReportFrame) {
      if (!selectedCapture) return;
      const asset = selectedAsset(selectedCapture), frame = safeURL(useReportFrame ? asset.report_frame : first(asset.frame, asset.image, asset.frame_url, asset.image_url), 'image');
      if (!frame) return;
      mediaOpenTrigger = trigger;
      $('#' + prefix + '-image-title').textContent = useReportFrame ? selectedCapture.pin + ' · Archived report screenshot' : asset.title || selectedCapture.pin + ' · Evidence frame';
      $('.ar-dialog-body').innerHTML = '<img src="' + esc(frame) + '" alt="' + esc(useReportFrame ? 'Archived report screenshot for ' + selectedCapture.pin : asset.alt || 'Original evidence frame for ' + selectedCapture.pin) + '" class="' + (useReportFrame || asset.kind === 'report' ? 'ar-dialog-report' : 'ar-dialog-phone') + '">';
      $('.ar-dialog-caption').textContent = (selectedCapture.pin || '') + ' · ' + (selectedCapture.keyword || '') + (asset.title ? ' · ' + asset.title : '');
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
      $('.ar-dialog-close').focus();
    }
    function closeImage() { if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); }
    function onClick(event) {
      const button = event.target.closest('[data-ar-action],[data-ar-layer],[data-ar-layout],[data-ar-receipt-tab]');
      if (!button || !container.contains(button)) return;
      if (button.dataset.arReceiptTab) { activateReceiptTab(button.dataset.arReceiptTab, button.getAttribute('role') !== 'tab'); return; }
      if (button.dataset.arLayer) { layer = button.dataset.arLayer; grid.setLayer(layer); renderLayerNote(); return; }
      if (button.dataset.arLayout) { layout = button.dataset.arLayout; grid.setLayout(layout); renderLayerNote(); return; }
      const action = button.dataset.arAction;
      if (action === 'reset') { Object.keys(filters).forEach(key => { filters[key] = ''; }); $('[data-ar-filter="search"]').value = ''; renderFilters(DEFAULT_SCAN); }
      else if (action === 'download-archive') download('stakeout-capture-archive.json', source);
      else if (action === 'download-scan' && selectedScan) download('stakeout-scan-' + selectedScan.scan_id + '.json', { scope: source.scope, definitions: source.definitions, scan: selectedScan, captures: capturesByScan.get(selectedScan.scan_id) || [] });
      else if (action === 'download-point' && selectedCapture) download('stakeout-point-' + selectedCapture.capture_id + '.json', selectedCapture);
      else if (action === 'open-image') openImage(button);
      else if (action === 'open-report-image') openImage(button, true);
      else if (action === 'close-image') closeImage();
    }
    function onChange(event) {
      const key = event.target.dataset.arFilter;
      if (!key || key === 'search') return;
      if (key === 'scan') { selectedScan = scans.find(s => s.scan_id === event.target.value) || null; renderScan(); }
      else { filters[key] = event.target.value; if (key === 'industry') { filters.target_business = ''; filters.keyword = ''; } if (key === 'target_business') filters.keyword = ''; renderFilters(); }
    }
    function onInput(event) { if (event.target.dataset.arFilter === 'search') { filters.search = event.target.value.trim().toLowerCase(); renderFilters(); } }
    function onKeydown(event) {
      const tab = event.target.closest('[role="tab"][data-ar-receipt-tab]');
      if (!tab || !container.contains(tab) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const keys = ['overview', 'opening', 'media', 'sources'], index = keys.indexOf(tab.dataset.arReceiptTab);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 3 : (index + (event.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
      activateReceiptTab(keys[next], true);
    }
    function onDialogClose() { if (mediaOpenTrigger && mediaOpenTrigger.isConnected) mediaOpenTrigger.focus({ preventScroll: true }); }
    function onDialogClick(event) { if (event.target === dialog) closeImage(); }
    container.addEventListener('click', onClick); container.addEventListener('change', onChange); container.addEventListener('input', onInput); container.addEventListener('keydown', onKeydown);
    dialog.addEventListener('close', onDialogClose); dialog.addEventListener('click', onDialogClick);
    renderFilters(selectedScan && selectedScan.scan_id);
    const api = {
      select(scanId, pointId) {
        if (destroyed || !scans.some(s => s.scan_id === scanId)) return;
        Object.keys(filters).forEach(key => { filters[key] = ''; }); $('[data-ar-filter="search"]').value = ''; renderFilters(scanId);
        const points = capturesByScan.get(scanId) || [];
        const c = points.find(item => item.capture_id === pointId || item.point_id === pointId || item.pin === pointId);
        if (c) selectCapture(c.capture_id, true);
      },
      setLayer(value) { if (own(LAYER_LABELS, value)) { layer = value; grid.setLayer(value); renderLayerNote(); } },
      setLayout(value) { if (value === 'geo' || value === 'grid') { layout = value; grid.setLayout(value); renderLayerNote(); } },
      setReceiptTab(value) { activateReceiptTab(value, false); },
      getSelected() { return selectedCapture; },
      getState() { return { scan_id: selectedScan && selectedScan.scan_id, capture_id: selectedCapture && selectedCapture.capture_id, layer, layout, receiptTab, filters: Object.assign({}, filters) }; },
      destroy() {
        if (destroyed) return; destroyed = true;
        const video = receiptPanel.querySelector('video'); if (video) video.pause();
        if (dialog.open) closeImage();
        grid.destroy(); container.removeEventListener('click', onClick); container.removeEventListener('change', onChange); container.removeEventListener('input', onInput); container.removeEventListener('keydown', onKeydown);
        dialog.removeEventListener('close', onDialogClose); dialog.removeEventListener('click', onDialogClick); container.replaceChildren(); container.classList.remove('ar-component'); instances.delete(container);
      }
    };
    instances.set(container, api); return api;
  }
  global.StakeoutArchive = { mount };
  function autoMount() {
    const container = document.getElementById('archive-explorer'), dataScript = document.getElementById('archive-data');
    if (!container || !dataScript || instances.has(container)) return;
    try {
      const mediaScript = document.getElementById('archive-media');
      const media = mediaScript ? JSON.parse(mediaScript.textContent) : {}, articleScript = document.getElementById('article-media');
      if (articleScript && Object.values(media).some(entry => entry && entry.article_media_key)) {
        const articleMedia = JSON.parse(articleScript.textContent);
        Object.keys(media).forEach(id => { const entry = media[id]; if (entry && entry.article_media_key && articleMedia[entry.article_media_key]) media[id] = Object.assign({}, articleMedia[entry.article_media_key], entry); });
      }
      global.stakeoutArchiveExplorer = mount(container, global.STAKEOUT_ARCHIVE_DATA || JSON.parse(dataScript.textContent), media);
    } catch (error) {
      container.classList.add('ar-component'); container.innerHTML = '<div class="ar-empty"><h3>Archive could not be loaded</h3><p>The embedded data or required grid module is unavailable. The original evidence links elsewhere in this article remain available.</p></div>';
      if (global.console && global.console.error) global.console.error('Stakeout archive explorer:', error);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount, { once: true }); else autoMount();
})(window);

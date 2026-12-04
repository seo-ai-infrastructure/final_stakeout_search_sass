/* Stakeout Intelligence article: framework-free, progressively readable, no network dependency. */
(function () {
  'use strict';
  const data = JSON.parse(document.getElementById('article-data').textContent);
  const media = JSON.parse(document.getElementById('article-media').textContent);
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const points = data.grid.points;
  const caseMap = new Map(data.cases.map(c => [c.id, c]));
  const pointMap = new Map(points.map(p => [p.point_id, p]));
  const mediaByPoint = new Map();
  Object.entries(media).forEach(([key, asset]) => {
    if (asset.case_id && caseMap.has(asset.case_id)) {
      const point = caseMap.get(asset.case_id).point_id;
      if (!mediaByPoint.has(point) || asset.video) mediaByPoint.set(point, key);
    }
  });
  let selected = points.find(p => p.pin === 'R5C4') || points[0];
  let activeTab = 'frame';
  let activeLayer = 'stuart';
  let grid;
  let toastTimer;
  const timeFormat = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true});
  function captureTime(p) { return timeFormat.format(new Date(p.captured_at_utc)) + ' ET'; }
  function layoutLabel(p) {
    if (p.layout === 'own_one_box') return 'Local layout: Stuart’s One-Box';
    if (p.layout === 'competitor_one_box') return 'Local layout: ' + (p.one_box_holder || 'competitor') + ' One-Box';
    return 'Local layout: ordinary local results';
  }
  function toast(text) {
    clearTimeout(toastTimer);
    $('#toast').textContent = text;
    $('#toast').classList.add('visible');
    toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 2800);
  }
  function download(content, name, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], {type:mime || 'application/json'});
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Download prepared: ' + name);
  }
  function downloadData() { download(JSON.stringify(data, null, 2), 'Stakeout_Intelligence_Evidence.json'); }
  function pauseVideos(root) { $$('video', root).forEach(v => v.pause()); }
  function buildVideo(key) {
    const m = media[key], v = document.createElement('video');
    v.controls = true; v.playsInline = true; v.preload = 'metadata'; v.poster = m.frame;
    v.setAttribute('aria-label', m.title + ' — original screen recording');
    v.src = m.video;
    v.addEventListener('loadedmetadata', () => { if (Number.isFinite(v.duration) && v.duration > m.seek) v.currentTime = m.seek; }, {once:true});
    v.addEventListener('play', () => $$('video').forEach(other => { if (other !== v) other.pause(); }));
    return v;
  }
  function showTab(tab, focus) {
    activeTab = tab;
    $$('.media-tabs [role="tab"]').forEach(b => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    $$('.media-pane').forEach(pane => { pane.hidden = pane.id !== 'pane-' + tab; });
    if (tab !== 'video') pauseVideos($('#pane-video'));
    if (tab === 'video' && !$('#pane-video').dataset.ready) renderVideoPane();
  }
  function renderVideoPane() {
    const pane = $('#pane-video'); pane.replaceChildren(); pane.dataset.ready = 'true';
    const key = mediaByPoint.get(selected.point_id), asset = media[key];
    if (asset && asset.video) {
      pane.appendChild(buildVideo(key));
      const note = document.createElement('p'); note.className = 'media-caption';
      note.textContent = 'ORIGINAL RECORDING · ' + Math.round(asset.duration) + ' SEC · STARTS AT 00:' + String(asset.seek).padStart(2,'0');
      pane.appendChild(note);
      const transcript = document.createElement('details'); transcript.className = 'inline-transcript';
      const summary = document.createElement('summary'); summary.textContent = 'Read the opening transcript';
      const p = document.createElement('p'); p.textContent = selected.opening_text;
      transcript.append(summary,p);pane.appendChild(transcript);
    } else {
      pane.innerHTML = '<div class="media-empty"><h4>This pin’s original is in the source report.</h4><p>Three recordings are included in this portable article. Additional pin recordings open through Stakeout and may require a sign-in.</p><a class="button secondary full" href="' + esc(selected.video_url) + '" target="_blank" rel="noopener">Open this pin’s recording ↗</a><p class="transcript-note">The audited opening remains available in the Opening text tab.</p></div>';
    }
  }
  function renderBadge() {
    const badge=$('#pin-outcome');
    const yes=activeLayer==='any_brand'?selected.any_brand_named:activeLayer==='local_rank'?(selected.map_pack_rank>0&&selected.map_pack_rank<=3):selected.stuart_named;
    badge.textContent=activeLayer==='any_brand'?(selected.any_brand_named?'Business named':'Generic opening'):activeLayer==='local_rank'?(selected.map_pack_rank>0?'Local rank '+selected.map_pack_rank:'Rank unavailable'):(selected.stuart_named?'Stuart’s named':'Stuart’s absent');
    badge.classList.toggle('absent',!yes);
  }
  function renderPin(p, initial) {
    selected = pointMap.get(p.point_id) || p;
    pauseVideos($('#pin-inspector'));
    $('#pin-title').textContent = selected.pin;
    renderBadge();
    $('#pin-time').textContent = captureTime(selected);
    $('#pin-layout').textContent = layoutLabel(selected);
    $('#pin-transcript').textContent = selected.opening_text || 'Opening text is not available in this audit.';
    $('#pin-report').href = selected.report_url;
    $('#pin-coordinates').textContent = selected.latitude.toFixed(6) + ', ' + selected.longitude.toFixed(6) + ' · ' + selected.pin;
    const roster = $('#pin-roster'); roster.replaceChildren();
    selected.cards.forEach(c => {const li=document.createElement('li');li.value=c.position;li.textContent=c.name || c.entity_id;roster.appendChild(li);});
    if (!selected.cards.length) {const li=document.createElement('li');li.textContent='No ordered cards retained.';roster.appendChild(li);}
    const key = mediaByPoint.get(selected.point_id), asset = media[key], pane = $('#pane-frame');
    pane.replaceChildren();
    if (asset) {
      const b = document.createElement('button'); b.type='button'; b.className=asset.kind==='report'?'report-frame':'phone-frame';
      b.setAttribute('aria-label', 'Enlarge original ' + (asset.kind==='report'?'report screenshot':'recording frame') + ' for ' + selected.pin);
      const img = document.createElement('img'); img.src=asset.frame;img.alt=asset.alt;
      b.appendChild(img);b.addEventListener('click',()=>openImage(key));pane.appendChild(b);
      const caption=document.createElement('p');caption.className='media-caption';caption.textContent=asset.kind==='report'?'ORIGINAL REPORT SCREENSHOT · CLICK TO EXPAND':'ORIGINAL PHONE FRAME · 00:20 · CLICK TO EXPAND';pane.appendChild(caption);
    } else {
      pane.innerHTML='<div class="media-empty"><h4>Audited opening available</h4><blockquote>' + esc(selected.opening_text) + '</blockquote><p class="transcript-note">This pin has no separately packaged screenshot. Inspect its recording in the source report.</p><a class="button secondary full" href="' + esc(selected.video_url) + '" target="_blank" rel="noopener">Open original recording ↗</a></div>';
    }
    $('#pane-video').replaceChildren(); delete $('#pane-video').dataset.ready;
    showTab(initial ? 'frame' : (asset ? 'frame' : 'text'));
    const details = $('.card-details'); details.open = false;
  }
  function selectPin(pin) {
    const p = points.find(p=>p.pin===pin);
    if (!p) return;
    grid.setSelected(p.point_id); renderPin(p);
  }
  function openImage(key) {
    const m=media[key];if(!m)return;
    const c=caseMap.get(m.case_id),dialog=$('#evidence-dialog');
    pauseVideos(document);
    $('#dialog-title').textContent=m.title;
    $('#dialog-eyebrow').textContent=m.kind==='report'?'ARCHIVED REPORT SCREENSHOT':'FRAME FROM ORIGINAL RECORDING';
    const body=$('#dialog-body');body.replaceChildren();
    const img=document.createElement('img');img.src=m.frame;img.alt=m.alt;img.className='dialog-image'+(m.kind==='report'?'':' phone');body.appendChild(img);
    const caption=document.createElement('p');caption.className='dialog-caption';
    caption.innerHTML=esc(c.pin+' · '+captureTime(c))+' · '+(m.kind==='report'?'Unaltered archived report screenshot.':'Unaltered frame extracted at 00:20.')+' <a href="'+esc(c.report_url)+'" target="_blank" rel="noopener">Open source report ↗</a>';
    body.appendChild(caption);dialog.showModal();
  }
  function watch(key) {
    const m=media[key];if(!m||!m.video)return;
    const c=caseMap.get(m.case_id),dialog=$('#evidence-dialog');
    pauseVideos(document);
    $('#dialog-title').textContent=m.title;
    $('#dialog-eyebrow').textContent='ORIGINAL MOBILE RECORDING';
    const body=$('#dialog-body');body.replaceChildren();
    const layout=document.createElement('div');layout.className='dialog-video-layout';
    const v=buildVideo(key);layout.appendChild(v);
    const copy=document.createElement('div');copy.className='dialog-video-copy';
    copy.innerHTML='<span class="transcript-label">FIRST TWO SENTENCES · AUDITED TRANSCRIPT</span><blockquote>'+esc(c.opening_text)+'</blockquote><a href="'+esc(c.report_url)+'" target="_blank" rel="noopener">Open source report ↗</a><p class="recording-detail">'+esc(c.pin+' · '+captureTime(c))+'<br>'+esc(c.latitude.toFixed(6)+', '+c.longitude.toFixed(6))+'<br>Original length: '+Math.round(m.duration)+' seconds · Opening at approximately 00:20</p><p>The full recording is included. Use the player controls to move earlier or continue through the capture.</p>';
    layout.appendChild(copy);body.appendChild(layout);dialog.showModal();
    const play = v.play();if(play&&play.catch)play.catch(()=>{});
  }
  function offer(kind) { location.href = kind==='enterprise' ? '/services' : '/lab'; }
  function renderGallery() {
    const list=[
      ['report_solo','Solo opening','Stuart’s alone in the first sentence.','A brand mention counts even when no phone number is printed.'],
      ['report_shared','Shared opening','Stuart’s and 1-Tom, both with phones.','The original frame names both providers above the business cards.'],
      ['report_multi','Six-brand shortlist','Several businesses share one opening.','A crowded lead can name six businesses without printing a phone number.'],
      ['report_competitor','Competitor opening','Five competitors. Stuart’s omitted.','The two introductory sentences name five alternatives and their phone numbers.']
    ];
    const target=$('#receipt-gallery');
    list.forEach(([key,label,title,description])=>{
      const m=media[key],c=caseMap.get(m.case_id),card=document.createElement('article');card.className='gallery-card';
      card.innerHTML='<button type="button" class="gallery-image" aria-label="Enlarge '+esc(label)+' report screenshot"><img src="'+m.frame+'" alt="'+esc(m.alt)+'" loading="eager"></button><div class="gallery-card-body"><span class="gallery-meta">'+esc(c.pin+' · '+(c.scan_id===data.grid.scan_id?'NOV 28':'NOV 30')+' · '+label.toUpperCase())+'</span><h3>'+esc(title)+'</h3><p>'+esc(description)+'</p><a href="'+esc(c.report_url)+'" target="_blank" rel="noopener">Open source report ↗</a></div>';
      $('button',card).addEventListener('click',()=>openImage(key));target.appendChild(card);
    });
  }
  function renderPool() {
    const root=$('#pool-chart');
    data.pool.businesses.forEach(b=>{
      const row=document.createElement('div');row.className='pool-row';
      const pct=(b.roster_count/206*100),rate=b.opening_count/b.roster_count*100;
      row.innerHTML='<div class="pool-business">'+esc(b.short_name)+'<span>'+pct.toFixed(1)+'% roster coverage</span></div><div class="pool-bar-wrap"><div class="pool-bar" role="img" aria-label="'+esc(b.name+': '+b.roster_count+' of 206 rosters')+'"><span style="width:'+pct.toFixed(3)+'%"></span></div><span class="pool-count">'+b.roster_count+'/206</span></div><div class="pool-rate">'+rate.toFixed(1)+'%<span>'+b.opening_count+'/'+b.roster_count+' openings</span></div>';
      root.appendChild(row);
    });
  }
  function init() {
    const view=new URLSearchParams(location.search).get('view');
    if(view==='evidence'||view==='offer'||view==='archive')document.body.dataset.view=view;
    $$('img[data-media]').forEach(img=>{img.src=media[img.dataset.media].frame;});
    grid=window.StakeoutGrid.mount($('#scan-grid'),{points:selected?points:[],selectedId:selected.point_id,layer:'stuart',onSelect:p=>renderPin(p)});
    renderPin(selected,true);renderGallery();renderPool();
    $$('[data-layer]').forEach(b=>b.addEventListener('click',()=>{
      $$('[data-layer]').forEach(x=>{x.classList.toggle('is-active',x===b);x.setAttribute('aria-pressed',String(x===b));});
      activeLayer=b.dataset.layer;grid.setLayer(activeLayer);renderBadge();
    }));
    $$('[data-pin]').forEach(b=>b.addEventListener('click',()=>selectPin(b.dataset.pin)));
    $$('[data-tab]').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.tab)));
    $('.media-tabs').addEventListener('keydown',e=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
      e.preventDefault();const tabs=['frame','video','text'];let i=tabs.indexOf(activeTab);
      i=e.key==='Home'?0:e.key==='End'?2:(i+(e.key==='ArrowRight'?1:2))%3;showTab(tabs[i],true);
    });
    $$('[data-watch]').forEach(b=>b.addEventListener('click',()=>watch(b.dataset.watch)));
    $$('[data-enlarge]').forEach(b=>b.addEventListener('click',()=>openImage(b.dataset.enlarge)));
    $$('[data-offer]').forEach(b=>b.addEventListener('click',()=>offer(b.dataset.offer)));
    $$('.close-dialog').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
    $$('dialog').forEach(d=>{
      d.addEventListener('close',()=>pauseVideos(d));
      d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}});
    });
    $('#download-grid').addEventListener('click',()=>{
      const fields=['pin','point_id','latitude','longitude','captured_at_utc','any_brand_named','stuart_named','layout','one_box_holder','opening_text','report_url'];
      const csv=[fields.join(','),...points.map(p=>fields.map(f=>'"'+String(p[f]??'').replace(/"/g,'""')+'"').join(','))].join('\r\n');
      download('\uFEFF'+csv,'Stakeout_Nov28_64_Pin_Openings.csv','text/csv;charset=utf-8');
    });
    $('#download-pin').addEventListener('click',()=>download(JSON.stringify(selected,null,2),'Stakeout_Nov28_'+selected.pin+'.json'));
    $('#download-evidence').addEventListener('click',downloadData);$('#sidebar-download-data').addEventListener('click',downloadData);
    $('#download-pool').addEventListener('click',()=>{
      const csv=['business,roster_count,roster_denominator,opening_count,conditional_opening_denominator',...data.pool.businesses.map(b=>'"'+b.name.replace(/"/g,'""')+'",'+[b.roster_count,206,b.opening_count,b.roster_count].join(','))].join('\r\n');
      download('\uFEFF'+csv,'Stakeout_Recurring_Business_Pool.csv','text/csv;charset=utf-8');
    });
    const sections=$$('.on-this-page a').map(a=>({a,node:$(a.getAttribute('href'))}));
    let scheduled=false;
    function scrollUpdate(){
      scheduled=false;
      const max=document.documentElement.scrollHeight-innerHeight;
      $('#reading-progress').style.width=(max>0?Math.max(0,Math.min(100,scrollY/max*100)):0)+'%';
      let active=sections[0];sections.forEach(s=>{if(s.node.getBoundingClientRect().top<190)active=s;});
      sections.forEach(s=>{s.a.classList.toggle('active',s===active);if(s===active)s.a.setAttribute('aria-current','location');else s.a.removeAttribute('aria-current');});
    }
    addEventListener('scroll',()=>{if(!scheduled){scheduled=true;requestAnimationFrame(scrollUpdate);}},{passive:true});scrollUpdate();
  }
  init();
})();

/* Stakeout MultiGrid — dependency-free plot of recorded point observations. */
(function (global) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const LAYERS = new Set(['opening', 'ai_answer', 'local_rank']);
  const LAYOUTS = new Set(['geo', 'grid']);
  let instances = 0;
  function tri(value) {
    if (typeof value === 'string') value = value.trim().toLowerCase();
    if (value === true || value === 1 || value === '1' || value === 'true' || value === 'yes') return true;
    if (value === false || value === 0 || value === '0' || value === 'false' || value === 'no') return false;
    return null;
  }
  function number(value) {
    if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '') || typeof value === 'boolean') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function positive(value) { const n = number(value); return n !== null && n > 0 ? n : null; }
  function firstDefined() { for (const v of arguments) if (v !== undefined) return v; return undefined; }
  function svgNode(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v)));
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function node(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function normalize(input, index) {
    const p = Object.assign({}, input);
    const parsed = String(p.pin || '').match(/R\s*(\d+).*?C\s*(\d+)/i);
    const row = positive(firstDefined(p.row, p.grid_row, parsed && parsed[1]));
    const column = positive(firstDefined(p.column, p.col, p.grid_column, parsed && parsed[2]));
    const id = String(p.id || p.point_id || p.capture_id || (row && column ? 'r' + row + 'c' + column : 'point-' + index));
    const lat = number(firstDefined(p.latitude, p.lat)), lng = number(firstDefined(p.longitude, p.lng));
    return Object.assign(p, {
      id,
      pin: String(p.pin || (row && column ? 'R' + row + 'C' + column : 'Point ' + (index + 1))),
      row, column,
      latitude: lat !== null && lat >= -90 && lat <= 90 ? lat : null,
      longitude: lng !== null && lng >= -180 && lng <= 180 ? lng : null,
      target_opening_named: tri(p.target_opening_named),
      report_aio_present: tri(p.report_aio_present),
      target_featured: tri(p.target_featured),
      target_named_in_answer: tri(p.target_named_in_answer),
      card_position: positive(firstDefined(p.card_position, p.target_card_position)),
      after_expansion: tri(firstDefined(p.after_expansion, p.featured_after_expansion)),
      map_rank: positive(firstDefined(p.map_rank, p.map_pack_rank, p.local_rank))
    });
  }
  function state(point, layer) {
    if (layer === 'opening') {
      if (point.target_opening_named === true) return { key: 'opening_yes', mark: '+', label: 'Exact target name found in the first two opening sentences', color: 'var(--smg-opening)' };
      if (point.target_opening_named === false) return { key: 'absent', mark: '−', label: 'No exact target-name match in the first two opening sentences; aliases may be missed', color: 'var(--smg-absent)' };
      return { key: 'unknown', mark: '?', label: 'First-two-sentence outcome unrecorded', color: 'var(--smg-unknown)' };
    }
    if (layer === 'local_rank') {
      if (point.map_rank === null) return { key: 'unknown', mark: '?', label: 'Local rank unavailable', color: 'var(--smg-unknown)' };
      return { key: point.map_rank <= 3 ? 'top' : 'lower', mark: String(point.map_rank), label: 'Map pack rank ' + point.map_rank, color: point.map_rank <= 3 ? 'var(--smg-top)' : 'var(--smg-lower)' };
    }
    if (point.report_aio_present === false) return { key: 'no_aio', mark: '×', label: 'Report records no AI answer', color: 'var(--smg-absent)' };
    if (point.target_featured === true) {
      if (point.card_position === null) return { key: 'featured_unknown', mark: 'F', label: 'Featured in AI answer; card position unrecorded', color: 'var(--smg-top)' };
      const lower = point.card_position > 3 || point.after_expansion === true;
      return { key: lower ? 'lower' : 'top', mark: String(point.card_position), label: 'Featured in AI answer at card ' + point.card_position + (point.after_expansion === true ? ', after expansion' : ''), color: lower ? 'var(--smg-lower)' : 'var(--smg-top)' };
    }
    if (point.target_named_in_answer === true && point.target_featured === false) return { key: 'named', mark: 'TXT', label: 'Named in AI answer; not featured', color: 'var(--smg-named)' };
    if (point.target_named_in_answer === true) return { key: 'named_unplaced', mark: '✓', label: 'Named in AI answer; feature placement unrecorded', color: 'var(--smg-named)' };
    if (point.target_named_in_answer === false && point.target_featured === false) return { key: 'absent', mark: '−', label: 'Neither named nor featured in the AI answer', color: 'var(--smg-absent)' };
    if (point.target_named_in_answer === false) return { key: 'unknown', mark: '?', label: 'Not named in AI answer; feature status unrecorded', color: 'var(--smg-unknown)' };
    if (point.target_featured === false) return { key: 'unknown', mark: '?', label: 'Not featured in AI answer; naming status unrecorded', color: 'var(--smg-unknown)' };
    return { key: 'unknown', mark: '?', label: 'AI answer placement unrecorded', color: 'var(--smg-unknown)' };
  }
  function coordText(p) {
    return p.latitude !== null && p.longitude !== null ? p.latitude.toFixed(5) + ', ' + p.longitude.toFixed(5) : 'GPS coordinates unrecorded';
  }
  function axisValue(v, lat) { return Math.abs(v).toFixed(3) + '° ' + (lat ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E')); }
  function niceFloor(n) {
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(n, .000001))));
    const ratio = n / mag;
    return (ratio >= 5 ? 5 : ratio >= 2 ? 2 : 1) * mag;
  }
  function mount(container, options) {
    if (typeof container === 'string') container = document.querySelector(container);
    if (!container) throw new Error('StakeoutMultiGrid requires a container.');
    const opts = options || {}, prefix = 'smg-' + (++instances);
    let points = [], byId = new Map(), targetName = opts.targetName || 'Target business';
    let layer = LAYERS.has(opts.layer) ? opts.layer : 'opening';
    let layout = LAYOUTS.has(opts.layout) ? opts.layout : 'geo', actualLayout = layout;
    let selected = null, width = 0, height = 0, positions = new Map(), plotted = [], destroyed = false, raf = 0;
    container.classList.add('smg-component'); container.replaceChildren();
    const map = node('div', 'smg-map');
    const svg = svgNode('svg', { class: 'smg-svg', role: 'group', 'aria-label': 'Recorded scan points' });
    map.appendChild(svg);
    const plotNote = node('p', 'smg-plot-note');
    const legend = node('div', 'smg-legend');
    const controls = node('div', 'smg-controls');
    const field = node('label', 'smg-field');
    const fieldLabel = node('span', 'smg-field-label', 'Inspect a recorded point');
    const select = node('select', 'smg-select'); select.setAttribute('aria-label', 'Select a recorded point');
    field.append(fieldLabel, select);
    const steps = node('div', 'smg-step-controls');
    const previous = node('button', 'smg-step', 'Previous'), next = node('button', 'smg-step', 'Next');
    previous.type = next.type = 'button';
    previous.setAttribute('aria-label', 'Inspect previous recorded point'); next.setAttribute('aria-label', 'Inspect next recorded point');
    steps.append(previous, next); controls.append(field, steps);
    const readout = node('div', 'smg-readout');readout.setAttribute('aria-live', 'polite');readout.setAttribute('aria-atomic', 'true');
    container.append(map, plotNote, legend, controls, readout);
    const resolve = id => byId.get(String(id)) || points.find(p => p.pin === id || p.point_id === id || p.capture_id === id);
    function setPoints(input, config) {
      const settings = config || {}, oldId = selected && selected.id;
      const seen = new Set();
      points = (input || []).map((p, i) => {
        const item = normalize(p, i);
        if (seen.has(item.id)) item.id += '__duplicate_' + i;
        seen.add(item.id);return item;
      });
      byId = new Map(points.map(p => [p.id, p]));
      if (settings.targetName !== undefined) targetName = String(settings.targetName || 'Target business');
      selected = resolve(settings.selectedId) || resolve(oldId) || points[0] || null;
      select.replaceChildren();
      points.forEach(p => { const o = node('option', '', p.pin + (p.city ? ' · ' + p.city : ''));o.value=p.id;select.appendChild(o); });
      if (!points.length) {const o=node('option','','No recorded points');o.value='';select.appendChild(o);}
      select.disabled = previous.disabled = next.disabled = !points.length;
      render();
    }
    function activate(p, origin, focus) {
      if (!p || destroyed) return;
      selected = p;render();
      if (focus) {
        const selectedMarker = svg.querySelector('[data-selected="true"]');
        if (selectedMarker) selectedMarker.focus({preventScroll:true}); else select.focus({preventScroll:true});
      }
      if (typeof opts.onSelect === 'function') opts.onSelect(p, { origin: origin || 'plot', layer, layout: actualLayout });
    }
    select.addEventListener('change', () => activate(resolve(select.value), 'select', false));
    previous.addEventListener('click', () => {if(points.length)activate(points[(points.indexOf(selected)-1+points.length)%points.length],'previous',false);});
    next.addEventListener('click', () => {if(points.length)activate(points[(points.indexOf(selected)+1)%points.length],'next',false);});
    function directional(p, key) {
      const from = positions.get(p && p.id);if(!from)return plotted[0] || null;
      const direction = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[key];
      if(!direction)return null;
      let best=null,score=Infinity;
      plotted.forEach(q=>{
        if(q.id===p.id)return;
        const to=positions.get(q.id),dx=to.x-from.x,dy=to.y-from.y;
        const forward=dx*direction[0]+dy*direction[1];if(forward<.1)return;
        const cross=Math.abs(dx*direction[1]-dy*direction[0]),candidate=Math.hypot(dx,dy)+cross*1.8;
        if(candidate<score){score=candidate;best=q;}
      });return best;
    }
    svg.addEventListener('click', e => {
      const rect=svg.getBoundingClientRect();if(!rect.width||!rect.height)return;
      const x=(e.clientX-rect.left)*width/rect.width,y=(e.clientY-rect.top)*height/rect.height;
      let closest=null,distance=25;
      plotted.forEach(p=>{const pos=positions.get(p.id),d=Math.hypot(pos.x-x,pos.y-y);if(d<distance){distance=d;closest=p;}});
      if(closest)activate(closest,'plot',false);
    });
    svg.addEventListener('keydown', e => {
      const marker=e.target.closest('[data-point-id]');
      const p=resolve(marker && marker.getAttribute('data-point-id')) || selected;
      if(e.key==='Enter'||e.key===' '){e.preventDefault();activate(p,'keyboard',true);}
      else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();activate(directional(p,e.key),'keyboard',true);}
      else if(e.key==='Home'||e.key==='End'){e.preventDefault();activate(e.key==='Home'?plotted[0]:plotted[plotted.length-1],'keyboard',true);}
    });
    function renderLegend() {
      const values = layer === 'opening' ? [
        ['opening_yes','+','Exact target name found'],['absent','−','No exact name match'],['unknown','?','Unreviewed / unrecorded']
      ] : layer === 'local_rank' ? [
        ['top','1–3','Map top three'],['lower','4+','Map rank four or lower'],['unknown','?','Rank unavailable']
      ] : [
        ['top','1–3','Featured, cards 1–3'],['lower','4+','Featured lower / expanded'],['featured_unknown','F','Featured, rank unrecorded'],
        ['named','TXT','Named, not featured'],['named_unplaced','✓','Named, placement unrecorded'],['absent','−','Not named or featured'],['no_aio','×','No AI answer'],['unknown','?','Placement unrecorded']
      ];
      legend.replaceChildren();
      values.forEach(([key,mark,label])=>{
        const count=points.filter(p=>state(p,layer).key===key).length;
        if(!count)return;
        const item=node('span','smg-legend-item');
        item.append(node('span','smg-legend-mark smg-color-'+key,mark),node('span','',label+' · '+count));legend.appendChild(item);
      });
    }
    function geometry() {
      actualLayout=layout;
      const geoPoints=points.filter(p=>p.latitude!==null&&p.longitude!==null);
      const gridPoints=points.filter(p=>p.row!==null&&p.column!==null);
      if(layout==='geo'&&!geoPoints.length&&gridPoints.length)actualLayout='grid';
      plotted=actualLayout==='geo'?geoPoints:gridPoints;positions=new Map();
      const pad={l:width<420?37:49,r:width<420?28:39,t:58,b:53};
      const bounds={left:pad.l,right:width-pad.r,top:pad.t,bottom:height-pad.b};
      if(!plotted.length)return{bounds};
      if(actualLayout==='grid') {
        const rows=plotted.map(p=>p.row),columns=plotted.map(p=>p.column);
        const minRow=Math.min(...rows),maxRow=Math.max(...rows),minCol=Math.min(...columns),maxCol=Math.max(...columns);
        const maxSpan=Math.max(maxCol-minCol,maxRow-minRow,1);
        const cell=Math.min((bounds.right-bounds.left)/Math.max(maxCol-minCol,1),(bounds.bottom-bounds.top)/Math.max(maxRow-minRow,1));
        const cx=(bounds.left+bounds.right)/2,cy=(bounds.top+bounds.bottom)/2;
        bounds.left=cx-cell*(maxCol-minCol)/2;bounds.right=cx+cell*(maxCol-minCol)/2;
        bounds.top=cy-cell*(maxRow-minRow)/2;bounds.bottom=cy+cell*(maxRow-minRow)/2;
        plotted.forEach(p=>positions.set(p.id,{x:cx+(p.column-(minCol+maxCol)/2)*cell,y:cy+(p.row-(minRow+maxRow)/2)*cell}));
        return{bounds,minRow,maxRow,minCol,maxCol,cell,maxSpan};
      }
      const lats=plotted.map(p=>p.latitude),lngs=plotted.map(p=>p.longitude);
      const loLat=Math.min(...lats),hiLat=Math.max(...lats),loLng=Math.min(...lngs),hiLng=Math.max(...lngs);
      const midLat=(loLat+hiLat)/2,midLng=(loLng+hiLng)/2,cosine=Math.max(.0001,Math.cos(midLat*Math.PI/180));
      const spanX=Math.max(.0001,(hiLng-loLng)*cosine),spanY=Math.max(.0001,hiLat-loLat);
      const scale=Math.min((bounds.right-bounds.left)/spanX,(bounds.bottom-bounds.top)/spanY);
      const cx=(bounds.left+bounds.right)/2,cy=(bounds.top+bounds.bottom)/2;
      bounds.left=cx-spanX*scale/2;bounds.right=cx+spanX*scale/2;bounds.top=cy-spanY*scale/2;bounds.bottom=cy+spanY*scale/2;
      plotted.forEach(p=>positions.set(p.id,{x:cx+(p.longitude-midLng)*cosine*scale,y:cy-(p.latitude-midLat)*scale}));
      return{bounds,loLat,hiLat,loLng,hiLng,cx,cy,scale};
    }
    function renderAxes(g) {
      const b=g.bounds;
      const lines=svgNode('g',{class:'smg-grid-lines','aria-hidden':'true'});
      if(actualLayout==='grid'&&plotted.length) {
        for(let row=g.minRow;row<=g.maxRow;row++) {
          const y=b.top+(row-g.minRow)*g.cell;
          lines.appendChild(svgNode('line',{x1:b.left-17,y1:y,x2:b.right+17,y2:y}));
          if(g.maxRow-g.minRow<=20||row===g.minRow||row===g.maxRow)svg.appendChild(svgNode('text',{x:13,y:y+4,class:'smg-axis'},'R'+row));
        }
        for(let col=g.minCol;col<=g.maxCol;col++) {
          const x=b.left+(col-g.minCol)*g.cell;
          lines.appendChild(svgNode('line',{x1:x,y1:b.top-17,x2:x,y2:b.bottom+17}));
          if(g.maxCol-g.minCol<=16||col===g.minCol||col===g.maxCol)svg.appendChild(svgNode('text',{x,y:height-18,class:'smg-axis','text-anchor':'middle'},'C'+col));
        }
      }else if(plotted.length){
        for(let i=0;i<5;i++) {
          const x=b.left+(b.right-b.left)*i/4,y=b.top+(b.bottom-b.top)*i/4;
          lines.append(svgNode('line',{x1:x,y1:b.top-10,x2:x,y2:b.bottom+10}),svgNode('line',{x1:b.left-10,y1:y,x2:b.right+10,y2:y}));
        }
        svg.append(svgNode('text',{x:b.left,y:height-14,class:'smg-axis'},axisValue(g.loLng,false)),svgNode('text',{x:b.right,y:height-14,class:'smg-axis','text-anchor':'end'},axisValue(g.hiLng,false)),svgNode('text',{x:12,y:b.top-20,class:'smg-axis'},axisValue(g.hiLat,true)));
        const km=niceFloor(70*111.32/g.scale),length=g.scale*km/111.32,sy=height-30;
        svg.append(svgNode('path',{d:'M'+(g.cx-length/2)+' '+(sy-4)+' V'+sy+' H'+(g.cx+length/2)+' V'+(sy-4),class:'smg-scale',fill:'none'}),svgNode('text',{x:g.cx,y:sy-8,class:'smg-axis','text-anchor':'middle'},km>=1?km+' km':Math.round(km*1000)+' m'));
      }
      svg.appendChild(lines);
      svg.appendChild(svgNode('text',{x:17,y:26,class:'smg-map-title'},actualLayout==='geo'?'RECORDED GPS LOCATIONS':'RECORDED GRID POSITIONS'));
      if(actualLayout==='geo'&&plotted.length) {
        const north=svgNode('g',{transform:'translate('+(width-25)+',23)',class:'smg-north','aria-hidden':'true'});
        north.append(svgNode('text',{x:0,y:0,'text-anchor':'middle'},'N'),svgNode('path',{d:'M0 8V25M-4 13L0 8L4 13',fill:'none'}));svg.appendChild(north);
      }
    }
    function render() {
      if(destroyed)return;
      width=Math.max(280,Math.round(container.getBoundingClientRect().width||600));
      height=Math.round(Math.max(380,Math.min(620,width*.90)));
      svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.setAttribute('height',height);svg.replaceChildren();
      const title=svgNode('title',{id:prefix+'-title'},targetName+' — '+(layer==='opening'?'first-two-sentence opening mentions':layer==='ai_answer'?'AI answer placement':'local result rank'));
      const desc=svgNode('desc',{id:prefix+'-desc'},points.length+' recorded points. Select a mark or use the point selector. Unknown values remain unknown. Geographic view uses recorded GPS; grid view uses recorded row and column labels.');
      svg.append(title,desc,svgNode('rect',{x:0,y:0,width,height,fill:'var(--smg-background)'}));svg.setAttribute('aria-labelledby',prefix+'-title '+prefix+'-desc');
      const geo=geometry();renderAxes(geo);
      if(!plotted.length) {
        svg.append(svgNode('text',{x:width/2,y:height/2-8,class:'smg-empty','text-anchor':'middle'},points.length?'No positions recorded for this view':'No captured points in this selection'),svgNode('text',{x:width/2,y:height/2+18,class:'smg-empty-note','text-anchor':'middle'},points.length?'Use the point selector below.':'Choose another scan.'));
      }else{
        const markers=svgNode('g',{class:'smg-markers'});
        const ordered=plotted.filter(p=>!selected||p.id!==selected.id).concat(selected&&positions.has(selected.id)?[selected]:[]);
        const tabPoint=selected&&positions.has(selected.id)?selected.id:plotted[0].id;
        ordered.forEach(p=>{
          const pos=positions.get(p.id),s=state(p,layer),isSelected=selected&&p.id===selected.id;
          let nearest=Infinity;
          plotted.forEach(q=>{if(q.id!==p.id){const b=positions.get(q.id),d=Math.hypot(b.x-pos.x,b.y-pos.y);if(d>.1)nearest=Math.min(nearest,d);}});
          const radius=Math.min(13,Math.max(8,nearest*.34)),font=s.mark.length>2?Math.max(7,radius*.64):Math.max(10,radius*.95);
          const label=p.pin+'. '+s.label+'. '+(p.city?p.city+'. ':'')+coordText(p)+'.';
          const group=svgNode('g',{transform:'translate('+pos.x.toFixed(2)+','+pos.y.toFixed(2)+')',class:'smg-point smg-point-'+s.key+(isSelected?' is-selected':''),role:'button',tabindex:p.id===tabPoint?0:-1,'data-point-id':p.id,'data-selected':!!isSelected,'aria-pressed':!!isSelected,'aria-label':label});
          group.appendChild(svgNode('circle',{r:22,fill:'transparent',class:'smg-hit'}));
          if(isSelected)group.appendChild(svgNode('rect',{x:-radius-5,y:-radius-5,width:(radius+5)*2,height:(radius+5)*2,rx:radius*.65,class:'smg-selection-ring'}));
          group.append(svgNode('rect',{x:-radius,y:-radius,width:radius*2,height:radius*2,rx:Math.min(6,radius*.4),class:'smg-dot',fill:s.color}),svgNode('text',{'text-anchor':'middle',dy:'.36em',class:'smg-mark','font-size':font,'aria-hidden':'true'},s.mark));
          if(isSelected) {
            const labelW=Math.max(55,p.pin.length*7+17),labelY=pos.y<geo.bounds.top+25?radius+10:-radius-34;
            group.append(svgNode('rect',{x:-labelW/2,y:labelY,width:labelW,height:23,rx:5,class:'smg-selected-label-bg'}),svgNode('text',{x:0,y:labelY+16,'text-anchor':'middle',class:'smg-selected-label'},p.pin));
          }
          markers.appendChild(group);
        });svg.appendChild(markers);
      }
      const missing=points.length-plotted.length;
      const notes=[];
      if(layout==='geo'&&actualLayout==='grid')notes.push('No GPS coordinates were retained; showing the recorded row and column positions.');
      else notes.push(actualLayout==='geo'?'Coordinate plot of actual captured locations; not a street basemap.':'Row and column view of actual captured points; gaps are not invented results.');
      if(missing)notes.push(missing+' of '+points.length+' points lack '+(actualLayout==='geo'?'GPS coordinates':'row/column positions')+' for this view and remain available in the selector.');
      if(selected&&!positions.has(selected.id)&&points.length)notes.push(selected.pin+' is selected but cannot be plotted here.');
      plotNote.textContent=notes.join(' ');
      readout.replaceChildren();
      if(selected){select.value=selected.id;readout.append(node('strong','',selected.pin),node('span','',state(selected,layer).label),node('span','smg-coordinates',coordText(selected)));}
      renderLegend();
    }
    const resize=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(render);};
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(resize):null;
    if(observer)observer.observe(container);else global.addEventListener('resize',resize);
    setPoints(opts.points,{targetName,selectedId:opts.selectedId});
    return {
      setData(input, config) { if(!destroyed)setPoints(input,config); },
      setLayer(nextLayer) { if(LAYERS.has(nextLayer)){layer=nextLayer;render();} },
      setLayout(nextLayout) { if(LAYOUTS.has(nextLayout)){layout=nextLayout;render();} },
      setSelected(id) { const p=resolve(id);if(p){selected=p;render();} },
      getSelected() { return selected; },
      getState() { return {layer,layout,actualLayout,targetName,pointCount:points.length,plottedCount:plotted.length}; },
      destroy() { destroyed=true;cancelAnimationFrame(raf);if(observer)observer.disconnect();global.removeEventListener('resize',resize);container.replaceChildren();container.classList.remove('smg-component'); }
    };
  }
  global.StakeoutMultiGrid={mount};
})(window);

'use client';
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type * as Leaflet from 'leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'leaflet/dist/leaflet.css';
import '@/lib/mapWorker';
import { Protocol } from 'pmtiles';
import { CENSUS_VINTAGE, CENSUS_LAYERS, CENSUS_SOURCE_LABEL, METRICS, levelZoomRange, fillColor, fillOpacity, legend, declutterBasemap, quietBasemap, liftAboveShading, type CensusMetric } from '@/lib/censusLayer';
import { reportTurns, TURN_STATES, type ConversationReport } from '@/lib/conversationReport';
import styles from './ConversationReport.module.css';

type Props = {
  report: ConversationReport;
  pinId: string;
  turn: number;
  metric: CensusMetric;
  namedPoints: ReadonlySet<string>;
  onPoint: (id: string) => void;
};
type RasterStatus='loading'|'ready'|'error';
let pmReady=false;

function captureState(props: Props, pointId: string) {
  const turn = reportTurns(props.report, pointId)[props.turn - 1];
  if (!turn) return 'UNKNOWN';
  if (turn.state === 'NOT_OBSERVED' && turn.submittedAt) return 'SUBMITTED';
  return turn.state;
}

function updatePointButton(el: HTMLElement, pointId: string, index: number, props: Props) {
  const state = captureState(props, pointId);
  const named = props.namedPoints.has(pointId);
  const label = TURN_STATES[state] ?? TURN_STATES.UNKNOWN;
  el.textContent = String(index + 1);
  el.dataset.pointId = pointId;
  el.dataset.state = state;
  el.dataset.named = String(named);
  el.setAttribute('aria-pressed', String(pointId === props.pinId));
  el.setAttribute('aria-label', `Point ${index + 1}, turn ${props.turn}. ${label}. ${named ? 'Tracked name found in reply. ' : ''}Open receipt.`);
  el.title = el.getAttribute('aria-label') ?? '';
}

export default function ConversationReportMap(props:Props) {
  const {report,pinId,turn,metric,namedPoints}=props;
  const container=useRef<HTMLDivElement>(null);
  const map=useRef<maplibregl.Map|null>(null);
  const markers=useRef<Map<string,maplibregl.Marker>>(new Map());
  const current=useRef(props);current.current=props;
  const points=report.pins;
  const statesPresent = new Set(points.map(point => captureState(props, point.id)));
  const geometry=points.map(p=>p.id+':'+p.lat+':'+p.lng).join('|');
  const [ready,setReady]=useState(false),[fallback,setFallback]=useState(false),[censusReady,setCensusReady]=useState(false);
  const [censusFailure,setCensusFailure]=useState(false),[rasterStatus,setRasterStatus]=useState<RasterStatus>('loading');
  useEffect(()=>{
    if(fallback||!container.current||!points.length)return;
    let m:maplibregl.Map|undefined,active=true,loaded=false;
    let observer:ResizeObserver|undefined,canvas:HTMLCanvasElement|undefined;
    setReady(false);setCensusReady(false);setCensusFailure(false);
    const useFallback=()=>{
      if(!active)return;
      setReady(false);setCensusReady(false);setCensusFailure(false);setRasterStatus('loading');setFallback(true);
    };
    // Match the planner's bounded fallback when this browser cannot create a WebGL map.
    const timeout=window.setTimeout(()=>{if(!loaded)useFallback()},15_000);
    try {
      m=new maplibregl.Map({container:container.current,style:process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark',center:[points[0].lng,points[0].lat],zoom:12});
      map.current=m;
      m.addControl(new maplibregl.NavigationControl(),'top-right');
      canvas=m.getCanvas();canvas.addEventListener('webglcontextlost',useFallback);
      if(typeof ResizeObserver!=='undefined'){
        observer=new ResizeObserver(()=>{if(active)m?.resize()});observer.observe(container.current);
      }
      m.on('load',()=>{
        if(!active||!m)return;
        try{
          declutterBasemap(m);quietBasemap(m);
          const bounds=new maplibregl.LngLatBounds();
          for(const [index,point] of points.entries()){
            const el=document.createElement('button');
            el.type='button';el.className='report-map-pin '+styles.mapPin;
            updatePointButton(el,point.id,index,current.current);
            el.addEventListener('click',()=>current.current.onPoint(point.id));
            markers.current.set(point.id,new maplibregl.Marker({element:el,anchor:'center'}).setLngLat([point.lng,point.lat]).addTo(m));
            bounds.extend([point.lng,point.lat]);
          }
          if(points.length>1)m.fitBounds(bounds,{padding:70,maxZoom:13,duration:0});
          if(CENSUS_VINTAGE){
            try{
              if(!pmReady){maplibregl.addProtocol('pmtiles',new Protocol().tile);pmReady=true;}
              const before=m.getStyle().layers?.find(l=>l.type==='symbol')?.id;
              m.addSource('conversation-census',{type:'vector',url:'pmtiles://'+window.location.origin+'/api/census/'+CENSUS_VINTAGE+'.pmtiles',promoteId:'id'});
              for(const layer of CENSUS_LAYERS){
                const [minzoom,maxzoom]=levelZoomRange('auto',layer)!;
                m.addLayer({id:'conversation-census-'+layer,type:'fill',source:'conversation-census','source-layer':layer,minzoom,maxzoom,layout:{visibility:'none'},paint:{'fill-color':'rgba(0,0,0,0)','fill-opacity':0.4}},before);
                m.addLayer({id:'conversation-census-'+layer+'-line',type:'line',source:'conversation-census','source-layer':layer,minzoom,maxzoom,layout:{visibility:'none'},paint:{'line-color':'#94a3b8','line-opacity':0.18,'line-width':0.75}},before);
              }
              liftAboveShading(m,before);setCensusReady(true);
            }catch{setCensusFailure(true)}
          }
          loaded=true;window.clearTimeout(timeout);setReady(true);
        }catch{useFallback()}
      });
      m.on('error',e=>{
        if(!active)return;
        const sourceId=(e as unknown as {sourceId?:string}).sourceId;
        if(sourceId==='conversation-census')setCensusFailure(true);
        else if(!loaded)useFallback();
      });
    }catch{useFallback()}
    return ()=>{
      active=false;window.clearTimeout(timeout);observer?.disconnect();canvas?.removeEventListener('webglcontextlost',useFallback);
      for(const marker of markers.current.values())marker.remove();markers.current.clear();
      try{m?.remove()}catch{/* A partially initialized renderer may already be disposed. */}
      if(map.current===m)map.current=null;
    };
  },[geometry,fallback]);
  useEffect(()=>{
    if(!ready||fallback)return;
    points.forEach((point,index)=>{
      const marker=markers.current.get(point.id);
      if(marker)updatePointButton(marker.getElement(),point.id,index,current.current);
    });
  },[ready,fallback,report,pinId,turn,namedPoints]);
  useEffect(()=>{
    const m=map.current;if(!ready||fallback||!m||!censusReady)return;
    for(const l of CENSUS_LAYERS){
      const name='conversation-census-'+l;
      if(!m.getLayer(name)||!m.getLayer(name+'-line'))continue;
      m.setLayoutProperty(name,'visibility',metric==='off'?'none':'visible');
      m.setLayoutProperty(name+'-line','visibility',metric==='off'?'none':'visible');
      if(metric!=='off'){
        m.setPaintProperty(name,'fill-color',fillColor(metric) as never);
        m.setPaintProperty(name,'fill-opacity',fillOpacity(metric,0.42) as never);
      }
    }
  },[ready,fallback,censusReady,metric]);
  return <div className="report-map-frame">
    {fallback?<RasterReportMap {...props} onStatus={setRasterStatus}/>:<div ref={container} className="report-map-canvas" aria-label="Map of requested conversation scan locations"/>}
    {fallback&&rasterStatus==='loading'&&<div className="report-map-warning" role="status">Loading 2D map…</div>}
    {fallback&&rasterStatus==='error'&&<div className="report-map-warning" role="status">Map tiles are unavailable. Use the point selector and coordinates to inspect the scan.</div>}
    <div className={'report-map-legend ' + styles.markerLegend} role="group" aria-label={`Map key for turn ${turn}`}>
      <strong>Turn {turn}</strong>
      {Array.from(statesPresent).map(state => (
        <span key={state}><i className={styles.captureSwatch} data-state={state} aria-hidden="true" />{TURN_STATES[state] ?? TURN_STATES.UNKNOWN}</span>
      ))}
      <span><i className={styles.nameSwatch} aria-hidden="true">✓</i>Name found in reply</span>
      <span><i className={styles.selectedSwatch} aria-hidden="true" />Selected point</span>
      {metric!=='off'&&!fallback&&censusReady&&!censusFailure&&<div className="report-ai-legend"><span>{METRICS[metric].label}</span>{legend(metric).map(x=><span key={x.label}><i style={{background:x.color}}/>{x.label}</span>)}<span>{CENSUS_SOURCE_LABEL} · area context only</span></div>}
      {metric!=='off'&&(fallback||!censusReady||censusFailure)&&<span>{fallback?'Census shading is unavailable on the 2D map.':'Demographic tiles unavailable or not yet loaded.'}</span>}
    </div>
  </div>;
}

/** The same raster fallback used by the planner, with actual report pins and no sample demographics. */
function RasterReportMap(props:Props&{onStatus:(status:RasterStatus)=>void}){
  const container=useRef<HTMLDivElement>(null);
  const map=useRef<Leaflet.Map|null>(null),library=useRef<typeof Leaflet|null>(null),group=useRef<Leaflet.LayerGroup|null>(null);
  const buttons=useRef<Map<string,HTMLButtonElement>>(new Map());
  const current=useRef(props);current.current=props;
  const [ready,setReady]=useState(false);
  const geometry=props.report.pins.map(p=>p.id+':'+p.lat+':'+p.lng).join('|');
  useEffect(()=>{
    let active=true,loaded=false;
    let instance:Leaflet.Map|undefined,observer:ResizeObserver|undefined;
    setReady(false);current.current.onStatus('loading');
    const timeout=window.setTimeout(()=>{if(active&&!loaded)current.current.onStatus('error')},12_000);
    void import('leaflet').then(module=>{
      if(!active||!container.current)return;
      const L=module.default;library.current=L;
      instance=L.map(container.current,{zoomControl:false,scrollWheelZoom:false,zoomSnap:.25,zoomDelta:.5,fadeAnimation:false,zoomAnimation:false,markerZoomAnimation:false});
      map.current=instance;instance.attributionControl.setPrefix(false);
      L.control.zoom({position:'topright'}).addTo(instance);
      const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{minZoom:2,maxZoom:19,keepBuffer:0,updateWhenIdle:true,updateWhenZooming:false,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'});
      tiles.on('tileload',()=>{if(active){loaded=true;window.clearTimeout(timeout);current.current.onStatus('ready')}});
      tiles.addTo(instance);group.current=L.layerGroup().addTo(instance);
      if(typeof ResizeObserver!=='undefined'){
        observer=new ResizeObserver(()=>{if(active)instance?.invalidateSize({animate:false,pan:false})});observer.observe(container.current);
      }
      setReady(true);
    }).catch(()=>{if(active){window.clearTimeout(timeout);current.current.onStatus('error')}});
    return ()=>{
      active=false;window.clearTimeout(timeout);observer?.disconnect();buttons.current.clear();
      instance?.remove();map.current=null;library.current=null;group.current=null;
    };
  },[]);
  useEffect(()=>{
    const instance=map.current,L=library.current,overlays=group.current;
    if(!ready||!instance||!L||!overlays)return;
    const focused=document.activeElement instanceof HTMLElement?document.activeElement.dataset.pointId:undefined;
    overlays.clearLayers();buttons.current.clear();
    const points=current.current.report.pins;
    for(const [index,point] of points.entries()){
      const button=document.createElement('button');button.type='button';button.className='report-map-pin '+styles.mapPin;
      updatePointButton(button,point.id,index,current.current);
      button.addEventListener('click',()=>current.current.onPoint(point.id));L.DomEvent.disableClickPropagation(button);
      L.marker([point.lat,point.lng],{icon:L.divIcon({className:styles.rasterMarker,html:button,iconSize:[30,30],iconAnchor:[15,15]}),keyboard:false,bubblingMouseEvents:false}).addTo(overlays);
      buttons.current.set(point.id,button);
    }
    if(points.length===1)instance.setView([points[0].lat,points[0].lng],12,{animate:false});
    else if(points.length>1)instance.fitBounds(L.latLngBounds(points.map(p=>[p.lat,p.lng] as [number,number])),{paddingTopLeft:[55,55],paddingBottomRight:[55,85],maxZoom:13,animate:false});
    if(focused)buttons.current.get(focused)?.focus({preventScroll:true});
  },[ready,geometry]);
  useEffect(()=>{
    if(!ready)return;
    props.report.pins.forEach((point,index)=>{
      const button=buttons.current.get(point.id);
      if(button)updatePointButton(button,point.id,index,current.current);
    });
  },[ready,props.report,props.pinId,props.turn,props.namedPoints]);
  return <div ref={container} className={'report-map-canvas '+styles.rasterCanvas} role="region" aria-label="Interactive 2D map of requested conversation scan locations"/>;
}

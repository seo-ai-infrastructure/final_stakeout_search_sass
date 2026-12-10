'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import type * as Leaflet from 'leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import 'leaflet/dist/leaflet.css';
import '@/lib/mapWorker';
import { Protocol } from 'pmtiles';
import { CENSUS_VINTAGE, CENSUS_LAYERS, CENSUS_SOURCE_LABEL, METRICS, levelZoomRange, fillColor, fillOpacity, legend, declutterBasemap, quietBasemap, liftAboveShading, type CensusMetric } from '@/lib/censusLayer';
import { CONVERSATION_RANK_SCALE, compactConversationPins, conversationRankTextColor, conversationMapInsets, conversationRankAppearance, paintConversationRankMarker, pointMatchesRankFilter, type ConversationRankFilter } from '@/lib/conversationRankMarker';
import type { TurnRankValue } from '@/lib/conversationTurnRank';
import styles from './ConversationReport.module.css';

type MapGeometry = {id: string; pins: {id: string; lat: number; lng: number}[]};

type Props = {
  legendHost?: HTMLElement|null;
  report: MapGeometry;
  pinId: string;
  activeTurn: number | null;
  metric: CensusMetric;
  turnRanks: ReadonlyMap<string, readonly TurnRankValue[]>;
  onPoint: (id: string) => void;
};
type MapView = Props & { filter: ConversationRankFilter | null };
type RasterStatus='loading'|'ready'|'error';
let pmReady=false;

function updatePointButton(button: HTMLElement, pointId: string, index: number, props: MapView) {
  paintConversationRankMarker(button, index, props.turnRanks.get(pointId), props.activeTurn, pointId === props.pinId, props.filter);
}

function pointButton(pointId: string, index: number, current: { current: MapView }) {
  const button = document.createElement('button');
  button.type = 'button';
  // Preserve the native control semantics when MapLibre adds its own marker attributes.
  button.setAttribute('role', 'button');
  button.className = styles.mapPin;
  button.dataset.pointId = pointId;
  updatePointButton(button, pointId, index, current.current);
  button.addEventListener('click', () => current.current.onPoint(pointId));
  return button;
}

export default function ConversationReportMap(props:Props) {
  const {report,pinId,activeTurn,metric,turnRanks}=props;
  const [selectedFilter,setFilter]=useState<{scanId:string; key:ConversationRankFilter} | null>(null);
  const filter=selectedFilter?.scanId===report.id ? selectedFilter.key : null;
  const container=useRef<HTMLDivElement>(null);
  const map=useRef<maplibregl.Map|null>(null);
  const markers=useRef<Map<string,maplibregl.Marker>>(new Map());
  const view = {...props, filter};
  const current=useRef(view);current.current=view;
  const points=report.pins;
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
      m.on('load',()=>{
        if(!active||!m)return;
        try{
          declutterBasemap(m);quietBasemap(m);
          const bounds=new maplibregl.LngLatBounds();
          for(const [index,point] of points.entries()){
            const el=pointButton(point.id,index,current);
            markers.current.set(point.id,new maplibregl.Marker({element:el,anchor:'center'}).setLngLat([point.lng,point.lat]).addTo(m));
            bounds.extend([point.lng,point.lat]);
          }
          const vectorMap = m;
          const fitGrid = () => {
            const el=vectorMap.getContainer();
            if (!active || !el.clientWidth || !el.clientHeight) return;
            vectorMap.resize();
            if (points.length>1) vectorMap.fitBounds(bounds,{padding:conversationMapInsets(el.clientWidth,el.clientHeight),maxZoom:13,duration:0});
          };
          fitGrid();
          if(typeof ResizeObserver!=='undefined'){
            observer=new ResizeObserver(fitGrid);
            observer.observe(vectorMap.getContainer());
          }
          const resizePins = () => {
            const pixels = points.map(p => vectorMap.project([p.lng, p.lat]));
            vectorMap.getContainer().dataset.compact = String(compactConversationPins(vectorMap.getZoom(), pixels));
          };
          resizePins();
          vectorMap.on('zoomend', resizePins);
          vectorMap.on('resize', resizePins);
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
  },[ready,fallback,report,pinId,activeTurn,turnRanks,filter]);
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
  const matchingCount=(key:ConversationRankFilter|null)=>points.filter(point=>pointMatchesRankFilter(turnRanks.get(point.id),activeTurn,key)).length;
  const legendButton=(key:ConversationRankFilter,label:string,fill:string,description?:string)=>{
    const count=matchingCount(key);
    const name=description ? label+' · '+description : label;
    return <button type="button" key={key} aria-pressed={filter===key} aria-label={name+', '+count+' matching '+(count===1?'point':'points')}
      title={name} onClick={()=>setFilter(filter===key?null:{scanId:report.id,key})}>
      {description ? <><b className={key==='recommended'?styles.recommendedKey:undefined} style={{backgroundColor:fill,color:conversationRankTextColor(fill)}}>{label}</b>{description}</> : <><i style={{backgroundColor:fill}} aria-hidden="true"/>{label}</>}
    </button>;
  };
  const mapLegend=(
    <div className={styles.markerLegend} role="group" aria-label="Conversation rank key">
      <p className={styles.legendTop}><span><strong>{activeTurn ? 'Turn '+activeTurn : 'All turns'}</strong> · T1 starts at the upper left. Read clockwise.</span>
        <span role="status" aria-live="polite">{matchingCount(filter)} of {points.length} points</span>
        {filter && <button type="button" className={styles.clearLegend} onClick={()=>setFilter(null)}>Clear filter</button>}
      </p>
      <div className={styles.legendGroup} role="group" aria-label="Ranked positions">
        <strong>Ranked positions</strong><div className={styles.legendChoices}>
          {CONVERSATION_RANK_SCALE.map(({key,label,fill})=>legendButton(key,label,fill))}
        </div>
      </div>
      <div className={styles.legendGroup} role="group" aria-label="Turn status">
        <strong>Turn status</strong><div className={styles.legendChoices}>
          {legendButton('recommended','R',conversationRankAppearance({kind:'recommendation',rank:null}).fill,'Lead recommendation')}
          {legendButton('mentioned','M',conversationRankAppearance('M').fill,'Mention without rank')}
          {legendButton('absent','20+',conversationRankAppearance('absent').fill,'Not found')}
          {legendButton('unknown','—',conversationRankAppearance(null).fill,'Unknown')}
        </div>
      </div>
      {metric!=='off'&&!fallback&&censusReady&&!censusFailure&&<div className={styles.rankScale}><span>{METRICS[metric].label}</span>{legend(metric).map(x=><span key={x.label}><i style={{background:x.color}}/>{x.label}</span>)}<span>{CENSUS_SOURCE_LABEL} · area context only</span></div>}
      {metric!=='off'&&(fallback||!censusReady||censusFailure)&&<span>{fallback?'Census shading is unavailable on the 2D map.':'Demographic tiles unavailable or not yet loaded.'}</span>}
    </div>
  );
  return <div className="report-map-frame">
    {fallback?<RasterReportMap {...view} onStatus={setRasterStatus}/>:<div ref={container} className="report-map-canvas" aria-label="Map of requested conversation scan locations"/>}
    {fallback&&rasterStatus==='loading'&&<div className="report-map-warning" role="status">Loading 2D map…</div>}
    {fallback&&rasterStatus==='error'&&<div className="report-map-warning" role="status">Map tiles are unavailable. Use the point selector and coordinates to inspect the scan.</div>}
    {props.legendHost?createPortal(mapLegend,props.legendHost):mapLegend}
  </div>;
}

/** The same raster fallback used by the planner, with actual report pins and no sample demographics. */
function RasterReportMap(props:MapView&{onStatus:(status:RasterStatus)=>void}){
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
        const raster=instance;
        observer=new ResizeObserver(()=>{
          if(!active || !raster.getContainer().clientWidth || !raster.getContainer().clientHeight)return;
          raster.invalidateSize({animate:false,pan:false});
          fitRasterGrid(L,raster,current.current.report.pins);
        });
        observer.observe(container.current);
      }
      const rasterMap = instance;
      const resizePins = () => {
        const zoom = rasterMap.getZoom();
        if (zoom == null) return;
        const pixels = current.current.report.pins.map(p => rasterMap.latLngToLayerPoint([p.lat, p.lng]));
        rasterMap.getContainer().dataset.compact = String(compactConversationPins(zoom, pixels));
      };
      rasterMap.on('zoomend resize moveend', resizePins);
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
      const button=pointButton(point.id,index,current);
      L.DomEvent.disableClickPropagation(button);
      // The zero-size wrapper anchors the center of the circular button in either zoom state.
      L.marker([point.lat,point.lng],{icon:L.divIcon({className:styles.rasterMarker,html:button,iconSize:[0,0],iconAnchor:[0,0]}),keyboard:false,bubblingMouseEvents:false}).addTo(overlays);
      buttons.current.set(point.id,button);
    }
    fitRasterGrid(L,instance,points);
    if(focused)buttons.current.get(focused)?.focus({preventScroll:true});
  },[ready,geometry]);
  useEffect(()=>{
    if(!ready)return;
    props.report.pins.forEach((point,index)=>{
      const button=buttons.current.get(point.id);
      if(button)updatePointButton(button,point.id,index,current.current);
    });
  },[ready,props.report,props.pinId,props.activeTurn,props.turnRanks,props.filter]);
  return <div ref={container} className={'report-map-canvas '+styles.rasterCanvas} role="region" aria-label="Interactive 2D map of requested conversation scan locations"/>;
}


function fitRasterGrid(L:typeof Leaflet,map:Leaflet.Map,points:MapGeometry['pins']) {
  if(points.length===1) {
    map.setView([points[0].lat,points[0].lng],12,{animate:false});
  } else if(points.length>1) {
    const el=map.getContainer();
    const pad=conversationMapInsets(el.clientWidth,el.clientHeight);
    map.fitBounds(L.latLngBounds(points.map(p=>[p.lat,p.lng] as [number,number])),{
      paddingTopLeft:[pad.left,pad.top],paddingBottomRight:[pad.right,pad.bottom],maxZoom:13,animate:false,
    });
  }
}

'use client';
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import { Protocol } from 'pmtiles';
import { CENSUS_VINTAGE, CENSUS_LAYERS, CENSUS_SOURCE_LABEL, METRICS, levelZoomRange, fillColor, fillOpacity, legend, declutterBasemap, quietBasemap, liftAboveShading, type CensusMetric } from '@/lib/censusLayer';
import type { ConversationReport } from '@/lib/conversationReport';
import styles from './ConversationReport.module.css';

let pmReady=false;
export default function ConversationReportMap({ pin, turn, state, metric, onPoint }: {pin:ConversationReport['pins'][number];turn:number;state:string;metric:CensusMetric;onPoint:()=>void}) {
  const container=useRef<HTMLDivElement>(null);
  const map=useRef<maplibregl.Map|null>(null);
  const marker=useRef<maplibregl.Marker|null>(null);
  const click=useRef(onPoint); click.current=onPoint;
  const [ready,setReady]=useState(false),[failure,setFailure]=useState(''),[censusReady,setCensusReady]=useState(false);
  const [censusFailure,setCensusFailure]=useState(false);
  useEffect(()=>{
    if(!container.current)return;
    let m:maplibregl.Map|undefined, active=true;
    setReady(false);setFailure('');setCensusReady(false);setCensusFailure(false);
    try {
      m=new maplibregl.Map({container:container.current,style:process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark',center:[pin.lng,pin.lat],zoom:12});
      map.current=m;
      m.addControl(new maplibregl.NavigationControl(),'top-right');
      m.on('load',()=>{
        if(!active||!m)return;
        declutterBasemap(m); quietBasemap(m);
        const el=document.createElement('button');
        el.type='button';el.className='report-map-pin '+styles.mapPin;el.textContent='—';
        el.addEventListener('click',()=>click.current());
        marker.current=new maplibregl.Marker({element:el,anchor:'center'}).setLngLat([pin.lng,pin.lat]).addTo(m);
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
        setReady(true);
      });
      m.on('error',e=>{
        if(!active)return;
        const sourceId=(e as unknown as {sourceId?:string}).sourceId;
        if(sourceId==='conversation-census')setCensusFailure(true);
        else if(!m?.isStyleLoaded())setFailure('Map tiles unavailable. The requested test coordinates remain below.');
      });
    }catch{setFailure('Map unavailable. The requested test coordinates remain below.');}
    return ()=>{active=false;marker.current?.remove();marker.current=null;m?.remove();map.current=null;};
  },[pin.lat,pin.lng]);
  useEffect(()=>{
    if(!ready||!marker.current)return;
    const el=marker.current.getElement();
    el.textContent=state==='CANDIDATE_UNVERIFIED'?'C':state==='SUBMITTED'?'T'+turn:'—';
    el.dataset.state=state;
    el.setAttribute('aria-label','Point 1, turn '+turn+', '+state.replaceAll('_',' ').toLowerCase()+'. Open receipt.');
    el.title=el.getAttribute('aria-label')??'';
  },[ready,state,turn]);
  useEffect(()=>{
    const m=map.current;if(!ready||!m||!censusReady)return;
    for(const l of CENSUS_LAYERS){
      const name='conversation-census-'+l;
      m.setLayoutProperty(name,'visibility',metric==='off'?'none':'visible');
      m.setLayoutProperty(name+'-line','visibility',metric==='off'?'none':'visible');
      if(metric!=='off'){
        m.setPaintProperty(name,'fill-color',fillColor(metric) as never);
        m.setPaintProperty(name,'fill-opacity',fillOpacity(metric,0.42) as never);
      }
    }
  },[ready,censusReady,metric]);
  return <div className="report-map-frame">
    <div ref={container} className="report-map-canvas" aria-label="Map of requested conversation scan location"/>
    {failure&&<div className="report-map-warning" role="status">{failure}</div>}
    <div className="report-map-legend"><span>— Not verified</span><span className={styles.legendCandidate}>C · Clipboard candidate</span><span>T{turn} · Submitted</span>
      {metric!=='off'&&censusReady&&!censusFailure&&<div className="report-ai-legend"><span>{METRICS[metric].label}</span>{legend(metric).map(x=><span key={x.label}><i style={{background:x.color}}/>{x.label}</span>)}<span>{CENSUS_SOURCE_LABEL} · area context only</span></div>}
      {metric!=='off'&&(!censusReady||censusFailure)&&<span>Demographic tiles unavailable or not yet loaded.</span>}
    </div>
  </div>;
}

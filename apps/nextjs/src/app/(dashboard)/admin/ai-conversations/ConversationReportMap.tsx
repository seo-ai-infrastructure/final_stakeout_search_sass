'use client';
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import { Protocol } from 'pmtiles';
import { CENSUS_VINTAGE, CENSUS_LAYERS, CENSUS_SOURCE_LABEL, METRICS, levelZoomRange, fillColor, fillOpacity, legend, declutterBasemap, quietBasemap, liftAboveShading, type CensusMetric } from '@/lib/censusLayer';
import { reportTurns, type ConversationReport } from '@/lib/conversationReport';
import styles from './ConversationReport.module.css';

let pmReady=false;
export default function ConversationReportMap({ report, pinId, turn, metric, onPoint }: {report:ConversationReport;pinId:string;turn:number;metric:CensusMetric;onPoint:(id:string)=>void}) {
  const container=useRef<HTMLDivElement>(null);
  const map=useRef<maplibregl.Map|null>(null);
  const markers=useRef<Map<string,maplibregl.Marker>>(new Map());
  const points=report.pins;
  const geometry=points.map(p=>p.id+':'+p.lat+':'+p.lng).join('|');
  const click=useRef(onPoint); click.current=onPoint;
  const [ready,setReady]=useState(false),[failure,setFailure]=useState(''),[censusReady,setCensusReady]=useState(false);
  const [censusFailure,setCensusFailure]=useState(false);
  useEffect(()=>{
    if(!container.current||!points.length)return;
    let m:maplibregl.Map|undefined, active=true;
    setReady(false);setFailure('');setCensusReady(false);setCensusFailure(false);
    try {
      m=new maplibregl.Map({container:container.current,style:process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/dark',center:[points[0].lng,points[0].lat],zoom:12});
      map.current=m;
      m.addControl(new maplibregl.NavigationControl(),'top-right');
      m.on('load',()=>{
        if(!active||!m)return;
        declutterBasemap(m); quietBasemap(m);
        const bounds=new maplibregl.LngLatBounds();
        for(const point of points){
          const el=document.createElement('button');
          el.type='button';el.className='report-map-pin '+styles.mapPin;el.textContent='—';
          el.addEventListener('click',()=>click.current(point.id));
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
        setReady(true);
      });
      m.on('error',e=>{
        if(!active)return;
        const sourceId=(e as unknown as {sourceId?:string}).sourceId;
        if(sourceId==='conversation-census')setCensusFailure(true);
        else if(!m?.isStyleLoaded())setFailure('Map tiles unavailable. The requested test coordinates remain below.');
      });
    }catch{setFailure('Map unavailable. The requested test coordinates remain below.');}
    return ()=>{active=false;for(const marker of markers.current.values())marker.remove();markers.current.clear();m?.remove();map.current=null;};
  },[geometry]);
  useEffect(()=>{
    if(!ready)return;
    points.forEach((point,index)=>{
      const marker=markers.current.get(point.id);if(!marker)return;
      const observed=reportTurns(report,point.id)[turn-1];
      const state=observed.state==='CANDIDATE_UNVERIFIED'?'CANDIDATE_UNVERIFIED':observed.submittedAt?'SUBMITTED':observed.state;
      const el=marker.getElement();
      el.textContent=String(index+1);
      el.dataset.state=state;el.setAttribute('aria-pressed',String(point.id===pinId));
      el.style.outline=point.id===pinId?'2px solid #DE2529':'';
      el.setAttribute('aria-label','Point '+(index+1)+', turn '+turn+', '+state.replaceAll('_',' ').toLowerCase()+'. Open receipt.');
      el.title=el.getAttribute('aria-label')??'';
    });
  },[ready,report,pinId,turn]);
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
    <div ref={container} className="report-map-canvas" aria-label="Map of requested conversation scan locations"/>
    {failure&&<div className="report-map-warning" role="status">{failure}</div>}
    <div className="report-map-legend"><span>Numbers identify requested points</span><span className={styles.legendCandidate}>Gold · T{turn} submitted or candidate saved</span><span>Gray · no submission observed</span><span>Red outline · selected point</span>
      {metric!=='off'&&censusReady&&!censusFailure&&<div className="report-ai-legend"><span>{METRICS[metric].label}</span>{legend(metric).map(x=><span key={x.label}><i style={{background:x.color}}/>{x.label}</span>)}<span>{CENSUS_SOURCE_LABEL} · area context only</span></div>}
      {metric!=='off'&&(!censusReady||censusFailure)&&<span>Demographic tiles unavailable or not yet loaded.</span>}
    </div>
  </div>;
}

import React,{memo,useEffect,useState} from 'react';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import {map,s,profile} from './data';
import {incomeColors,incomeStyle,tilePlan,viewport} from './mapLayers.mjs';

const names={zcta:'ZIP areas',tract:'Census tracts',bg:'Block groups'};
const visible=viewport(s,map,!!profile.basemap);
const view={...visible,pixelWidth:visible.pixelWidth*2,pixelHeight:visible.pixelHeight*2,
  worldPixelOrigin:{x:visible.worldPixelOrigin.x-visible.pixelWidth/2,y:visible.worldPixelOrigin.y-visible.pixelHeight/2}};
export function ground(skin,image){
  const surround=skin==='dark'&&!profile.basemap&&map.surround;
  return {image:surround||image,wide:!!surround,night:skin==='dark'&&!profile.basemap&&map.credit?.includes('OpenStreetMap')};
}
let cache;
async function readAreas(){
  if(!/^acs\d{4}$/.test(map.vintage))throw Error('No vintage');
  const source=new PMTiles(new URL('/api/census/'+map.vintage+'.pmtiles',location.origin).href);
  const header=await source.getHeader();
  const {layer,tiles}=tilePlan(view,header.minZoom,header.maxZoom);
  let next=0,failed=0;
  const data=[];
  await Promise.all(Array.from({length:4},async()=>{
    while(next<tiles.length){
      const tile=tiles[next++];
      try{
        const result=await source.getZxy(tile.z,tile.x,tile.y);
        if(!result)continue;
        const areas=new VectorTile(new PbfReader(new Uint8Array(result.data))).layers[layer];
        if(!areas)continue;
        const paths=[];
        for(let i=0;i<areas.length;i++){
          const feature=areas.feature(i),style=incomeStyle(feature.properties);
          if(!style||feature.type!==3)continue;
          const d=feature.loadGeometry().map(ring=>'M'+ring.map(p=>p.x+' '+p.y).join('L')+'Z').join('');
          const own=Number(feature.properties.own);
          paths.push({d,...style,homes:Number.isFinite(own)&&own>0?own:0});
        }
        if(paths.length)data.push({...tile,extent:areas.extent,paths});
      }catch{failed++}
    }
  }));
  if(!data.length)throw Error('No estimates');
  const peak=data.reduce((m,t)=>t.paths.reduce((n,p)=>Math.max(n,p.homes),m),0);
  return {data,layer,failed,peak};
}
export function useAreas(enabled){
  const [areas,setAreas]=useState(null);
  useEffect(()=>{
    if(!enabled)return;
    let alive=true;
    cache??=readAreas();
    cache.then(result=>{if(alive)setAreas(result)}).catch(()=>{cache=null;if(alive)setAreas({unavailable:true})});
    return ()=>{alive=false};
  },[enabled]);
  return enabled?areas:null;
}
// Nested viewports clip the buffered polygons to each tile. Both dimensions
// use the same map projection as the recorded pins, including in 3D.
export const Neighborhoods=memo(function Neighborhoods({areas,x=0,y=0,width=1,height=1,raised=false,matrix}){
  if(!areas?.data)return null;
  // Translate the roof upward on screen by inverting the map-plane transform.
  // Each tile is clipped before lifting so buffered edges cannot double-paint.
  const det=raised?matrix[0]*matrix[3]-matrix[1]*matrix[2]:1;
  const dx=raised?matrix[2]/(2*det*width):0,dy=raised?-matrix[0]/(2*det*height):0;
  return <svg x={x} y={y} width={width} height={height} viewBox=".25 .25 .5 .5" preserveAspectRatio="none"
    className="income-areas" overflow="visible" aria-hidden="true" pointerEvents="none">
    {raised&&areas.peak>0?areas.data.flatMap((tile,i)=>tile.paths.map((p,j)=>{
      const lift=36*p.homes/areas.peak;
      const top=level=><svg key={level} x={tile.left+dx*level} y={tile.top+dy*level}
        width={tile.w} height={tile.h} overflow="hidden"
        viewBox={'0 0 '+tile.extent+' '+tile.extent} preserveAspectRatio="none">
        <path d={p.d} fillRule="evenodd" fill={level===lift?p.fill:'#183a5e'}
          fillOpacity={level===lift?Math.min(1,p.opacity*1.9):.45}
          stroke="#93c9f1" strokeOpacity={level===lift?.55:0} strokeWidth=".6" vectorEffect="non-scaling-stroke"/>
      </svg>;
      const sides=[];
      for(let z=0;z<lift;z+=3)sides.push(top(z));
      return <g key={i+'-'+j}>{sides}{top(lift)}</g>;
    })):areas.data.map((tile,i)=><svg key={i} x={tile.left} y={tile.top} width={tile.w} height={tile.h}
      overflow="hidden" viewBox={'0 0 '+tile.extent+' '+tile.extent} preserveAspectRatio="none">
      {tile.paths.map((p,j)=><path key={j} d={p.d} fillRule="evenodd" fill={p.fill} fillOpacity={p.opacity}
        stroke="#93c9f1" strokeOpacity=".25" strokeWidth=".65" vectorEffect="non-scaling-stroke"/>)}
    </svg>)}
  </svg>
},(a,b)=>a.areas===b.areas&&a.width===b.width&&a.height===b.height&&a.x===b.x&&a.y===b.y&&a.raised===b.raised&&(!a.raised||a.matrix===b.matrix));
export function AreaKey({areas}){
  if(!areas?.data)return <span role="status">{areas?'Income shading unavailable':'Loading income…'}</span>;
  return <span className="income-key" title="Median household income. Breaks at $40k, $60k, $80k, $100k and $150k. Uncertain estimates are faded.">
    {names[areas.layer]} · ACS {map.vintage.slice(3)} · Median income
    <b>&lt;$40k</b><span>{incomeColors.map(c=><i key={c} style={{background:c}}/>)}</span><b>$150k+</b>
    {areas.failed>0?' · Partial coverage':''}</span>
}

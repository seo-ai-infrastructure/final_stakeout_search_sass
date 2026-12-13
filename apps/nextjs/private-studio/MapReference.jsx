import React from 'react';
import {Home} from 'lucide-react';
import {s,map,profile} from './data';
import {gridCenter} from './mapLayers.mjs';
export const center=gridCenter(s,map,!!profile.basemap);
export function CenterPin({left,top}){
  return <span className="center-badge" aria-label="Scan center" role="img" style={{left,top}}><Home size={11}/></span>
}
export function Radius({x=0,y=0,width=1,height=1}){
  if(!(map.radius>0))return null;
  return <ellipse cx={x+center[0]*width} cy={y+center[1]*height}
    rx={map.radius*width/map.widthMiles} ry={map.radius*height/map.heightMiles}
    stroke="#e2e8f0" strokeWidth="1.7" opacity=".86" strokeDasharray="6 5"
    fill="none" vectorEffect="non-scaling-stroke"/>;
}

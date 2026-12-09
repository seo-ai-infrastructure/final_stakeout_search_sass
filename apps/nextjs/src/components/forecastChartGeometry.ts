export type XY={x:number;y:number};
export type CubicSegment={start:XY;c1:XY;c2:XY;end:XY};
/** Shape-preserving cubic Hermite interpolation. Control points are limited
 * to the segment's endpoint range, so a rendered line cannot overshoot an actual. */
export function monotoneSegments(points:XY[]):CubicSegment[]{
 if(points.length<2)return [];
 const h=points.slice(1).map((p,i)=>p.x-points[i].x);
 if(h.some(v=>!(v>0))||points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return [];
 const slopes=h.map((v,i)=>(points[i+1].y-points[i].y)/v);
 const m=points.map((_,i)=>{
  if(i===0)return slopes[0];if(i===points.length-1)return slopes[slopes.length-1];
  const a=slopes[i-1],b=slopes[i];if(a===0||b===0||Math.sign(a)!==Math.sign(b))return 0;
  const w1=2*h[i]+h[i-1],w2=h[i]+2*h[i-1];return (w1+w2)/(w1/a+w2/b);
 });
 return slopes.map((s,i)=>{
  const a=points[i],b=points[i+1],dx=h[i]/3;
  // The slope limiter preserves monotonicity even for unequal time gaps.
  let u=s===0?0:m[i]/s,v=s===0?0:m[i+1]/s;
  u=Math.max(0,u);v=Math.max(0,v);
  const scale=u+v>3?3/(u+v):1;
  return {start:a,c1:{x:a.x+dx,y:a.y+u*scale*s*dx},c2:{x:b.x-dx,y:b.y-v*scale*s*dx},end:b};
 });
}
export function monotonePath(points:XY[]):string{
 if(!points.length)return '';
 const segments=monotoneSegments(points);
 if(!segments.length)return points.map((p,i)=>(i?'L':'M')+p.x+','+p.y).join(' ');
 return 'M'+points[0].x+','+points[0].y+segments.map(s=>' C'+s.c1.x+','+s.c1.y+' '+s.c2.x+','+s.c2.y+' '+s.end.x+','+s.end.y).join('');
}
/** Historical and forward regions each use elapsed-time spacing. A labeled
 * axis break indicates the change in scale; a single actual never gets a fake history. */
export function forecastLayout(start:number,anchor:number,end:number,left:number,right:number,compact:boolean){
 const historical=anchor>start,origin=historical?left+(right-left)*(compact?.74:.80):left;
 const x=(t:number)=>t<=anchor?historical?left+(origin-left)*(t-start)/(anchor-start):origin:origin+(right-origin)*(t-anchor)/Math.max(1,end-anchor);
 return {origin,x,historical};
}

/** Shared SVG frame and time mapping for the outlook and its aligned replay strip. */
export function forecastPlotLayout(start:number,anchor:number,end:number,compact=false){
 const width=compact?320:600,height=compact?78:235,left=compact?10:44,right=width-15,top=compact?5:24,bottom=height-(compact?17:35);
 return {width,height,left,right,top,bottom,...forecastLayout(start,anchor,end,left,right,compact)};
}

/** Keep missing measurements as gaps, never connect them with an area fill. */
export function splitMeasuredSegments(points:(XY|null)[]):XY[][]{const groups:XY[][]=[];let group:XY[]=[];for(const p of points){if(p===null||!Number.isFinite(p.x)||!Number.isFinite(p.y)){if(group.length)groups.push(group);group=[];}else group.push(p);}if(group.length)groups.push(group);return groups;}

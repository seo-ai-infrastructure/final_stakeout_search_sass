// Only the visual key changes here. The ranking, AI inclusion and panel
// ownership in the report stay independent of the map's presentation.
export const bands=[
  ['first','#1','#1f7a5c','#59c79c'],['top3','#2–3','#3a8f6f','#7fd3b1'],
  ['lower','#4–10','#c98a1e','#ecc06e'],['beyond','#11–20','#b6402f','#e07a68'],
  ['outside','20+','#b6402f','#e07a68'],['own','Your 1-Box','#066d51','#65edbb'],
  ['other','Rival’s 1-Box','#b8313d','#ff9694'],['unknown','Unmeasured','#3c4853','#778795'],
  ['aipack','AI Local Pack Only','#4a3d73','#ffd166'],['nopack','No local pack','#27323f','#ffd166'],
  ['trigger','AI Overview triggered','#273447','#e879f9']
];
// Google showed no local pack here, so there was no list to rank in: never a "20+". The amber edge
// asks for a look. "AI" means its AI Overview listed local businesses in the pack's place.
export const noPackBand=p=>p.kind!=='none'?null:p.aiPack===true?'aipack':'nopack';
export const noPackText=p=>p.aiPack===true?'AI Local Pack Only':'No local pack';
export function rankMark(p){
  const n=p.local;
  const none=noPackBand(p);
  const i=none?bands.findIndex(([key])=>key===none):p.kind==='own_onebox'?5:p.kind==='other_onebox'?6:
    p.kind==='outside'||n>20?4:
    p.kind!=='ranked'||!Number.isInteger(n)||n<1?7:n===1?0:n<=3?1:n<=10?2:3;
  const [band,,fill,edge]=bands[i];
  return {band,label:none?none==='aipack'?'AI':'N/A':i===5||i===6?'1-Box':i===4?'20+':i===7?'—':String(n),
    style:{'--mark':fill,'--edge':edge,'--ink':i===2?'#19160a':'white','--ring':p.shown===true?'#e879f9':'transparent'}};
}
export const incomeColors=['#172544','#1e3761','#23517f','#2c709e','#4898c5','#85cdee'];
export const breaks=[40000,60000,80000,100000,150000];
export function incomeStyle({inc,rel}){
  if(!Number.isFinite(inc)||inc<0)return null;
  const band=breaks.filter(v=>inc>=v).length;
  return {fill:incomeColors[band],opacity:(rel===0?.4:1)*(.34+band*.024)};
}
export function viewport(scan,map,reviewed){
  if(!reviewed&&map.viewport)return map.viewport;
  // Reviewed imagery uses a local, centered projection instead of the live tile origin.
  const world=256*2**12;
  const pixelWidth=world*map.widthMiles*map.degreesPerMileX/360;
  const pixelHeight=pixelWidth*map.heightMiles/map.widthMiles;
  return {zoom:12,pixelWidth,pixelHeight,worldPixelOrigin:{
    x:world*(scan.centerLng+180)/360-pixelWidth/2,
    y:world*(1-Math.asinh(Math.tan(scan.centerLat*Math.PI/180))/Math.PI)/2-pixelHeight/2}};
}
export function tilePlan(view,min,max){
  const {pixelWidth:w,pixelHeight:h,worldPixelOrigin:origin}=view;
  // Choose a single geographic level for the whole viewport. Bound tile work
  // even for national scans, a wide desktop window or a very small grid.
  const ideal=view.zoom+Math.log2(900/w)-1;
  const z=Math.min(13,max,Math.max(4,min,Math.round(ideal)+1));
  const n=2**z,step=256*2**(view.zoom-z);
  const layer=z>=12?'bg':z>=8?'tract':'zcta';
  const tiles=[];
  for(let y=Math.max(0,Math.floor(origin.y/step));y<Math.min(n,Math.ceil((origin.y+h)/step));y++)
    for(let x=Math.floor(origin.x/step);x<Math.ceil((origin.x+w)/step);x++){
      if(tiles.length===36)return {tiles:[],layer};
      tiles.push({z,x:((x%n)+n)%n,y,left:(x*step-origin.x)/w,top:(y*step-origin.y)/h,w:step/w,h:step/h});
    }
  return {tiles,layer};
}
export function gridCenter(scan,map,reviewed){
  if(reviewed||!map.viewport)return [.5,.5];
  const {zoom,pixelWidth,pixelHeight,worldPixelOrigin:o,longitudeWrapCenter:wrap}=map.viewport;
  const world=256*2**zoom;
  const lng=scan.centerLng+(wrap==null?0:360*Math.round((wrap-scan.centerLng)/360));
  return [((lng+180)/360*world-o.x)/pixelWidth,
    ((1-Math.asinh(Math.tan(scan.centerLat*Math.PI/180))/Math.PI)*world/2-o.y)/pixelHeight];
}

import {scenes} from './reelStory.mjs';

const W=1080,H=1920,ink='#091222',white='#f8fbff',green='#69efb8',gold='#ffd263',muted='#b9ccdf',red='#ff868c';
const limit=n=>Math.min(1,Math.max(0,n));
const ease=n=>1-(1-limit(n))**3;
const sheet=()=>Object.assign(document.createElement('canvas'),{width:W,height:H});
async function image(src){
 if(!src)return null;
 try{
   const img=new Image();img.src=src;await img.decode();
   const test=document.createElement('canvas').getContext('2d');
   test.drawImage(img,0,0,1,1);test.getImageData(0,0,1,1);return img;
 }catch{return null}
}
function geometry(pins,aspect){
 const axis=f=>pins.map(p=>p[f]);
 const ext=a=>[Math.min(...a),Math.max(...a)];
 const [l,r]=ext(axis('x')),[t,b]=ext(axis('y'));
 const w=Math.min(824/Math.max(.14,r-l),672*aspect/Math.max(.14,b-t));
 const h=w/aspect,x=540-w*(l+r)/2,y=993-h*(b+t)/2;
 const cols=new Set(axis('col')).size,rows=new Set(axis('row')).size;
 const radius=Math.max(6,Math.min(48,300/Math.max(1,rows-1),360/Math.max(1,cols-1)));
 return {w,h,x,y,radius,points:pins.map(p=>({...p,x:x+w*p.x,y:y+h*p.y}))};
}

export async function compositor(model,map,logo,pair){
 const m=model;
 const plain=m.masked;
 const [town,mark]=await Promise.all([
   image(plain?null:map.image),
   image(m.brand==='Stakeout Search'&&!m.logo?logo:!plain&&/^data:image\/(png|jpeg|webp);base64,/.test(m.logo)?m.logo:null),
   document.fonts.ready
 ]);
 const media=plain?null:pair;
 const geo=geometry(m.pins,map.widthMiles/map.heightMiles||1.44);
 const backdrop=sheet(),bg=backdrop.getContext('2d');
 bg.fillStyle=ink;bg.fillRect(0,0,W,H);
 if(town){
   // Render the same projection as the report once, before painting any pins.
   bg.drawImage(town,geo.x,geo.y,geo.w,geo.h);
   const img=bg.getImageData(0,0,W,H),d=img.data;
   for(let i=0;i<d.length;i+=4){
     const light=(d[i]*.3+d[i+1]*.6+d[i+2]*.1)/255;
     const f=Math.min(1,(1-light)*1.55+Math.max(0,d[i]-d[i+1]-10)/120);
     d[i]=9+f*54;d[i+1]=19+f*82;d[i+2]=35+f*105;
   }
   bg.putImageData(img,0,0);
 }else{
   const grad=bg.createRadialGradient(540,1000,60,540,1000,775);
   grad.addColorStop(0,'#173958');grad.addColorStop(1,ink);bg.fillStyle=grad;bg.fillRect(0,0,W,H);
   bg.strokeStyle='#b6dfff16';bg.lineWidth=1.5;
   for(let i=0;i<H;i+=52){bg.beginPath();bg.moveTo(i,0);bg.lineTo(i,H);bg.moveTo(0,i);bg.lineTo(W,i);bg.stroke()}
 }
 const shade=bg.createLinearGradient(0,0,0,H);
 for(const [p,s] of [[0,ink],[.27,'#081221fa'],[.38,'#07132065'],[.65,'#07132050'],[.77,'#081221fa'],[1,'#060d19']])shade.addColorStop(p,s);
 bg.fillStyle=shade;bg.fillRect(0,0,W,H);
 const focus=geo.points.find(p=>p.key===m.focus);
 const credit=town&&map.credit&&!map.credit.includes('Coordinates only')?map.credit:'Google mobile search';
 const dates=m.from+'   →   '+m.to;
 const size=geo.radius;
 const before=m.before,after=m.after;
 function paint(canvas,time,cover=false){
   const g=canvas.getContext('2d',{alpha:false});
   const rect=(x,y,w,h,r,fill,edge,l=2)=>{
     g.beginPath();g.roundRect(x,y,w,h,r);if(fill){g.fillStyle=fill;g.fill()}
     if(edge){g.lineWidth=l;g.strokeStyle=edge;g.stroke()}
   };
   const label=(value,x,y,font,color=white,width=892,align='center',weight=700)=>{
     const str=String(value);
     g.font=weight+' '+font+'px Inter, sans-serif';g.textAlign=align;g.textBaseline='middle';
     const n=g.measureText(str).width;
     if(n>width)g.font=weight+' '+Math.max(10,font*width/n)+'px Inter, sans-serif';
     g.fillStyle=color;g.fillText(str,x,y,width);
   };
   function title(a,b,y){
     const font=Math.min(176,480/Math.max(2.7,a.length*.64,b.length*.64));
     label(a,285,y,font,white,380);label('→',540,y,97,gold,116);label(b,790,y,font,green,380);
   }
   function pin(p,index,active,scale=1){
     const value=p.values?.[index],won=active&&p.won;
     const r=size*scale*(value?1:.53);
     const box=value==='Yours'||value==='Rival',wide=value&&(value.length>=4||box);
     const hw=wide?Math.min(size*1.18*scale,72):r;
     const success=p.success?.[index];
     const fill=!value?'#12253bec':success?'#13664e':value==='Rival'||value==='Absent'||value==='20+'?'#692f3f':'#66451c';
     const edge=!value?'#8298b5':success?green:fill==='#692f3f'?red:'#ffc462';
     if(won){
       g.shadowColor='#ffa82baa';g.shadowBlur=size>24?16:0;
       rect(p.x-hw-r*.16,p.y-r*1.16,2*hw+r*.32,r*2.32,r*1.16,'#0d181e',gold,Math.max(1,r*.09));
       g.shadowBlur=0;
     }
     rect(p.x-hw,p.y-r,2*hw,2*r,r,fill,edge,Math.min(3,r*.1));
     label(value||'–',p.x,p.y+1,r*(wide?.7:1.02),white,1.75*hw);
   }
   function query(y){
     if(!m.keyword){label(m.category+'  ·  '+m.focus,540,y,43,muted);return}
     rect(101,y-48,878,96,48,'#0c1d33','#3b526f');
     rect(137,y-18,30,30,16,null,muted,4);
     g.strokeStyle=muted;g.beginPath();g.moveTo(163,y+8);g.lineTo(178,y+23);g.stroke();
     label(m.keyword,592,y,43,white,722);
   }
   const scene= Math.max(0,scenes.findLastIndex(start=>time>=start));
   const u=time-scenes[scene],afterShot=scene===3;
   const accent=afterShot?green:red;
   g.drawImage(backdrop,0,0);
   if(scene===2||scene===3){
     rect(0,0,W,H,0,'#07101dc4');
     const clip=media?.[afterShot?1:0];
     label((afterShot?'AFTER   /   ':'BEFORE   /   ')+(afterShot?m.to:m.from),540,302,37,accent);
     label(m.name||m.label,540,412,78,white,865);
     label(m.keyword||m.category,540,501,43,muted,862);
     if(clip){
       const f=clip.frames[Math.round(limit(u/1.54)*12)];
       const w=clip.offset>.22?786:660,h=984,x=540-w/2,y=583;
       rect(x-11,y-11,w+22,h+22,54,'#030914','#647996',3);
       g.save();rect(x,y,w,h,44,white);g.clip();
       const k=1+ease(u/3)*.022;
       const dw=Math.max(w,h*f.width/f.height)*k,dh=dw*f.height/f.width;
       const crop=clip.offset!=null?Math.min(dh-h,dh*clip.offset):(dh-h)*.36;
       g.drawImage(f,540-dw/2,y-crop,dw,dh);g.restore();
     }else{
       const scale=1+ease(u/2.7)*.22;
       g.save();g.beginPath();g.rect(0,564,W,854);g.clip();
       g.translate(540,974);g.scale(scale,scale);g.translate(-focus.x,-focus.y);
       for(const p of geo.points)pin(p,+afterShot,false);
       g.restore();
       rect(119,776,842,389,49,'#09192bf9','#425773',3);
       label(m.category.toUpperCase()+'   /   '+m.focus,540,865,38,muted);
       label(afterShot?after:before,540,1026,171,accent,712);
       label(m.label,540,1470,54,white);
     }
     label(m.focus+'    ·    '+m.category+'    '+(afterShot?after:before),540,1644,54,accent,864);
   }else{
     const first=scene===0,prior=scene===1,closing=scene===5;
     label(first||closing?(m.name||m.label):prior?m.from:m.from+'   →   '+m.to,540,302,46,gold,868);
     if(first){
       title(...m.display,428+16*(1-ease(time/.5)));
       label(m.intro,540,563,55,white);
     }else{
       const done=prior?0:closing?1:limit((u-.18)/2.35);
       const value=geo.points.reduce((sum,p,i)=>sum+Number(!!p.success?.[Number(done>=(i+1)/geo.points.length)]),0);
       label(value+' of '+m.count,540,430,142,prior?white:green,885);
       label(m.metric+' · matched locations',540,559,48,white,886);
     }
     for(const [i,p] of geo.points.entries()){
       const tick=first||closing?1:prior?0:limit((u-.18)/2.35);
       const change=tick>=(i+1)/geo.points.length;
       const on=prior&&u>1&&p===focus;
       g.globalAlpha=prior&&u>1&&p!==focus?.56:1;
       const bump=scene===4&&change&&p.won?Math.max(0,1-(tick-(i+1)/geo.points.length)*9):0;
       pin(p,Number(change),change||on,1+.13*bump);
     }
     g.globalAlpha=1;
     if(prior&&u>1){
       const y=focus.y>1010?focus.y-103:focus.y+103,x=Math.max(234,Math.min(846,focus.x));
       rect(x-179,y-40,358,80,22,'#091322',gold,3);
       label(m.focus+'  ·  '+before,x,y,39,white,315);
     }
     if(closing){
       label(m.wins+' '+m.result,540,1479,63,white,879);
       label(m.delta?'+'+m.delta+' measured positions gained':m.intro+'  ·  '+m.display.join(' → '),540,1584,43,gold,878);
     }else{
       query(1482);
       label(prior?'Watch '+m.focus+'   ·   '+before:scene===4&&m.count<m.pins.length?'–   No comparable result':m.wins+' '+m.result,540,1605,44,gold,888);
     }
   }
   if(mark){
     const k=Math.min(283/mark.naturalWidth,88/mark.naturalHeight);
     g.drawImage(mark,80,167-mark.naturalHeight*k/2,mark.naturalWidth*k,mark.naturalHeight*k);
   }else{
     rect(80,142,9,49,4,/^#[0-9a-f]{6}$/i.test(m.color)?m.color:'#de2529');
     label(m.brand||'Local search',108,169,40,white,464,'left');
   }
   label(m.city,987,167,35,muted,390,'right',600);
   if(!cover)for(const [i,t] of scenes.entries()){
     const x=80+i*155,progress=limit((time-t)/((scenes[i+1]||18)-t));
     rect(x,1712,143,6,3,'#314156');
     if(progress)rect(x,1712,143*progress,6,3,progress<1?'#ff485a':white);
   }
   label(credit,80,1775,22,muted,371,'left',500);
   label(dates,995,1775,23,muted,510,'right',500);
 }
 return {paint,cover(){const c=sheet();paint(c,1.2,true);return c}};
}

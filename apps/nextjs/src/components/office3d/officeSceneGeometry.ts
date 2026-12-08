import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OFFICE_DESK_IDS } from './officeRoster';
import type { OfficeAnalystState, OfficeDeskId, OfficeSceneTheme } from './types';

/** Original procedural geometry and textures. No downloaded assets or customer data are used. */
export const OFFICE_DESKS: Record<OfficeDeskId, { position: [number, number, number]; angle: number }> = {
  visibility: { position: [-3.9, 0, 3.25], angle: -.04 },
  gbp: { position: [0, 0, 2.45], angle: -.04 },
  reporting: { position: [3.9, 0, 1.65], angle: -.04 },
  'data-science': { position: [-3.7, 0, -1.65], angle: -.04 },
  conversion: { position: [0, 0, -2.45], angle: -.04 },
  'ai-visibility': { position: [3.9, 0, -3.25], angle: -.04 },
  'maps-onebox': { position: [-4.85, 0, -3.55], angle: Math.PI / 2 },
};

/** A future preloaded, licensed character can replace the procedural fallback here.
 * Return an independently owned Object3D in a neutral pose (metres, Y up,
 * facing -Z). The renderer never downloads or starts an animation through this hook.
 */
export type OfficeCharacterAdapter = (role: OfficeDeskId) => THREE.Object3D | null;

type Materials = Record<string, THREE.MeshStandardMaterial>;
type Palette = Record<string, string>;
const DAY: Palette = {
  floor:'#c7c7bd',wall:'#e3dac7',wood:'#92765a',trim:'#8b8b80',frame:'#333530',dark:'#282c29',chair:'#303531',
  metal:'#767c76',paper:'#eeeade',green:'#52664e',greenLight:'#78856b',soil:'#49443a',pot:'#d9d5c9',
  jacket:'#242b2b',jacketAlt:'#343b37',jacketLight:'#60665d',shirt:'#e5e2d6',hair:'#25251f',hairAlt:'#514638',
};
const NIGHT: Palette = {
  floor:'#303739',wall:'#333630',wood:'#5d5245',trim:'#5b6974',frame:'#1b252b',dark:'#141d22',chair:'#1b2429',
  metal:'#596d7b',paper:'#a5aeb5',green:'#304e42',greenLight:'#416b56',soil:'#232924',pot:'#384750',
  jacket:'#121b25',jacketAlt:'#24303c',jacketLight:'#424f51',shirt:'#9faeae',hair:'#101719',hairAlt:'#302a27',
};

function seeded(seed: number) {
  let n=seed;
  return () => { n=(n*1664525+1013904223)>>>0;return n/4294967296; };
}
function canvasTexture(width:number,height:number,paint:(c:CanvasRenderingContext2D)=>void) {
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const c=canvas.getContext('2d');if(!c)throw new Error('Scene texture unavailable');paint(c);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}
function woodTexture() {
  return canvasTexture(512,256,c=>{
    c.fillStyle='#f5f1e9';c.fillRect(0,0,512,256);const r=seeded(42);
    for(let i=0;i<400;i++){
      const y=r()*256;c.strokeStyle=`rgba(93,74,50,${.025+r()*.055})`;c.lineWidth=.3+r()*.7;c.beginPath();
      c.moveTo(0,y);c.bezierCurveTo(150,y+r()*7,310,y-r()*8,512,y+r()*5);c.stroke();
    }
  });
}
function floorTexture() {
  return canvasTexture(512,512,c=>{
    c.fillStyle='#f5f5f0';c.fillRect(0,0,512,512);const r=seeded(19);
    for(let i=0;i<28;i++){
      const x=r()*512,y=r()*512,radius=35+r()*110,g=c.createRadialGradient(x,y,0,x,y,radius);
      g.addColorStop(0,`rgba(108,112,100,${.018+r()*.025})`);g.addColorStop(1,'rgba(108,112,100,0)');
      c.fillStyle=g;c.fillRect(0,0,512,512);
    }
    for(let i=0;i<3600;i++){c.fillStyle=`rgba(95,100,92,${.012+r()*.022})`;c.fillRect(r()*512,r()*512,.5+r()*1.2,.5+r()*1.2);}
    // Each repeat is one three-metre slab; narrow joints establish a full-size room.
    c.strokeStyle='rgba(91,96,87,.28)';c.lineWidth=1.2;c.beginPath();c.moveTo(.6,512);c.lineTo(.6,.6);c.lineTo(512,.6);c.stroke();
  });
}
function chairTexture() {
  return canvasTexture(128,128,c=>{
    c.fillStyle='#eceee7';c.fillRect(0,0,128,128);
    c.fillStyle='rgba(47,54,47,.28)';
    for(let y=2;y<128;y+=6)for(let x=2;x<128;x+=5)c.fillRect(x+(y%12===2?0:2),y,1.6,2.6);
  });
}
function wallMarkTexture() {
  return canvasTexture(1024,512,c=>{
    // Permanent architectural branding only. Status, counts and controls stay in the DOM.
    c.fillStyle='#ffffff';c.font='500 112px Georgia, serif';c.fillText('STAKEOUT',24,155);c.fillText('INTELLIGENCE',24,285);
    c.font='500 27px Arial, sans-serif';c.fillText('RESEARCH  ·  ANALYSIS  ·  FORESIGHT',28,370);
  });
}
function coveTexture() {
  return canvasTexture(32,256,c=>{
    const g=c.createLinearGradient(0,0,0,256);
    g.addColorStop(0,'rgba(255,255,255,.76)');g.addColorStop(.18,'rgba(255,255,255,.26)');g.addColorStop(1,'rgba(255,255,255,0)');
    c.fillStyle=g;c.fillRect(0,0,32,256);
  });
}
function sunlightTexture() {
  return canvasTexture(256,512,c=>{
    // A feathered window projection has no hard tile edge or repetitive light bars.
    const g=c.createLinearGradient(0,0,0,512);
    g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.16,'rgba(255,255,255,.7)');
    g.addColorStop(.64,'rgba(255,255,255,.43)');g.addColorStop(1,'rgba(255,255,255,0)');
    c.filter='blur(14px)';c.fillStyle=g;c.beginPath();
    c.moveTo(69,12);c.lineTo(220,12);c.lineTo(245,500);c.lineTo(18,500);c.closePath();c.fill();
  });
}
function exteriorTexture() {
  return canvasTexture(32,256,c=>{
    const g=c.createLinearGradient(0,0,0,256);
    g.addColorStop(0,'#dedfd7');g.addColorStop(.65,'#f5f5ed');g.addColorStop(1,'#dedfd7');
    c.fillStyle=g;c.fillRect(0,0,32,256);
  });
}
function screenTexture() {
  // Abstract interface decoration, deliberately without numbers, fake metrics or text.
  return canvasTexture(512,320,c=>{
    c.fillStyle='#111c24';c.fillRect(0,0,512,320);
    c.fillStyle='#1d2d37';c.fillRect(18,18,476,21);c.fillRect(18,54,83,248);
    c.fillStyle='#617d83';c.fillRect(30,26,49,4);c.fillStyle='#b56b5b';c.fillRect(455,25,21,5);
    for(let i=0;i<7;i++){c.fillStyle=i===1?'#45616a':'#314650';c.fillRect(28,65+i*29,61-i%3*9,5);}
    c.strokeStyle='#2a424d';c.lineWidth=1;
    for(let x=120;x<490;x+=30){c.beginPath();c.moveTo(x,58);c.lineTo(x,235);c.stroke();}
    for(let y=62;y<240;y+=24){c.beginPath();c.moveTo(115,y);c.lineTo(486,y);c.stroke();}
    const points=[[150,112],[206,85],[253,141],[313,101],[355,173],[421,132],[452,193],[277,206]];
    c.strokeStyle='#5b8990';c.lineWidth=1.4;
    for(let i=0;i<points.length;i++){const p=points[i],q=points[(i+1)%points.length];c.beginPath();c.moveTo(p[0],p[1]);c.lineTo(q[0],q[1]);c.stroke();}
    for(const [x,y] of points){c.fillStyle='#8bb2ad';c.beginPath();c.arc(x,y,3.5,0,Math.PI*2);c.fill();}
    for(let i=0;i<3;i++){c.fillStyle='#20343f';c.fillRect(118+i*124,255,111,42);c.fillStyle='#5e747a';c.fillRect(128+i*124,266,65,3);c.fillStyle='#334e58';c.fillRect(128+i*124,278,85,3);}
  });
}
function contactTexture() {
  return canvasTexture(256,256,c=>{
    const g=c.createRadialGradient(128,128,0,128,128,124);
    g.addColorStop(0,'rgba(25,30,28,.54)');g.addColorStop(.24,'rgba(25,30,28,.34)');
    g.addColorStop(.62,'rgba(25,30,28,.10)');g.addColorStop(1,'rgba(25,30,28,0)');
    c.fillStyle=g;c.fillRect(0,0,256,256);
  });
}
function mapTexture() {
  // Architectural street-block illustration only; actual map observations stay in reports.
  return canvasTexture(768,512,c=>{
    c.fillStyle='#bfc6b4';c.fillRect(0,0,768,512);
    const r=seeded(71);
    for(let row=0;row<6;row++)for(let col=0;col<9;col++){
      c.fillStyle=(row+col)%4===0?'#8fa18b':'#d5d8cc';
      c.fillRect(col*86+14,row*84+14,54+r()*12,48+r()*14);
    }
    c.strokeStyle='#e9e9df';c.lineWidth=12;
    for(let x=2;x<768;x+=86){c.beginPath();c.moveTo(x,0);c.lineTo(x,512);c.stroke();}
    for(let y=2;y<512;y+=84){c.beginPath();c.moveTo(0,y);c.lineTo(768,y);c.stroke();}
    c.lineWidth=20;c.beginPath();c.moveTo(0,430);c.bezierCurveTo(215,430,360,155,768,80);c.stroke();
    c.strokeStyle='#8fa5ad';c.lineWidth=27;c.beginPath();c.moveTo(0,35);c.bezierCurveTo(210,80,210,400,450,512);c.stroke();
  });
}

export function createOfficeWorld(characterAdapter?:OfficeCharacterAdapter) {
  const root=new THREE.Group();root.name='Stakeout Office — procedural architecture';
  const geometries=new Set<THREE.BufferGeometry>(),textures=new Set<THREE.Texture>(),allMaterials=new Set<THREE.Material>();
  const geometryCache=new Map<string,THREE.BufferGeometry>();
  const geo=(key:string,create:()=>THREE.BufferGeometry)=>{let g=geometryCache.get(key);if(!g){g=create();geometryCache.set(key,g);geometries.add(g);}return g;};
  const boxGeo=geo('box',()=>new THREE.BoxGeometry(1,1,1));
  const sphereGeo=geo('sphere',()=>new THREE.SphereGeometry(1,20,14));
  const cylinderGeo=geo('cylinder',()=>new THREE.CylinderGeometry(1,1,1,16));
  const materials:Materials={};
  for(const [name,color] of Object.entries(DAY)){
    const m=new THREE.MeshStandardMaterial({color,roughness:name==='metal'?.35:.77,metalness:name==='metal'?.6:name==='trim'?.25:0});
    materials[name]=m;allMaterials.add(m);
  }
  const wood=woodTexture();textures.add(wood);materials.wood.map=wood;materials.wood.roughness=.65;
  const floor=floorTexture();floor.wrapS=floor.wrapT=THREE.RepeatWrapping;floor.repeat.set(12,10);textures.add(floor);materials.floor.map=floor;materials.floor.bumpMap=floor;materials.floor.bumpScale=.008;materials.floor.roughness=.86;
  materials.wall.roughness=.94;
  const upholstery=chairTexture();textures.add(upholstery);materials.chair.map=upholstery;materials.chair.roughness=.88;
  const screen=screenTexture();textures.add(screen);
  const glass=new THREE.MeshPhysicalMaterial({color:'#c6d3d1',transparent:true,opacity:.07,roughness:.3,metalness:.03,depthWrite:false,side:THREE.DoubleSide});allMaterials.add(glass);
  const frost=new THREE.MeshStandardMaterial({color:'#e5eae5',transparent:true,opacity:.24,roughness:.95,depthWrite:false,side:THREE.DoubleSide});allMaterials.add(frost);
  const windowGlass=new THREE.MeshStandardMaterial({color:'#e0e9e6',emissive:'#d5e1dc',emissiveIntensity:.1,transparent:true,opacity:.12,roughness:.22,metalness:.08,depthWrite:false});allMaterials.add(windowGlass);
  const outside=exteriorTexture();textures.add(outside);
  const exterior=new THREE.MeshBasicMaterial({map:outside,color:'#ffffff',toneMapped:false});allMaterials.add(exterior);
  const wallMark=wallMarkTexture();textures.add(wallMark);
  const branding=new THREE.MeshBasicMaterial({map:wallMark,color:'#34342c',transparent:true,depthWrite:false,toneMapped:false});allMaterials.add(branding);
  const coveMap=coveTexture();textures.add(coveMap);
  const coveWash=new THREE.MeshBasicMaterial({map:coveMap,color:'#ffe0a8',transparent:true,opacity:.28,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});allMaterials.add(coveWash);
  const sunMap=sunlightTexture();textures.add(sunMap);
  const sunlight=new THREE.MeshBasicMaterial({map:sunMap,color:'#fff0d4',transparent:true,opacity:.20,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});allMaterials.add(sunlight);
  const contact=contactTexture();textures.add(contact);
  const shadow=new THREE.MeshBasicMaterial({map:contact,transparent:true,opacity:.57,depthWrite:false});allMaterials.add(shadow);
  const contactDark=new THREE.MeshBasicMaterial({map:contact,transparent:true,opacity:.82,depthWrite:false});allMaterials.add(contactDark);
  const warmGlow=new THREE.MeshStandardMaterial({color:'#f5d7a5',emissive:'#ffd79a',emissiveIntensity:1.2,roughness:.5});allMaterials.add(warmGlow);
  const screenMaterials=new Map<OfficeDeskId,THREE.MeshStandardMaterial>();
  const selections=new Map<OfficeDeskId,THREE.LineLoop>();
  const beacons=new Map<OfficeDeskId,THREE.MeshStandardMaterial>();
  const pickTargets:THREE.Object3D[]=[];
  const centers=new Map<OfficeDeskId,THREE.Vector3>();
  const personBounds=new Map<OfficeDeskId,THREE.Box3>();
  const mesh=(parent:THREE.Object3D,g:THREE.BufferGeometry,m:THREE.Material,p:[number,number,number],s:[number,number,number]=[1,1,1],r:[number,number,number]=[0,0,0])=>{
    const object=new THREE.Mesh(g,m);object.position.set(...p);object.scale.set(...s);object.rotation.set(...r);object.castShadow=true;object.receiveShadow=true;parent.add(object);return object;
  };
  const box=(p:THREE.Object3D,m:THREE.Material,pos:[number,number,number],size:[number,number,number],round=false,r:[number,number,number]=[0,0,0])=>{
    if(!round)return mesh(p,boxGeo,m,pos,size,r);
    const radius=Math.min(...size)*.24,key='rounded:'+size.join(':');
    return mesh(p,geo(key,()=>new RoundedBoxGeometry(...size,2,radius)),m,pos,[1,1,1],r);
  };
  const ellipsoid=(p:THREE.Object3D,m:THREE.Material,pos:[number,number,number],size:[number,number,number],r:[number,number,number]=[0,0,0])=>mesh(p,sphereGeo,m,pos,size,r);
  const cylinder=(p:THREE.Object3D,m:THREE.Material,pos:[number,number,number],radius:number,height:number)=>mesh(p,cylinderGeo,m,pos,[radius,height,radius]);
  const link=(p:THREE.Object3D,m:THREE.Material,a:[number,number,number],b:[number,number,number],radius:number)=>{
    const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),v=bv.clone().sub(av),o=cylinder(p,m,[...av.add(bv).multiplyScalar(.5).toArray()] as [number,number,number],radius,v.length());
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());return o;
  };
  const contactShadow=(parent:THREE.Object3D,x:number,z:number,w:number,d:number,tight=false)=>{
    const o=mesh(parent,geo('plane',()=>new THREE.PlaneGeometry(1,1)),tight?contactDark:shadow,[x,tight?.009:.006,z],[w,d,1],[-Math.PI/2,0,0]);o.castShadow=false;o.receiveShadow=false;
  };

  // The floor continues beyond the framing, without a raised display plinth or desk islands.
  const floorPlane=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),materials.floor,[0,0,0],[36,30,1],[-Math.PI/2,0,0]);floorPlane.castShadow=false;
  box(root,materials.wall,[-6.9,2.35,-.75],[.20,4.7,9.9]);
  box(root,materials.wall,[-4.65,2.35,-5.55],[4.7,4.7,.22]);
  box(root,materials.wall,[2.3,4.62,-5.55],[9.2,.16,.30]);
  box(root,materials.trim,[-6.77,.055,-.7],[.025,.11,9.7]);
  box(root,materials.trim,[-4.65,.055,-5.40],[4.3,.11,.025]);
  // Full-height dark window frames, warm plaster piers and a quiet courtyard outlook.
  const outlook=box(root,exterior,[2.31,2.31,-5.76],[9.12,4.50,.014]);outlook.castShadow=false;outlook.receiveShadow=false;
  for(let i=0;i<3;i++){
    const x=-.73+i*3.04;
    const pane=box(root,windowGlass,[x,2.31,-5.48],[2.79,4.49,.02]);pane.castShadow=false;pane.receiveShadow=false;
    for(const side of [-1,1])box(root,materials.frame,[x+side*1.385,2.31,-5.39],[.052,4.55,.12]);
    box(root,materials.frame,[x,2.31,-5.39],[.036,4.55,.08]);
    box(root,materials.frame,[x,3.47,-5.39],[2.78,.044,.10]);
  }
  for(let i=0;i<4;i++){
    box(root,materials.wall,[-2.25+i*3.04,2.31,-5.43],[.24,4.62,.34]);
  }
  box(root,materials.frame,[2.30,.055,-5.39],[9.15,.07,.14]);
  box(root,materials.frame,[2.30,4.56,-5.39],[9.15,.04,.12]);
  for(let i=0;i<3;i++){
    const sun=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),sunlight,[.2+i*2.05,.004,-1.0],[1.55,6.7,1],[-Math.PI/2,0,-.35]);sun.castShadow=false;sun.receiveShadow=false;
  }

  // Walnut storage, recessed shelving and a permanent architectural wall mark.
  contactShadow(root,-5.95,-2.8,1.65,3.85);
  box(root,materials.frame,[-5.95,.53,-2.8],[1.25,1.02,3.55],true);
  box(root,materials.wood,[-5.95,1.064,-2.8],[1.28,.065,3.58],true);
  box(root,materials.wood,[-5.315,.57,-3.72],[.025,.78,.79]);
  for(let i=0;i<4;i++){
    box(root,materials.trim,[-5.30,.57,-4.15+i*.86],[.014,.78,.014]);
    box(root,materials.dark,[-5.29,.66,-4+i*.86],[.02,.025,.16],true);
  }
  box(root,materials.wood,[-4.7,1.04,-5.05],[3.4,.08,.52],true);
  for(let shelf=0;shelf<2;shelf++){
    box(root,materials.wood,[-4.7,1.7+shelf*.77,-5.23],[3.4,.06,.38],true);
    for(let i=0;i<7;i++)box(root,i%3===0?materials.dark:i%2?materials.paper:materials.trim,[-6.13+i*.15,1.93+shelf*.77,-5.25],[.09,.39+(i%3)*.04,.23],false,[0,0,(i===6?.13:0)]);
  }
  const wallSign=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),branding,[-6.786,2.77,.65],[3.85,1.925,1],[0,Math.PI/2,0]);wallSign.castShadow=false;wallSign.receiveShadow=false;
  box(root,materials.wall,[-6.73,4.40,-.75],[.16,.16,9.75]);
  const topCove=box(root,warmGlow,[-6.632,4.307,-.75],[.012,.016,9.65]);topCove.castShadow=false;
  const wallWash=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),coveWash,[-6.785,3.96,-.75],[9.65,.72,1],[0,Math.PI/2,0]);wallWash.castShadow=false;wallWash.receiveShadow=false;
  const leftBase=box(root,warmGlow,[-6.76,.062,-.75],[.018,.016,9.68]);leftBase.castShadow=false;
  const rearBase=box(root,warmGlow,[2.30,.068,-5.28],[9.12,.014,.018]);rearBase.castShadow=false;
  const leftWash=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),coveWash,[-6.50,.005,-.75],[9.68,.48,1],[-Math.PI/2,0,Math.PI/2]);leftWash.castShadow=false;leftWash.receiveShadow=false;
  const rearWash=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),coveWash,[2.30,.005,-5.05],[9.12,.46,1],[-Math.PI/2,0,0]);rearWash.castShadow=false;rearWash.receiveShadow=false;

  const plant=(x:number,z:number,scale=1)=>{
    const group=new THREE.Group();group.position.set(x,0,z);group.scale.setScalar(scale);root.add(group);
    contactShadow(group,0,0,1.4,1.1);
    const potGeo=geo('planter',()=>new THREE.CylinderGeometry(.30,.22,.55,24));mesh(group,potGeo,materials.pot,[0,.28,0]);
    cylinder(group,materials.soil,[0,.558,0],.271,.025);
    for(let i=0;i<7;i++){
      const a=i*2.4,dx=Math.cos(a)*.2,dz=Math.sin(a)*.2,h=.85+(i%4)*.2;
      link(group,materials.green,[0,.5,0],[dx,h+.45,dz],.013);
      for(let j=0;j<4;j++){
        const f=.45+j*.17,t=a+j*2.3,px=dx*f+Math.cos(t)*.17,pz=dz*f+Math.sin(t)*.17;
        const leaf=ellipsoid(group,(i+j)%2?materials.green:materials.greenLight,[px,.55+(h-.1)*f,pz],[.075,.24,.027],[-.6+Math.sin(t)*.35,t,.5]);leaf.castShadow=false;
      }
    }
  };
  plant(-5.9,3.5,.78);plant(5.8,-4.6,.72);

  const glassPanel=(x:number,z:number,length:number,angle=0)=>{
    const group=new THREE.Group();group.position.set(x,0,z);group.rotation.y=angle;root.add(group);
    const panel=box(group,glass,[0,1.13,0],[length,2.22,.018]);panel.castShadow=false;panel.receiveShadow=false;panel.renderOrder=3;
    for(const side of [-1,1])box(group,materials.frame,[side*length/2,1.13,0],[.018,2.24,.025]);
    box(group,materials.frame,[0,.035,0],[length,.04,.05]);box(group,materials.trim,[0,2.24,0],[length,.014,.022]);
    // A separate matte privacy band stays legible without stacked refractive materials.
    const band=box(group,frost,[0,.96,.012],[length-.035,.66,.006]);band.castShadow=false;band.receiveShadow=false;band.renderOrder=4;
  };
  glassPanel(-2.0,.50,3.35);glassPanel(2.0,-.30,3.35);

  const character=(role:OfficeDeskId,variant:number)=>{
    const supplied=characterAdapter?.(role);if(supplied){supplied.userData.noBatch=true;supplied.name=`character:${role}`;return supplied;}
    const group=new THREE.Group();group.name=`procedural-character:${role}`;
    const standing=variant===3||variant===5||variant===6;
    const suit=variant===4?materials.jacketLight:variant%2===1?materials.jacketAlt:materials.jacket;
    const skinColors=['#c4a080','#9b765d','#b58e73','#ba8a6b','#715947','#d0ad8e','#916b55'];
    const skin=new THREE.MeshStandardMaterial({color:skinColors[variant%skinColors.length],roughness:.83});allMaterials.add(skin);
    const hair=variant===3||variant===4?materials.hairAlt:materials.hair;
    if(standing){
      box(group,suit,[0,.91,0],[.42,.22,.29],true);
      for(const side of [-1,1]){
        link(group,suit,[side*.13,.89,0],[side*.15,.49,side*.025],.09);
        link(group,suit,[side*.15,.49,side*.025],[side*.16,.12,-.01],.068);
        box(group,materials.dark,[side*.16,.085,-.09],[.155,.13,.33],true,[0,side*.07,0]);
      }
      const torsoGeo=geo('standing-jacket',()=>new THREE.LatheGeometry([new THREE.Vector2(.185,0),new THREE.Vector2(.205,.14),new THREE.Vector2(.255,.46),new THREE.Vector2(.24,.57),new THREE.Vector2(.16,.65)],24));
      mesh(group,torsoGeo,suit,[0,.97,0],[1,1,.67],[-.025,0,0]);
      box(group,materials.shirt,[0,1.45,-.15],[.12,.25,.022],true);
      for(const side of [-1,1]){
        ellipsoid(group,suit,[side*.23,1.51,0],[.105,.13,.10]);
        link(group,suit,[side*.24,1.49,0],[side*.30,1.22,-.12],.073);
        link(group,suit,[side*.30,1.22,-.12],[side*.18,1.20,-.36],.058);
        ellipsoid(group,skin,[side*.17,1.21,-.39],[.062,.035,.075]);
      }
      box(group,materials.frame,[0,1.225,-.42],[.39,.025,.31],true,[.28,0,0]);
      box(group,materials.paper,[0,1.242,-.42],[.33,.006,.25],false,[.28,0,0]);
    }else{
    // Natural seated proportions; all characters remain in neutral poses.
    box(group,suit,[0,.65,1.08],[.43,.24,.36],true);
    for(const side of [-1,1]){
      link(group,suit,[side*.14,.66,1.0],[side*.16,.47,.47],.105);
      link(group,suit,[side*.16,.47,.47],[side*.17,.13,.48],.076);
      box(group,materials.dark,[side*.17,.105,.35],[.16,.14,.36],true,[0,side*.06,0]);
    }
    const torsoGeo=geo('tailored-jacket',()=>new THREE.LatheGeometry([new THREE.Vector2(.19,0),new THREE.Vector2(.215,.12),new THREE.Vector2(.26,.45),new THREE.Vector2(.245,.56),new THREE.Vector2(.165,.64)],24));
    mesh(group,torsoGeo,suit,[0,.73,1.02],[1,1,.66],[-.10,0,0]);
    box(group,materials.shirt,[0,1.23,.868],[.13,.27,.023],true,[-.1,0,0]);
    for(const side of [-1,1]){
      box(group,suit,[side*.085,1.25,.848],[.075,.25,.025],false,[0,0,side*-.3]);
      ellipsoid(group,suit,[side*.225,1.27,1.0],[.115,.14,.11]);
      link(group,suit,[side*.24,1.25,1.0],[side*.34,1.0,.91],.075);
      link(group,suit,[side*.34,1.0,.91],[side*.27,1.015,.46],.061);
      link(group,materials.shirt,[side*.27,1.015,.49],[side*.27,1.015,.43],.061);
      ellipsoid(group,skin,[side*.265,1.025,.37],[.068,.031,.095],[0,side*.15,0]);
      for(let finger=0;finger<3;finger++)box(group,skin,[side*.265+(finger-1)*.027,1.019,.30],[.019,.023,.065],true);
    }
    for(let i=0;i<2;i++)ellipsoid(group,materials.dark,[0,1.08-i*.10,.865],[.013,.013,.007]);
    }
    cylinder(group,skin,[0,standing?1.65:1.40,standing?0:.99],.072,.16);
    const head=new THREE.Group();head.position.set(0,standing?1.82:1.58,standing?-.025:.97);head.rotation.y=variant%2===1?-.19:.13;head.rotation.x=standing?.10:.035;group.add(head);
    ellipsoid(head,skin,[0,0,0],[.135,.177,.143]);
    ellipsoid(head,skin,[0,-.012,-.137],[.028,.033,.043]);
    for(const side of [-1,1]){
      ellipsoid(head,skin,[side*.133,-.002,.006],[.023,.043,.023]);
      ellipsoid(head,materials.dark,[side*.054,.025,-.133],[.019,.007,.007]);
    }
    const hairGeo=geo('hair-cap',()=>new THREE.SphereGeometry(1,20,12,0,Math.PI*2,0,Math.PI*.57));
    mesh(head,hairGeo,hair,[0,.04,.018],[.143,.153,.15]);
    if(variant===2||variant===3||variant===5)ellipsoid(head,hair,[0,.075,.16],[.09,.10,.09]);
    else box(head,hair,[0,.018,.124],[.21,.12,.055],true);
    return group;
  };

  const registerStation=(role:OfficeDeskId,group:THREE.Group,briefing=false)=>{
    const beacon=new THREE.MeshStandardMaterial({color:'#81958e',emissive:'#81958e',emissiveIntensity:.13,roughness:.5});allMaterials.add(beacon);beacons.set(role,beacon);
    const ringGeo=geo('status-ring',()=>new THREE.TorusGeometry(.055,.009,8,24));
    mesh(group,ringGeo,beacon,briefing?[.4,1.105,-1.1]:[1.35,1.017,-.56],[1,1,1],[-Math.PI/2,0,0]);
    const bounds=briefing?[-.78,-1.37,.78,.66]:[-1.86,-1.15,1.86,2.05];
    const [left,back,right,front]=bounds;
    const outlinePoints=[[left,.038,back],[right,.038,back],[right,.038,front],[left,.038,front]].map(v=>new THREE.Vector3(...v as [number,number,number]));
    const outlineGeo=new THREE.BufferGeometry().setFromPoints(outlinePoints);geometries.add(outlineGeo);
    const lineMaterial=new THREE.LineBasicMaterial({color:'#de2529',transparent:true,opacity:.85});allMaterials.add(lineMaterial);
    const line=new THREE.LineLoop(outlineGeo,lineMaterial);line.visible=false;group.add(line);selections.set(role,line);
    const pickMaterial=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});allMaterials.add(pickMaterial);
    const pick=box(group,pickMaterial,briefing?[0,1.05,-.10]:[0,.95,.35],briefing?[1.4,2.15,1.7]:[3.4,2.05,3.2]);
    pick.castShadow=false;pick.receiveShadow=false;pick.userData.noBatch=true;pick.userData.officeDesk=role;pickTargets.push(pick);
    group.updateWorldMatrix(true,true);centers.set(role,group.localToWorld(new THREE.Vector3(0,briefing?1.0:.8,briefing?0:.35)));
  };
  const station=(role:OfficeDeskId,variant:number)=>{
    const group=new THREE.Group(),placement=OFFICE_DESKS[role];group.position.set(...placement.position);group.rotation.y=placement.angle;root.add(group);group.name=`desk:${role}`;
    contactShadow(group,0,0,3.7,2.1);
    contactShadow(group,0,1.10,1.3,1.35);
    box(group,materials.wood,[0,.963,0],[3.1,.06,1.48],true);
    for(const side of [-1,1]){
      for(const z of [-.57,.57]){
        contactShadow(group,side*1.39,z,.30,.30,true);
        box(group,materials.frame,[side*1.39,.455,z],[.064,.91,.064],true);
      }
      box(group,materials.frame,[side*1.39,.89,0],[.064,.05,1.2]);
      box(group,materials.frame,[side*1.39,.033,0],[.064,.055,1.20]);
    }
    box(group,materials.frame,[0,.87,-.57],[2.83,.045,.045]);
    contactShadow(group,-1.05,.10,.93,1.1);
    box(group,materials.frame,[-1.05,.447,.10],[.64,.83,.82],true);
    box(group,materials.trim,[-1.05,.61,.516],[.49,.009,.012]);
    box(group,materials.trim,[-1.05,.34,.516],[.49,.009,.012]);
    box(group,materials.dark,[-1.05,.71,.53],[.13,.018,.018]);
    // Monitor, slim articulated stand and keyboard with actual key geometry.
    cylinder(group,materials.metal,[0,1.13,-.30],.038,.30);
    box(group,materials.dark,[0,1.005,-.30],[.48,.028,.28],true);
    box(group,materials.dark,[0,1.44,-.33],[1.30,.79,.065],true,[-.09,0,0]);
    const sm=new THREE.MeshStandardMaterial({map:screen,emissiveMap:screen,emissive:'#d5eced',emissiveIntensity:.26,roughness:.45,metalness:0});allMaterials.add(sm);screenMaterials.set(role,sm);
    const display=box(group,sm,[0,1.44,-.287],[1.23,.71,.008],false,[-.09,0,0]);display.castShadow=false;display.receiveShadow=false;
    box(group,materials.dark,[0,1.01,.28],[.95,.035,.29],true);
    for(let row=0;row<4;row++)for(let col=0;col<12;col++)box(group,materials.metal,[-.42+col*.075,1.031,.18+row*.064],[.059,.008,.044],true);
    ellipsoid(group,materials.dark,[.68,1.025,.28],[.075,.026,.105]);
    // Folio, paper stack, coffee and a precise brass task lamp.
    box(group,materials.dark,[-.98,1.012,.20],[.51,.025,.68],true,[0,.12,0]);
    box(group,materials.paper,[-.98,1.031,.20],[.44,.015,.61],false,[0,.12,0]);
    box(group,materials.trim,[-.99,1.047,.08],[.32,.008,.012],false,[0,.12,0]);
    const cup=geo('cup',()=>new THREE.CylinderGeometry(.076,.064,.16,20,1,true));mesh(group,cup,materials.pot,[1.09,1.08,.34]);
    cylinder(group,materials.soil,[1.09,1.145,.34],.064,.009);
    const handle=geo('cup-handle',()=>new THREE.TorusGeometry(.05,.012,8,16));mesh(group,handle,materials.pot,[1.175,1.087,.34],[1,1,1],[0,0,0]);
    cylinder(group,materials.dark,[-1.26,1.0,-.42],.12,.025);
    link(group,materials.dark,[-1.26,1.01,-.42],[-1.26,1.55,-.42],.014);
    link(group,materials.dark,[-1.26,1.55,-.42],[-.99,1.68,-.37],.014);
    const shade=geo('lamp-shade',()=>new THREE.ConeGeometry(.105,.17,20,1,true));mesh(group,shade,materials.dark,[-.99,1.60,-.37],[1,1,1],[0,0,-.12]);
    cylinder(group,warmGlow,[-.99,1.52,-.37],.081,.008);
    // A supported chair: upholstered seat/back, arm rests, star base and casters.
    box(group,materials.chair,[0,.57,1.08],[.70,.145,.62],true);
    box(group,materials.chair,[0,1.04,1.40],[.66,.84,.105],true,[-.10,0,0]);
    box(group,materials.frame,[0,.79,1.43],[.08,.46,.045],true);
    for(const side of [-1,1])box(group,materials.frame,[side*.318,1.035,1.43],[.035,.83,.045],true,[-.10,0,0]);
    box(group,materials.frame,[0,.83,1.46],[.64,.11,.055],true,[-.10,0,0]);
    box(group,materials.frame,[0,1.445,1.445],[.62,.032,.035],true);
    cylinder(group,materials.metal,[0,.31,1.1],.042,.43);
    for(let i=0;i<5;i++){
      const a=i*Math.PI*2/5,x=Math.sin(a)*.40,z=1.1+Math.cos(a)*.40;
      link(group,materials.metal,[0,.15,1.1],[x,.11,z],.023);
      cylinder(group,materials.frame,[x,.09,z],.023,.06);
      for(const side of [-1,1])mesh(group,cylinderGeo,materials.dark,[x+side*.024,.052,z],[.052,.025,.052],[0,0,Math.PI/2]);
      contactShadow(group,x,z,.18,.20,true);
    }
    for(const side of [-1,1]){
      link(group,materials.metal,[side*.31,.63,1.05],[side*.34,.86,1.05],.019);
      box(group,materials.chair,[side*.34,.88,1.04],[.08,.045,.38],true);
    }
    const person=character(role,variant);
    if(variant===3||variant===5){person.position.set(.96,0,1.03);person.rotation.y=-.18;contactShadow(group,.96,1.03,.8,.8);}
    group.add(person);registerStation(role,group);
    personBounds.set(role,new THREE.Box3().setFromObject(person));
  };
  station('visibility',0);station('gbp',1);station('reporting',2);
  station('data-science',3);station('conversion',4);station('ai-visibility',5);

  // A seventh colleague works at the map briefing wall; the circulation aisle stays open.
  const mapGroup=new THREE.Group(),mapPlacement=OFFICE_DESKS['maps-onebox'];
  mapGroup.name='desk:maps-onebox';mapGroup.position.set(...mapPlacement.position);mapGroup.rotation.y=mapPlacement.angle;root.add(mapGroup);
  const mapPerson=character('maps-onebox',6);
  contactShadow(mapGroup,0,0,.85,.9);mapGroup.add(mapPerson);
  box(root,materials.frame,[-6.70,2.18,-3.42],[.10,1.68,2.32],true);
  const mapImage=mapTexture();textures.add(mapImage);
  const mapMaterial=new THREE.MeshStandardMaterial({map:mapImage,roughness:.78,metalness:0});allMaterials.add(mapMaterial);
  const mapBoard=mesh(root,geo('plane',()=>new THREE.PlaneGeometry(1,1)),mapMaterial,[-6.643,2.18,-3.42],[2.18,1.54,1],[0,Math.PI/2,0]);mapBoard.castShadow=false;
  box(root,materials.paper,[-5.95,1.113,-3.3],[.61,.012,.88],false,[0,-.14,0]);
  box(root,materials.dark,[-5.91,1.126,-2.96],[.28,.018,.40],true,[0,-.14,0]);
  registerStation('maps-onebox',mapGroup,true);
  personBounds.set('maps-onebox',new THREE.Box3().setFromObject(mapPerson));

  // Recessed architectural lighting stays attached to the room and clear of desk labels.
  box(root,materials.frame,[2.3,4.52,-5.25],[9.1,.04,.15]);
  const windowLight=box(root,warmGlow,[2.3,4.493,-5.25],[8.96,.009,.08]);windowLight.castShadow=false;
  const shelfLight=box(root,warmGlow,[-4.7,1.66,-5.08],[3.18,.009,.045]);shelfLight.castShadow=false;

  // Static scenery is merged by material/shadow behavior. Fine detail costs
  // geometry, not a draw call for every keyboard key, leaf or chair caster.
  root.updateMatrixWorld(true);
  const batches=new Map<string,{material:THREE.Material;geometries:THREE.BufferGeometry[];cast:boolean;receive:boolean;order:number}>();
  const removable:THREE.Mesh[]=[];
  root.traverse(object=>{
    if(!(object instanceof THREE.Mesh)||Array.isArray(object.material))return;
    for(let node:THREE.Object3D|null=object;node;node=node.parent)if(node.userData.noBatch)return;
    const key=`${object.material.uuid}:${object.castShadow}:${object.receiveShadow}:${object.renderOrder}`;
    let batch=batches.get(key);if(!batch){batch={material:object.material,geometries:[],cast:object.castShadow,receive:object.receiveShadow,order:object.renderOrder};batches.set(key,batch);}
    const g=object.geometry.index?object.geometry.toNonIndexed():object.geometry.clone();g.applyMatrix4(object.matrixWorld);batch.geometries.push(g);removable.push(object);
  });
  for(const object of removable)object.removeFromParent();
  for(const batch of batches.values()){
    const merged=mergeGeometries(batch.geometries,false);
    for(const g of batch.geometries)g.dispose();
    if(!merged)throw new Error('Office geometry unavailable');geometries.add(merged);
    const object=new THREE.Mesh(merged,batch.material);object.castShadow=batch.cast;object.receiveShadow=batch.receive;object.renderOrder=batch.order;root.add(object);
  }
  // Imported replacements own their resources too; no loader or credentials are involved.
  root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material]){allMaterials.add(m);for(const value of Object.values(m))if(value instanceof THREE.Texture)textures.add(value);}}});

  const setTheme=(theme:OfficeSceneTheme)=>{
    const palette=theme==='day'?DAY:NIGHT;
    for(const [name,color] of Object.entries(palette))materials[name].color.set(color);
    glass.color.set(theme==='day'?'#c6d3d1':'#7794a2');glass.opacity=theme==='day'?.07:.06;
    frost.color.set(theme==='day'?'#e5eae5':'#8198a6');frost.opacity=theme==='day'?.24:.16;
    windowGlass.color.set(theme==='day'?'#e0e9e6':'#647a8d');windowGlass.emissive.set(theme==='day'?'#d5e1dc':'#405c78');windowGlass.emissiveIntensity=theme==='day'?.1:.14;
    exterior.color.set(theme==='day'?'#ffffff':'#172e43');
    branding.color.set(theme==='day'?'#34342c':'#c3c5b8');coveWash.opacity=theme==='day'?.28:.40;
    sunlight.color.set(theme==='day'?'#fff0d4':'#9fb7c9');sunlight.opacity=theme==='day'?.20:.012;
    shadow.opacity=theme==='day'?.57:.4;contactDark.opacity=theme==='day'?.82:.64;
    warmGlow.emissive.set(theme==='day'?'#ffe0b0':'#ffd09a');warmGlow.emissiveIntensity=theme==='day'?.65:1.4;
    mapMaterial.color.set(theme==='day'?'#ffffff':'#8fa8b2');
    for(const m of screenMaterials.values())m.emissiveIntensity=theme==='day'?.26:.52;
  };
  const setSelection=(selected:OfficeDeskId|null,hovered:OfficeDeskId|null)=>{
    for(const [role,line] of selections){line.visible=role===selected||role===hovered;(line.material as THREE.LineBasicMaterial).opacity=role===selected?.9:.35;}
  };
  let activeStates=Object.fromEntries(OFFICE_DESK_IDS.map(role=>[role,'loading'])) as Record<OfficeDeskId,OfficeAnalystState>;
  const setDeskStates=(states:Record<OfficeDeskId,OfficeAnalystState>)=>{
    activeStates={...states};
    for(const role of OFFICE_DESK_IDS){
      const state=states[role],color=state==='working'?'#70b6a0':state==='needs_attention'?'#cc8f58':state==='queued'?'#b7a16b':state==='idle'?'#6f9c8b':'#7e888a';
      const material=beacons.get(role)!;material.color.set(color);material.emissive.set(color);material.emissiveIntensity=state==='working'?.8:.13;
    }
  };
  const setAnalystState=(state:OfficeAnalystState)=>setDeskStates({...activeStates,visibility:state});
  const pulse=(time:number)=>{for(const role of OFFICE_DESK_IDS)if(activeStates[role]==='working')beacons.get(role)!.emissiveIntensity=.65+Math.sin(time*.0025)*.22;};
  const dispose=()=>{for(const g of geometries)g.dispose();for(const m of allMaterials)m.dispose();for(const t of textures)t.dispose();root.clear();};
  return {root,pickTargets,centers,personBounds,setTheme,setSelection,setAnalystState,setDeskStates,pulse,dispose};
}

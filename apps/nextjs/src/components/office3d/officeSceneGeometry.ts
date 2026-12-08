import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { OfficeAnalystState, OfficeDeskId, OfficeSceneTheme } from './types';

/** Original procedural scenery. No reference image, external asset, or customer data is used. */
export const OFFICE_DESKS: Record<OfficeDeskId, { position: [number, number, number]; angle: number }> = {
  visibility: { position: [-1.25, 0, 1.5], angle: -.08 },
  gbp: { position: [-3.15, 0, -2.05], angle: .08 },
  reporting: { position: [3.05, 0, -.65], angle: -.16 },
};

/** A future preloaded, licensed character can replace the procedural fallback here.
 * Return an independently owned Object3D in a neutral seated pose (metres, Y up,
 * facing -Z). The renderer never downloads or starts an animation through this hook.
 */
export type OfficeCharacterAdapter = (role: OfficeDeskId) => THREE.Object3D | null;

type Materials = Record<string, THREE.MeshStandardMaterial>;
type Palette = Record<string, string>;
const DAY: Palette = {
  floor:'#e0dbd0',wall:'#e8e4da',wood:'#cdb596',trim:'#bbbcb4',dark:'#20282b',chair:'#272c30',
  metal:'#707b7e',paper:'#e9e6dc',green:'#526c4d',greenLight:'#78895d',soil:'#3b3329',pot:'#d1c9b7',
  curtain:'#e6e5dc',rug:'#cbc9c0',jacket:'#222b32',jacketAlt:'#353c42',shirt:'#e5e2d6',hair:'#25251f',
};
const NIGHT: Palette = {
  floor:'#252d35',wall:'#1b232d',wood:'#343d46',trim:'#5b6974',dark:'#111921',chair:'#161e27',
  metal:'#596d7b',paper:'#a5aeb5',green:'#304e42',greenLight:'#416b56',soil:'#232924',pot:'#384750',
  curtain:'#293945',rug:'#202a33',jacket:'#121b25',jacketAlt:'#24303c',shirt:'#9faeae',hair:'#101719',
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
    c.fillStyle='#d4cabb';c.fillRect(0,0,512,256);const r=seeded(42);
    for(let i=0;i<400;i++){
      const y=r()*256;c.strokeStyle=`rgba(93,74,50,${.025+r()*.055})`;c.lineWidth=.3+r()*.7;c.beginPath();
      c.moveTo(0,y);c.bezierCurveTo(150,y+r()*7,310,y-r()*8,512,y+r()*5);c.stroke();
    }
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
  return canvasTexture(128,128,c=>{
    const g=c.createRadialGradient(64,64,4,64,64,64);g.addColorStop(0,'rgba(0,0,0,.40)');g.addColorStop(.35,'rgba(0,0,0,.23)');g.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=g;c.fillRect(0,0,128,128);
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
  const wood=woodTexture();textures.add(wood);materials.wood.map=wood;materials.wood.roughness=.6;
  const screen=screenTexture();textures.add(screen);
  const glass=new THREE.MeshPhysicalMaterial({color:'#adc4c6',transparent:true,opacity:.12,roughness:.18,metalness:.08,depthWrite:false,side:THREE.DoubleSide});allMaterials.add(glass);
  const windowGlass=new THREE.MeshStandardMaterial({color:'#d5e2de',emissive:'#cad7d2',emissiveIntensity:.25,transparent:true,opacity:.22,roughness:.28,metalness:.12,depthWrite:false});allMaterials.add(windowGlass);
  const sunlight=new THREE.MeshBasicMaterial({color:'#fff3d5',transparent:true,opacity:.08,depthWrite:false});allMaterials.add(sunlight);
  const contact=contactTexture();textures.add(contact);
  const shadow=new THREE.MeshBasicMaterial({map:contact,transparent:true,opacity:.6,depthWrite:false});allMaterials.add(shadow);
  const warmGlow=new THREE.MeshStandardMaterial({color:'#f5d7a5',emissive:'#ffd79a',emissiveIntensity:1.2,roughness:.5});allMaterials.add(warmGlow);
  const screenMaterials=new Map<OfficeDeskId,THREE.MeshStandardMaterial>();
  const selections=new Map<OfficeDeskId,THREE.LineLoop>();
  const beacons=new Map<OfficeDeskId,THREE.MeshStandardMaterial>();
  const pickTargets:THREE.Object3D[]=[];
  const centers=new Map<OfficeDeskId,THREE.Vector3>();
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
  const contactShadow=(parent:THREE.Object3D,x:number,z:number,w:number,d:number)=>{
    const o=mesh(parent,geo('plane',()=>new THREE.PlaneGeometry(1,1)),shadow,[x,.012,z],[w,d,1],[-Math.PI/2,0,0]);o.castShadow=false;o.receiveShadow=false;
  };

  // Continuous architectural floor, plinth and rear walls frame a real room, not a backdrop.
  box(root,materials.floor,[0,-.12,0],[14,.24,11.4]);
  box(root,materials.wall,[-6.9,2.35,-.75],[.20,4.7,9.9]);
  box(root,materials.wall,[-4.65,2.35,-5.55],[4.7,4.7,.22]);
  box(root,materials.wall,[3.1,.34,-5.55],[8.2,.68,.28]);
  box(root,materials.wall,[3.1,4.4,-5.55],[8.2,.6,.28]);
  box(root,materials.trim,[-6.77,.08,-.7],[.045,.16,9.7]);
  box(root,materials.trim,[.1,.08,-5.35],[13.4,.16,.05]);
  // Large glazed windows, deep reveals and fine mullions.
  for(let i=0;i<5;i++){
    const x=-.65+i*1.7;
    const pane=box(root,windowGlass,[x,2.5,-5.52],[1.6,3.38,.035]);pane.castShadow=false;pane.receiveShadow=false;
    box(root,materials.paper,[x,2.5,-5.62],[.055,3.55,.18]);
  }
  box(root,materials.paper,[2.7,2.52,-5.42],[8.3,.055,.11]);
  box(root,materials.paper,[2.7,.75,-5.32],[8.4,.12,.48]);
  // Exterior foliage is geometry seen through the glazing, not a reference-image layer.
  for(let i=0;i<6;i++){
    const x=-.5+i*1.5;
    link(root,materials.trim,[x,.7,-6.35],[x+.22,4,-6.55],.055);
    for(let j=0;j<3;j++)ellipsoid(root,j%2?materials.greenLight:materials.green,[x+(j-1)*.28,2.1+j*.67,-6.5],[.7,.9,.45]);
  }
  // Fine curtain folds soften the window edge.
  for(let i=0;i<8;i++)box(root,materials.curtain,[-1.85+i*.095,2.42,-5.17],[.10,3.65,.17],true);
  for(let i=0;i<5;i++)box(root,materials.curtain,[6.35+i*.095,2.42,-5.17],[.10,3.65,.17],true);
  for(let i=0;i<4;i++){
    const sun=box(root,sunlight,[1.9+i*.72,.018,-1.4],[.48,.008,5.5]);sun.rotation.y=-.47;sun.castShadow=false;sun.receiveShadow=false;
  }

  // A built-in credenza, shelving and restrained original abstract wall art.
  box(root,materials.wood,[-5.95,.53,-2.8],[1.25,1.02,3.55],true);
  for(let i=0;i<4;i++){
    box(root,materials.trim,[-5.30,.57,-4.15+i*.86],[.014,.78,.014]);
    box(root,materials.dark,[-5.29,.66,-4+i*.86],[.02,.025,.16],true);
  }
  box(root,materials.wood,[-4.7,1.04,-5.05],[3.4,.08,.52],true);
  for(let shelf=0;shelf<2;shelf++){
    box(root,materials.wood,[-4.7,1.7+shelf*.77,-5.23],[3.4,.06,.38],true);
    for(let i=0;i<7;i++)box(root,i%3===0?materials.dark:i%2?materials.paper:materials.trim,[-6.13+i*.15,1.93+shelf*.77,-5.25],[.09,.39+(i%3)*.04,.23],false,[0,0,(i===6?.13:0)]);
  }
  box(root,materials.paper,[-6.76,3.05,.2],[.08,1.65,2.15],true);
  for(let i=0;i<7;i++)box(root,i===3?warmGlow:materials.trim,[-6.70,2.52+i*.17,.2+(i%3)*.08],[.018,.025,1.2-(i%3)*.16]);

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
  plant(-5.9,3.5,1.2);plant(5.7,-4.5,1.15);plant(5.9,2.8,.9);

  const glassPanel=(x:number,z:number,length:number,angle=0)=>{
    const group=new THREE.Group();group.position.set(x,0,z);group.rotation.y=angle;root.add(group);
    const panel=box(group,glass,[0,1.3,0],[length,2.6,.028]);panel.castShadow=false;panel.receiveShadow=false;panel.renderOrder=3;
    for(const side of [-1,1])box(group,materials.trim,[side*length/2,1.3,0],[.028,2.65,.035]);
    box(group,materials.trim,[0,.06,0],[length,.065,.07]);box(group,materials.trim,[0,2.62,0],[length,.025,.035]);
    // The thin frosted lower band reads as glass without expensive refraction.
    const band=box(group,glass,[0,.73,.018],[length,.65,.012]);band.castShadow=false;
  };
  glassPanel(-3.25,-.33,3.75);glassPanel(.10,-2.50,3.9,Math.PI/2);glassPanel(4.65,-1.9,3.6,Math.PI/2);

  const character=(role:OfficeDeskId,variant:number)=>{
    const supplied=characterAdapter?.(role);if(supplied){supplied.userData.noBatch=true;supplied.name=`character:${role}`;return supplied;}
    const group=new THREE.Group();group.name=`procedural-character:${role}`;
    const suit=variant===1?materials.jacketAlt:materials.jacket;
    const skin=new THREE.MeshStandardMaterial({color:variant===1?'#9b765d':variant===2?'#b58e73':'#c4a080',roughness:.83});allMaterials.add(skin);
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
    cylinder(group,skin,[0,1.40,.99],.072,.16);
    const head=new THREE.Group();head.position.set(0,1.58,.97);head.rotation.y=variant===1?-.19:.13;head.rotation.x=.035;group.add(head);
    ellipsoid(head,skin,[0,0,0],[.135,.177,.143]);
    ellipsoid(head,skin,[0,-.012,-.137],[.028,.033,.043]);
    for(const side of [-1,1]){
      ellipsoid(head,skin,[side*.133,-.002,.006],[.023,.043,.023]);
      ellipsoid(head,materials.dark,[side*.054,.025,-.133],[.019,.007,.007]);
    }
    const hairGeo=geo('hair-cap',()=>new THREE.SphereGeometry(1,20,12,0,Math.PI*2,0,Math.PI*.57));
    mesh(head,hairGeo,materials.hair,[0,.04,.018],[.143,.153,.15]);
    if(variant===2)ellipsoid(head,materials.hair,[0,.075,.16],[.09,.10,.09]);
    else box(head,materials.hair,[0,.018,.124],[.21,.12,.055],true);
    return group;
  };

  const station=(role:OfficeDeskId,variant:number)=>{
    const group=new THREE.Group(),placement=OFFICE_DESKS[role];group.position.set(...placement.position);group.rotation.y=placement.angle;root.add(group);group.name=`desk:${role}`;
    contactShadow(group,0,.3,4.9,4.6);
    box(group,materials.rug,[0,.018,.45],[3.65,.026,3.15],true);
    box(group,materials.wood,[0,.95,0],[3.1,.085,1.48],true);
    for(const side of [-1,1]){
      for(const z of [-.57,.57])box(group,materials.metal,[side*1.39,.47,z],[.047,.90,.047],true);
      box(group,materials.metal,[side*1.39,.89,0],[.055,.05,1.2]);
    }
    box(group,materials.metal,[0,.87,-.57],[2.83,.045,.045]);
    box(group,materials.wood,[-1.05,.65,.10],[.64,.48,.82],true);
    box(group,materials.trim,[-1.05,.70,.52],[.49,.013,.012]);
    box(group,materials.dark,[-1.05,.76,.53],[.13,.018,.018]);
    // Monitor, slim articulated stand and keyboard with actual key geometry.
    cylinder(group,materials.metal,[0,1.13,-.30],.038,.30);
    box(group,materials.dark,[0,1.005,-.30],[.48,.028,.28],true);
    box(group,materials.dark,[0,1.44,-.33],[1.30,.79,.065],true,[-.09,0,0]);
    const sm=new THREE.MeshStandardMaterial({map:screen,emissiveMap:screen,emissive:'#d5eced',emissiveIntensity:role==='visibility'?.35:.12,roughness:.45,metalness:0});allMaterials.add(sm);screenMaterials.set(role,sm);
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
    box(group,materials.chair,[0,.57,1.08],[.62,.12,.56],true);
    box(group,materials.chair,[0,1.03,1.38],[.57,.80,.11],true,[-.10,0,0]);
    box(group,materials.metal,[0,.78,1.43],[.07,.43,.035],true);
    cylinder(group,materials.metal,[0,.31,1.1],.042,.43);
    for(let i=0;i<5;i++){
      const a=i*Math.PI*2/5,x=Math.sin(a)*.40,z=1.1+Math.cos(a)*.40;
      link(group,materials.metal,[0,.15,1.1],[x,.11,z],.023);
      ellipsoid(group,materials.dark,[x,.07,z],[.045,.065,.045]);
    }
    for(const side of [-1,1]){
      link(group,materials.metal,[side*.31,.63,1.05],[side*.34,.86,1.05],.019);
      box(group,materials.chair,[side*.34,.88,1.04],[.08,.045,.38],true);
    }
    group.add(character(role,variant));
    const beacon=new THREE.MeshStandardMaterial({color:'#81958e',emissive:'#81958e',emissiveIntensity:.15,roughness:.5});allMaterials.add(beacon);beacons.set(role,beacon);
    const ringGeo=geo('status-ring',()=>new THREE.TorusGeometry(.055,.009,8,24));mesh(group,ringGeo,beacon,[1.35,1.017,-.56],[1,1,1],[-Math.PI/2,0,0]);
    const outlinePoints=[[-1.86,.038,-1.15],[1.86,.038,-1.15],[1.86,.038,2.05],[-1.86,.038,2.05]].map(v=>new THREE.Vector3(...v as [number,number,number]));
    const outlineGeo=new THREE.BufferGeometry().setFromPoints(outlinePoints);geometries.add(outlineGeo);
    const lineMaterial=new THREE.LineBasicMaterial({color:'#de2529',transparent:true,opacity:.85});allMaterials.add(lineMaterial);
    const line=new THREE.LineLoop(outlineGeo,lineMaterial);line.visible=false;group.add(line);selections.set(role,line);
    const pickMaterial=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});allMaterials.add(pickMaterial);
    const pick=box(group,pickMaterial,[0,.95,.35],[3.4,2.05,3.2]);pick.castShadow=false;pick.receiveShadow=false;pick.userData.noBatch=true;pick.userData.officeDesk=role;pickTargets.push(pick);
    group.updateWorldMatrix(true,true);centers.set(role,group.localToWorld(new THREE.Vector3(0,.8,.35)));
  };
  station('visibility',0);station('gbp',1);station('reporting',2);

  // Suspended architectural lighting is decorative and identical across work states.
  for(const [x,z] of [[-1.2,1.4],[3.1,-1.0]]){
    for(const side of [-1,1])link(root,materials.dark,[x+side*.8,3.55,z],[x+side*.8,4.6,z],.006);
    box(root,materials.dark,[x,3.55,z],[2.15,.065,.16],true);
    box(root,warmGlow,[x,3.514,z],[2.03,.008,.11]);
  }

  // Static opaque furniture is merged by material/shadow behavior. Fine detail costs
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
    glass.color.set(theme==='day'?'#adc4c6':'#6e94ab');glass.opacity=theme==='day'?.11:.09;
    windowGlass.color.set(theme==='day'?'#d5e2de':'#647a8d');windowGlass.emissive.set(theme==='day'?'#cad7d2':'#405c78');windowGlass.emissiveIntensity=theme==='day'?.28:.18;
    sunlight.opacity=theme==='day'?.085:.025;shadow.opacity=theme==='day'?.49:.4;
    warmGlow.emissive.set(theme==='day'?'#ffe0b0':'#b9d8f2');warmGlow.emissiveIntensity=theme==='day'?.65:1.5;
    for(const [role,m] of screenMaterials)m.emissiveIntensity=role==='visibility'?(theme==='day'?.34:.65):.10;
  };
  const setSelection=(selected:OfficeDeskId|null,hovered:OfficeDeskId|null)=>{
    for(const [role,line] of selections){line.visible=role===selected||role===hovered;(line.material as THREE.LineBasicMaterial).opacity=role===selected?.9:.35;}
  };
  let activeStates:Record<OfficeDeskId,OfficeAnalystState>={visibility:'idle',gbp:'idle',reporting:'idle'};
  const setDeskStates=(states:Record<OfficeDeskId,OfficeAnalystState>)=>{
    activeStates={...states};
    for(const role of ['visibility','gbp','reporting'] as const){
      const state=states[role],color=state==='working'?'#70b6a0':state==='needs_attention'?'#cc8f58':state==='queued'?'#b7a16b':state==='idle'?'#6f9c8b':'#7e888a';
      const material=beacons.get(role)!;material.color.set(color);material.emissive.set(color);material.emissiveIntensity=state==='working'?.8:.13;
    }
  };
  const setAnalystState=(state:OfficeAnalystState)=>setDeskStates({...activeStates,visibility:state});
  const pulse=(time:number)=>{for(const role of ['visibility','gbp','reporting'] as const)if(activeStates[role]==='working')beacons.get(role)!.emissiveIntensity=.65+Math.sin(time*.0025)*.22;};
  const dispose=()=>{for(const g of geometries)g.dispose();for(const m of allMaterials)m.dispose();for(const t of textures)t.dispose();root.clear();};
  return {root,pickTargets,centers,setTheme,setSelection,setAnalystState,setDeskStates,pulse,dispose};
}

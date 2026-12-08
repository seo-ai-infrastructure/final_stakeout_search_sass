'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createOfficeWorld } from './officeSceneGeometry';
import OfficeDeskLabels from './OfficeDeskLabels';
import { OFFICE_DESK_LABELS, layoutOfficeDeskLabels, officeDeskLabelLeader, projectOfficeDeskAnchor, type OfficeLabelSize } from './officeProjectedLabels';
import type { OfficeDeskId, OfficeScene3DProps } from './types';

type SceneController = { update: (props: OfficeScene3DProps) => void };
const OVERVIEW_ZOOM = 1.15;

/** Presentation-only WebGL scene with projected, accessible React desk labels.
 * Labels and canvas picking only select a desk; all work actions stay in the DOM workspace.
 */
export default function OfficeScene3D(props: OfficeScene3DProps) {
  const hostRef=useRef<HTMLDivElement>(null);
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const propsRef=useRef(props);propsRef.current=props;
  const controllerRef=useRef<SceneController|null>(null);
  const labelLayerRef=useRef<HTMLDivElement|null>(null);
  const labelRefs=useRef(Object.fromEntries(OFFICE_DESK_LABELS.map(desk=>[desk.id,null])) as Record<OfficeDeskId,HTMLButtonElement|null>);
  const leaderRefs=useRef(Object.fromEntries(OFFICE_DESK_LABELS.map(desk=>[desk.id,null])) as Record<OfficeDeskId,SVGLineElement|null>);

  useEffect(()=>{
    const host=hostRef.current,canvas=canvasRef.current;if(!host||!canvas)return;
    let disposed=false,unavailable=false,firstFrame=true,inView=true,raf=0,timer=0;
    let renderer:THREE.WebGLRenderer|undefined;
    let world:ReturnType<typeof createOfficeWorld>|undefined;
    let environmentTarget:THREE.WebGLRenderTarget|undefined;
    let environmentScene:RoomEnvironment|undefined;
    let pmrem:THREE.PMREMGenerator|undefined;
    let observer:ResizeObserver|undefined;
    let labelObserver:ResizeObserver|undefined;
    let intersection:IntersectionObserver|undefined;
    const cleanups:(()=>void)[]=[];
    const stop=()=>{if(raf)cancelAnimationFrame(raf);if(timer)window.clearTimeout(timer);raf=0;timer=0;};
    const fail=()=>{
      if(disposed||unavailable)return;unavailable=true;stop();canvas.dataset.officeRenderState='unavailable';
      labelLayerRef.current?.removeAttribute('data-office-labels-ready');
      propsRef.current.onRenderStateChange?.('unavailable');
    };
    canvas.dataset.officeRenderState='loading';propsRef.current.onRenderStateChange?.('loading');

    try {
      renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'low-power',preserveDrawingBuffer:false});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
      renderer.outputColorSpace=THREE.SRGBColorSpace;
      renderer.toneMapping=THREE.ACESFilmicToneMapping;
      renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
      renderer.debug.onShaderError=()=>fail();
      canvas.dataset.officeRenderer='three-webgl';canvas.dataset.officeDpr=String(renderer.getPixelRatio());

      const scene=new THREE.Scene();
      const camera=new THREE.OrthographicCamera(-10,10,7,-7,.1,120);
      const overview=new THREE.Vector3(-.2,1.45,-.2);
      const cameraOffset=new THREE.Vector3(12.3,9.5,16);
      const target=overview.clone(),goalTarget=overview.clone();
      let goalZoom=OVERVIEW_ZOOM,currentZoom=OVERVIEW_ZOOM,panX=0,panZ=0,width=1,height=1;
      let selected:OfficeDeskId|null=propsRef.current.selectedDesk,hovered:OfficeDeskId|null=null;
      let priorTheme=propsRef.current.theme,priorState=propsRef.current.analystState;
      let priorDeskStates=JSON.stringify(propsRef.current.deskStates);
      let reduced=Boolean(propsRef.current.reducedMotion),priorReset=propsRef.current.resetViewKey;
      let priorZoomStep=propsRef.current.zoomStep??0;
      let transitioning=false,lastFrame=0;
      let labelProjectionDirty=true;
      const labelSizes:Partial<Record<OfficeDeskId,OfficeLabelSize>>={};
      world=createOfficeWorld();scene.add(world.root);
      const builtWorld=world;

      // Broad studio-like reflections keep glass, brushed metal and dark tailoring legible.
      pmrem=new THREE.PMREMGenerator(renderer);environmentScene=new RoomEnvironment();
      environmentTarget=pmrem.fromScene(environmentScene,.05);scene.environment=environmentTarget.texture;
      environmentScene.dispose();environmentScene=undefined;pmrem.dispose();pmrem=undefined;
      const ambient=new THREE.HemisphereLight('#fff4dd','#777c75',2.0);scene.add(ambient);
      const sun=new THREE.DirectionalLight('#fff1d2',3.3);sun.position.set(-3.5,9,-6.5);sun.target.position.set(-.3,0,.4);scene.add(sun,sun.target);
      sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
      Object.assign(sun.shadow.camera,{left:-11,right:11,top:11,bottom:-11,near:.3,far:30});
      sun.shadow.normalBias=.02;sun.shadow.bias=-.0001;sun.shadow.radius=3;
      const fill=new THREE.DirectionalLight('#d8e7eb',1.2);fill.position.set(6,5,9);scene.add(fill);
      const rim=new THREE.DirectionalLight('#d6e8ff',.4);rim.position.set(6,5,-5);scene.add(rim);
      const warm=new THREE.PointLight('#f4d7b1',9,7,2);warm.position.set(-2,3.5,1.4);scene.add(warm);
      const cool=new THREE.PointLight('#bedaff',3,7,2);cool.position.set(3,3.4,-.6);scene.add(cool);
      // Light shadow resources are not covered by the geometry/material registry.
      cleanups.push(()=>{sun.shadow.map?.dispose();sun.shadow.mapPass?.dispose();});

      const applyTheme=(theme:OfficeScene3DProps['theme'])=>{
        const day=theme==='day';builtWorld.setTheme(theme);
        scene.background=new THREE.Color(day?'#f2f2ed':'#10171d');
        scene.fog=new THREE.Fog(day?'#f2f2ed':'#10171d',25,65);
        scene.environmentIntensity=day?.35:.20;
        ambient.color.set(day?'#fffaf0':'#bfd1e0');ambient.groundColor.set(day?'#9b9b92':'#1a252e');ambient.intensity=day?1.3:.72;
        sun.color.set(day?'#fff3df':'#afc8e5');sun.intensity=day?2.35:.55;
        fill.color.set(day?'#e4eceb':'#92badb');fill.intensity=day?.65:.70;
        rim.intensity=day?.35:1.65;warm.intensity=day?4:7;warm.color.set(day?'#f4d7b1':'#eac394');cool.intensity=day?2:8;
        renderer!.toneMappingExposure=day?.95:.91;renderer!.shadowMap.needsUpdate=true;
        canvas.dataset.officeTheme=theme;
      };
      const measureLabels=()=>{
        for(const desk of OFFICE_DESK_LABELS){
          const element=labelRefs.current[desk.id];if(!element)continue;
          const bounds=element.getBoundingClientRect(),size={width:bounds.width,height:bounds.height},prior=labelSizes[desk.id];
          if(size.width>0&&size.height>0&&(!prior||prior.width!==size.width||prior.height!==size.height)){labelSizes[desk.id]=size;labelProjectionDirty=true;}
        }
      };
      const projectLabels=()=>{
        if(!labelProjectionDirty||!labelLayerRef.current)return;
        const anchors=OFFICE_DESK_LABELS.map(desk=>{
          const point=builtWorld.centers.get(desk.id)!.clone();point.y=2.25;
          point.applyMatrix4(builtWorld.root.matrixWorld);
          return projectOfficeDeskAnchor(desk.id,point,camera,width,height);
        });
        const obstacles=[...builtWorld.personBounds].map(([id,bounds])=>{
          const projected=[];
          for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
            projected.push(projectOfficeDeskAnchor(id,new THREE.Vector3(x,y,z).applyMatrix4(builtWorld.root.matrixWorld),camera,width,height));
          }
          const left=Math.min(...projected.map(point=>point.x)),top=Math.min(...projected.map(point=>point.y));
          return {left,top,width:Math.max(...projected.map(point=>point.x))-left,height:Math.max(...projected.map(point=>point.y))-top};
        });
        for(const placement of layoutOfficeDeskLabels(anchors,labelSizes,{width,height,top:64,bottom:28,obstacles},selected)){
          const label=labelRefs.current[placement.id],line=leaderRefs.current[placement.id];
          if(label){
            label.style.visibility=placement.visible?'visible':'hidden';
            if(placement.visible){label.style.transform=`translate3d(${placement.left.toFixed(1)}px,${placement.top.toFixed(1)}px,0)`;label.dataset.officeProjectedX=placement.left.toFixed(1);label.dataset.officeProjectedY=placement.top.toFixed(1);}
          }
          if(line){
            const leader=officeDeskLabelLeader(placement);line.style.visibility=leader.visible?'visible':'hidden';
            if(leader.visible){line.setAttribute('x1',String(leader.fromX));line.setAttribute('y1',String(leader.fromY));line.setAttribute('x2',String(leader.toX));line.setAttribute('y2',String(leader.toY));}
          }
        }
        labelLayerRef.current.dataset.officeLabelsReady='true';labelProjectionDirty=false;
      };
      const placeCamera=()=>{
        camera.position.copy(target).add(cameraOffset);camera.lookAt(target);camera.zoom=currentZoom;camera.updateProjectionMatrix();camera.updateMatrixWorld();labelProjectionDirty=true;
        canvas.dataset.officeZoom=currentZoom.toFixed(3);
        canvas.dataset.officeSelectedDesk=selected??'';
      };
      const focus=(desk:OfficeDeskId|null)=>{
        const center=desk?builtWorld.centers.get(desk):null;
        goalTarget.copy(center??overview);if(center)goalTarget.y=.95;
        panX=0;panZ=0;goalZoom=desk?1.52:OVERVIEW_ZOOM;
        if(reduced){target.copy(goalTarget);currentZoom=goalZoom;transitioning=false;placeCamera();}
        else transitioning=true;
      };
      const isWorking=()=>Object.values(propsRef.current.deskStates??{visibility:propsRef.current.analystState}).includes('working')&&!reduced&&!document.hidden&&inView;
      const frame=(now:number)=>{
        raf=0;if(disposed||unavailable||document.hidden||!inView)return;
        const delta=Math.min((now-lastFrame)/1000,.05);lastFrame=now;
        if(transitioning){
          const blend=1-Math.exp(-delta*8.5);target.lerp(goalTarget,blend);currentZoom=THREE.MathUtils.lerp(currentZoom,goalZoom,blend);
          if(target.distanceToSquared(goalTarget)<.00006&&Math.abs(currentZoom-goalZoom)<.0005){target.copy(goalTarget);currentZoom=goalZoom;transitioning=false;}
          placeCamera();
        }
        if(isWorking())builtWorld.pulse(now);
        try{renderer!.render(scene,camera);}catch{fail();return;}
        if(unavailable)return;
        projectLabels();
        if(firstFrame){
          firstFrame=false;canvas.dataset.officeRenderState='ready';
          canvas.dataset.officeDrawCalls=String(renderer!.info.render.calls);canvas.dataset.officeTriangles=String(renderer!.info.render.triangles);
          propsRef.current.onRenderStateChange?.('ready');
        }
        if(transitioning)invalidate();
        else if(isWorking())timer=window.setTimeout(()=>{timer=0;invalidate();},50);
      };
      const invalidate=()=>{
        if(disposed||unavailable||document.hidden||!inView||raf)return;
        if(timer){window.clearTimeout(timer);timer=0;}
        raf=requestAnimationFrame(frame);
      };
      const resize=()=>{
        if(disposed||unavailable)return;
        const bounds=host.getBoundingClientRect();if(bounds.width<2||bounds.height<2)return;
        width=bounds.width;height=bounds.height;
        if(labelLayerRef.current)labelLayerRef.current.dataset.officeLabelsCompact=String(width<=600);
        renderer!.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer!.setSize(width,height,false);
        // Keep the whole architectural overview on narrow stages without free orbit.
        const aspect=width/height,viewHeight=Math.max(11.65,17.8/aspect);
        camera.left=-viewHeight*aspect/2;camera.right=viewHeight*aspect/2;camera.top=viewHeight/2;camera.bottom=-viewHeight/2;
        measureLabels();placeCamera();invalidate();
      };
      const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
      const deskAt=(event:PointerEvent):OfficeDeskId|null=>{
        const b=canvas.getBoundingClientRect();pointer.set((event.clientX-b.left)/b.width*2-1,-(event.clientY-b.top)/b.height*2+1);
        raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(builtWorld.pickTargets,false)[0];
        return hit?.object.userData.officeDesk??null;
      };
      let down:{x:number;y:number;lastX:number;lastY:number;id:number;type:string;moved:boolean}|null=null;
      const pointerDown=(event:PointerEvent)=>{
        if(event.button!==0||!event.isPrimary)return;
        down={x:event.clientX,y:event.clientY,lastX:event.clientX,lastY:event.clientY,id:event.pointerId,type:event.pointerType,moved:false};
        if(event.pointerType!=='touch'){canvas.setPointerCapture(event.pointerId);canvas.style.cursor='grabbing';}
      };
      const pointerMove=(event:PointerEvent)=>{
        if(!event.isPrimary)return;
        if(down){
          if(Math.hypot(event.clientX-down.x,event.clientY-down.y)>5)down.moved=true;
          if(down.moved&&down.type!=='touch'){
            const dx=(event.clientX-down.lastX)/width,dz=(event.clientY-down.lastY)/height;
            const nextX=THREE.MathUtils.clamp(panX-dx*8,-1.2,1.2),nextZ=THREE.MathUtils.clamp(panZ-dz*8,-1.2,1.2);
            goalTarget.x+=nextX-panX;goalTarget.z+=nextZ-panZ;panX=nextX;panZ=nextZ;
            target.copy(goalTarget);transitioning=false;placeCamera();invalidate();
          }
          down.lastX=event.clientX;down.lastY=event.clientY;return;
        }
        const desk=deskAt(event);if(desk!==hovered){hovered=desk;builtWorld.setSelection(selected,hovered);invalidate();}
        canvas.style.cursor=desk?'pointer':'grab';
      };
      const pointerUp=(event:PointerEvent)=>{
        if(!event.isPrimary)return;
        const previous=down;down=null;
        if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
        if(previous&&!previous.moved&&previous.id===event.pointerId){const desk=deskAt(event);if(desk)propsRef.current.onSelectDesk(desk);}
        canvas.style.cursor=hovered?'pointer':'grab';
      };
      const pointerCancel=()=>{down=null;canvas.style.cursor='grab';};
      const pointerLeave=()=>{if(!down){hovered=null;builtWorld.setSelection(selected,null);canvas.style.cursor='grab';invalidate();}};
      const wheel=(event:WheelEvent)=>{
        // Ordinary scrolling remains page scrolling. Alt-scroll is a modest optional zoom.
        if(!event.altKey)return;event.preventDefault();goalZoom=THREE.MathUtils.clamp(goalZoom-event.deltaY*.001,0.85,1.8);
        if(reduced){currentZoom=goalZoom;placeCamera();}else transitioning=true;invalidate();
      };
      const visibility=()=>{if(document.hidden)stop();else{lastFrame=performance.now();invalidate();}};
      const lost=(event:Event)=>{event.preventDefault();fail();};
      canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerUp);
      canvas.addEventListener('pointercancel',pointerCancel);canvas.addEventListener('pointerleave',pointerLeave);canvas.addEventListener('wheel',wheel,{passive:false});
      canvas.addEventListener('webglcontextlost',lost);document.addEventListener('visibilitychange',visibility);window.addEventListener('resize',resize);
      cleanups.push(()=>{
        canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointerup',pointerUp);
        canvas.removeEventListener('pointercancel',pointerCancel);canvas.removeEventListener('pointerleave',pointerLeave);canvas.removeEventListener('wheel',wheel);
        canvas.removeEventListener('webglcontextlost',lost);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('resize',resize);
      });
      if(typeof ResizeObserver!=='undefined'){
        observer=new ResizeObserver(resize);observer.observe(host);
        labelObserver=new ResizeObserver(()=>{measureLabels();invalidate();});
        for(const label of Object.values(labelRefs.current))if(label)labelObserver.observe(label);
      }
      if(typeof IntersectionObserver!=='undefined'){
        intersection=new IntersectionObserver(entries=>{
          const entry=entries[entries.length-1];if(!entry)return;
          inView=entry.isIntersecting&&entry.intersectionRatio>0;canvas.dataset.officeInView=String(inView);
          if(!inView)stop();else{lastFrame=performance.now();invalidate();}
        },{threshold:0});intersection.observe(host);
      }
      controllerRef.current={update:next=>{
        if(disposed||unavailable)return;
        if(next.theme!==priorTheme){priorTheme=next.theme;applyTheme(next.theme);}
        if(next.analystState!==priorState){priorState=next.analystState;builtWorld.setAnalystState(next.analystState);canvas.dataset.officeAnalystState=next.analystState;}
        if(JSON.stringify(next.deskStates)!==priorDeskStates){priorDeskStates=JSON.stringify(next.deskStates);if(next.deskStates)builtWorld.setDeskStates(next.deskStates);canvas.dataset.officeDeskStates=priorDeskStates??'';}
        if(Boolean(next.reducedMotion)!==reduced){reduced=Boolean(next.reducedMotion);if(reduced){target.copy(goalTarget);currentZoom=goalZoom;transitioning=false;placeCamera();}}
        if(next.selectedDesk!==selected){selected=next.selectedDesk;builtWorld.setSelection(selected,hovered);focus(selected);}
        if(next.resetViewKey!==priorReset){priorReset=next.resetViewKey;focus(null);}
        const zoomStep=next.zoomStep??0;
        if(zoomStep!==priorZoomStep){
          goalZoom=THREE.MathUtils.clamp(goalZoom+(zoomStep-priorZoomStep)*.15,.85,1.8);priorZoomStep=zoomStep;
          if(reduced){currentZoom=goalZoom;placeCamera();}else transitioning=true;
        }
        if(!isWorking()&&timer){window.clearTimeout(timer);timer=0;}
        measureLabels();
        invalidate();
      }};
      applyTheme(priorTheme);builtWorld.setAnalystState(priorState);builtWorld.setSelection(selected,null);
      if(propsRef.current.deskStates)builtWorld.setDeskStates(propsRef.current.deskStates);
      canvas.dataset.officeDeskStates=priorDeskStates??'';
      canvas.dataset.officeAnalystState=priorState;
      if(selected)focus(selected);else placeCamera();resize();
    } catch { fail(); }

    return ()=>{
      disposed=true;stop();controllerRef.current=null;observer?.disconnect();labelObserver?.disconnect();intersection?.disconnect();
      labelLayerRef.current?.removeAttribute('data-office-labels-ready');
      for(const cleanup of cleanups)cleanup();
      world?.dispose();environmentScene?.dispose();pmrem?.dispose();environmentTarget?.dispose();
      renderer?.renderLists.dispose();renderer?.dispose();renderer?.forceContextLoss();
    };
  },[]);

  useEffect(()=>{controllerRef.current?.update(props);},[props.theme,props.selectedDesk,props.analystState,props.deskStates,props.deskPresentations,props.resetViewKey,props.zoomStep,props.reducedMotion]);

  return <div ref={hostRef} className={props.className} style={{width:'100%',height:'100%',overflow:'hidden'}} data-office-scene="procedural-3d">
    <canvas ref={canvasRef} aria-hidden="true" tabIndex={-1} style={{display:'block',width:'100%',height:'100%',touchAction:'pan-y pinch-zoom'}} />
    <OfficeDeskLabels scene={props} layerRef={labelLayerRef} labelRefs={labelRefs} leaderRefs={leaderRefs} />
  </div>;
}

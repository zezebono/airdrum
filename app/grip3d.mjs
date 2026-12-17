import {W,H,F,TIP,clamp,add,mul,sub,dot,cross,unit,project,lift,bindFist,trackFist} from './hand-frame.mjs';
export {W,H,F,TIP,BUTT,clamp,add,mul,sub,dot,cross,unit,project,lift} from './hand-frame.mjs';
const length=v=>Math.hypot(...v);
const mix=(a,b,f)=>add(mul(a,1-f),mul(b,f));
const distance=(a,b)=>length(sub(a,b));
const mean=v=>mul(v.reduce(add),1/v.length);

// Base knuckles and wrist form a rigid frame even as individual fingers flex.
export function palmBasis(p) {
  const radial=unit(add(sub(p[5],p[17]),sub(p[9],p[13])));
  const forward=unit(sub(mean([p[5],p[9],p[13],p[17]]),p[0]));
  const normal=cross(radial,forward);
  if(length(normal)<0.32) return null;
  const z=unit(normal);
  return [radial,unit(cross(z,radial)),z];
}
function fingerFolded(p,i) {
  const span=distance(p[i],p[i+3]);
  const arc=distance(p[i],p[i+1])+distance(p[i+1],p[i+2])+distance(p[i+2],p[i+3]);
  return span<arc*0.9 || distance(p[0],p[i+3])<distance(p[0],p[i+1])*1.04;
}
function pinch(p){
  // A vertical shaft enters the fist at the web between thumb and index.
  // Use the top of the index curl, never the gap between two knuckles.
  const thumb=mix(p[3],p[4],0.44);
  const index=mix(p[6],p[7],0.38);
  return mix(index,thumb,0.43);
}

export function observeHand(points,metric,aspect,side) {
  if(!metric || metric.length!==21 || !points || points.length!==21)return null;
  const width=Math.max(W,H*aspect),height=Math.max(H,W/aspect);
  const screen=points.map(p=>[W/2+(0.5-p.x)*width,H/2+(p.y-0.5)*height]);
  const model=metric.map(p=>[-p.x,p.y,p.z]);
  const basis=palmBasis(model);
  if(!basis)return null;
  const [gx,gy]=pinch(screen);
  const pivot=pinch(model);
  // Estimate range from palm bones. Correct first-order perspective off axis.
  // Hand landmarks have their own origin, so model.z is NOT camera distance.
  let a=0,b=0;
  for(const [i,j] of [[0,5],[0,9],[0,13],[0,17],[5,17],[5,13],[9,17]]) {
    const [x,y,z]=sub(model[i],model[j]);
    const dx=x-(gx-W/2)*z/F,dy=y-(gy-H/2)*z/F;
    a+=dx*dx+dy*dy;
    b+=(screen[i][0]-screen[j][0])**2+(screen[i][1]-screen[j][1])**2;
  }
  if(!(a>0.001 && b>300) || !Number.isFinite(gx+gy+a+b))return null;
  const depth=clamp(F*Math.sqrt(a/b),0.54,2.45);
  const bent=[5,9,13,17].filter(i=>fingerFolded(model,i)).length;
  const near=distance(model[4],model[6])<0.056 || distance(model[4],model[8])<0.048;
  return {gx,gy,side,basis,depth,closed:bent>=3 || (bent>=2 && near),
    joints:screen.map(([x,y],i)=>[x,y,model[i][2]-pivot[2]])};
}

export const GUIDE_X=300, GUIDE_Y=287;
export const LOCK_MS=360;
export function readyPose({closed,basis,joints,gx,gy}) {
  if(!closed)return '가볍게 쥐세요';
  // A loosely folded thumb is valid. Extending it like a thumbs-up is optional.
  if(joints?.length===21){
    const y=i=>joints[i][1];
    const span=Math.hypot(joints[5][0]-joints[17][0],y(5)-y(17));
    if(basis[0][1]>-.32 || y(17)-y(5)<.33*span ||
       (y(3)+y(4))/2>y(17)-span*.23)return '엄지를 위로';
    if(Math.abs(Math.min(gx,W-gx)-GUIDE_X)>130 || Math.abs(gy-GUIDE_Y)>97)return '가이드 안으로';
  }
  return '';
}

// Extract the best 2D rotation of all three palm axes in a coordinate plane.
// Using just the thumb tip is particularly unstable when the fist faces the lens.
function rotation(base,basis,i,j) {
  let x=0,y=0;
  for(let k=0;k<3;k++){
    const a=base[k],b=basis[k];
    x+=a[i]*b[i]+a[j]*b[j];
    y+=a[i]*b[j]-a[j]*b[i];
  }
  return Math.atan2(y,x);
}
// Compare rotation cosines directly on the camera path.
const rotationCos=(a,b)=>(dot(a[0],b[0])+dot(a[1],b[1])+dot(a[2],b[2])-1)/2;
const stableCos=Math.cos(.46),jumpCos=Math.cos(1.13);
const median=xs=>xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
export class Grip {
  constructor(){this.reset()}
  reset(){
    this.binding=null;this.rest=null;this.previous=this.lastSeen=null;
    this.samples=[];this.depth=null;this.flex=0;this.bank=0;this.yaw=0;this.swing=0;
    this.supported=false;this.missing=false;
  }
  lost(t){
    this.missing=true;
    if(t-this.lastSeen>82){this.samples.length=0;this.previous=null}
    if(this.lastSeen!==null && t-this.lastSeen>1500)this.reset();
    return !!(this.rest && this.previous);
  }
  update(obs,t){
    const {basis,gx,gy,depth,joints}=obs;
    const prior=this.previous, dt=this.lastSeen===null?0:t-this.lastSeen;
    const skipped=this.missing;
    const reacquired=!prior || dt>95 || dt<=0;
    this.previous=obs;this.lastSeen=t;this.missing=false;
    const wrist=(joints?.[0]?.[1]??gy)-gy;
    let justBound=false;
    if(!this.rest){
      const issue=readyPose(obs);
      const anchor=this.samples[0];
      if(anchor && (reacquired || dt>95 || Math.hypot(gx-anchor.gx,gy-anchor.gy)>29 ||
          !obs.closed))this.samples.length=0;
      // Monocular depth often settles over the first few frames. Discard
      // an outlying start without counting it towards the hold time. A
      // sudden jump must still be rejected, not accepted as a new anchor.
      const last=this.samples.at(-1);
      if(!issue && last && rotationCos(last.basis,basis)>stableCos){
        while(this.samples.length && rotationCos(this.samples[0].basis,basis)<=stableCos)this.samples.shift();
      }
      const stable=!this.samples.length || rotationCos(this.samples[0].basis,basis)>stableCos;
      if(!stable || issue){
        if(t-this.samples.at(-1)?.t>85)this.samples.length=0;
        return {gx,gy,x:gx,y:gy,side:obs.side,progress:0,held:false,state:issue||'그대로 유지'};
      }
      this.samples.push({t,depth,gx,gy,basis,wrist,joints});
      const progress=this.samples.length?clamp((t-this.samples[0].t)/LOCK_MS,0,1):0;
      if(progress<1)return {gx,gy,x:gx,y:gy,side:obs.side,progress,held:false,
        state:issue||'그대로 유지'};
      const range=median(this.samples.map(p=>p.depth));
      // Calibrate the virtual contact area once. MediaPipe's monocular range isn't
      // an absolute camera measurement, especially when knuckles are occluded.
      this.depth=clamp(1.22+(range-.75)*.44,1.15,1.72);
      const center=basis.map((_,i)=>unit(mean(this.samples.map(s=>s.basis[i]))));
      this.rest={basis:center,gy:median(this.samples.map(s=>s.gy)),wrist:median(this.samples.map(s=>s.wrist)),
        height:joints?.length===21?(joints[13][1]+joints[17][1])/2-gy:0,
        range,z:this.depth,sign:gx<W/2?1:-1};
      this.binding=bindFist(this.samples,obs);
      this.samples.length=0;justBound=true;
    }
    const pulse=this.contact(obs,prior,dt,justBound,reacquired,skipped,wrist);
    // The contact classifier can anticipate a short air stroke. It has no
    // authority over the 3D hand transform or over either end of the shaft.
    if(!this.binding)return pulse;
    const pose=trackFist(this.binding,obs,dt,justBound,reacquired);
    return {...pose,side:obs.side,held:true,gripSide:this.rest.sign,
      resetStroke:pulse.resetStroke,strokeOk:pulse.strokeOk,pulse};
  }
  contact(obs,prior,dt,justBound,reacquired,skipped,wrist){
    const {basis,gx,gy,depth,joints}=obs;
    const r=this.rest,ms=clamp(dt,1,75);
    const badDepth=depth<=.541||depth>=2.449;
    const pitch=rotation(r.basis,basis,1,2);
    const roll=rotation(r.basis,basis,0,1);
    const turn=rotation(r.basis,basis,2,0);
    // An independently visible cue: the vertical gap from wrist to thumb
    // closes as the knuckles rotate towards the camera. Test motion in the
    // original image so a single spurious 3D pose cannot validate itself.
    const fold=(r.wrist-wrist)/Math.max(30,r.wrist);
    const dy=prior?gy-prior.gy:0,dx=prior?gx-prior.gx:0;
    const down=r.wrist>15 && fold>.28 && pitch>.21 && dy>dt*.10 && Math.abs(dx)<dy+9;
    const consistent=!reacquired && Math.hypot(dx,dy)<dt*1.45+12;
    const jump=!reacquired && rotationCos(prior.basis,basis)<jumpCos && !(down&&consistent);
    const bridge=skipped && down && consistent && Math.abs(dx)<38 && prior.side===obs.side;
    // Fast wrist bends should act on this frame. Steer the angular channels
    // separately, limiting isolated flips without delaying the tracked grip.
    if(!justBound && !jump && !reacquired){
      const steer=(v,to,rate,k)=>v+clamp((to-v)*(1-Math.exp(-ms*k)),-rate*ms,rate*ms);
      if(!badDepth){
        const ratio=clamp(depth/r.range,.75,1.32);
        this.depth=steer(this.depth,r.z*(1+.36*(ratio-1)),.00055,.005);
      }
      const bend=clamp(pitch,-.22,1.12)*2.24+clamp(gy-r.gy,-85,160)*.0032;
      const target=clamp(r.wrist>15 ? Math.max(bend,fold*2.25) : bend,-.34,1.99);
      const oldFlex=this.flex,delta=target-oldFlex;
      const previous=this.swing;
      const limit=(previous*delta>0 ? .46 : .34)*Math.max(1,ms/34);
      const rate=down && (skipped || pitch>.9) ? .022 : Math.min(.0136,limit/ms);
      this.flex=steer(this.flex,target,rate,Math.abs(delta)>.115 ? .14 : .030);
      this.swing=this.flex-oldFlex;
      this.bank=steer(this.bank,clamp(roll,-.85,.85),.006,.04);
      this.yaw=steer(this.yaw,clamp(turn,-.95,.95),.006,.04);
      // A lone downward orientation glitch cannot constitute a wrist hit.
      this.supported=(obs.closed || prior.closed) && (dy>=2 || (previous>.025 && this.swing>.025));
    }else{this.swing=0;this.supported=false}
    // Keep the previous 2D response curve for scoring short wrist flicks
    // when the physical tip does not reach a drum in the camera image.
    const lateral=clamp(.32*this.bank-.34*this.yaw,-.34,.34);
    const azimuth=r.sign*.49+clamp(lateral,-.087,.087);
    const swing=Math.sin(this.flex),up=Math.cos(this.flex);
    const vz=-swing*Math.cos(azimuth);
    const vx=swing*Math.sin(azimuth)+lateral*Math.max(0,up);
    const vy=-up;
    const ax=vx+(gx-W/2)*vz/F,ay=vy+(gy-H/2)*vz/F;
    const scale=1/Math.sqrt(ax*ax+ay*ay+vz*vz);
    const axis=[ax*scale,ay*scale,vz*scale];
    const origin=lift(gx,gy,this.depth);
    const pixels=F/(this.depth+axis[2]*TIP);
    const x=W/2+(origin[0]+axis[0]*TIP)*pixels;
    const y=H/2+(origin[1]+axis[1]*TIP)*pixels;
    return {gx,gy,x,y,origin,axis,side:obs.side,held:true,joints,
      gripSide:r.sign,resetStroke:justBound||jump||reacquired||(skipped&&!bridge),strokeOk:this.supported,
      depth:this.depth};
  }
}

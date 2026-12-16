// Camera space is mirrored, with +Y down and +Z away from the viewer.
// Both the renderer and the hit detector use this same pinhole projection.
export const W=960, H=540, F=830;
export const TIP=0.279, BUTT=-0.127;
export const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export const add=(a,b)=>a.map((v,i)=>v+b[i]);
export const mul=(a,k)=>a.map(v=>v*k);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const length=v=>Math.hypot(...v);
export const unit=v=>mul(v,1/Math.max(1e-8,length(v)));
const mix=(a,b,f)=>add(mul(a,1-f),mul(b,f));
const distance=(a,b)=>length(sub(a,b));
export const project=([x,y,z])=>[W/2+F*x/z,H/2+F*y/z];
export const lift=(x,y,z)=>[(x-W/2)*z/F,(y-H/2)*z/F,z];
const mean=v=>mul(v.reduce(add),1/v.length);
const local=(basis,dir)=>basis.map(axis=>dot(dir,axis));
const world=(basis,v)=>basis.map((axis,i)=>mul(axis,v[i])).reduce(add);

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
  // The fulcrum lies between the thumb pad and the side of the index finger.
  const thumb=mix(p[3],p[4],0.53), index=mix(p[5],p[6],0.76);
  return mix(index,thumb,0.46);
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

function neutral(gx,gy,sign) {
  const toward=unit(mul(lift(gx,gy,1),-1));
  const right=unit(cross(toward,[0,1,0]));
  const down=unit(cross(right,toward));
  return unit(add(toward,add(mul(right,0.40*sign),mul(down,-0.26))));
}

const LOCK_MS=360;
export class Grip {
  constructor(){this.reset()}
  reset(){
    this.axisLocal=null;
    this.since=this.previous=this.lastSeen=null;
    this.depth=this.dir=null;
  }
  lost(t){
    this.since=this.previous=null;
    if(this.lastSeen!==null && t-this.lastSeen>1500) this.reset();
  }
  update(obs,t) {
    const {basis,gx,gy,closed,depth,joints}=obs;
    const dt=this.lastSeen===null?0:t-this.lastSeen;
    const prior=this.previous;
    const reacquired=!prior || dt>110 || dt<=0;
    this.previous=obs;this.lastSeen=t;
    let progress=0;
    if(!this.axisLocal){
      const stable=!reacquired && Math.hypot(gx-prior.gx,gy-prior.gy)<Math.max(15,dt*.6)
        && dot(prior.basis[2],basis[2])>0.92;
      if(!closed || !stable || this.since===null) this.since=closed?t:null;
      progress=this.since===null?0:clamp((t-this.since)/LOCK_MS,0,1);
      if(progress<1) return {gx,gy,x:gx,y:gy,side:obs.side,progress,held:false,
        state:closed?'쥔 자세 유지':'손을 가볍게 쥐세요'};
      this.dir=neutral(gx,gy,gx<W/2?1:-1);
      this.axisLocal=local(basis,this.dir);
    }
    // The stored grip is a local direction, not a screen-space offset.
    // Rotate it with the current palm. Dampen small jitter while letting
    // decisive wrist flicks through without waiting for a future frame.
    const raw=unit(world(basis,this.axisLocal));
    const angle=Math.acos(clamp(dot(this.dir,raw),-1,1));
    const jump=!reacquired && angle>1.25;
    const alpha=1-Math.exp(-dt*(0.013+Math.min(0.16,angle*0.55)));
    this.dir=reacquired ? raw : unit(mix(this.dir,raw,alpha));
    const depthRate=this.depth && Math.abs(depth-this.depth)>0.08 ? .025:.008;
    this.depth=reacquired || !this.depth ? depth : this.depth+(depth-this.depth)*(1-Math.exp(-dt*depthRate));
    const origin=lift(gx,gy,this.depth);
    const [x,y]=project(add(origin,mul(this.dir,TIP)));
    return {gx,gy,x,y,origin,axis:this.dir,side:obs.side,held:true,joints,
      resetStroke:reacquired||jump,depth:this.depth};
  }
}

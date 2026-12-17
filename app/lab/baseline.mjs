// Original grip estimator from ae19b3a. Only used by the comparison lab.
// The same observations, strike detector and clock feed both models.
import {add,mul,lift,project,clamp,dot,unit,cross,W,TIP} from '../grip3d.mjs';
const mix=(a,b,f)=>add(mul(a,1-f),mul(b,f));
const local=(basis,dir)=>basis.map(axis=>dot(dir,axis));
const world=(basis,v)=>basis.map((axis,i)=>mul(axis,v[i])).reduce(add);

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

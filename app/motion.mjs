// All positions use the same mirrored 960 × 540 plane as the overlay.
// Timestamps are camera milliseconds, never display-frame counts.
import {W,H,clamp,Grip} from './grip3d.mjs';
export {W,H,clamp};
export const kit = [
  { id:'hat', label:'하이햇', key:'A', x:146, y:278, r:96, color:'#d0fa70' },
  { id:'snare', label:'스네어', key:'S', x:368, y:371, r:96, color:'#ff9975' },
  { id:'tom', label:'탐', key:'D', x:592, y:371, r:96, color:'#80dbfc' },
  { id:'crash', label:'크래시', key:'F', x:814, y:278, r:96, color:'#ffcf65' },
  { id:'kick', label:'킥', key:'Space', x:480, y:488, r:65, color:'#c6b0ff' }
];

export function makePads(offset=0) {
  return kit.slice(0,4).map(p => ({...p, y:p.y+offset}));
}

const inside = (x,pad,margin=0) => Math.abs(x-pad.x) <= pad.r-margin;
export const GAP = 95;

export class Stick {
  reset() {
    this.prev = null;
    this.locked = false;
    this.armed = null;
    this.down = false;
  }
  constructor() { this.reset(); }

  step(point, t, pads, {speed=340, lead=0}={}) {
    const prev = this.prev;
    const pad = pads.find(p=>inside(point.x,p));
    const dt = prev ? t-prev.t : 0;
    this.prev = {...point,t};
    if (!prev || dt<=0 || dt>GAP ||
        Math.hypot(point.x-prev.x,point.y-prev.y)>24+dt*3.6) {
      // Starting under a strike line, reacquiring a hand or jumping across a
      // tracking gap must never generate an impact.
      this.locked = this.down = false;
      this.armed = pad && point.y<=pad.y-26 ? pad.id : null;
      return {state:'대기'};
    }
    if (this.locked) {
      this.low = Math.max(this.low,point.y);
      // A palm still travelling down can create a one-frame tip bounce when
      // the estimated knuckle angles flip. Require a genuine recovery.
      if (this.low-point.y<22 || point.gy-prev.gy>dt*.09) return {state:'복귀'};
      this.locked = false;
    }
    if (!pad || this.armed!==pad.id) this.armed = null;
    if (pad && point.y<=pad.y-26) this.armed=pad.id;
    const vx=(point.x-prev.x)*1000/dt, vy=(point.y-prev.y)*1000/dt;
    const down=!!pad && this.armed===pad.id && inside(prev.x,pad) &&
      vy>=speed && vy>1.35*Math.abs(vx);
    const wasDown=this.down;
    this.down=down;

    if (!down) {
      if (pad && point.y>=pad.y) this.armed=null;
      return {state:Math.abs(vx)>speed*0.55 ? '이동' : this.armed ? '준비' : '대기'};
    }

    // A real crossing fires immediately. Optional early trigger requires two
    // consistent descending intervals, a short horizon and an interior aim.
    const until=(pad.y-point.y)*1000/vy;
    const projectedX=point.x+vx*until/1000;
    const crossing=prev.y<pad.y && until<=0;
    const early=lead>0 && until>0 && until<=Math.min(lead,dt,20) &&
      wasDown && pad.y-point.y<=18 && vy>speed*1.25 &&
      Math.abs(vx)<vy*0.38 && inside(projectedX,pad,16);
    if ((!crossing && !early) || point.strokeOk===false) return {state:'내리침'};
    this.locked=true;
    this.low=point.y;
    this.down=false;
    this.armed=null;
    return {state:'타격',hit:{id:pad.id,velocity:clamp(vy/1250,0.32,1),
      x:projectedX, y:pad.y, at:t+until, predicted:early}};
  }
}

// Use grip positions (never stick tips) for identity. Tips may cross
// in space even when the two hands are clearly separated.
export class Hands {
  constructor(GripModel=Grip) {
    this.tracks=[0,1].map(()=>({stick:new Stick(),grip:new GripModel(),last:null}));
  }
  reset(recalibrate=false){
    for(const track of this.tracks){
      track.stick.reset();
      if(recalibrate){track.last=null;track.grip.reset()}
    }
  }
  step(hands,t,pads,settings) {
    const [a,b]=hands;
    const dist=(p,q)=>Math.hypot((p.gx??p.x)-(q.gx??q.x),(p.gy??p.y)-(q.gy??q.y));
    const overlap=b && dist(a,b)<38;
    const cost=(pt,{last})=>{
      if(!last || t-last.t>1500)return 175;
      const age=t-last.t;
      return Math.min(dist(last,pt),age>GAP?115:400)+(pt.side!==last.side ? (age>GAP?125:55):0);
    };
    let [l,r]=this.tracks;
    if (a && (b ? cost(a,r)+cost(b,l)<cost(a,l)+cost(b,r) : cost(a,r)<cost(a,l))) {
      [l,r]=[r,l];
    }
    for(const slot of [!a&&l,!b&&r]) if(slot){
      if(!slot.grip.lost(t))slot.stick.reset();
    }
    return hands.map((p,i)=>{
      const slot=i?r:l;
      if(overlap){
        slot.stick.reset();slot.grip.lost(t);
        return {gx:p.gx??p.x,gy:p.gy??p.y,state:'겹침',held:false,progress:0};
      }
      if(slot.last && t-slot.last.t>1500)slot.grip.reset();
      slot.last={...p,t};
      const tip=p.basis?slot.grip.update(p,t):p;
      if(tip.held===false || tip.resetStroke)slot.stick.reset();
      if(tip.held===false)return tip;
      return {...tip,...slot.stick.step(tip,t,pads,settings)};
    });
  }
}

export class Pedal {
  reset(){ this.rest=null; this.raised=false; this.samples=[]; this.t=null; }
  constructor(){ this.reset(); }
  step(pose,t,side) {
    const d=side==='left'?0:1;
    const points=[25,27,29,31].map(i=>pose?.[i+d]);
    if (points.some(p=>!p || p.visibility<0.6 || p.y>1 || p.x<0 || p.x>1)) {
      this.reset();
      return {state:'발이 안 보여요'};
    }
    if (this.t!==null && t-this.t>200) this.reset();
    const [knee,ankle,heel,toe]=points;
    const height=(heel.y-toe.y)/Math.max(0.09,Math.abs(knee.y-ankle.y));
    const dt=t-this.t;
    this.t=t;
    const before=this.last;
    this.last=height;
    if (this.rest===null) {
      this.samples.push(height);
      if(this.samples.length>=10){
        const sorted=[...this.samples].sort((a,b)=>a-b);
        if(sorted[8]-sorted[1]<0.075) this.rest=sorted[5];
        else this.samples.shift();
      }
      return {state:'발을 내려 주세요'};
    }
    if (height-this.rest>0.105) this.raised=true;
    if (this.raised && height-this.rest<0.04) {
      this.raised=false;
      if (dt>0 && (before-height)/dt>0.00032) return {state:'타격',hit:{id:'kick',velocity:0.9,at:t}};
    }
    return {state:this.raised?'발끝 들림':'준비'};
  }
}

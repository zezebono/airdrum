// All positions use the same mirrored 960 × 540 plane as the overlay.
// Timestamps are camera milliseconds, never display-frame counts.
import {W,H,F,TIP,clamp,Grip} from './grip3d.mjs';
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
    this.prev = {x:point.x,y:point.y,gy:point.gy,t};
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

// An angle reset can erase the tip crossing even though the fist and wrist
// keep moving. Keep an independent, strictly trailing window per hand.
// No clock ticks, extrapolated missing hands or future frames produce sound.
class WristStroke {
  constructor(){this.path=[];this.reset()}
  reset(){
    this.path.length=0;
    this.struck=false;
    this.closed=this.lastHit=this.gap=-Infinity;
  }
  lifted(y,fold,tipY){
    this.bottom=Math.max(this.bottom,y);
    this.maxFold=Math.max(this.maxFold,fold);
    const rise=this.bottom-y,open=this.maxFold-fold;
    return (rise>=13 && open>.18) || open>.42 || rise>=26 ||
      (this.contactY-tipY>48 && tipY<y-30);
  }
  step(obs,tip,rest,t,pads,result,{speed=340}={},physical){
    const {gx:x,gy:y,basis,joints}=obs;
    if(!rest || !(rest.wrist>15 && rest.height>8) || joints?.length!==21)return result;
    const path=this.path,prev=path.at(-1);
    const dt=prev?t-prev.t:0;
    // Handedness can flicker on a closed fist. Across a longer dropout a
    // changed label is only plausible on the same narrow descending path.
    const swapped=prev && dt>GAP && prev.side!==obs.side;
    if(prev && (dt>145 || dt<=0 || (swapped && (Math.abs(x-prev.x)>22 || y<=prev.y)) ||
        Math.hypot(x-prev.x,y-prev.y)>12+1.9*dt)){
      this.reset();
      return {state:'대기'};
    }
    // Independent image cues for wrist flexion and foreshortening of the
    // fist, scaled against this player's vertical grip at calibration.
    const fold=(rest.wrist-joints[0][1]+y)/Math.max(30,rest.wrist);
    const height=((joints[13][1]+joints[17][1])/2-y)/rest.height;
    const tilt=-basis[0][2];
    // Aim along the calibrated strike arc. During a pose flip the rendered
    // tip can temporarily point at a different instrument.
    const reach=F*TIP/(tip.depth-.225);
    const aim=x+rest.sign*reach*.45;
    const pad=pads.find(p=>inside(aim,p));
    if(obs.closed)this.closed=t;
    if(dt>50 || tip.resetStroke)this.gap=t;
    while(path.length && (t-path[0].t>145 || path.length>=20))path.shift();
    if(this.struck && this.lifted(y,fold,tip.y)){
      this.struck=false;
      path.length=0;
    }
    const point={x,y,fold,height,t,pad:pad?.id,tipY:tip.y,side:obs.side,px:physical?.x,py:physical?.y};
    path.push(point);
    if(this.struck)return {state:'복귀'};

    const turned=tilt>.8 && fold>.4;
    // The first usable sample after occlusion can already be relaxing.
    // Only relax the height check on a tightly aligned downward motion.
    const aligned=dt>85 && Math.abs(x-prev.x)<15 && y-prev.y>=6;
    const compact=height<.73 || (turned && dt<=50 && height<.82) || (aligned && height<.85);
    const distance=result.hit?.y-y;
    // A tip-only jump while the fist is still high is a common early hit.
    const direct=result.hit && (distance<=0 || (distance<=rest.wrist*.4 && tilt>.18 && fold>.28) ||
      (compact && distance<reach*.22));
    const arc=physical && this.arc(point,physical,pads,speed,reach,tilt);
    if(arc)result={state:'타격',hit:arc};
    else if(!direct){
      const bounce=t-this.lastHit<175 && this.bottom-y<20 && this.maxFold-fold<.6;
      const offscreen=x<0 || x>W || y<0 || y>H;
      const gripWindow=turned && pad && tip.y>=pad.y ? 145 : GAP;
      const weak=!pad || !prev || offscreen || bounce || t-this.closed>gripWindow ||
        !compact || fold<.4 || tilt<.12;
      const velocity=weak?0:this.recover(point,prev,pad,tilt,reach,turned,speed);
      if(!velocity)return result.hit?{state:'이동'}:result;
      result={state:'타격',hit:{id:pad.id,x:aim,y:pad.y,at:t,velocity,predicted:false,recovered:true}};
    }
    // A late visual crossing must not replay a recovered impact. A clear
    // rebound can immediately arm the next direct strike, even in a roll.
    this.struck=true;
    this.lastHit=t;
    this.contactY=tip.y;
    this.bottom=y;
    this.maxFold=fold;
    return result;
  }
  // The projected rigid tip may aim outside the line of the wrist. A
  // measured downstroke takes precedence over the foreshortened cue.
  arc({x,y,fold,height,t,px,py},pose,pads,speed,reach,tilt){
    if(t-this.lastHit<155 || t-this.closed>GAP || pose.axis[2]>-.35)return;
    if(x<0 || x>W || y<0 || y>H)return;
    const pad=pads.find(p=>inside(px,p) && Math.abs(p.x-x)<p.r+.39*reach);
    const short=this.shortStroke(pose,reach,speed,tilt,pads);
    if(short)return short;
    if(!pad || y<pad.y-.30*reach || y>pad.y+.1*reach)return;
    if(py<pad.y-36)return;
    let peak=0;
    for(const q of this.path){
      const dt=t-q.t,dy=y-q.y;
      if(dt<14 || dt>125 || dy<9 || Math.abs(x-q.x)>Math.max(14,dy*.8))continue;
      if(q.py>pad.y-45 || Math.abs(q.px-px)>Math.max(65,py-q.py))continue;
      if((py-q.py)*1000/dt<speed || dy*1000/dt<speed*.55)continue;
      if(fold-q.fold<.09 && q.height-height<.12 && py-q.py<dy+40)continue;
      peak=Math.max(peak,(py-q.py)*1000/dt);
    }
    if(peak>0)return {id:pad.id,x:px,y:pad.y,at:t,velocity:clamp(peak/1800,.32,1),predicted:false};
  }
  shortStroke(pose,reach,speed,tilt,pads){
    const {x,y,t,px,py,fold,height}=this.path.at(-1);
    const sign=pose.gripSide;
    if(fold<.25 || height>1)return;
    // With a clear view of the forward swing, let the actual tip finish
    // its arc. A dropout or a partial bend shortens the projected reach.
    const clearance=t-this.gap<80 || pose.axis[2]>-.82 ? 36 : 103;
    for(const p of pads){
      const gap=p.y-y,dx=(x-p.x)*sign;
      if(py>=p.y-clearance || gap<0 || dx< -p.r || dx>p.r+.31*reach)continue;
      const outward=dx>p.r*.6;
      if(gap>reach*(outward ? .25 : .26))continue;
      if(outward){
        if((px-x)*sign> -9)continue;
      }else if(Math.abs(dx)>.48*p.r || Math.abs(px-p.x)>p.r+.31*reach)continue;
      for(const q of this.path){
        const dt=t-q.t,dy=y-q.y;
        if(dt<18 || dt>142 || dy<16 || dy*1000/dt<speed*.80 || Math.abs(x-q.x)>Math.max(18,dy*.72))continue;
        if(fold-q.fold<.1 && q.height-height<.16 && py-q.py<dy+12 && !(dy>35 && tilt>.4))continue;
        if(outward && (x-q.x)*sign>9)continue;
        if(!outward && dy<23)continue;
        if(Math.abs(q.px-px)>reach*.75 && dt<55 && dy<32)continue;
        return {id:p.id,x:clamp(px,p.x-p.r,p.x+p.r),y:p.y,at:t,
          velocity:clamp(dy*1000/dt/850,.32,1),predicted:false,recovered:true};
      }
    }
  }
  recover({x,y,fold,height,t,tipY},prev,pad,tilt,reach,turned,speed){
    const dt=t-prev.t,gap=dt>50,longGap=dt>85;
    const distance=pad.y-y;
    const compressed=height<.5 || (fold>.95 && tilt>.65);
    if(distance>reach*(longGap ? .34 : compressed ? .29 : .22))return 0;
    // Require stronger evidence when the fist is further above the line.
    const bend=fold*.35+tilt*.29+(1-height)*.72;
    if(!turned && bend<(longGap ? .28 : gap ? .43 : .59)+distance*.0034)return 0;

    let peak=0,travel=0,closing=0;
    for(const q of this.path){
      const elapsed=t-q.t,dy=y-q.y;
      // Below the line be especially strict about sideways transfers.
      if(elapsed<14 || q.pad!==pad.id || Math.abs(x-q.x)>Math.max(distance<0?12:22,dy*1.35))continue;
      const turn=fold-q.fold;
      travel=Math.max(travel,dy);
      closing=Math.max(closing,q.height-height);
      const descending=dy>=6 && dy*1000/elapsed>speed*.20 && turn>.025;
      const flick=turn>(turned ? .12 : .155) && dy>=-2;
      const curling=turn>-.06 && q.height-height>.17 && dy>2;
      if(descending || flick || curling)peak=Math.max(peak,(dy+turn*120)*1000/elapsed);
    }
    if(peak<speed*.5 || (dt>110 && (travel<6 || prev.fold>.55)))return 0;
    const crossing=tipY>=pad.y && (tipY-prev.tipY>7 || prev.tipY>=pad.y);
    const curled=tilt<.5 && height>.2 && height<.5 && prev.height<.6 && fold>.55 && closing>.1;
    if(!crossing && !gap && t-this.gap>=68 && !turned && !curled)return 0;
    return clamp(peak/1250,.32,1);
  }
}

// Use grip positions (never stick tips) for identity. Tips may cross
// in space even when the two hands are clearly separated.
export class Hands {
  constructor(GripModel=Grip) {
    this.tracks=[0,1].map(()=>({stick:new Stick(),wrist:new WristStroke(),grip:new GripModel(),last:null}));
  }
  reset(recalibrate=false){
    for(const track of this.tracks){
      track.stick.reset();
      track.wrist.reset();
      if(recalibrate){track.last=null;track.grip.reset()}
    }
  }
  step(hands,t,pads,settings) {
    const [a,b]=hands;
    const dist=(p,q)=>Math.hypot((p.gx??p.x)-(q.gx??q.x),(p.gy??p.y)-(q.gy??q.y));
    const overlap=b && dist(a,b)<38;
    if(b && a.basis && b.basis && dist(a,b)<68){
      // A tracker can report the same fist twice when the opposite one
      // disappears. Keep a single observation only if both prior locations
      // were well separated and the two candidates share one motion path.
      const recent=this.tracks.map(s=>s.last).filter(p=>p && t-p.t<170);
      if(recent.length===2 && dist(...recent)>185){
        const near=recent.find(p=>dist(p,a)<94 && dist(p,b)<94);
        if(near){
          const keep=dist(near,b)<dist(near,a)?1:0;
          const [tracked]=this.step([hands[keep]],t,pads,settings);
          return hands.map((p,i)=>i===keep?tracked:{gx:p.gx,gy:p.gy,held:false,state:'겹침',progress:0});
        }
      }
    }
    const cost=(pt,{last})=>{
      if(!last || t-last.t>1500)return 175;
      return Math.min(dist(last,pt),420)+(pt.side!==last.side ? 42 : 0);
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
        slot.stick.reset();slot.wrist.reset();slot.grip.lost(t);
        return {gx:p.gx??p.x,gy:p.gy??p.y,state:'겹침',held:false,progress:0};
      }
      if(slot.last && t-slot.last.t>1500){slot.grip.reset();slot.wrist.reset()}
      slot.last={gx:p.gx??p.x,gy:p.gy??p.y,side:p.side,t};
      const tip=p.basis?slot.grip.update(p,t):p;
      if(tip.held===false || tip.resetStroke)slot.stick.reset();
      if(tip.held===false){slot.wrist.reset();return tip}
      const contact=tip.pulse??tip;
      const result=slot.stick.step(contact,t,pads,settings);
      const stroke=p.basis?slot.wrist.step(p,contact,slot.grip.rest,t,pads,result,settings,tip.pulse?tip:null):result;
      return {...tip,...stroke};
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

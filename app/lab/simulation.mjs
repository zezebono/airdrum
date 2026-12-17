// Independent choreography in camera space (metres). No kit IDs, contact
// times, stick transforms or scores pass into the tracking algorithms.
import {sub,dot,project,lift,clamp,observeHand,F} from '../grip3d.mjs';
import {Hands,Pedal,makePads} from '../motion.mjs';
import {arm,contact,torso} from './anatomy.mjs';
import {Grip as OriginalGrip} from './baseline.mjs';

export const planes=makePads().map(p=>({...p,center:lift(p.x,p.y,1.34),radius:p.r*1.34/F}));
function random(seed){
  let state=seed>>>0;
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296};
}
function turn([x,y,z],pitch,roll){
  const c=Math.cos(pitch),s=Math.sin(pitch),a=Math.cos(roll),b=Math.sin(roll);
  const down=y*c-z*s;
  return [x*a-down*b,x*b+down*a,z*c+y*s];
}
export function pattern(seed=2701,bpm=108){
  const rand=random(seed),step=30000/bpm;
  const arms=[[],[]],kicks=[],truth=[];
  for(let i=0;i<32;i++){
    const time=1040+i*step;
    if(i%8===0 || i%8===4 || (i%4===3 && rand()<.32)){
      kicks.push(time);
      truth.push({id:'kick',at:time,side:'Foot',velocity:.9});
    }
    for(let k=0;k<2;k++){
      const fill=i%16>=12,sign=k?-1:1;
      if(i>0 && !fill && rand()>(k?(i%4===2?1:.38):.84))continue;
      const outer=i===0 || (!fill && rand()<(k?.28:.74));
      const pad=planes[k?(outer?3:2):(outer?0:1)];
      const at=time+(rand()-.5)*19;
      const hit={id:pad.id,at,side:k?'Right':'Left',velocity:.61+.36*rand()};
      arms[k].push({...hit,...contact(pad,sign,rand)});
      truth.push(hit);
    }
  }
  return {seed,bpm,step,arms,kicks,truth:truth.sort((a,b)=>a.at-b.at),duration:1040+32*step+480};
}

export function pose(song,t){
  const next=song.kicks.find(beat=>beat>=t);
  const dt=next-t;
  const lift=dt>0&&dt<207?Math.sin(Math.PI*dt/207):0;
  const body=torso(song,t);
  return {body,arms:song.arms.map((a,k)=>arm(a,t,k,body)),lift};
}

function sample(arm,noise,rand){
  const jitter=()=>noise*(rand()+rand()+rand()-1.5);
  if(noise && rand()<.007*noise)return null;
  const glitch=rand()<.006*noise;
  const dx=jitter()*2,dy=jitter()*2,pitch=jitter()*.042+(glitch?.83:0),roll=.035*jitter();
  const points=[],metric=[];
  for(const joint of arm.joints){
    const [sx,sy]=project(joint);
    const [x,y,z]=turn(sub(joint,arm.base),pitch,roll);
    points.push({x:1-(sx+dx+jitter())/960,y:(sy+dy+jitter())/540});
    metric.push({x:-x+.001*jitter(),y:y+.001*jitter(),z:z+.0015*jitter()});
  }
  return observeHand(points,metric,16/9,arm.side);
}
function foot(lift){
  const points=[];
  [26,28,30,32].forEach((id,i)=>points[id]={x:.55,y:[.60,.82,.90,.91-lift*.053][i],visibility:1});
  return points;
}
export function recorder(){
  const original=new Hands(OriginalGrip),current=new Hands(),pedal=new Pedal();
  const frames=[],events={current:[],original:[]};
  return {frames,events,step(points,t,toe,screenSides=false){
    const frame={t};
    const kick=toe===undefined?null:pedal.step(foot(toe),t,'right').hit;
    for(const [key,engine] of [['original',original],['current',current]]){
      const result=engine.step(points,t,planes);
      // Both performers keep each hand on its own side of the kit. For RGB
      // scoring, use screen side after tracking, independent of label flips.
      const side=p=>screenSides?(p.gx<480?'Left':'Right'):p.side;
      frame[key]=result.map(p=>({side:side(p),held:p.held,x:p.x,y:p.y,origin:p.origin,axis:p.axis}));
      for(const p of result)if(p.hit)events[key].push({...p.hit,side:side(p),trigger:t});
      if(kick)events[key].push({...kick,side:'Foot',trigger:t});
    }
    frames.push(frame);
  }};
}
export function simulate(song,{fps=30,noise=1}={}){
  const rand=random(song.seed^0x7a32ba29),run=recorder();
  for(let i=0;i*1000/fps<=song.duration;i++){
    const t=i*1000/fps,body=pose(song,t);
    const observations=body.arms.map(p=>sample(p,noise,rand)).filter(Boolean);
    if(rand()<.5)observations.reverse();
    run.step(observations,t,body.lift);
  }
  return run;
}
// Score axes against the independent pose at the measurement timestamp.
// Count each hand at most once. Missing grips are not zero-error samples.
export function stickErrors(song,frames){
  const samples={current:[],original:[]};
  for(const frame of frames){
    const {arms}=pose(song,frame.t);
    for(const key of ['current','original']){
      for(const arm of arms){
        const p=frame[key].find(p=>p.held && p.side===arm.side);
        if(p)samples[key].push(Math.acos(clamp(dot(arm.axis,p.axis),-1,1))*180/Math.PI);
      }
    }
  }
  function summarize(errors){
    errors.sort((a,b)=>a-b);
    const n=errors.length;
    return {count:n,total:2*frames.length,
      mean:n?errors.reduce((s,x)=>s+x,0)/n:null,p95:n?errors[Math.ceil(n*.95)-1]:null};
  }
  return {current:summarize(samples.current),original:summarize(samples.original)};
}
// Match one-to-one, by side and time, irrespective of predicted instrument.
// Use the actual available sample time for trigger error, not interpolated at.
export function compare(truth,events){
  const free=new Set(events),rows=[];
  for(const ref of truth){
    let pick=null,best=90;
    for(const event of free){
      if(event.side!==ref.side)continue;
      const dt=Math.abs(event.trigger-ref.at);
      if(dt<=best){best=dt;pick=event}
    }
    if(pick)free.delete(pick);
    const kind=!pick?'miss':ref.id===pick.id?'ok':'wrong';
    rows.push({ref,event:pick,kind,t:ref.at,delta:pick?pick.trigger-ref.at:null});
  }
  for(const event of free)rows.push({event,kind:'extra',t:event.trigger,delta:null});
  return rows.sort((a,b)=>a.t-b.t);
}
export function stats(rows){
  const counts={ok:0,wrong:0,miss:0,extra:0};
  const errors=[];
  for(const row of rows){
    counts[row.kind]++;
    if(row.kind==='ok')errors.push(Math.abs(row.delta));
  }
  errors.sort((a,b)=>a-b);
  return {...counts,total:counts.ok+counts.miss+counts.wrong,
    mae:errors.length?errors.reduce((s,e)=>s+e,0)/errors.length:null,
    p95:errors.length?errors[Math.ceil(errors.length*.95)-1]:null};
}

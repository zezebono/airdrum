// Independent choreography in camera space (metres). No kit IDs, contact
// times, stick transforms or scores pass into the tracking algorithms.
import {add,sub,mul,unit,project,lift,clamp,observeHand,TIP,GUIDE_X,GUIDE_Y} from '../grip3d.mjs';
import {Hands,Pedal,makePads} from '../motion.mjs';
import {Grip as OriginalGrip} from './baseline.mjs';

export const planes=makePads().map(p=>({...p,center:lift(p.x,p.y,1.34),radius:p.r*1.34/830}));
const ease=u=>{u=clamp(u,0,1);return u*u*(3-2*u)};
const lerp=(a,b,t)=>add(mul(a,1-t),mul(b,t));
function random(seed){
  let state=seed>>>0;
  return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296};
}
function turn([x,y,z],pitch,roll){
  const c=Math.cos(pitch),s=Math.sin(pitch),a=Math.cos(roll),b=Math.sin(roll);
  const down=y*c-z*s;
  return [x*a-down*b,x*b+down*a,z*c+y*s];
}
// Wrist, thumb, then four curled fingers (MCP, PIP, DIP, tip). Metres
// relative to the web of the thumb. Mirror the whole rig for the other arm.
const fist=[[0,.060,.078],[.018,.039,.049],[.036,.004,.022],[.027,-.017,.007],[.015,-.030,-.008]];
for(let n=0;n<4;n++){
  const y=.006+.021*n;
  fist.push([-.035,y,.024],[-.031,y-.008,-.013],[-.008,y-.009,-.027],[.013,y+.005,-.012]);
}
function contact(pad,sign,rand){
  const outer=pad.id==='hat'||pad.id==='crash';
  const tip=add(pad.center,[sign*(outer?.063:.012)+(rand()-.5)*.048,0,(rand()-.5)*.035]);
  // The stick touches a real horizontal surface at the specified instant.
  // Vary the angle, throw, wrist contribution and contact point independently.
  const axis=unit([sign*((outer?.188:.157)+.032*rand()),.011+.037*rand(),-.21]);
  const base=sub(tip,mul(axis,TIP));
  return {base,axis,raise:.045+.055*rand(),bend:.69+rand()*.19,roll:sign*(.14+.16*rand())};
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

function arm(notes,t,k){
  const sign=k?-1:1,side=k?'Right':'Left';
  const home=lift(k?960-GUIDE_X:GUIDE_X,GUIDE_Y,1.57);
  const i=notes.findIndex(n=>n.at>t);
  const prev=notes[i<0?notes.length-1:i-1],next=notes[i];
  const before=prev?.at??550,after=next?.at??(before+510);
  const travel=ease((t-before-42)/(after-before-96));
  const high=note=>note?add(note.base,[0,-note.raise,.054]):home;
  // Split the available interval in proportion to the swing and rebound.
  // At higher tempos both arcs finish at zero before the other begins.
  const gap=after-before,scale=Math.min(1,gap/263);
  const near=!prev?next:(!next||t-before<gap*119/263?prev:next);
  const dt=t-near.at;
  // Acceleration into the head, fast rebound, then a raised lateral transfer.
  const span=(dt<0?144:119)*scale;
  const u=clamp(1-Math.abs(dt)/span,0,1);
  const strike=u*u*(2-u);
  const p=lerp(high(prev),high(next),travel);
  const base=add(p,mul([0,near.raise,-.054],strike));
  const ready=ease((t-550)/325)*(next?1:1-travel);
  const rest=unit([sign*.25*ready,-1,-.55*ready]);
  const axis=unit(lerp(rest,near.axis,strike));
  const pitch=ready*.18+(near.bend-.18)*strike,roll=near.roll*strike;
  const joints=fist.map(([x,y,z],index)=>{
    // Fingers extend at the bottom of the swing as the shaft rotates
    // about the fulcrum. Keep the index and thumb on the shaft.
    const wrap=index>=9?strike*(y-.005):0;
    return add(base,turn(mul([sign*(x-.45*wrap),y+.009-.18*wrap,z+.45*wrap],1.14),pitch,roll));
  });
  return {side,sign,base,axis,joints,tip:add(base,mul(axis,TIP))};
}
export function pose(song,t){
  const next=song.kicks.find(beat=>beat>=t);
  const dt=next-t;
  const lift=dt>0&&dt<207?Math.sin(Math.PI*dt/207):0;
  return {arms:song.arms.map((a,k)=>arm(a,t,k)),lift};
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

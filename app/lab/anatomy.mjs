// Kinematic model in mirrored camera coordinates, measured in metres.
// +X points right, +Y down, +Z away. The two hands are mirrored at rest.
import {add,mul,sub,unit,dot,cross,clamp,lift,TIP,rotate,transform,shaft} from '../hand-frame.mjs';
import {GUIDE_X,GUIDE_Y} from '../grip3d.mjs';
const mix=(a,b,t)=>a+(b-a)*t;
const lerp=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const angle=(a,b)=>Math.acos(clamp(dot(unit(a),unit(b)),-1,1));
export const upper=.343,lower=.309;

// Five metacarpal chains. The thumb opposes the curled fingers across
// a 14.6 mm handle. Every joint is stored relative to the same grip socket.
function closedHand(sign){
  const hand=[[-.027,.102,.074],[.012,.066,.049],[.034,.021,.026],
    [.025,-.008,.003],[.012,-.023,-.015]];
  for(const [y,z,s] of [[.006,.025,1],[.027,.020,1.04],[.047,.016,.99],[.066,.013,.89]]){
    hand.push([-.029*s,y,z],[-.022*s,y-.002,-.016*s],
      [.004*s,y-.002,-.027*s],[.021*s,y+.002,-.009*s]);
  }
  return hand.map(([x,y,z])=>[sign*x*1.09,y*1.09,z*1.09]);
}
export const fists=[closedHand(1),closedHand(-1)];

// The grip, including forearm twist about the shaft, is a single rotation.
// The shaft never gets an independent animation between key frames.
function orientation(pitch,yaw,twist){
  const p=Math.sin(pitch),q=Math.cos(pitch),s=Math.sin(yaw),c=Math.cos(yaw);
  const X=[c,0,s],Y=[-s*p,q,c*p],Z=[-s*q,-p,c*q];
  const a=Math.sin(twist),b=Math.cos(twist);
  return [add(mul(X,b),mul(Z,a)),Y,add(mul(Z,b),mul(X,-a))];
}

export function contact(pad,sign,rand){
  const outer=pad.id==='hat'||pad.id==='crash';
  const tip=add(pad.center,[sign*(outer ? .015 : .048)+(rand()-.5)*.036,0,(rand()-.5)*.03]);
  const pitch=Math.PI/2+.021+.072*rand();
  const yaw=sign*((outer ? -.385 : .43)+.095*rand());
  const twist=sign*((outer ? .90 : .38)+.08*rand());
  const raise=.052+.038*rand(),backswing=.66+.18*rand();
  const frame=orientation(pitch,yaw,twist);
  const base=add(tip,mul(frame[1],TIP));
  const wrist=transform(frame,base,fists[sign>0?0:1][0]);
  return {wrist,pitch,yaw,twist,raise,backswing};
}

export function torso(song,t){
  const phase=(t-1040)*Math.PI/song.step;
  return [.016*Math.sin(phase*.25),-.022+.005*Math.sin(phase),1.99+.012*Math.cos(phase*.5)];
}

// The elbow moves on the circle where the humerus and forearm intersect.
export function elbow(shoulder,wrist,sign,swing=1){
  const v=sub(wrist,shoulder),axis=unit(v),d=Math.hypot(...v);
  const reach=(upper*upper-lower*lower+d*d)/(2*d);
  const angle=mix(.18,1.45,swing);
  const pole=[-sign*Math.sin(angle),Math.cos(angle),.10];
  const normal=unit(cross(cross(axis,pole),axis));
  return add(add(shoulder,mul(axis,reach)),mul(normal,Math.sqrt(Math.max(0,upper*upper-reach*reach))));
}
function jointAngles(shoulder,e,j,sign){
  const fore=unit(sub(j[0],e)),long=unit(sub(j[9],j[0]));
  const normal=unit(cross(long,sub(j[5],j[17]))),radial=cross(normal,long);
  const flex=Math.atan2(-sign*dot(fore,normal),dot(fore,long));
  const deviation=-Math.asin(clamp(dot(fore,radial),-1,1));
  const x=unit(cross(fore,[0,-1,0])),y=cross(x,fore);
  const twist=sign*Math.atan2(dot(radial,x),dot(radial,y));
  const humerus=sub(e,shoulder);
  return {shoulder:angle(humerus,[0,1,0]),elbow:angle(humerus,fore),flex,deviation,twist};
}

export function arm(notes,t,k,body){
  const sign=k?-1:1,side=k?'Right':'Left',hand=fists[k];
  const shoulder=add(body,[-sign*.22,-.11,0]);
  const home=add(lift(k?960-GUIDE_X:GUIDE_X,GUIDE_Y-73,1.57),hand[0]);
  const i=notes.findIndex(n=>n.at>t);
  const prev=notes[i<0?notes.length-1:i-1],next=notes[i];
  const before=prev?.at??550,after=next?.at??(before+510),gap=after-before;
  const travel=ease((t-before)/gap);
  const high=n=>n?add(n.wrist,[0,-n.raise,.012]):home;
  const near=!prev?next:(!next||t-before<gap*.44?prev:next);
  const dt=t-near.at;
  const duration=Math.min(dt<0?144:115,gap*(dt<0 ? .56 : .44));
  const u=clamp(1-Math.abs(dt)/duration,0,1),strike=u*u*(2-u);
  // The larger forearm decelerates continuously. Its lowest point trails
  // contact by 14 ms while the much lighter stick is already rebounding.
  // Normalise at contact to preserve the exact point on the drum surface.
  const driveAt=d=>ease(1-Math.abs(d-14)/114);
  const drive=(prev?driveAt(t-prev.at)/driveAt(0):0);
  const approach=next?driveAt(t-next.at)/driveAt(0):0;
  const lifting=drive*(prev?.raise??0)+approach*(next?.raise??0);
  const target=add(lerp(high(prev),high(next),travel),[0,lifting,-.012*(drive+approach)]);
  const reach=sub(target,shoulder),distance=Math.hypot(...reach);
  const wrist=add(shoulder,mul(unit(reach),clamp(distance,Math.abs(upper-lower)+.001,upper+lower-.001)));
  const preparation=n=>n?n.pitch-n.backswing:0;
  const pitch=mix(mix(preparation(prev),preparation(next),travel),near.pitch,strike);
  const yaw=mix(prev?.yaw??0,next?.yaw??0,travel);
  const twist=mix(prev?.twist??0,next?.twist??0,travel);
  const frame=orientation(pitch,yaw,twist);
  const base=sub(wrist,rotate(frame,hand[0]));
  const joints=hand.map(p=>transform(frame,base,p));
  // Set the elbow plane during the preparation. At contact most of the
  // angular speed comes from the wrist. Adjust the redundant swivel to keep
  // wrist deviation within the model's asymmetric working range.
  const ready=ease((t-550)/420)*(next?1:1-travel);
  const lead=(prev?driveAt(t-prev.at+32):0)+(next?driveAt(t-next.at+32):0);
  let swivel=ready*(.34+.085*lead);
  let e=elbow(shoulder,wrist,sign,swivel);
  let angles=jointAngles(shoulder,e,joints,sign);
  for(let n=0;n<6;n++){
    const delta=clamp(angles.deviation,-.68,.325)-angles.deviation;
    if(Math.abs(delta)<.0001)break;
    swivel+=clamp(delta,-.18,.18);
    e=elbow(shoulder,wrist,sign,swivel);
    angles=jointAngles(shoulder,e,joints,sign);
  }
  return {side,sign,shoulder,elbow:e,joints,base,...shaft(frame,base),
    angles};
}

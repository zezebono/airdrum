import test from 'node:test';
import assert from 'node:assert/strict';
import {add,sub,project,inverseRotate,dot,clamp,TIP,BUTT} from '../app/hand-frame.mjs';
import {Grip,observeHand} from '../app/grip3d.mjs';
import {Hands,makePads} from '../app/motion.mjs';
import {upper,lower,fists} from '../app/lab/anatomy.mjs';
import {pattern,pose,simulate,stickErrors} from '../app/lab/simulation.mjs';

const len=v=>Math.hypot(...v);
const near=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const same=(a,b)=>near(len(sub(a,b)),0);
const local=(p,world)=>inverseRotate(p.frame,sub(world,p.origin));
const degrees=180/Math.PI;
const start=pose(pattern(),0).arms;

// A perspective camera sees the whole fist turning about a fixed wrist.
function observe(arm,pitch=0){
  const wrist=arm.joints[0],c=Math.cos(pitch/degrees),s=Math.sin(pitch/degrees);
  const points=[],metric=[];
  for(const j of arm.joints){
    const [x,a,b]=sub(j,wrist),y=c*a-s*b,z=s*a+c*b;
    const [u,v]=project(add(wrist,[x,y,z]));
    points.push({x:1-u/960,y:v/540});
    metric.push({x:-x,y,z});
  }
  return observeHand(points,metric,16/9,arm.side);
}
function bind(arm){
  const grip=new Grip(),obs=observe(arm);
  let first;
  for(let t=0;t<=400;t+=20)first=grip.update(obs,t);
  assert.ok(first.held && first.fist.length===21);
  return {grip,first,obs};
}
test('calibration discards an early depth outlier and still requires a complete stable hold',()=>{
  const g=new Grip(),obs=observe(start[0]);
  g.update({...obs,basis:observe(start[0],33).basis},0);
  for(let t=20;t<380;t+=20){
    // The first few depth estimates gradually settle as the detector locks.
    const pitch=Math.max(0,22-t/4);
    assert.equal(g.update({...obs,basis:observe(start[0],pitch).basis},t).held,false);
  }
  assert.equal(g.update(obs,380).held,true);
});
test('translation, thumb extension and a depth flip cannot steer the calibrated shaft',()=>{
  for(const arm of start){
    const {grip,first,obs}=bind(arm);
    const glitch=observe(arm,87).basis;
    for(let i=1;i<=15;i++){
      const dx=i*5,dy=i*7;
      const joints=obs.joints.map(([x,y,z],j)=>[x+dx,y+dy-(j===4?46:0),z]);
      const p=grip.update({...obs,joints,basis:i%2?glitch:obs.basis,
        gx:obs.gx+dx,gy:obs.gy+dy-46*.44*.43},400+i*20);
      same(p.axis,first.axis);near(p.gx,first.gx+dx);near(p.gy,first.gy+dy);
      near(len(sub(p.tip,p.butt)),.406);
    }
  }
});
test('slow wrist arcs move hand and shaft together, with no finger or socket slip',()=>{
  for(const arm of start){
    const {grip,first}=bind(arm);
    for(let pitch=2;pitch<=70;pitch+=2){
      const p=grip.update(observe(arm,pitch),400+pitch*10);
      const actual=Math.atan2(-p.axis[2],-p.axis[1])*degrees;
      near(actual,pitch,6);
      same(local(p,p.tip),[0,-TIP,0]);
      same(local(p,p.butt),[0,-BUTT,0]);
      p.fist.forEach((j,i)=>same(local(p,j),local(first,first.fist[i])));
    }
  }
});
test('a fast turn settles when confirmed and cannot continue through lost tracking',()=>{
  const {grip}=bind(start[0]),turned=observe(start[0],36);
  const p=grip.update(turned,420),q=grip.update(turned,440);
  const pitch=h=>Math.atan2(-h.axis[2],-h.axis[1])*degrees;
  assert.ok(pitch(p)>10 && pitch(p)<25);
  near(pitch(q),36,2);
  const previous=grip.update(observe(start[0],72),460);
  grip.lost(580);
  const after=grip.update(observe(start[0],0),600);
  same(after.axis,previous.axis);
  assert.ok(after.resetStroke);
});
test('duplicating one fist and flipping handedness after a gap cannot swap the two sockets',()=>{
  const hands=new Hands(),pads=makePads(),[l,r]=start.map(a=>observe(a));
  for(let t=0;t<=400;t+=20)hands.step([l,r],t,pads);
  const pair=hands.step([{...l,gx:l.gx+22,side:r.side},l],420,pads);
  assert.equal(pair.filter(p=>p.held).length,1);
  assert.equal(pair[1].gripSide,1);
  hands.step([],520,pads);
  const returned=hands.step([{...r,side:l.side},{...l,side:r.side}],540,pads);
  assert.deepEqual(returned.map(h=>h.gripSide),[-1,1]);
  assert.ok(returned.every(h=>!h.hit));
});
test('the rendered chain preserves both bone lengths and every local finger joint throughout the beat',()=>{
  for(const seed of [697,9018,1251,36004,773,4716]){
    const s=pattern(seed,[92,108,126][seed%3]);
    let previous=[];
    for(let t=0;t<s.duration;t+=1000/60){
      const {arms}=pose(s,t);
      for(const [k,a] of arms.entries()){
        near(len(sub(a.shoulder,a.elbow)),upper);
        near(len(sub(a.joints[0],a.elbow)),lower);
        near(len(sub(a.tip,a.butt)),.406);
        a.joints.forEach((p,i)=>same(local(a,p),fists[k][i]));
        const {shoulder,elbow,flex,deviation,twist}=a.angles;
        assert.ok(shoulder>0 && shoulder<1.4 && elbow>0 && elbow<2.53);
        assert.ok(flex*degrees>=-50 && flex*degrees<=70);
        assert.ok(deviation*degrees>=-40 && deviation*degrees<=20);
        assert.ok(Math.abs(twist)*degrees<90);
        if(previous[k]){
          assert.ok(Math.acos(clamp(dot(previous[k].axis,a.axis),-1,1))*degrees<22);
          assert.ok(len(sub(previous[k].elbow,a.elbow))<.08);
        }
      }
      previous=arms;
    }
  }
});
test('the angle score uses only connected grips and compares with the same time and side',()=>{
  const s=pattern(5318),run=simulate(s,{fps:30,noise:1});
  const {current,original}=stickErrors(s,run.frames);
  assert.equal(current.total,run.frames.length*2);
  assert.ok(current.count>current.total*.9 && current.count<current.total);
  assert.ok(current.mean<4 && current.p95<9 && current.mean<original.mean);
  const empty=stickErrors(s,[{t:0,current:[],original:[]}]);
  assert.deepEqual(empty.current,{count:0,total:2,mean:null,p95:null});
});

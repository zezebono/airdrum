import test from 'node:test';
import assert from 'node:assert/strict';
import {pattern,pose,planes,simulate,compare,stats} from '../app/lab/simulation.mjs';
import {elbow} from '../app/lab/drummer.mjs';
import {project,add,sub,mul,BUTT,observeHand,readyPose,Grip} from '../app/grip3d.mjs';
import {Stick,makePads} from '../app/motion.mjs';

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,x+' vs '+y);
function observe(arm){
  const points=arm.joints.map(p=>{
    const [x,y]=project(p);return {x:1-x/960,y:y/540};
  });
  const metric=arm.joints.map(j=>{const [x,y,z]=sub(j,arm.base);return {x:-x,y,z}});
  return observeHand(points,metric,16/9,arm.side);
}
test('both thumbs above the curled fingers lock to a vertical shaft, even across one dropped frame',()=>{
  for(const arm of pose(pattern(),0).arms){
    const obs=observe(arm),grip=new Grip();
    assert.equal(readyPose(obs),'');
    assert.equal(readyPose({...obs,gy:40}),'가이드 안으로');
    const inverted=arm.joints.map(([x,y,z])=>[x,2*arm.base[1]-y,z]);
    assert.equal(readyPose(observe({...arm,joints:inverted})),'엄지를 위로');
    const [gx,gy]=project(arm.base);
    assert.ok(Math.hypot(gx-obs.gx,gy-obs.gy)<6);
    let stick;
    for(let t=0;t<=380;t+=20){
      if(t===220){grip.lost(t);continue}
      stick=grip.update(obs,t);
      if(t<360)assert.ok(!stick.held);
    }
    assert.ok(stick.held);
    near(stick.x,stick.gx);
    assert.ok(stick.gy-stick.y>120);
    grip.lost(2000);
    assert.ok(!grip.update(obs,2040).held);
  }
});
test('turning a fist or moving across the frame during setup cannot bind a stick',()=>{
  const arm=pose(pattern(),0).arms[0];
  const obs=observe(arm),grip=new Grip();
  for(let t=0;t<800;t+=20){
    assert.ok(!grip.update({...obs,gx:200+t*.25},t).held);
  }
  for(let t=800;t<1400;t+=20){
    assert.ok(!grip.update({...obs,closed:false},t).held);
  }
});
test('ongoing downward grip travel cannot turn an angle glitch into a double hit',()=>{
  const s=new Stick();
  const events=[248,270,296,243,297,304,247,290].map((y,i)=>
    s.step({x:150,y,gy:[255,265,279,298,329,337,315,331][i]},i*33,makePads()));
  assert.deepEqual(events.map((v,i)=>v.hit&&i).filter(Boolean),[2,7]);
});
test('the avatar has rigid sticks and fixed arm lengths and actually touches the intended drum',()=>{
  const s=pattern(473,126);
  assert.deepEqual(pattern(473,126),s);
  assert.notDeepEqual(pattern(474,126).truth,s.truth);
  for(const hit of s.truth.filter(n=>n.id!=='kick')){
    const arm=pose(s,hit.at).arms.find(a=>a.side===hit.side);
    const pad=planes.find(p=>p.id===hit.id);
    near(arm.tip[1],pad.center[1]);
    assert.ok(Math.hypot(...sub(arm.tip,pad.center))<pad.radius);
    near(Math.hypot(...sub(arm.tip,add(arm.base,mul(arm.axis,BUTT)))),.406);
    for(const dt of [-10,10]){
      assert.ok(pose(s,hit.at+dt).arms.find(a=>a.side===hit.side).tip[1]<arm.tip[1]);
    }
    const a=[-.22*arm.sign,-.10,1.94],b=arm.joints[0],e=elbow(a,b,arm.sign);
    near(Math.hypot(...sub(a,e)),.343);near(Math.hypot(...sub(b,e)),.309);
  }
});
test('the scorer reports early and late errors, wrong instruments, misses and duplicate hits separately',()=>{
  const a={side:'Left',id:'hat',at:700},b={side:'Right',id:'tom',at:700};
  const rows=compare([a,b,{...a,at:999}],[{...a,trigger:682},{...a,trigger:731},{...b,id:'snare',trigger:701}]);
  assert.deepEqual(stats(rows),{ok:1,total:3,wrong:1,miss:1,extra:1,mae:18,p95:18});
  assert.equal(rows.find(r=>r.kind==='ok').delta,-18);
  assert.equal(stats(compare([a],[{...a,at:700,trigger:791}])).miss,1);
  assert.equal(stats(compare([],[])).mae,null);
});
for(const fps of [30,60])test(fps+' fps · held-out simulated patterns use the actual tracker and strike engine',()=>{
  const before=[],current=[],kicks=[];
  for(const seed of [184,962,3569,8009,75121,520512]){
    const s=pattern(seed,[92,108,126][seed%3]);
    const r=simulate(s,{fps,noise:1});
    const sticks=rows=>rows.filter(e=>(e.ref||e.event).id!=='kick');
    const rows=compare(s.truth,r.events.current);
    kicks.push(...rows.filter(e=>(e.ref||e.event).id==='kick'));
    current.push(...sticks(rows));
    before.push(...sticks(compare(s.truth,r.events.original)));
    assert.ok(r.frames.every(f=>!f.current.some(p=>p.held)||f.t>=360));
  }
  const a=stats(current),b=stats(before);
  assert.ok(a.ok/a.total>.90 && a.extra/a.total<.025,JSON.stringify(a));
  assert.ok(a.p95<50 && a.mae<b.mae,JSON.stringify([a,b]));
  assert.equal(stats(kicks).ok,stats(kicks).total);
});

test('a missing hand followed by a different or displaced hand cannot bridge a strike',()=>{
  const arm=pose(pattern(),0).arms[0];
  const start=observe(arm);
  for(const next of [{...start,gx:680,gy:335},{...start,side:'Other',gy:331}]){
    const g=new Grip();
    for(let t=0;t<=400;t+=20)g.update(start,t);
    g.lost(430);
    const p=g.update(next,460);
    assert.ok(p.resetStroke);
  }
});
test('hand tracking cannot consult the original notes when recovering motion',()=>{
  const song=pattern(450);
  const a=simulate(song);
  const b=simulate({...song,truth:[]});
  assert.deepEqual(b.events,a.events);
  assert.ok(a.events.current.length>20);
});

test('live hits start immediately and offline comparison can schedule each instrument at a distinct time',async()=>{
  const {Drums}=await import('../app/sound.mjs');
  const engine=new Drums(),starts=[];
  const ctx={
    createBufferSource:()=>({playbackRate:{},connect(node){return node},start(time){starts.push(time)}}),
    createGain:()=>({gain:{},connect(){return this}})
  };
  engine.ctx=ctx;
  engine.play('hat');
  engine.play('snare',.7,2.011);
  engine.play('tom',.6,2.021);
  assert.deepEqual(starts,[0,2.011,2.021]);
});

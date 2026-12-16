import test from 'node:test';
import assert from 'node:assert/strict';
import {Stick, Hands, Pedal, makePads, kit} from '../app/motion.mjs';

const pads=makePads();
function play(points,dt=16.67,settings={}) {
  const s=new Stick();
  return points.map(([x,y],i)=>s.step({x,y},i*dt,pads,settings)).map(p=>p.hit).filter(Boolean);
}
for(const fps of [30,60]) {
  const dt=1000/fps;
  test(fps+' fps, each downstroke hits the right pad just once',()=>{
    for(const p of pads){
      const hits=play([-52,-35,-22,-9,6,19,27,18,10,-1,2].map(y=>[p.x,p.y+y]),dt);
      assert.deepEqual(hits.map(h=>h.id),[p.id]);
      assert.ok(hits[0].at>3*dt && hits[0].at<4*dt);
    }
  });
  test(fps+' fps, lateral or diagonal transfer through two strike lines stays silent',()=>{
    const move=Array.from({length:9},(_,i)=>[140+i*30,230+i*19]);
    assert.deepEqual(play(move,dt),[]);
    assert.deepEqual(play(move,dt,{lead:20}),[]);
    assert.deepEqual(play(move.reverse(),dt),[]);
    assert.deepEqual(play(move.map(([x])=>[x,277]),dt),[]);
  });
  test(fps+' fps, move then hit without resting',()=>{
    const seq=[[144,237],[190,246],[235,256],[280,264],[320,273],[355,275],[360,306],[363,346],[365,384]];
    assert.deepEqual(play(seq,dt).map(p=>p.id),['snare']);
  });
  test(fps+' fps, fast repeats require lift, not timeout',()=>{
    const seq=[210,245,285,300,278,280,255,238,274,290,301];
    assert.deepEqual(play(seq.map(y=>[140,y]),dt).map(p=>p.id),['hat','hat']);
  });
}
test('slow lowering, tremor, lifting and a first observation below line are silent',()=>{
  for (const seq of [[280,276,275,285],[330,298,260,243],Array.from({length:40},(_,i)=>236+i*2)]) {
    assert.deepEqual(play(seq.map(y=>[150,y])),[]);
  }
});
test('early trigger is optional, bounded and never followed by a second hit',()=>{
  const path=[220,239,259,273,287,300].map(y=>[146,y]);
  const early=play(path,16,{lead:16});
  assert.equal(early.length,1);
  assert.ok(early[0].predicted && early[0].at-48<=16);
  assert.equal(play(path.slice(0,4),16).length,0);
  assert.equal(play(path.slice(2,4),16,{lead:20}).length,0);
  assert.equal(play(path.map(([x,y])=>[x+90,y]),16,{lead:20})[0].predicted,false);
});
test('hand loss, tracking gaps and overlapping hands reset both trajectories',()=>{
  const h=new Hands();
  for(const t of [0,20,40]) h.step([{x:145,y:231}],t,pads);
  h.step([],60,pads);
  assert.ok(!h.step([{x:146,y:290}],80,pads)[0].hit);
  h.step([{x:146,y:240}],100,pads);
  assert.ok(!h.step([{x:146,y:290}],220,pads)[0].hit);
  h.step([{x:146,y:240}],240,pads);
  const crossed=h.step([{x:145,y:289},{x:147,y:289}],260,pads);
  assert.ok(crossed.every(x=>x.state==='겹침' && !x.hit));
  assert.ok(!h.step([{x:145,y:299}],280,pads)[0].hit);
});
test('simultaneous hands remain independent if model swaps order',()=>{
  const h=new Hands();
  h.step([{x:150,y:230},{x:363,y:321}],0,pads);
  const result=h.step([{x:366,y:377},{x:151,y:282}],24,pads);
  assert.deepEqual(result.map(p=>p.hit.id),['snare','hat']);
});
test('toe lift, press, hold, release and occlusion',()=>{
  const p=new Pedal();
  function pose(lift) {
    const a=[];
    [26,28,30,32].forEach((id,i)=>a[id]={x:0.6,visibility:1,y:[0.55,0.8,0.85,0.88-lift][i]});
    return a;
  }
  const motion=[...Array(11).fill(0),0.04,0.06,0.05,0.0,0,0,0.01,0.05,null,0,0];
  const kicks=motion.map((v,i)=>p.step(v===null?null:pose(v),i*50,'right')).filter(x=>x.hit);
  assert.equal(kicks.length,1);
  assert.equal(kicks[0].hit.id,kit[4].id);
});

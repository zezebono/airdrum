import test from 'node:test';
import assert from 'node:assert/strict';
import {Grip,palmBasis,observeHand,project,lift,add,mul,sub,dot,TIP,BUTT,F} from '../app/grip3d.mjs';
import {Hands,makePads} from '../app/motion.mjs';

const identity=[[1,0,0],[0,1,0],[0,0,1]];
function hand(angle=0,gx=260,gy=260,depth=1.22,closed=true) {
  const c=Math.cos(angle),s=Math.sin(angle);
  return {gx,gy,depth,closed,basis:[[1,0,0],[0,c,s],[0,-s,c]],side:gx<480?'Left':'Right',joints:[]};
}
function settle(update,ms=400) {
  let result;
  for(let t=0;t<=ms;t+=20)result=update(t);
  return result;
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6, x+' vs '+y);
test('pinch is fixed on the same source pixels for near and far poses',()=>{
  const rig=new Grip();
  const atRest=settle(t=>rig.update(hand(),t));
  const near=rig.update(hand(0,260,260,.74),435);
  const far=rig.update(hand(0,260,260,1.86),470);
  for(const p of [atRest,near,far]){
    const [u,v]=project(p.origin);
    close(u,260);close(v,260);
    const tip=add(p.origin,mul(p.axis,TIP)),butt=add(p.origin,mul(p.axis,BUTT));
    close(Math.hypot(...sub(tip,butt)),.406);
    close(project(tip)[0],p.x);close(project(tip)[1],p.y);
  }
  for(const p of [atRest,near,far])close(p.x,p.gx);
  assert.ok(near.y<atRest.y && far.y>near.y);
  assert.ok(Math.abs(near.y-far.y)<8);
});
test('straight fingers never arm, and closing alone cannot trigger an impact',()=>{
  const engine=new Hands();
  settle(t=>{
    const [p]=engine.step([hand(0,340,348,1,false)],t,makePads());
    assert.equal(p.held,false);
    assert.ok(!p.hit);
  },600);
  const result=settle(t=>{
    const [p]=engine.step([hand(0,340,348,1,true)],620+t,makePads());
    assert.ok(!p.hit);
    return p;
  });
  assert.equal(result.held,true);
});
test('a vertical wrist rotation hits once even when palm center stays still',()=>{
  const engine=new Hands();
  const step=(theta,t)=>engine.step([hand(theta,100,250)],t,makePads())[0];
  const up=settle(t=>step(0,t));
  assert.ok(up.held && up.y<252);
  const seq=[.11,.24,.35,.50,.66,.70,.79,.61,.45,.20,0].map((a,i)=>step(a,420+i*20));
  assert.deepEqual(seq.filter(p=>p.hit).map(p=>p.hit.id),['hat']);
  assert.ok(seq.every(p=>p.gx===100&&p.gy===250));
});
test('lateral yaw changes aim with the wrist while the grip stays still',()=>{
  const grip=new Grip();
  const p=settle(t=>grip.update(hand(),t));
  const a=.44,c=Math.cos(a),s=Math.sin(a);
  const yaw={...hand(),basis:[[c,0,-s],[0,1,0],[s,0,c]]};
  let q=grip.update(yaw,430);
  for(let i=1;i<=5;i++)q=grip.update(yaw,430+i*25);
  assert.ok(q.x<p.x-20);close(p.gx,q.gx);
});
test('hands keep independent neutral poses across order changes and brief losses',()=>{
  const engine=new Hands();
  const left=hand(0,185),right=hand(.25,775);
  const result=settle(t=>engine.step([left,right],t,makePads()));
  const swapped=engine.step([right,left],425,makePads());
  close(swapped[0].x,775);close(swapped[1].x,185);
  assert.ok(swapped[0].y<right.gy && swapped[1].y<left.gy);
  close(swapped[0].x,result[1].x);close(swapped[1].x,result[0].x);
  engine.step([],450,makePads());
  const restored=engine.step([hand(.7,185),right],520,makePads());
  assert.ok(restored.every(p=>p.held&&!p.hit));
  engine.reset(true);
  assert.ok(engine.step([left,right],580,makePads()).every(p=>!p.held&&!p.hit));
});
test('palms yield an orthonormal basis or no observation on collapsed points',()=>{
  const model=Array.from({length:21},()=>[0,0,0]);
  assert.equal(palmBasis(model),null);
  for(const [i,x] of [[5,-.03],[9,-.01],[13,.01],[17,.03]])model[i]=[x,-.08,.023];
  const basis=palmBasis(model);
  for(let a=0;a<3;a++)for(let b=0;b<3;b++)close(dot(basis[a],basis[b]),identity[a][b]);
  assert.equal(observeHand([],null,16/9,'Left'),null);
  const point=lift(183,155,1.44);
  close(project(point)[0],183);close(project(point)[1],155);
});
test('image crop, scale, mirrored pinch and finger curl are recovered from the 3D input',()=>{
  const raw=Array.from({length:21},()=>[0,0,0]);
  for(const [i,x] of [[1,-.05],[5,-.03],[9,-.01],[13,.01],[17,.03]]){
    for(let j=0;j<4;j++)raw[i+j]=[x,-.07-j*.022,0];
  }
  const origin=[.12,0,1.2];
  const observe=()=>{
    const points=raw.map(p=>({x:.5-F*(p[0]+origin[0])/1.2/960,y:.5+F*p[1]/1.2/540}));
    return observeHand(points,raw.map(([x,y,z])=>({x:-x,y,z})),16/9,'Right');
  };
  const initial=observe();
  assert.ok(!initial.closed && initial.gx>480);close(initial.depth,1.2);
  for(const i of [5,9,13,17]){
    raw[i+2][1]=-.07;
    raw[i+3][1]=-.05;
    raw[i+2][2]=-.018;
  }
  assert.ok(observe().closed);
});

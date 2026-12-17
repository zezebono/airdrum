import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Hands,makePads} from '../app/motion.mjs';
import {compare,pattern,stats} from '../app/lab/simulation.mjs';

// Only synthetic RGB frames of the lab drummer, with sticks and kit hidden.
// CPU HandLandmarker, 960x540, 30 fps. Each row contains that frame's
// observations in detector order. Only fields read by the motion code are
// retained. Coordinates have 3 decimals, depth and basis have 5.
const data=JSON.parse(readFileSync(new URL('./synthetic-hands.json',import.meta.url)));
function unpack([gx,gy,depth,right,closed,y0,y3,y4,x5,y5,y13,x17,y17,...axes]){
  const joints=Array(21);
  joints[0]=[0,y0];joints[3]=[0,y3];joints[4]=[0,y4];
  joints[5]=[x5,y5];joints[13]=[0,y13];joints[17]=[x17,y17];
  const basis=[axes.slice(0,3),axes.slice(3,6),axes.slice(6)];
  return {gx,gy,depth,side:right?'Right':'Left',closed:!!closed,joints,basis};
}

function replay(frames){
  const hands=new Hands(),pads=makePads(),events=[];
  for(const [i,row] of frames.entries()){
    const t=i*1000/30;
    const result=hands.step(row.map(unpack),t,pads);
    assert.equal(result.length,row.length);
    for(const p of result)if(p.hit){
      if(p.hit.recovered){
        assert.equal(p.hit.at,t);
        assert.ok(!p.hit.predicted && p.hit.velocity>=.32 && p.hit.velocity<=1);
      }
      // Score the observed frame, never a backdated line crossing.
      events.push({...p.hit,side:p.gx<480?'Left':'Right',trigger:t});
    }
  }
  return events;
}

test('100 RGB strikes retain timing and instrument identity across pose loss',()=>{
  const rows=[2702,5643].flatMap(seed=>{
    const events=replay(data[seed]);
    const truth=pattern(seed,108).truth.filter(h=>h.id!=='kick');
    return compare(truth,events);
  });
  const r=stats(rows);
  assert.equal(r.total,100);
  assert.ok(r.ok>=98,JSON.stringify(r));
  assert.equal(r.extra+r.wrong,0);
  assert.ok(r.mae<=24.7 && r.p95<=46,JSON.stringify(r));
  for(const id of ['hat','tom','crash']){
    assert.ok(rows.filter(r=>r.ref.id===id).every(r=>r.kind==='ok'));
  }
});

test('horizontal, diagonal and vertical arm transfers without wrist strikes stay silent',()=>{
  for(const seed of [9870,9871])assert.deepEqual(replay(data[seed]),[]);
});

test('a missing observation never fires and a recovered strike needs no next frame',()=>{
  const frames=data[2702],events=replay(frames);
  const index=e=>Math.round(e.trigger*30/1000);
  const first=events.find(e=>e.recovered && !frames[index(e)-1]
    .some(h=>(h[0]<480)===(e.side==='Left')));
  assert.ok(first);
  const i=index(first);
  const prefix=frames.slice(0,i);
  assert.deepEqual(replay([...prefix,[],[]]),replay(prefix));
  assert.ok(replay([...prefix,frames[i]]).some(e=>e.trigger===first.trigger && e.id===first.id));
  const late=replay([...prefix,[],[],[],[],[],frames[i]]);
  assert.deepEqual(late,replay(prefix));
});

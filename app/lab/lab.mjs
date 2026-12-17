import {Drums} from '../sound.mjs';
import {project,add,mul,BUTT,TIP} from '../grip3d.mjs';
import {kit} from '../motion.mjs';
import {pattern,pose,simulate,compare,stats,recorder,planes,stickErrors} from './simulation.mjs';
import {createScene} from './drummer.mjs';

const el=id=>document.getElementById(id);
const ink={ok:'#cbf976',wrong:'#ffce65',miss:'#ff8c77',extra:'#bd9fff',original:'#ff95db',current:'#82ebff'};
const name=id=>kit.find(p=>p.id===id)?.label||'—';
const opts=()=>({fps:+el('fps').value,noise:+el('noise').value});
const padNames={Left:'왼쪽',Right:'오른쪽',Foot:'발'};
const short=t=>(t/1000).toFixed(2);
const ms=v=>v==null?'—':v.toFixed(1)+' ms';
const sound=new Drums();sound.volume(.43);
const c=el('overlay').getContext('2d'),chart=el('chart').getContext('2d');
c.scale(2,2);c.lineCap='round';
let view;
try{view=createScene(el('model'))}catch(error){
  console.warn(error);el('fallback').hidden=false;el('vision').disabled=true;el('angle').disabled=true;
}
const screen=p=>view?view.project(p):project(p);
let song,run,results,seed=2701,cursor=0,playing=false,lastTime=0,raf,videoMode=false,pending=false;
let testing=false,abortVision=null;
let scheduled=[];
function silence(){
  for(const voice of scheduled)voice.stop();
  scheduled=[];
}
// Only the lab has prerecorded beats. Schedule those on the Web Audio clock
// so two distinct hits never collapse onto the same animation frame.
function schedule(){
  silence();
  const audio=el('audio').value;
  if(!playing || audio==='mute' || !sound.ctx)return;
  const notes=audio==='ref'?results.truth:run.events[audio];
  const now=sound.ctx.currentTime,rate=+el('rate').value;
  for(const hit of notes){
    const at=hit.trigger??hit.at;
    if(at>cursor)scheduled.push(sound.play(hit.id,hit.velocity,now+(at-cursor)/rate/1000));
  }
}
function line(a,b,color,w,dashes=[]){
  c.beginPath();c.moveTo(...a);c.lineTo(...b);c.strokeStyle=color;c.lineWidth=w;
  c.setLineDash(dashes);c.stroke();c.setLineDash([]);
}
function circle(x,y,r,color){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.lineWidth=2.4;c.strokeStyle=color;c.stroke();
}
const axes=['shoulder','elbow','flex','deviation','twist'];
const jointCells=['왼팔','오른팔'].map(label=>{
  const row=el('jointValues').insertRow();
  row.insertCell().textContent=label;
  return axes.map(()=>row.insertCell());
});
function drawJoints(body,angle){
  el('joints').hidden=!el('bones').checked;
  if(el('joints').hidden)return;
  for(const [k,arm] of body.arms.entries()){
    axes.forEach((key,i)=>{
      const value=Math.round(arm.angles[key]*180/Math.PI)+'°';
      const cell=jointCells[k][i];
      if(cell.textContent!==value)cell.textContent=value;
    });
    const close=angle>=2;
    if(close && angle!==k+2)continue;
    const color='#d4ff8c',dark='#091317bc';
    const link=(p,q,w)=>{
      line(p,q,dark,w+2.3);line(p,q,color,w);
    };
    const node=(p,r)=>{
      c.fillStyle=dark;c.beginPath();c.arc(...p,r,0,2*Math.PI);c.fill();
      circle(...p,r,color);
    };
    const [shoulder,elbow]=[arm.shoulder,arm.elbow].map(screen);
    const hand=arm.joints.map(screen);
    link(shoulder,elbow,2.6);link(elbow,hand[0],2.6);
    if(close){
      for(let i=1;i<21;i++)link(hand[i%4===1?0:i-1],hand[i],1.3);
      for(const p of hand.slice(1))node(p,2.7);
    }else link(hand[0],hand[9],1.7);
    for(const p of [shoulder,elbow,hand[0]])node(p,close?7:5);
  }
}
function draw(t){
  const choice=el('modelChoice').value,angle=+el('angle').value;
  const frame=run.frames.findLast(f=>f.t<=t);
  // Compare two poses at the same instant, including when seeking slowly.
  const time=choice==='none'||!frame?t:frame.t;
  const body=pose(song,time);
  view?.draw(song,body,time,angle);
  c.clearRect(0,0,960,540);
  if(!view){
    for(const p of planes)line([p.x-p.r,p.y],[p.x+p.r,p.y],p.color,5);
    for(const a of body.arms){
      for(const pt of a.joints)circle(...screen(pt),4,'#d79976');
      line(screen(add(a.base,mul(a.axis,BUTT))),screen(a.tip),'#ffdaac',8);
    }
  }
  drawJoints(body,angle);
  if(choice!=='none' && frame){
    const color=ink[choice];
    for(const p of frame[choice]){
      if(!p.held || (angle>=2 && p.side!==body.arms[angle-2].side))continue;
      const start=screen(add(p.origin,mul(p.axis,BUTT)));
      const end=screen(add(p.origin,mul(p.axis,TIP)));
      line(start,end,'#041723a0',5,[8,6]);line(start,end,color,2.7,[8,6]);
      circle(...end,7,color);
    }
  }
  if(+el('angle').value===0){
    c.textAlign='center';c.font='bold 14px sans-serif';
    for(const pad of kit){
      const y=pad.id==='kick'?496:pad.y+(pad.y<300?48:65);
      const heard=song.truth.some(n=>n.id===pad.id&&n.at<=t&&t-n.at<135);
      c.fillStyle=heard?pad.color:'#101621e8';c.beginPath();c.roundRect(pad.x-37,y-14,74,27,8);c.fill();
      c.fillStyle=heard?'#0d1520':pad.color;c.fillText(pad.label,pad.x,y+5);
    }
  }
  el('seek').value=t;
  el('seek').style.setProperty('--val',100*t/song.duration+'%');
  el('time').textContent=short(t)+' / '+short(song.duration);
  timeline();
}
function timeline(){
  const w=chart.canvas.width,x=t=>164+t/song.duration*(w-182);
  chart.clearRect(0,0,w,192);
  for(const [i,key] of ['ref','current','original'].entries()){
    const y=12+i*64;
    chart.fillStyle=['#ffdaac',ink.current,ink.original][i];
    chart.font='600 26px sans-serif';chart.fillText(['기준','고정 그립','이전 그립'][i],0,y+29);
    chart.fillStyle='#262e36';chart.fillRect(164,y,w-180,40);
    for(let j=0;j<32;j++){
      chart.fillStyle=j%4?'#36414c':'#546273';
      chart.fillRect(x(1040+j*song.step),y,2,40);
    }
    const rows=i?results[key]:results.truth.map(ref=>({ref,t:ref.at}));
    for(const row of rows){
      const event=row.event||row.ref;
      const pos=x(row.event?.trigger??row.t);
      const h=event.side==='Foot'?30:event.side==='Right'?16:2;
      chart.fillStyle=i?ink[row.kind]:'#ffdaac';
      chart.fillRect(pos-4,y+h,8,h===30?8:12);
    }
  }
  chart.fillStyle='white';chart.fillRect(x(cursor)-2,0,4,192);
}
function seek(t){
  cursor=Math.max(0,Math.min(song.duration,t));lastTime=performance.now();draw(cursor);
  schedule();
  const key=el('modelChoice').value==='original'?'original':'current';
  const closest=results[key].reduce((a,b)=>Math.abs(b.t-cursor)<Math.abs(a.t-cursor)?b:a);
  const hit=closest.ref||closest.event;
  const timing=closest.delta===null?{miss:'누락',extra:'추가 타격'}[closest.kind]:
    (closest.kind==='wrong'?name(closest.event.id)+' 오인 · ':'')+
    ms(Math.abs(closest.delta))+(closest.delta<0?' 빠름':' 늦음');
  el('detail').textContent=cursor<500?'표시를 누르면 해당 순간으로 이동해요':
    short(closest.t)+'초 · '+name(hit.id)+' · '+timing;
}
function pause(){
  playing=false;silence();cancelAnimationFrame(raf);el('play').textContent='▶ 연주';
  if(results)seek(cursor);
}
function tick(now){
  if(!playing)return;
  const t=Math.min(song.duration,cursor+Math.max(0,now-lastTime)*+el('rate').value);
  lastTime=now;
  cursor=t;draw(t);
  if(t>=song.duration){
    if(el('loop').checked){cursor=0;schedule()}
    else {pause();return}
  }
  raf=requestAnimationFrame(tick);
}
async function start(){
  if(pending||testing)return;
  if(playing){pause();return}
  pending=true;
  try{
    if(el('audio').value!=='mute')await sound.enable();
    if(cursor>=song.duration)seek(0);
    if(!testing&&!document.hidden){
      playing=true;el('play').textContent='Ⅱ 멈춤';
      el('detail').textContent='멈추면 가장 가까운 타격의 오차가 표시돼요';
      lastTime=performance.now();schedule();raf=requestAnimationFrame(tick);
    }
  }finally{pending=false}
}
function table(a,b,angles){
  const table=document.createElement('table');
  function row(values,tag='td'){
    const tr=table.insertRow();
    for(const text of values){
      const cell=document.createElement(tag);cell.textContent=text;tr.appendChild(cell);
    }
  }
  row(['','고정 그립','이전 그립'],'th');
  const both=(label,get)=>row([label,get(a),get(b)]);
  both('일치',s=>s.ok+' / '+s.total);
  both('누락 · 오인 · 추가',s=>[s.miss,s.wrong,s.extra].join(' · '));
  both('평균 시간 오차',s=>ms(s.mae));
  both('95% 시간 오차',s=>ms(s.p95));
  if(angles){
    const data=[angles.current,angles.original];
    row(['평균 각도 오차',...data.map(d=>d.count?d.mean.toFixed(1)+'°':'—')]);
    row(['추적한 손',...data.map(d=>d.count+' / '+d.total)]);
  }
  return table;
}
function showErrors(){
  const key=el('modelChoice').value==='original'?'original':'current';
  const rows=results[key].filter(p=>p.kind!=='ok');
  el('estimated').hidden=el('modelChoice').value==='none';
  el('estimated').style.setProperty('--compare',ink[key]);
  el('errorTitle').textContent=(key==='current'?'고정 그립':'이전 그립')+' 판정 차이 '+rows.length+'건';
  el('misses').replaceChildren();
  for(const r of rows){
    const b=document.createElement('button');
    b.textContent=short(r.t)+'초 · '+padNames[(r.ref||r.event).side]+' · '+name(r.ref?.id)+' → '+
      name(r.event?.id)+' · '+({miss:'누락',extra:'추가',wrong:'오인'})[r.kind];
    b.onclick=()=>{if(!testing){pause();seek(r.t)}};
    el('misses').appendChild(b);
  }
}
function apply(input,video=false){
  run=input;videoMode=video;
  const truth=video?song.truth.filter(n=>n.id!=='kick'):song.truth;
  const rows=key=>compare(truth,run.events[key]);
  results={truth,current:rows('current'),original:rows('original')};
  el('scope').textContent=video?'3D 영상 · 손만':'모의 관절 · 손과 킥';
  el('scores').replaceChildren(table(stats(results.current),stats(results.original),stickErrors(song,run.frames)));
  el('scoreNote').textContent=(video?'영상에서 찾은 손만 판정합니다. 발은 제외했어요. ':
    '양손 관절 21개씩과 발 동작을 입력합니다. 영상 인식은 아래에서 따로 검사하세요. ')+
    '각도는 그립이 연결된 손만 비교해요. 매 프레임 양손을 따로 셉니다.';
  el('restore').hidden=!video;
  el('noise').disabled=video;
  el('batch').disabled=video;
  showErrors();
  seek(0);
}
function refresh(){
  pause();
  el('videoStatus').textContent='';el('summary').textContent='';
  song=pattern(seed,+el('bpm').value);
  el('take').textContent='NO. '+seed+'  /  '+song.bpm+' BPM';
  el('seek').max=Math.ceil(song.duration);
  apply(simulate(song,opts()));
}
el('play').onclick=start;
el('rewind').onclick=()=>seek(0);
el('new').onclick=()=>{seed=1000+Math.floor(Math.random()*8980);refresh()};
el('audio').onchange=async()=>{
  if(el('audio').value!=='mute')await sound.enable();
  schedule();
};
el('rate').onchange=schedule;
el('restore').onclick=refresh;
for(const key of ['bpm','fps','noise'])el(key).onchange=refresh;
el('seek').oninput=e=>seek(+e.target.value);
el('modelChoice').onchange=()=>{showErrors();seek(cursor)};
el('angle').onchange=el('bones').onchange=()=>draw(cursor);
el('chart').onclick=e=>{
  if(testing)return;
  const rect=e.target.getBoundingClientRect();
  const t=((e.clientX-rect.left)/rect.width*1860-164)/1678*song.duration;
  pause();seek(t);
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
window.addEventListener('pagehide',()=>{pause();abortVision?.()});
function busy(on){
  testing=on;
  if(on)pause();
  for(const key of ['seek','new','bpm','fps','noise','rewind','play','angle','bones','batch','modelChoice','restore','source','delegate']){
    el(key).disabled=on || (videoMode&&['batch','noise'].includes(key)) || (!view&&key==='angle');
  }
}
el('batch').onclick=async()=>{
  const a=[],b=[];
  busy(true);el('vision').disabled=true;
  try{
    for(let i=0;i<20;i++){
      el('summary').textContent='모의 관절 입력 검사 중 · '+(i+1)+' / 20';
      await new Promise(resolve=>setTimeout(resolve,0));
      const s=pattern(seed+i,song.bpm),r=simulate(s,opts());
      a.push(...compare(s.truth,r.events.current));b.push(...compare(s.truth,r.events.original));
    }
    el('summary').replaceChildren('패턴 '+seed+'–'+(seed+19)+' · 킥 포함',table(stats(a),stats(b)));
  }finally{busy(false);el('vision').disabled=!view}
};
// The second path is deliberately separate: only rasterized RGB frames reach
// the production worker. Exclude overlays, labels, live camera and kick data.
async function vision(){
  if(abortVision){abortVision();return}
  const status=el('videoStatus');
  busy(true);el('vision').textContent='검사 중단';el('summary').textContent='';
  el('angle').value='0';c.clearRect(0,0,960,540);
  status.textContent='손 인식기 준비 중…';
  const input=document.createElement('canvas');input.width=960;input.height=540;
  const ctx=input.getContext('2d',{alpha:false});
  ctx.setTransform(-1,0,0,1,960,0);
  const frames=recorder(),fps=opts().fps;
  let found=0,paired=0,held=0,worker,stop=false,fail;
  const coverage=[0,0],connected=[0,0];
  const bare=el('source').value==='bare';
  abortVision=()=>{stop=true;fail?.(new Error('cancel'))};
  const send=(data,transfer=[])=>new Promise((resolve,reject)=>{
    fail=reject;
    worker.onmessage=e=>e.data.error?reject(new Error(e.data.error)):resolve(e.data);
    worker.onerror=e=>reject(new Error(e.message));
    worker.postMessage(data,transfer);
  });
  try{
    // Match the live camera's GPU-first tracker with a CPU fallback.
    let delegate=el('delegate').value;
    const init=()=>{
      worker=new Worker(new URL('../tracker.mjs',import.meta.url),{type:'module'});
      return send({init:'hand',delegate});
    };
    try{await init()}catch(error){
      if(stop || delegate==='CPU')throw error;
      worker?.terminate();
      delegate='CPU';await init();
    }
    for(let i=0;i*1000/fps<=song.duration;i++){
      const t=i*1000/fps;
      const body=pose(song,t);
      view.draw(song,body,t,0,bare);
      if(i%6===0){
        c.clearRect(0,0,960,540);
        drawJoints(body,0);
      }
      ctx.drawImage(el('model'),0,0,960,540);
      const frame=await createImageBitmap(input);
      if(stop){frame.close();throw new Error('cancel')}
      const data=await send({t,frame,aspect:16/9},[frame]);
      data.frame.close();
      frames.step(data.hands,t,undefined,true);
      for(const arm of frames.frames.at(-1).current){
        const side=arm.side==='Left'?0:1;
        coverage[side]++;
        if(arm.held)connected[side]++;
      }
      if(data.hands.length>0)found++;
      if(data.hands.length===2)paired++;
      if(frames.frames.at(-1).current.some(p=>p.held))held++;
      if(i%6===0)status.textContent=delegate+' 정면 영상 분석 중 · '+Math.round(t/song.duration*100)+'%';
    }
    const count=frames.frames.length;
    apply(frames,true);
    status.textContent=delegate+' · '+(bare?'맨손':'악기 포함')+' '+count+'프레임 중 손 검출 '+found+' · 양손 '+paired+
      ' · 고정 그립 연결 '+held+'. 왼쪽과 오른쪽 검출은 각각 '+coverage.join(', ')+
      '프레임, 연결은 '+connected.join(', ')+'프레임입니다. 실제 사람의 검출률과 다를 수 있어요.';
  }catch(error){
    if(!stop)console.warn(error);
    status.textContent=stop?'검사를 중단했습니다.':'인식기 실행에 실패했습니다. 브라우저에서 WebAssembly를 허용해 주세요.';
    draw(cursor);
  }finally{
    worker?.terminate();abortVision=null;el('vision').textContent='영상 인식 검사';busy(false);
  }
}
el('vision').onclick=vision;
refresh();

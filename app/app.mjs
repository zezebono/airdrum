import {Hands,Pedal,makePads,kit,W,H,GAP} from './motion.mjs';
import {Camera} from './camera.mjs';
import {Drums} from './sound.mjs';
import {display,flash,setGuides} from './render.mjs';

const el=id=>document.getElementById(id);
const hands=new Hands(), pedal=new Pedal(), sound=new Drums();
let pads=makePads(), camera=null, history=[], played=0;
const opts={speed:340,lead:0};
const storageKey='airDrum.settings.v1';
let saved={};
try{saved=JSON.parse(localStorage.getItem(storageKey))||{}}catch{}
const sliders=['volume','offset','sensitivity','lead'];
function setControl(id){
  const input=el(id), value=Number(input.value);
  input.style.setProperty('--val',(100*(value-input.min)/(input.max-input.min))+'%');
  const result={volume:value+'%',offset:value===0?'기본':(value>0?'+':'')+value,
    sensitivity:String(value),lead:value?value+' ms':'꺼짐'};
  el(id+'Val').textContent=result[id];
  if(id==='volume') sound.volume(value/100);
  if(id==='offset') {pads=makePads(-value);hands.reset();display(pads)}
  if(id==='sensitivity') opts.speed=540-value*4;
  if(id==='lead') opts.lead=value;
  saved[id]=value;
  try{localStorage.setItem(storageKey,JSON.stringify(saved))}catch{}
}
for (const id of sliders) {
  if(Number.isFinite(saved[id]))el(id).value=saved[id];
  el(id).oninput=()=>setControl(id);
  setControl(id);
}
function pedalChange(){
  const enabled=el('pedal').value!=='off';
  pedal.reset();
  camera?.footEnabled(enabled);
  el('pedalState').textContent=enabled?'발끝과 뒤꿈치가 보이도록 앉아 주세요.':'발 추적을 끄면 손 인식에 집중할 수 있어요.';
}
el('pedal').onchange=pedalChange;
function regrip() {
  if(!guides)el('guides').click();
  hands.reset(true);
  display(pads);
  el('gripHint').hidden=!camera;
  el('handState').hidden=true;
}
el('bind').onclick=regrip;
let guides=true;
let fadeTimer;
function showTools(){
  const stage=el('stage');
  clearTimeout(fadeTimer);
  stage.classList.remove('clean');
  if(!guides && camera) fadeTimer=setTimeout(()=>{
    if(!guides && camera)stage.classList.add('clean');
  },1900);
}
el('stage').addEventListener('pointermove',showTools);
el('stage').addEventListener('pointerdown',showTools);
el('stage').addEventListener('focusin',showTools);
el('guides').onclick=()=>{
  guides=!guides;
  setGuides(guides);
  el('guides').textContent=guides?'가이드 숨기기':'가이드 표시';
  el('handState').hidden=true;
  showTools();
};
el('reset').onclick=()=>{
  for(const id of sliders) {el(id).value=el(id).defaultValue;setControl(id)}
  el('pedal').value='off';pedalChange();
};

const buttons={},timers={};
function play(hit,manual=false) {
  sound.play(hit.id,hit.velocity);
  const id=hit.id;
  const p=kit.find(p=>p.id===id);
  flash(id);
  buttons[id].classList.add('active');
  clearTimeout(timers[id]);
  timers[id]=setTimeout(()=>buttons[id].classList.remove('active'),135);
  if(!manual) played++;
  el('last').textContent=p.label+' · '+(manual?'미리 듣기':(hit.predicted?'예측 ':'타격 ')+played);
  el('last').style.color=p.color;
}
async function preview(p) {
  if(!sound.ctx || sound.ctx.state!=='running') await sound.enable();
  play({id:p.id,velocity:0.9},true);
}
for (const p of kit) {
  const b=buttons[p.id]=document.createElement('button');
  b.style.setProperty('--tint',p.color);
  b.innerHTML=p.label+' <kbd>'+p.key+'</kbd>';
  b.onclick=()=>preview(p);
  el('pads').appendChild(b);
}
window.addEventListener('keydown',e=>{
  if(e.repeat || e.altKey || e.ctrlKey || e.metaKey || el('guide').open ||
     ['INPUT','SELECT'].includes(e.target.tagName))return;
  if(e.code==='KeyR' && camera){regrip();return}
  if(e.code==='KeyG' && camera){el('guides').click();return}
  if(e.code==='Space' && e.target.tagName==='BUTTON' && e.target.matches(':focus-visible')) return;
  const p=kit.find(p=>e.code===(p.id==='kick'?'Space':'Key'+p.key));
  if(p) {e.preventDefault();preview(p)}
});
function fitStage(){
  const stage=el('stage'),video=el('video');
  const w=Math.min(stage.clientWidth,stage.clientHeight*W/H);
  video.style.width=w+'px';video.style.height=w*H/W+'px';
}
new ResizeObserver(fitStage).observe(el('stage'));
el('scene').onclick=event=>{
  const box=event.target.getBoundingClientRect(),s=Math.min(box.width/W,box.height/H);
  const x=(event.clientX-box.left-box.width/2)/s+W/2;
  const y=(event.clientY-box.top-box.height/2)/s+H/2;
  const p=[...pads,kit[4]].find(p=>Math.abs(x-p.x)<=p.r &&
    (p.id==='kick'?Math.abs(y-p.y)<23:y>=p.y-32&&y<=p.y+75));
  if(p) preview(p);
};
el('help').onclick=()=>el('guide').showModal();
el('full').onclick=async()=>{
  if(document.fullscreenElement) await document.exitFullscreen();
  else await el('stage').requestFullscreen();
};

let updated=0,previous=null,gaps=0;
function onHands({hands:points,t,start,frame}) {
  if(!camera || document.hidden) {frame.close();return}
  const now=performance.now();
  const gap=previous===null?0:t-previous;
  previous=t;
  if(gap>GAP || now-start>120) {
    el('gaps').textContent=++gaps+'회 · 최근 '+Math.round(Math.max(gap,now-start))+' ms';
    el('gaps').style.color='#ffcf65';
  }
  if(now-start>120) {frame.close();hands.reset();display(pads);el('state').textContent='처리 지연';return}
  const found=hands.step(points,t,pads,opts);
  for (const p of found) if(p.hit)play(p.hit);
  history.push({now,elapsed:performance.now()-start});
  while(history[0]?.now<now-2000)history.shift();
  display(pads,found,frame);
  if(now-updated<115)return;
  updated=now;
  const count=found.filter(p=>p.held).length;
  el('state').textContent=count?'스틱 '+count+'개 연결':points.length?'그립 맞추는 중':'양손을 보여 주세요';
  el('gripHint').hidden=count>0||!guides;
  el('gripHint').textContent=found.some(p=>p.state==='겹침')?'손을 어깨너비로 벌려 주세요':
    found.some(p=>p.progress>0)?'원이 찰 때까지 잠깐 멈춰 주세요':
    found.some(p=>p.state==='엄지를 위로')?'엄지를 검지 위에 가볍게 얹어 주세요':'엄지가 위로 오도록 주먹을 가이드에 맞춰 주세요';
  el('handState').hidden=!found.length||!guides;
  el('handState').textContent=found.sort((a,b)=>a.gx-b.gx).map(p=>p.state).join('    /    ');
  if(history.length>2) {
    const ms=history.map(s=>s.elapsed).sort((a,b)=>a-b);
    el('fps').textContent=Math.round((ms.length-1)*1000/(now-history[0].now));
    el('latency').textContent=ms[Math.floor(ms.length/2)].toFixed(1);
    el('latency').title='최근 2초 중 95%가 '+ms[Math.floor(ms.length*.95)].toFixed(1)+' ms 이내에 처리됨';
  }
}
function onFoot({pose,t,start}){
  if(!camera || document.hidden || el('pedal').value==='off')return;
  if(performance.now()-start>160) {pedal.reset();return}
  const result=pedal.step(pose,t,el('pedal').value);
  if(result.hit)play(result.hit);
  el('pedalState').textContent=result.state;
}
function stop(message='엄지를 위로 향하고 주먹을 가볍게 쥐세요') {
  camera?.stop();camera=null;
  hands.reset(true);pedal.reset();history=[];played=0;previous=null;display(pads);
  el('gripHint').hidden=el('bind').hidden=el('guides').hidden=true;
  if(!guides) el('guides').click();
  el('intro').hidden=false;
  el('start').disabled=false;
  el('stop').hidden=el('handState').hidden=true;
  el('message').textContent=message;
  el('state').textContent='카메라 대기';
  el('stage').classList.remove('live');
  el('fps').textContent=el('latency').textContent='—';
  el('latency').title='';
  pedalChange();
}
function fail(e) {
  console.warn(e);
  const reasons={NotAllowedError:'카메라 권한을 허용한 뒤 다시 켜 주세요.',
    NotFoundError:'연결된 카메라를 찾지 못했어요.',NotReadableError:'카메라가 사용 중인지 확인해 주세요.'};
  stop(reasons[e?.name]||'카메라와 손 인식을 시작하지 못했어요. PC용 Chrome에서 다시 시도해 주세요.');
}
el('stop').onclick=()=>stop();
el('start').onclick=async()=>{
  if(camera) return;
  const active=camera=new Camera(el('video'),{
    hand:onHands,foot:onFoot,fail,pedal:()=>el('pedal').value!=='off',
    footError:err=>{
      console.warn(err);
      el('pedal').value='off';pedalChange();
      el('pedalState').textContent='발 추적을 켜지 못했어요. 손으로 계속 연주할 수 있어요.';
    }
  });
  el('start').disabled=true;el('stop').hidden=false;
  el('message').textContent='카메라 권한을 허용해 주세요.';
  try {
    await sound.enable();
    if(active!==camera) return;
    await active.start();
    if(active!==camera) return;
    el('intro').hidden=true;
    el('bind').hidden=el('guides').hidden=false;
    gaps=0;el('gaps').textContent='0회';el('gaps').style.color='';
    el('stage').classList.add('live');
    el('state').textContent='손 인식 준비 중';
  }catch(err){if(active===camera) fail(err)}
};
window.addEventListener('pagehide',()=>stop());
document.addEventListener('visibilitychange',()=>{
  hands.reset();pedal.reset();history=[];previous=null;display(pads);
});

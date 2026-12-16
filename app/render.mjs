import {createSticks,handMask,paintFallback} from './sticks.mjs';
import {kit,W,H} from './motion.mjs';
const ctx=selector=>{
  const canvas=document.querySelector(selector);
  canvas.width=W*2;canvas.height=H*2;
  const context=canvas.getContext('2d');
  context.scale(2,2);context.lineCap='round';
  return context;
};
const background=ctx('#kit'),overlay=ctx('#scene');
let c=overlay;
const black='#080c0f',steel=['#333b40','#a7b3ba','#4e595f','#22282d','#6b7a83','#dce1e4','#464e57'];
function grad(x,y,x2,y2,stops) {
  const g=c.createLinearGradient(x,y,x2,y2);
  stops.forEach((v,i)=>g.addColorStop(i/(stops.length-1),v)); return g;
}
function oval(x,y,rx,ry,fill,stroke=null,width=1) {
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);
  if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}
}
function line(x,y,a,b,color,w=1) {
  c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.lineWidth=w;c.strokeStyle=color;c.stroke();
}
function box(x,y,w,h,r,fill,stroke=null) {
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
  if(stroke){c.lineWidth=1;c.strokeStyle=stroke;c.stroke()}
}
function label(s,x,y,color,size=16) {
  c.font='bold '+size+'px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  c.textAlign='center';c.textBaseline='middle';c.fillStyle=color;c.fillText(s,x,y);
}
function stand({x,y,id}) {
  const cym=id==='hat'||id==='crash';
  const end=H+5-y;
  c.save();c.translate(x,y);
  c.globalAlpha=.64;
  for(const sign of [-1,1]){
    line(0,end-98,sign*77,end,'#505861',5);
    line(0,end-98,sign*77,end,'#22292e',2);
  }
  const metal=grad(-5,0,5,0,steel);
  box(-4,0,8,end,2,metal);box(-6,end-99,12,99,2,metal);
  box(-10,end-101,20,10,3,'#1b2124','#555e66');
  if(cym) {
    box(-8,48,16,14,3,metal);line(3,55,20,49,'#b3bac0',3);
    box(17,45,5,9,2,'#778087');
  }
  c.restore();
}
function cymbal({id,r,color}) {
  const hat=id==='hat';
  const brass=grad(-r,-6,r,9,hat?
    ['#756142','#c1a570','#eee0a4','#a88d50','#ffedac','#a79766','#58472a']:
    ['#845638','#ca9348','#ffdb85','#a87026','#f7c270','#e7ac57','#765338']);
  if(hat) oval(0,10,r,25,grad(-r,0,r,0,['#70552c','#c4a05f','#534024','#d4ba84','#473825']),'#d1b585');
  oval(0,4,r,25,'#392b1d','#c3a362');
  oval(0,0,r,25,brass,'#f4dfa0',1.6);
  for(let j=26;j<r;j+=3) oval(0,0,j,j*25/r,null,'#45371764',.65);
  oval(0,0,r-8,22,null,'#442b1880',1.4);
  oval(0,-2,20,8,brass,'#886e41');
  oval(0,-7,11,5,black);oval(0,-10,8,3,'#373730');
  box(-3,-22,6,13,2,'#6b737a');line(-10,-21,10,-17,'#c3c7c3',3.5);
  oval(0,-19,4,3,'#a0aaac');
  oval(0,1,r,25,color+'16');
}
function drum({id,r,color}) {
  const depth=id==='snare'?52:72;
  const metal=grad(-r,0,r,0,steel);
  const shell=grad(-r,0,r,0,id==='snare'?
    ['#421d1b','#b55437','#7b3323','#502018','#bc583c','#4d251d']:
    ['#162a39','#316180','#193047','#142735','#377699','#162431']);
  oval(0,depth+4,r,32,black);
  oval(0,depth,r,32,metal);
  box(-r,0,r*2,depth,0,shell);
  oval(0,depth-6,r,31,shell);
  for(const u of [-0.97,-0.79,-0.43,0,0.43,0.79,0.97]){
    const x=u*r,y=Math.sqrt(1-u*u)*31;
    const lug=grad(x-5,0,x+5,0,steel);
    box(x-3,y,6,depth,1,lug);
    box(x-6,y+(depth-25)/2,12,25,3,lug,'#1e2428');
    box(x-5,y+depth-8,10,9,2,lug);
  }
  oval(0,4,r+1,33,metal,black);
  oval(0,0,r+1,32,metal,'#bdc6cb',1.2);
  oval(0,-1,r-6,28,grad(0,-29,0,28,['#5a636b','#999fa0','#d4d6d3']),'#151b20',2);
  oval(0,0,r-9,25,color+'44','#ffffff77');
  oval(0,1,r*0.65,17,null,'#303a4124');
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5;
    oval(Math.cos(a)*(r-2),Math.sin(a)*31-2,3,2,'#282e31','#e1e2da');
  }
}
function drawPad(p,flash) {
  const {x,y,r,color,id}=p,hi=id==='hat'||id==='crash';
  c.save();c.translate(x,y);
  if(flash&&guides) {
    c.shadowBlur=flash*55;c.shadowColor=color;
    oval(0,1,r,26,color+'b0');
    c.shadowBlur=0;
  }
  c.save();
  if(hi){c.rotate(Math.sin((1-flash)*16)*flash*.09);cymbal(p)}
  else drum(p);
  c.restore();
  if(flash&&guides) {
    c.save();c.globalAlpha=flash*.68;
    oval(0,0,r,hi?25:31,color);
    oval(0,0,r*(1.36-flash*.4),34+(1-flash)*17,null,color,2);
    c.restore();
  }
  if(!guides){c.restore();return}
  line(-r,1,r,1,black+'a0',5);
  line(-r,0,r,0,color,3);
  for(const sign of [-1,1]) oval(sign*r,0,4,4,color,black);
  const yy=hi?50:57;
  box(-40,yy-15,80,30,9,'#0e1316ee',color+'69');
  label(p.label,0,yy+1,color);
  c.restore();
}
const feed=document.querySelector('#feed');
const mirror=feed.getContext('2d');
let sticks;
try {sticks=createSticks(document.querySelector('#sticks'))}
catch (e){console.warn('Using projected sticks',e)}
let lastHands=[],board=[],seen=0,raf=0,source=null,guides=true,expires;
const flashes=new Map();
export function setGuides(show) {
  guides=show;
  drawBoard();
  request();
}
function drawBoard() {
  c=background;
  c.clearRect(0,0,W,H);
  for(const p of board) stand(p);
  for(const p of board) drawPad(p,0);
  drawKick(0);
  c=overlay;
}
export function display(pads,hands=[],frame=null) {
  if(board!==pads) {board=pads;drawBoard()}
  source?.close();
  source=frame;
  if(!frame)mirror.clearRect(0,0,feed.width,feed.height);
  lastHands=hands;seen=performance.now();
  clearTimeout(expires);
  if(frame)expires=setTimeout(request,170);
  request();
}
export function flash(id){flashes.set(id,performance.now());request()}
function request(){if(!raf) raf=requestAnimationFrame(render)}
function drawKick(f) {
  if(!guides)return;
  const kick=kit[4];
  box(413,465,134,46,22,f?kick.color:'#161923',kick.color+'b0');
  label('킥  ·  SPACE',480,489,f?black:kick.color,15);
}
function drawFrame() {
  const width=source.displayWidth||source.width,height=source.displayHeight||source.height;
  const s=Math.max(feed.width/width,feed.height/height);
  mirror.setTransform(-s,0,0,s,(feed.width+width*s)/2,(feed.height-height*s)/2);
  try {mirror.drawImage(source,0,0)}
  finally {
    mirror.resetTransform();
    source.close();
    source=null;
  }
}
function cue(hand){
  const {gx,gy,progress}=hand;
  oval(gx,gy,16,16,'#090e1760','#ffffffaa',2);
  if(progress) {
    c.beginPath();c.arc(gx,gy,16,-Math.PI/2,Math.PI*(2*progress-.5));
    c.lineWidth=4;c.strokeStyle='#d0fa70';c.stroke();
  }
}
function render(now) {
  raf=0;
  if(source) drawFrame();
  if(now-seen>160) {
    lastHands=[];mirror.clearRect(0,0,feed.width,feed.height);
  }
  c.clearRect(0,0,W,H);
  for(const [id,t] of flashes) {
    const f=Math.max(0,1-(now-t)/240);
    if(id==='kick') drawKick(f);
    else drawPad(board.find(p=>p.id===id),f);
  }
  const held=lastHands.filter(p=>p.held);
  for(const p of held) {
    p.mask??=handMask(p);
    // Restore foreground fingers over drums and under the 3D stick.
    c.save();
    c.clip(p.mask.outline);
    c.drawImage(feed,0,0,W,H);
    c.restore();
    if(guides) oval(p.x,p.y,6.5,6.5,null,'#f2ffbdcc',1.4);
  }
  for(const p of lastHands)if(!p.held)cue(p);
  if(sticks)sticks(held);
  else for(const p of held)paintFallback(c,p);
  for(const [id,t] of flashes)if(now-t>240)flashes.delete(id);
  if(flashes.size)request();
}

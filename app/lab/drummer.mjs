import * as T from './three.mjs';
import {F,TIP,BUTT,add,mul,clamp} from '../grip3d.mjs';
import {planes} from './simulation.mjs';

const point=([x,y,z])=>new T.Vector3(x,-y,-z);
const Y=new T.Vector3(0,1,0);
const mix=(a,b,u)=>add(mul(a,1-u),mul(b,u));
const sphere=new T.SphereGeometry(1,24,16);
const tube=new T.CylinderGeometry(1,1,1,32);
const cube=new T.BoxGeometry();
const ring=new T.TorusGeometry(1,.03,8,80);
const mat=(color,roughness=.56,metalness=.02)=>new T.MeshStandardMaterial({color,roughness,metalness});
const glow=color=>new T.MeshBasicMaterial({color});
const skin=mat(0xe1a17e,.76),cheek=mat(0xc27256),lip=mat(0x85423a);
const hair=mat(0x231d28,.42),fringe=mat(0x312536,.39),ink=mat(0x100f1a);
const lime=glow(0xc8fd70),white=glow(0xfff9ef);
const black=mat(0x10121b),rubber=mat(0x1c2230),cloth=mat(0x273348,.8);
const denim=mat(0x111927,.9),seam=mat(0x43556c),sole=mat(0xb7c1c0);
const chrome=mat(0xadb9c6,.23,.64),darkSteel=mat(0x59627a,.28,.48);
const brass=mat(0xe1a744,.30,.58),bronze=mat(0x9f712d,.35,.38);
const maple=mat(0xffd391,.44),trim=mat(0x553422);
function group(parent,at=[0,0,0]){
  const g=new T.Group();g.position.copy(point(at));parent.add(g);return g;
}
function mesh(parent,geometry,material){
  const m=new T.Mesh(geometry,material);parent.add(m);return m;
}
function obj(parent,g,m,p,scale){
  const o=mesh(parent,g,m);o.position.copy(point(p));o.scale.set(...scale);return o;
}
function ball(parent,p,r,m){
  return obj(parent,sphere,m,p,typeof r==='number'?[r,r,r]:r);
}
const box=(g,p,size,m)=>obj(g,cube,m,p,size);
function hoop(g,p,r,m){
  const o=obj(g,ring,m,p,[r,r,r]);o.rotation.x=Math.PI/2;return o;
}
function disc(g,p,r,h,m){return obj(g,tube,m,p,[r,h,r])}
function align(o,from,to,r){
  const a=point(from),b=point(to),d=b.clone().sub(a);
  o.position.copy(a.lerp(b,.5));
  o.scale.set(r,d.length(),r);
  o.quaternion.setFromUnitVectors(Y,d.normalize());
}
function rod(g,a,b,r,m){
  const o=mesh(g,tube,m);align(o,a,b,r);return o;
}
function segment(g,m,ratio=1){
  const shape=ratio===1?tube:new T.CylinderGeometry(ratio,1,1,18);
  const o=mesh(g,shape,m);
  return (a,b,r)=>align(o,a,b,r);
}
function lathe(g,outline,m){
  const geometry=new T.LatheGeometry(outline.map(([y,x])=>new T.Vector2(x,-y)),72);
  geometry.computeVertexNormals();
  const material=m.clone();material.side=T.DoubleSide;
  return mesh(g,geometry,material);
}
export {elbow} from './anatomy.mjs';

function makeArm(g){
  const upper=segment(g,skin,.84),sleeve=segment(g,cloth,.93);
  const stripe=segment(g,lime,.98),hem=segment(g,seam);
  const fore=segment(g,skin,.64),deltoid=ball(g,[0,0,0],1,cloth),biceps=ball(g,[0,0,0],1,skin),muscle=ball(g,[0,0,0],1,skin);
  const band=segment(g,black,.96),edge=segment(g,lime);
  const cap=ball(g,[0,0,0],.082,cloth),bend=ball(g,[0,0,0],.05,skin);
  const wrist=ball(g,[0,0,0],.036,skin);
  const palm=ball(g,[0,0,0],1,skin);
  const thumbPad=ball(g,[0,0,0],1,skin);
  const nail=ball(g,[0,0,0],1,mat(0xefbd9f));
  const bones=[];
  for(let j=1;j<21;j++){
    const r=[.015,.0125,.0115,.010][(j-1)%4]*(j<5?1.28:j>16?.91:1.02);
    bones.push({i:j%4===1?0:j-1,j,r,line:segment(g,skin),joint:ball(g,[0,0,0],r,skin)});
  }
  const stick=group(g);
  lathe(stick,[[BUTT,.001],[-.123,.0074],[.15,.0074],[.22,.0056],[.256,.0036],
    [.262,.0069],[.269,.0069],[.276,.004],[TIP,0]].map(([y,x])=>[-y,x]),maple);
  for(const u of [.062,.069,-.111])disc(stick,[0,-u,0],.00765,.003,trim);
  return ({shoulder,elbow:e,joints:js,base,axis,frame},bare)=>{
    stick.visible=!bare;
    const w=js[0];
    cap.position.copy(point(shoulder));bend.position.copy(point(e));wrist.position.copy(point(w));
    upper(shoulder,e,.060);sleeve(shoulder,mix(shoulder,e,.62),.085);
    stripe(mix(shoulder,e,.535),mix(shoulder,e,.566),.081);
    hem(mix(shoulder,e,.59),mix(shoulder,e,.627),.080);
    // Taper the flexor mass toward the wrist and roll the cuff with the arm.
    const volume=(mesh,a,b,r)=>{align(mesh,a,b,r);mesh.scale.y*=.52};
    volume(deltoid,mix(shoulder,e,-.22),mix(shoulder,e,.35),.091);
    volume(biceps,mix(shoulder,e,.28),mix(shoulder,e,.97),.062);
    fore(e,w,.053);
    volume(muscle,mix(e,w,-.04),mix(e,w,.79),.057);
    band(mix(e,w,.76),mix(e,w,.90),.043);
    edge(mix(e,w,.84),mix(e,w,.865),.0435);
    volume(palm,mix(w,js[9],-.20),mix(w,mix(js[9],js[13],.5),1.18),.035);
    volume(thumbPad,mix(js[1],w,.28),js[2],.024);
    const offset=mul(frame[0],.012*Math.sign(shoulder[0])*-1);
    volume(nail,add(mix(js[3],js[4],.28),offset),add(js[4],offset),.005);
    for(const {i,j,r,line,joint} of bones){
      joint.position.copy(point(js[j]));line(js[i],js[j],r);
    }
    stick.position.copy(point(base));
    stick.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(
      point(frame[0]),point(axis),point(mul(frame[2],-1))));
  };
}
function face(g){
  const head=group(g);head.scale.set(.71,.80,.79);
  ball(head,[0,-.015,0],[.143,.157,.138],skin);
  ball(head,[0,.041,-.01],[.125,.117,.121],skin);
  ball(head,[0,.04,-.128],[.019,.016,.016],skin);
  ball(head,[0,.054,-.135],[.011,.004,.004],cheek);
  const eyes=[];
  for(const side of [-1,1]){
    const x=side*.049;
    ball(head,[side*.132,.022,.005],[.026,.04,.021],cheek);
    const eye=group(head,[x,.013,-.123]);
    eye.rotation.y=side*.30;eyes.push(eye);
    ball(eye,[0,0,0],[.019,.009,.007],ink);
    ball(eye,[-.006,-.003,-.007],.003,white);
    const brow=ball(head,[x,-.021,-.128],[.031,.006,.007],hair);
    brow.rotation.z=side*.18;

    const cup=group(head,[.155*side,.003,0]);
    ball(cup,[0,0,0],[.037,.07,.063],rubber);
    ball(cup,[side*.022,0,0],[.026,.063,.059],black);
    ball(cup,[side*.029,0,0],[.025,.054,.050],lime);
    ball(cup,[side*.04,0,0],[.018,.044,.043],rubber);
    ball(cup,[side*.049,0,0],[.006,.02,.02],seam);
  }
  for(let i=-5;i<5;i++){
    const smile=v=>[v*.005,.085-.00028*v*v,-.122+.0001*v*v];
    rod(head,smile(i),smile(i+1),.0028,lip);
  }
  ball(head,[0,-.094,.016],[.157,.110,.147],hair);
  for(let j=-3;j<=3;j++){
    const x=j*.035,y=-.109+Math.cos(j*1.45)*.015;
    const lock=ball(head,[x,y,-.094+Math.abs(x)*.24],[.055,.072,.058],j%3?hair:fringe);
    lock.rotation.z=.55;lock.rotation.x=.18;
  }
  const arch=mesh(head,new T.TorusGeometry(.179,.015,10,56,Math.PI),rubber);
  arch.scale.y=1.21;arch.rotation.y=.04;
  return (at,beat,t)=>{
    head.position.copy(point(at));
    head.rotation.set(-.123+.07*Math.cos(beat),.16*Math.sin(beat*.24),.045*Math.sin(beat*.5));
    const blink=clamp(Math.abs((t+800)%3450-1800)/63,.08,1);
    for(const e of eyes)e.scale.y=blink;
  };
}
function drummer(scene){
  const seat=group(scene,[0,.43,2.01]);
  disc(seat,[0,0,0],.184,.067,black);
  hoop(seat,[0,-.016,0],.181,seam);
  disc(seat,[0,.14,0],.023,.28,chrome);
  for(let n=0;n<3;n++){
    const a=n*2*Math.PI/3;
    rod(seat,[0,.18,0],[.18*Math.cos(a),.31,.18*Math.sin(a)],.013,chrome);
  }
  const body=group(scene);
  const shirt=lathe(body,[[-.19,.084],[-.167,.142],[-.125,.228],[-.05,.239],
    [.084,.196],[.203,.165],[.306,.181],[.36,.17]],cloth);
  shirt.scale.z=.64;
  disc(body,[0,-.193,0],.063,.12,skin);
  const collar=disc(body,[0,-.19,0],.089,.019,black);collar.scale.z*=.94;
  hoop(body,[0,-.20,0],.088,lime).scale.y*=.85;
  for(let i=0;i<3;i++){
    const stripe=box(body,[-.038+i*.037,.011+i*.004,-.161],[.021,.087-i*.009,.006],lime);
    stripe.rotation.z=-.43;
  }
  const animateHead=face(scene),arms=[makeArm(scene),makeArm(scene)];
  const foot=group(scene,[.126,.70,1.80]);
  for(const s of [-1,1]){
    const knee=[s*.194,.343,1.655];
    rod(scene,[s*.096,.33,1.986],knee,.098,denim);
    ball(scene,knee,.099,denim);
    rod(scene,knee,[s*.126,.68,1.8],.072,denim);
    const shoe=s>0?foot:group(scene,[-.126,.70,1.80]);
    ball(shoe,[0,-.014,-.058],[.066,.056,.133],black);
    box(shoe,[0,.018,-.052],[.119,.016,.241],sole);
    box(shoe,[0,.035,-.062],[.125,.013,.24],darkSteel);
  }
  return (pose,t,beat,bare)=>{
    const origin=pose.body,sway=origin[0];
    body.position.copy(point(origin));
    animateHead(add(origin,[sway*.48,-.301+.011*Math.sin(beat),-.042]),beat,t);
    arms.forEach((move,i)=>move(pose.arms[i],bare));
    foot.rotation.x=-pose.lift*.30;
  };
}
function pad(scene,p){
  const {center,radius:r,color}=p;
  const hat=p.id==='hat',cym=hat||p.id==='crash';
  const stand=group(scene,center);
  const h=.748-center[1];
  disc(stand,[0,h/2,0],.009,h,chrome);
  disc(stand,[0,h*.72,0],.015,h*.56,darkSteel);
  for(const v of [.16,.18,h-.17])disc(stand,[0,v,0],.02,.016,chrome);
  for(let i=0;i<3;i++){
    const a=i*2*Math.PI/3;
    rod(stand,[0,h-.17,0],[Math.cos(a)*.15,h,Math.sin(a)*.15],.009,chrome);
  }
  const top=group(stand);
  if(cym){
    if(hat)disc(top,[0,.017,0],r,.009,bronze);
    lathe(top,[[-.026,.001],[-.025,.024],[-.010,.046],[-.004,.093],[.001,r],[.005,r],[.001,.079],[-.019,.006]],brass);
    for(let i=0;i<8;i++)disc(top,[0,-.008+i*.0011,0],.053+i*.013,.0006,bronze);
    disc(top,[0,-.033,0],.017,.017,black);
    disc(top,[0,-.054,0],.004,.036,chrome);
    box(top,[0,-.068,0],[.03,.007,.008],chrome);
  }else{
    const depth=p.id==='snare'?.11:.155;
    disc(stand,[0,depth*.5,0],r-.006,depth,mat(p.id==='snare'?0xa73b2a:0x146191,.28,.34));
    for(const y of [0,depth]){
      disc(stand,[0,y,0],r,.016,chrome);
      hoop(stand,[0,y-.007,0],r,darkSteel);
    }
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5,x=r*Math.cos(a),z=r*Math.sin(a);
      disc(stand,[x,depth*.5,z],.006,depth+.028,chrome);
      disc(stand,[x,depth*.5,z],.011,.052,darkSteel);
    }
    disc(top,[0,-.008,0],r-.007,.004,mat(0xc9c5c0));
    hoop(top,[0,-.01,0],r-.008,black);
  }
  const pulse=hoop(top,[0,cym?-.009:-.016,0],r,glow(color));
  return age=>{
    const fade=clamp(1-age/220,0,1);
    if(cym)top.rotation.z=Math.sin(age*.066)*.081*fade;
    else top.position.y=-.007*Math.sin(age*.09)*fade;
    pulse.visible=fade>0;pulse.scale.setScalar(r*(1.3-.6*fade));
  };
}
function kick(scene){
  const shell=group(scene,[0,.519,1.45]);
  shell.rotation.x=Math.PI/2;
  disc(shell,[0,0,0],.226,.319,rubber);
  for(const s of [-1,1]){
    disc(shell,[0,-s*.16,0],.232,.019,darkSteel);
    hoop(shell,[0,-s*.172,0],.23,chrome);
  }
  disc(shell,[0,-.17,0],.223,.011,black);
  const ring=hoop(shell,[0,-.179,0],.203,glow(0xc6b0ff));
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    disc(shell,[.224*Math.cos(a),0,.224*Math.sin(a)],.007,.37,chrome);
  }
  const beater=group(scene,[.077,.73,1.702]);
  rod(beater,[0,0,0],[0,-.213,0],.006,chrome);
  ball(beater,[0,-.225,0],.028,sole);
  return (age,lift)=>{
    ring.scale.setScalar(.203+.016*clamp(1-age/200,0,1));
    beater.rotation.x=.25-lift*.63;
  };
}
function backdrop(){
  const c=document.createElement('canvas');c.width=1280;c.height=720;
  const ctx=c.getContext('2d'),gradient=ctx.createRadialGradient(630,278,65,630,310,775);
  gradient.addColorStop(0,'#465666');gradient.addColorStop(.57,'#202b3b');gradient.addColorStop(1,'#0a0d16');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,1280,720);
  ctx.fillStyle='#05081336';
  for(let x=0;x<1280;x+=24)ctx.fillRect(x,0,6,720);
  for(const x of [94,1180]){
    ctx.shadowBlur=32;ctx.fillStyle=ctx.shadowColor=x<500?'#9befdc':'#9ea5ff';ctx.fillRect(x,95,4,415);
  }
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;return texture;
}
export function createScene(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setSize(1440,810,false);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(2*Math.atan(270/F)*180/Math.PI,16/9,.03,12);
  scene.background=backdrop();
  scene.add(new T.HemisphereLight(0xffefe2,0xaab4d2,1.34));
  for(const [where,rgb,intensity] of [[[-2,-3,0],0xffebd9,2.3],[[2,-1,0],0x96ccff,1.18],[[0,-1,3],0x9fcfff,3.1]]){
    const light=new T.DirectionalLight(rgb,intensity);light.position.copy(point(where));scene.add(light);
  }
  const instruments=group(scene);
  const player=drummer(scene),kit=planes.map(padInfo=>pad(instruments,padInfo)),bass=kick(instruments);
  box(scene,[0,.776,1.73],[3.5,.04,2.8],black);
  disc(scene,[0,.75,1.68],1.20,.01,cloth);
  hoop(scene,[0,.742,1.68],1.176,seam);
  const project=p=>{
    const v=point(p).project(camera);
    return [(v.x+1)*480,(1-v.y)*270];
  };
  return {project,draw(song,pose,t,angle=0,bare=false){
    if(angle>=2){
      const arm=pose.arms[angle-2];
      const focus=add(arm.base,mul(arm.axis,.06));
      camera.position.copy(point(add(focus,[-arm.sign*.71,-.49,-.22])));
      camera.lookAt(point(focus));
    }else{
      const rad=angle*1.11,dist=1.64+.65*angle;
      camera.position.copy(point([Math.sin(rad)*dist,-angle*.46,1.64-dist*Math.cos(rad)]));
      camera.lookAt(point([0,.115*angle,1.64]));
    }
    instruments.visible=!bare;
    player(pose,t,(t-1040)*Math.PI/song.step,bare);
    const since=id=>t-(song.truth.findLast(n=>n.at<=t&&n.id===id)?.at??-1000);
    kit.forEach((update,i)=>update(since(planes[i].id)));
    bass(since('kick'),pose.lift);
    renderer.render(scene,camera);
  }};
}

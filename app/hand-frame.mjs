// Camera space is mirrored, with +Y down and +Z away from the viewer.
// Both the renderer and the hit detector use this same pinhole projection.
export const W=960, H=540, F=830;
export const TIP=0.279, BUTT=-0.127;
export const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export const add=(a,b)=>a.map((v,i)=>v+b[i]);
export const mul=(a,k)=>a.map(v=>v*k);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const length=v=>Math.hypot(...v);
export const unit=v=>mul(v,1/Math.max(1e-8,length(v)));
export const project=([x,y,z])=>[W/2+F*x/z,H/2+F*y/z];
export const lift=(x,y,z)=>[(x-W/2)*z/F,(y-H/2)*z/F,z];

// Columns of a right-handed rotation. A transform is applied to every
// knuckle, the grip socket and both stick ends together, including roll.
export function rotate([a,b,c],[x,y,z]){
  return [a[0]*x+b[0]*y+c[0]*z,a[1]*x+b[1]*y+c[1]*z,a[2]*x+b[2]*y+c[2]*z];
}
export const inverseRotate=(frame,v)=>frame.map(a=>dot(a,v));
export const transform=(frame,origin,v)=>add(origin,rotate(frame,v));
const home=[[1,0,0],[0,1,0],[0,0,1]];
const palm=[0,5,9,13,17];
const average=points=>mul(points.reduce(add),1/points.length);
function axes(a,b){
  const x=unit(a),z=unit(cross(x,b));
  return [x,cross(z,x),z];
}
export function shaft(frame,origin){
  const axis=mul(frame[1],-1);
  return {axis,origin,frame,tip:add(origin,mul(axis,TIP)),butt:add(origin,mul(axis,BUTT))};
}

// Capture the fist at bind, in metres relative to the thumb/index socket.
// Curled fingertip measurements after binding never steer or slide the grip.
export function bindFist(samples,obs){
  if(!obs.joints || samples.some(s=>s.joints?.length!==21 ||
    Array.from(s.joints).some(p=>!p || p.length<3)))return null;
  const basis=axes(...[0,1].map(i=>average(samples.map(s=>s.basis[i]))));
  const shape=Array.from({length:21},(_,i)=>average(samples.map(s=>{
    const [x,y,d]=s.joints[i];
    return sub(lift(x,y,s.depth+d),lift(s.gx,s.gy,s.depth));
  })));
  const center=average(palm.map(i=>shape[i]));
  const offsets=palm.map(i=>sub(shape[i],center));
  const range=average(samples.map(s=>[s.depth]))[0];
  return {basis,shape,center,offsets,range,depth:range,rotation:home,reference:null};
}

// Reproject a frozen palm and minimise centred image error. Translation
// cancels before solving for rotation. A weak depth prior keeps a foreshortened
// fist from flipping when the palm is seen edge-on.
function residual(local,frame,obs,depth,cx,cy,update){
  const fx=(cx-W/2)/F,fy=(cy-H/2)/F;
  let error=0,xx=0,xy=0,xz=0,yy=0,yz=0,zz=0,bx=0,by=0,bz=0;
  for(let i=0;i<palm.length;i++){
    const [x,y,z]=rotate(frame,local[i]);
    const scale=F/(depth+z);
    const u=(x-fx*z)*scale,v=(y-fy*z)*scale;
    const pt=obs.joints[palm[i]],dx=pt[0]-cx-u,dy=pt[1]-cy-v;
    const w=1/Math.max(1,Math.hypot(dx,dy)/6);
    error+=w*(dx*dx+dy*dy);
    if(!update)continue;
    // Jacobian of the perspective projection for a small rigid rotation.
    const a=-(fx+u/F)*y,b=z+(fx+u/F)*x,c=-y;
    const d=-z-(fy+v/F)*y,e=(fy+v/F)*x,f=x;
    const k=scale*scale*w;
    xx+=k*(a*a+d*d);xy+=k*(a*b+d*e);xz+=k*(a*c+d*f);
    yy+=k*(b*b+e*e);yz+=k*(b*c+e*f);zz+=k*(c*c+f*f);
    bx+=scale*w*(a*dx+d*dy);by+=scale*w*(b*dx+e*dy);bz+=scale*w*(c*dx+f*dy);
  }
  if(!update)return Math.sqrt(error/palm.length);
  const prior=.16*(xx+yy+zz)+36;
  xx+=prior;yy+=prior;zz+=prior;
  const A=yy*zz-yz*yz,B=xz*yz-xy*zz,C=xy*yz-xz*yy;
  const D=xx*zz-xz*xz,E=xy*xz-xx*yz,G=xx*yy-xy*xy;
  const det=xx*A+xy*B+xz*C;
  const step=[(A*bx+B*by+C*bz)/det,(B*bx+D*by+E*bz)/det,(C*bx+E*by+G*bz)/det];
  return spin(frame,step,Math.min(.19,length(step)));
}
function spin(frame,axis,angle){
  if(angle<1e-7)return frame;
  const n=unit(axis),c=Math.cos(angle),s=Math.sin(angle);
  return frame.map(v=>add(add(mul(v,c),mul(cross(n,v),s)),mul(n,(1-c)*dot(n,v))));
}
const separation=(a,b)=>Math.acos(clamp((dot(a[0],b[0])+dot(a[1],b[1])+dot(a[2],b[2])-1)/2,-1,1));
function follow(current,target,limit,alpha){
  const angle=separation(current,target);
  if(angle<.015 || angle>2.7)return current;
  const axis=add(cross(current[0],target[0]),add(cross(current[1],target[1]),cross(current[2],target[2])));
  return spin(current,axis,Math.min(limit,angle*alpha));
}
export function trackFist(rig,obs,dt,bind,reacquired){
  const {joints,basis}=obs;
  let cx=0,cy=0;
  for(const i of palm){cx+=joints[i][0]/5;cy+=joints[i][1]/5}
  const image=palm.map(i=>[joints[i][0]-cx,joints[i][1]-cy]);
  const ms=clamp(dt,1,50);
  const moveX=cx-rig.cx,moveY=cy-rig.cy;
  const motion=Math.hypot(moveX,moveY);
  rig.cx=cx;rig.cy=cy;
  const change=rig.reference?Math.sqrt(image.reduce((sum,v,i)=>{
    const [x,y]=rig.reference[i];
    return sum+(x-v[0])**2+(y-v[1])**2;
  },0)/5):0;
  const size=Math.max(20,Math.hypot(...image[0]));
  const jitter=Math.max(2.25,size*.058);
  const depth=rig.depth+rotate(rig.rotation,rig.center)[2];
  const goal=rig.goal,lastRotation=rig.rotation;
  rig.goal=null;
  if(!bind && !reacquired && (goal || change>Math.max(.9,size*.05))){
    const prev=rig.rotation;
    const raw=home.map(v=>rotate(basis,inverseRotate(rig.basis,v)));
    const fit=(frame,adjust=false)=>residual(rig.offsets,frame,obs,depth,cx,cy,adjust);
    const before=fit(prev);
    const target=fit(fit(raw,true),true);
    const err=fit(target);
    const precise=change>size*.05 && err<1.4 && before>err+.7;
    const decisive=precise || (change>size*.13 && err<before*.80);
    const quiet=motion<size*.074 && change<size*.15 && !(precise && err<0.9 && separation(prev,target)<.24);
    const alpha=quiet ? 1-Math.exp(-ms*.009) : decisive ? 1-Math.exp(-ms*.145) : 1-Math.exp(-ms*.016);
    // Reject isolated depth swaps. With weak evidence, update only from
    // screen-space wrist/knuckle motion, not the ambiguous 3D normal.
    const reliable=err<=before+1.2 && err<Math.max(5,size*.22);
    const candidate=reliable?target:fit(prev,true);
    const rate=quiet ? .0012 : decisive && reliable ? .016 : .004;
    if(goal && change<jitter && err<1.65 && separation(target,goal)<.06){
      // A quick wrist turn can hit the angular speed limit in one frame.
      // Finish it only while the new image still confirms the same pose.
      rig.rotation=follow(prev,goal,.016*ms,1);
      if(separation(rig.rotation,goal)>.02)rig.goal=goal;
    }else if(precise || change>jitter){
      rig.rotation=follow(prev,candidate,Math.min(rate*ms,.055+change/size*1.95),alpha);
      rig.reference=image;
      if(precise && !quiet && separation(rig.rotation,target)>.02)rig.goal=target;
    }
    if(obs.depth>.545 && obs.depth<2.44){
      const targetDepth=clamp(obs.depth,rig.range*.80,rig.range*1.25);
      rig.depth+=clamp((targetDepth-rig.depth)*(1-Math.exp(-ms*.012)),-ms*.0012,ms*.0012);
    }
  }
  if(!rig.reference)rig.reference=image;
  const frame=rig.rotation,center=rotate(frame,rig.center);
  const pivot=sub(lift(cx,cy,rig.depth+center[2]),center);
  // The measured thumb web constrains translation only. Limit the influence
  // of a noisy depth fit so the shaft cannot slip outside the fist.
  const [px,py]=project(pivot);
  const dx=px-obs.gx,dy=py-obs.gy;
  const mix=bind?0:Math.min(.70,Math.max(3,size*.065)/Math.max(.1,Math.hypot(dx,dy)));
  // When the palm translates without turning, carry its original socket.
  // An opening thumb or a flickering fingertip cannot drag it sideways.
  const locked=!bind && !reacquired && frame===lastRotation && change<.85;
  const gx=locked?rig.gx+moveX:obs.gx+mix*dx;
  const gy=locked?rig.gy+moveY:obs.gy+mix*dy;
  rig.gx=gx;rig.gy=gy;
  // Keep a usable visual scale at laptop distances, without continually
  // rescaling the stick from the model's noisy per-frame hand depth.
  const z=clamp(rig.depth,1.08,1.95);
  const body=shaft(frame,lift(gx,gy,z));
  const [x,y]=project(body.tip);
  const fist=rig.shape.map(v=>transform(frame,body.origin,v));
  return {...body,x,y,gx,gy,fist,joints,depth:z};
}

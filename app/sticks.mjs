import {W,H,F,BUTT,TIP,unit,cross,lift,project,add,mul} from './grip3d.mjs';

// A turned wooden stick. Each ring is [position along shaft, radius] in metres.
const profile=[
  [BUTT,.0001],[-.126,.004],[-.124,.0066],[-.122,.0073],
  [.113,.0073],[.151,.00715],[.18,.0068],[.215,.0057],[.24,.0042],
  [.255,.00345],[.258,.0033],[.259,.0050],[.262,.0065],[.267,.0066],
  [.272,.0056],[.276,.0039],[.278,.0025],[TIP,0]
];

function lathe(){
  const vertices=[];
  function vertex(i,j) {
    const [distance,r]=profile[i],theta=j*Math.PI/18;
    const [a,b]=profile[Math.max(0,i-1)], [d,e]=profile[Math.min(profile.length-1,i+1)];
    const slope=(e-b)/(d-a);
    vertices.push(distance,r*Math.cos(theta),r*Math.sin(theta),-slope,Math.cos(theta),Math.sin(theta));
  }
  for(let i=0;i<profile.length-1;i++)for(let j=0;j<36;j++){
    vertex(i,j);vertex(i,j+1);vertex(i+1,j);
    vertex(i+1,j);vertex(i+1,j+1);vertex(i,j+1);
  }
  return new Float32Array(vertices);
}

const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 p;
layout(location=1) in vec3 n;
uniform vec3 origin;
uniform mat3 rotation;
uniform vec2 focus;
out vec3 normal;
out vec3 pos;
out vec3 local;
void main(){
  pos=origin+rotation*p;
  normal=normalize(rotation*n);
  local=p;
  gl_Position=vec4(pos.xy*focus, pos.z-0.26, pos.z);
}`;

const fragment=`#version 300 es
precision highp float;
in vec3 pos;
in vec3 normal;
in vec3 local;
uniform bool mask;
out vec4 color;
void main(){
  if(mask){color=vec4(0.);return;}
  vec3 N=normalize(normal);
  vec3 V=normalize(-pos);
  vec3 L=normalize(vec3(-.36,-.82,-.52));
  float a=local.x;
  vec2 uv=local.yz*135.;
  float grain=sin(uv.x*29.+uv.y*15.+2.*sin(a*36.)+sin(uv.y*9.));
  float pore=sin(uv.x*114.+uv.y*63.+sin(a*70.));
  float t=.54+.22*grain+.06*pore+.12*sin(uv.y*10.+a*22.);
  vec3 maple=mix(vec3(.68,.43,.23),vec3(1.,.865,.66),t);
  float trim=float((a>.062&&a<.064)||(a>.067&&a<.071)||(a<-.108&&a>-.111));
  vec3 base=mix(maple,vec3(.12,.09,.069),trim);
  float diff=max(dot(L,N),0.);
  float spec=pow(max(dot(N,normalize(L+V)),0.),22.);
  float edge=pow(1.-abs(dot(V,N)),3.);
  float contact=smoothstep(.0,.046,abs(a));
  float ao=.66+.34*contact;
  vec3 wood=base*(.65+.53*diff+.09*max(-N.y,0.))*ao;
  color=vec4(wood+vec3(.19,.17,.14)*spec+.08*edge,1.);
}`;

// Build a depth-only palm and rounded finger segments at the observed image
// locations. The real thumb and fingers remain visible over the hidden shaft.
export function handMask(hand) {
  const z=hand.depth;
  const joints=hand.joints;
  const triangles=[];
  const outline=new Path2D();
  function polygon(points) {
    // Match the winding of all overlapping finger capsules for the 2D mask.
    if(points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+p[0]*q[1]-p[1]*q[0]},0)<0)points.reverse();
    const p=points[0];
    outline.moveTo(p[0],p[1]);
    for(let i=1;i<points.length;i++){
      const q=points[i];outline.lineTo(q[0],q[1]);
      if(i>1)triangles.push(...lift(...p),...lift(...points[i-1]),...lift(...q));
    }
    outline.closePath();
  }
  for(const indices of [[0,1,2,5,9,13,17],[5,6,10,14,18,17,13,9]]) {
    polygon(indices.map(i=>[joints[i][0],joints[i][1],z+joints[i][2]-.012]));
  }
  // Curled fingertips are the foreground surface. A continuous hull, rather
  // than separate finger capsules, keeps the shaft inside the closed fist.
  const rim=joints.slice(2).map(([x,y])=>[x,y,z-.10]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const half=pts=>{
    const edge=[];
    for(const p of pts){
      while(edge.length>1){
        const a=edge.at(-2),b=edge.at(-1);
        if((b[0]-a[0])*(p[1]-a[1])>(b[1]-a[1])*(p[0]-a[0]))break;
        edge.pop();
      }
      edge.push(p);
    }
    return edge.slice(0,-1);
  };
  const hull=[...half(rim),...half(rim.reverse())];
  if(hull.length>=3)polygon(hull);
  // Keep the part embedded in the calibrated fist hidden even if the
  // landmark model briefly straightens an occluded finger.
  if(hand.fist){
    const width=Math.hypot(...hand.fist[5].map((v,i)=>v-hand.fist[17][i]));
    const end=add(hand.origin,mul(hand.axis,-Math.min(.068,.86*width)));
    const [x,y]=project(end),a=Math.atan2(y-hand.gy,x-hand.gx);
    const r=.009*F/Math.min(z,end[2]),u=r*Math.sin(a),v=r*Math.cos(a);
    const surface=Math.min(z,end[2])-.014;
    polygon([[hand.gx+u,hand.gy-v,surface],[x+u,y-v,surface],
      [x-u,y+v,surface],[hand.gx-u,hand.gy+v,surface]]);
  }
  const radius=[.021,.015,.012,.010,.008,.012,.010,.008,.007,.012,.010,.008,.007,
    .011,.009,.008,.007,.0085,.008,.0065,.006];
  for(let i=1;i<21;i++){
    const j=i%4===1?0:i-1;
    const [x1,y1]=joints[j],[x2,y2]=joints[i];
    const axis=Math.atan2(y2-y1,x2-x1);
    const corners=[];
    for (const k of [i,j]) {
      const [x,y,d]=joints[k],r=radius[k]*F/(z+d)*1.35;
      for(let s=0;s<=6;s++){
        const a=axis-Math.PI/2+(k===j?Math.PI:0)+s*Math.PI/6;
        corners.push([x+r*Math.cos(a),y+r*Math.sin(a),z+d-radius[k]*.83]);
      }
    }
    polygon(corners);
  }
  return {outline,triangles};
}

function compile(gl,type,source) {
  const shader=gl.createShader(type);
  gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
  return shader;
}
export function createSticks(canvas){
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,depth:true});
  if(!gl)return null;
  const program=gl.createProgram();
  gl.attachShader(program,compile(gl,gl.VERTEX_SHADER,vertex));
  gl.attachShader(program,compile(gl,gl.FRAGMENT_SHADER,fragment));
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uniform=name=>gl.getUniformLocation(program,name);
  const rotation=uniform('rotation'),origin=uniform('origin'),mask=uniform('mask');
  gl.uniform2f(uniform('focus'),F*2/W,-F*2/H);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0,0,0,0);
  const model=lathe(),mesh=gl.createBuffer(),occluder=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,mesh);
  gl.bufferData(gl.ARRAY_BUFFER,model,gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  return hands=>{
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    if(!hands.length)return;
    gl.uniform1i(mask,1);
    gl.uniformMatrix3fv(rotation,false,[1,0,0,0,1,0,0,0,1]);
    gl.uniform3f(origin,0,0,0);
    gl.disableVertexAttribArray(1);
    gl.vertexAttrib3f(1,0,0,1);
    gl.colorMask(false,false,false,false);
    gl.bindBuffer(gl.ARRAY_BUFFER,occluder);
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
    for(const hand of hands) {
      const points=new Float32Array(hand.mask.triangles);
      gl.bufferData(gl.ARRAY_BUFFER,points,gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES,0,points.length/3);
    }
    gl.colorMask(true,true,true,true);
    gl.uniform1i(mask,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh);
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12);
    for(const {axis,origin:base,frame} of hands){
      const radial=frame?.[0]??unit(cross(axis,Math.abs(axis[1])<.98?[0,1,0]:[0,0,1]));
      gl.uniform3fv(origin,base);
      gl.uniformMatrix3fv(rotation,false,[...axis,...radial,...cross(axis,radial)]);
      gl.drawArrays(gl.TRIANGLES,0,model.length/6);
    }
  };
}

// Retain 3D pose and perspective on browsers without a WebGL2 context.
export function paintFallback(c,hand){
  const at=t=>add(hand.origin,mul(hand.axis,t));
  const [x,y]=project(at(BUTT)),[u,v]=project(at(TIP));
  c.save();
  c.beginPath();c.rect(0,0,W,H);
  // The compositor restores the opaque fingers over this fallback below.
  c.translate(x,y);c.rotate(Math.atan2(v-y,u-x));
  const size=.007*F/hand.depth;
  const fill=c.createLinearGradient(0,-size,0,size);
  ['#ad7846','#f6dbad','#e8bc85','#916035'].forEach((color,i)=>fill.addColorStop(i/3,color));
  c.fillStyle=fill;c.beginPath();
  for(const sign of [1,-1]) for(const [a,r] of sign===1?profile:[...profile].reverse()){
    const point=at(a),[px,py]=project(point);
    c.lineTo(Math.hypot(px-x,py-y),sign*F*r/point[2]);
  }
  c.fill();c.restore();
  c.save();c.clip(hand.mask.outline);
  c.drawImage(document.getElementById('feed'),0,0,W,H);c.restore();
}

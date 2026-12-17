// Synthesize short, attack-first percussion buffers once. No network, decode,
// timer, look-ahead sequencer or display step in the impact path.
const TAU = 2 * Math.PI;
const durations = {hat:0.19,snare:0.46,tom:0.78,crash:1.7,kick:0.6};
function build(ctx,id) {
  const rate=ctx.sampleRate, n=Math.ceil(rate*durations[id]);
  const buffer=ctx.createBuffer(1,n,rate);
  const data=buffer.getChannelData(0);
  const cymbal=id==='hat' || id==='crash';
  const freqs=id==='hat' ? [5377,6927,8250,9431,11012] : [2121,2750,3295,3960,5093,6487,7701,8669];
  let low=0, band=0, peak=0;
  for(let i=0;i<n;i++){
    const t=i/rate;
    const noise=Math.random()*2-1;
    low+=(noise-low)*(cymbal?0.58:0.21);
    const high=noise-low;
    band+=0.27*(high-band);
    const sine=f=>Math.sin(TAU*f*t);
    const drum=(f,drop,time)=>Math.sin(TAU*(f*t+drop*time*(1-Math.exp(-t/time))));
    let y;
    if(cymbal){
      const fast=id==='hat';
      let partials=0;
      for (const f of freqs) partials+=sine(f);
      const wash=0.70*high+(fast?0.13:0.82)*band+0.026*partials;
      y=wash*(0.78*Math.exp(-t/(fast?0.031:0.31))+0.3*Math.exp(-t/0.008));
      if(!fast) y+=0.31*band*Math.exp(-t/0.54);
    } else if (id==='snare') {
      y=(0.64*drum(185,120,0.01)+0.28*sine(328))*Math.exp(-t/0.054)+
        (0.66*high+0.67*band)*Math.exp(-t/0.085)+noise*0.43*Math.exp(-t/0.006);
    } else if (id==='tom') {
      y=0.9*drum(112,59,0.022)*Math.exp(-t/0.155)+0.3*sine(176)*Math.exp(-t/0.085)+
        noise*0.27*Math.exp(-t/0.013);
    } else {
      y=drum(52,134,0.022)*Math.exp(-t/0.116)+0.33*noise*Math.exp(-t/0.003);
    }
    data[i]=y*Math.min(1,(n-i)/(0.012*rate));
    peak=Math.max(peak,Math.abs(data[i]));
  }
  const scale=({hat:0.56,crash:0.59,kick:0.86,snare:0.76,tom:0.8})[id]/peak;
  for(let i=0;i<n;i++) data[i]*=scale;
  return buffer;
}

export class Drums {
  constructor(){ this.buffers={}; this.level=0.62; }
  enable() {
    if(!this.ctx) {
      this.ctx=new AudioContext({latencyHint:'interactive'});
      this.master=this.ctx.createGain();
      this.master.gain.value=this.level;
      this.master.connect(this.ctx.destination);
      for(const id of Object.keys(durations)) this.buffers[id]=build(this.ctx,id);
    }
    if(this.ctx.state!=='running') return this.ctx.resume();
  }
  volume(level) {
    this.level=level;
    if(this.master) this.master.gain.setTargetAtTime(level,this.ctx.currentTime,0.01);
  }
  play(id,velocity=0.9,when=0) {
    const ctx=this.ctx;
    const src=ctx.createBufferSource();
    src.buffer=this.buffers[id];
    const gain=ctx.createGain();
    gain.gain.value=0.23+0.77*velocity;
    src.playbackRate.value=0.97+velocity*0.045+Math.random()*0.013;
    src.connect(gain).connect(this.master);
    src.start(when);
    return src;
  }
}

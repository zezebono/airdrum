// No frame queues. While one inference is running, keep only the newest
// waiting frame and close the replaced frame immediately.
class Vision {
  constructor(kind,onResult,onError) {
    Object.assign(this,{kind,onResult,onError});
    this.open(kind==='hand'?'GPU':'CPU');
  }
  open(delegate) {
    const worker=this.worker=new Worker('./tracker.mjs',{type:'module'});
    const fail=err=>{
      if(this.worker!==worker) return;
      this.close();
      if(delegate==='GPU') this.open('CPU');
      else this.onError(err);
    };
    worker.onmessage=({data})=>{
      if(this.worker!==worker){data.frame?.close();return}
      if(data.error) return fail(data.error);
      this.ready=true;
      this.busy=false;
      if(!data.ready) this.onResult(data);
      if(this.waiting) {
        const frame=this.waiting;
        this.waiting=null;
        this.push(frame);
      }
    };
    worker.onerror=e=>fail(e.message);
    worker.postMessage({init:this.kind,delegate});
  }
  push(data) {
    if(!this.ready){data.frame.close();return}
    if(this.busy) {
      this.waiting?.frame.close();
      this.waiting=data;
      return;
    }
    this.busy=true;
    this.worker.postMessage(data,[data.frame]);
  }
  close() {
    this.ready=false;
    this.busy=false;
    this.worker?.terminate();
    this.worker=null;
    this.waiting?.frame.close();
    this.waiting=null;
  }
}

export class Camera {
  constructor(video,handlers) {
    this.video=video;
    this.handlers=handlers;
    this.lastTime=this.footTime=-Infinity;
  }
  async start() {
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,
      video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60}}});
    if(this.closed){stream.getTracks().forEach(t=>t.stop());return}
    this.stream=stream;
    this.video.srcObject=stream;
    const track=stream.getVideoTracks()[0];
    track.onended=()=>this.handlers.fail('카메라 연결이 끊겼어요.');
    await this.video.play();
    if(this.closed) return;
    this.hand=new Vision('hand',this.handlers.hand,this.handlers.fail);
    this.footEnabled(this.handlers.pedal());
    if(window.MediaStreamTrackProcessor) {
      try {
        this.reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader();
        this.consume();
        return;
      } catch { /* Fall back to the video element on unsupported browsers. */ }
    }
    this.useVideo();
  }
  async consume() {
    try {
      while(!this.closed) {
        const {value,done}=await this.reader.read();
        if(done) break;
        this.submit(value,value.timestamp/1000);
      }
    } catch(err) {
      if(!this.closed) this.handlers.fail(String(err));
    }
  }
  useVideo() {
    const next=(now,meta)=>{
      if(this.closed) return;
      if(!this.copying) {
        const t=meta.mediaTime*1000;
        if(window.VideoFrame) this.submit(new VideoFrame(this.video,{timestamp:Math.round(t*1000)}),t);
        else {
          this.copying=true;
          const start=performance.now();
          createImageBitmap(this.video).then(frame=>this.submit(frame,t,start))
            .catch(err=>this.handlers.fail(String(err))).finally(()=>this.copying=false);
        }
      }
      this.cb=this.video.requestVideoFrameCallback(next);
    };
    this.cb=this.video.requestVideoFrameCallback(next);
  }
  submit(frame,t,start=performance.now()) {
    if(this.closed || t<=this.lastTime || document.hidden || !this.hand?.ready) {
      frame.close();
      return;
    }
    this.lastTime=t;
    const aspect=this.video.videoWidth/this.video.videoHeight;
    if(this.foot?.ready && t-this.footTime>=40) {
      this.footTime=t;
      const send=copy=>{
        if(!this.foot?.ready || this.closed) copy.close();
        else this.foot.push({frame:copy,t,start,aspect});
      };
      if(frame.clone) send(frame.clone());
      else createImageBitmap(frame).then(send).catch(()=>{});
    }
    this.hand.push({frame,t,start,aspect});
  }
  footEnabled(enabled) {
    if(!enabled) {
      this.foot?.close();this.foot=null;
    } else if(this.hand && !this.foot){
      this.foot=new Vision('foot',this.handlers.foot,this.handlers.footError);
    }
  }
  stop() {
    this.closed=true;
    if(this.cb!=null) this.video.cancelVideoFrameCallback(this.cb);
    this.reader?.cancel().catch(()=>{});
    this.hand?.close();
    this.foot?.close();
    this.stream?.getTracks().forEach(t=>t.stop());
    this.video.srcObject=null;
  }
}

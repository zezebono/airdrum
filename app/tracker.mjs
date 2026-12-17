import {FilesetResolver,HandLandmarker,PoseLandmarker} from './vendor/vision_bundle.mjs';
import {observeHand} from './grip3d.mjs';

const url=path=>new URL('./vendor/'+path,import.meta.url).href;
let tracker,foot;
self.onmessage=async ({data})=>{
  const {frame,t,aspect,start}=data;
  try {
    if(data.init) {
      foot=data.init==='foot';
      const files=await FilesetResolver.forVisionTasks(url('wasm'),true);
      const baseOptions={modelAssetPath:url(foot?'foot.task':'hand.task'),delegate:data.delegate};
      const common={baseOptions,runningMode:'VIDEO'};
      tracker=foot ? await PoseLandmarker.createFromOptions(files,{...common,numPoses:1}) :
        await HandLandmarker.createFromOptions(files,{...common,numHands:2,
          minHandDetectionConfidence:0.40,minHandPresenceConfidence:0.32,minTrackingConfidence:0.36});
      self.postMessage({ready:true});
      return;
    }
    const result=tracker.detectForVideo(frame,t);
    if(foot) {
      self.postMessage({pose:result.landmarks[0]||null,t,start});
    } else {
      const hands=result.landmarks.map((points,i)=>observeHand(points,
        result.worldLandmarks[i],aspect,result.handedness[i]?.[0]?.categoryName)).filter(Boolean);
      // Return the matching source frame for the composited mirror. Rendering
      // a later video frame underneath an older pose makes the grip drift.
      self.postMessage({hands,t,start,frame},[frame]);
    }
  } catch(err) {
    self.postMessage({error:String(err)});
  } finally { frame?.close(); }
};

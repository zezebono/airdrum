// The pre-rigid version (3202c05) drew the same amplified path that was
// used as its strike cue. Reuse that unchanged path for A/B comparison.
import {Grip as CameraGrip} from '../grip3d.mjs';

export class Grip extends CameraGrip {
  update(observation,t){
    const hand=super.update(observation,t);
    return hand.pulse??hand;
  }
}

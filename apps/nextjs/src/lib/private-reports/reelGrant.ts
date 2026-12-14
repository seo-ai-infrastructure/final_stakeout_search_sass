import {createHmac, timingSafeEqual} from 'node:crypto';

type Source = {id:string;videoUrl:string|null};
const active = (token:string|null|undefined):token is string => !!token && /^[a-f0-9]{48}$/.test(token);

// The earlier report's own random bearer token signs one recording for this
// comparison. Rotating either report link or replacing the recording invalidates
// the signature. The earlier report link never reaches the shared page.
export function reelGrant(current:string, prior:string|null, scanId:string, pin:Source){
  if(!active(current)||!active(prior)||current===prior||!pin.videoUrl)return null;
  return createHmac('sha256',prior)
    .update(JSON.stringify(['reel-v1',current,scanId,pin.id,pin.videoUrl])).digest('hex');
}

export function matchesGrant(value:string|null,expected:string|null){
  return !!expected && !!value && /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(value,'hex'),Buffer.from(expected,'hex'));
}

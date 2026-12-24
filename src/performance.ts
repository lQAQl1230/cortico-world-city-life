export const limits={
 eco:{name:'节能',daily:2,frames:1,rounds:0},
 standard:{name:'标准',daily:10,frames:4,rounds:1},
 immersive:{name:'沉浸',daily:40,frames:8,rounds:2},
} as const;
export type VideoLimits={seconds:number;daily:number};
export function validDuration(n:unknown):n is number {
  return typeof n==='number' && Number.isInteger(n) && n>=10 && n<=300;
}
export function customLimits(value:unknown):VideoLimits|undefined {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2)return;
  const {seconds,daily}=value as VideoLimits;
  if(validDuration(seconds)&&Number.isInteger(daily)&&daily>=1&&daily<=40)return {seconds,daily};
}
export type Mode=keyof typeof limits;
export function mode(x:unknown):Mode{
 return typeof x==='string'&&Object.hasOwn(limits,x)?x as Mode:'eco';
}
export type Clip={data?:string;at?:number};
export function audioEndpoint(){
 const raw=process.env.CITY_VIDEO_ASR_URL,model=process.env.CITY_VIDEO_ASR_MODEL?.trim();
 if(!raw||!model)return;
 try{
  const u=new URL(raw);
  if(u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/audio/transcriptions'))return;
  if(u.protocol!=='https:'&&!(u.protocol==='http:'&&u.hostname==='127.0.0.1'))return;
  return {url:u.href,origin:u.origin,model};
 }catch{return;}
}
export async function transcribe(clip:Clip,origin:string,signal:AbortSignal,send=fetch){
 const cfg=audioEndpoint();
 if(!cfg||cfg.origin!==origin||signal.aborted||!clip.data||clip.data.length>400000||!/^GkXfo[A-Za-z0-9+/=]+$/.test(clip.data))return '';
 try{
  const form=new FormData(),key=process.env.CITY_VIDEO_ASR_KEY;
  form.set('model',cfg.model);
  form.set('file',new Blob([new Uint8Array(Buffer.from(clip.data,'base64'))],{type:'audio/webm'}),'clip.webm');
  const r=await send(cfg.url,{method:'POST',redirect:'error',body:form,headers:key?{Authorization:'Bearer '+key}:{},
   signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
  if(!r.ok||signal.aborted)return '';
  const d=await r.json();
  return !signal.aborted&&typeof d?.text==='string'?d.text.trim().replace(/\s+/g,' ').slice(0,120):'';
 }catch{return '';}
}
// Capture only this video's decoded audio track. Never request microphone access.
export const recordAudio='('+String(function(){
 const w=window as any,s=w.__cityTrial,v=s.v;
 if(!v.muted||v.paused||v.seeking||v.currentSrc!==s.src||v.ended)return;
 const track=v.captureStream().getAudioTracks()[0];
 if(!track)return;
 const recorder=new MediaRecorder(new MediaStream([track]),{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:32000});
 const epoch=s.epoch,start=v.currentTime,t=performance.now();
 recorder.ondataavailable=(e)=>{
  track.stop();
  const elapsed=v.currentTime-start;
  if(epoch!==s.epoch||!v.muted||elapsed<3||elapsed>7||Math.abs(elapsed-(performance.now()-t)/1000)>.4||e.data.size>280000)return;
  const r=new FileReader();
  r.onload=()=>{s.audio={data:String(r.result).split(',')[1],at:start}};
  r.readAsDataURL(e.data);
 };
 recorder.start();setTimeout(()=>{if(recorder.state==='recording')recorder.stop()},5500);
})+')()';

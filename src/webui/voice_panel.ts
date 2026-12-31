import {button,el,field,input,select,type Send} from './device_ui.ts';

const names:Record<string,string>={gpt:'龙娘 GPT',dafeiyu:'大飞鱼',hajimi:'哈基米',mang:'芒'};
function check(value:boolean){
  const n=input();n.type='checkbox';n.checked=value;return n;
}
async function wav(blob:Blob){
  const ctx=new AudioContext({sampleRate:16000});
  try{
    const audio=await ctx.decodeAudioData(await blob.arrayBuffer()),samples=audio.getChannelData(0);
    const bytes=new Uint8Array(44+samples.length*2),v=new DataView(bytes.buffer);
    for(const [i,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']] as const)bytes.set(new TextEncoder().encode(str),i);
    for(const [i,n] of [[4,bytes.length-8],[16,16],[24,audio.sampleRate],[28,audio.sampleRate*2],[40,bytes.length-44]])v.setUint32(i,n,true);
    for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(i,n,true);
    samples.forEach((s,i)=>v.setInt16(44+i*2,Math.min(1,Math.max(-1,s))*32767,true));
    let raw='';
    for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(raw);
  }finally{await ctx.close()}
}
function beep(){
  const ctx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain();
  gain.gain.value=.04;tone.connect(gain).connect(ctx.destination);
  tone.onended=()=>void ctx.close();tone.start();tone.stop(ctx.currentTime+.07);
}

// The target is frozen when recording starts, including during confirmation.
export function voiceInput(send:Send,owner:string,signal:AbortSignal,done:(s:any)=>void,game=false){
  const box=el('article'),status=el('small'),draft=input();
  let cfg:any,stop:(()=>void)|undefined,cancel:(()=>void)|undefined,held=false,busy=false;
  const call=(action:string,data={})=>send({action,owner,...data});
  const accept=button('确认发送',async()=>{
    const s=await call('submit_transcript',{target:accept.dataset.target,text:draft.value,confirmed:true});
    draft.value='';draft.hidden=accept.hidden=true;status.textContent='已发送';done(s);
  },true);
  draft.hidden=accept.hidden=true;
  const mic=button('🎙 语音输入',()=>{if(stop)stop();else void start()});
  async function start(){
    if(busy||signal.aborted)return;
    busy=true;
    let stream:MediaStream|undefined,timer:ReturnType<typeof setTimeout>|undefined,opened=false;
    try{
      const s=await call('state');
      if(s.audio_disabled)throw Error('本机音频已禁用');
      if(signal.aborted)return;
      cfg=s.stt;
      await call('record_start',game?{target:'game'}:{});
      opened=true;
      if(signal.aborted)return;
      if(cfg.beep_enabled)beep();
      let payload;
      if(cfg.backend==='browser_speech'){
        const Recognition=(window as any).SpeechRecognition??(window as any).webkitSpeechRecognition;
        if(!Recognition)throw Error('浏览器不支持语音识别，请切换后端');
        const r=new Recognition();r.lang='zh-CN';
        payload=await new Promise((resolve,reject)=>{
          r.onresult=(e:any)=>resolve({text:e.results[0][0].transcript});
          r.onerror=r.onend=()=>reject(Error('未识别到语音'));
          r.start();stop=()=>r.stop();cancel=()=>r.abort();
          mic.textContent='结束录音';timer=setTimeout(stop,25000);
        });
      }else{
        stream=await navigator.mediaDevices.getUserMedia({audio:true});
        if(signal.aborted)return;
        const recorder=new MediaRecorder(stream),parts:Blob[]=[];
        const blob=await new Promise<Blob>((resolve,reject)=>{
          recorder.ondataavailable=e=>parts.push(e.data);
          recorder.onerror=()=>reject(Error('录音失败'));
          recorder.onstop=()=>resolve(new Blob(parts,{type:recorder.mimeType}));
          recorder.start();
          stop=cancel=()=>{if(recorder.state==='recording')recorder.stop()};
          mic.textContent='结束录音';timer=setTimeout(stop,25000);
        });
        stream.getTracks().forEach(t=>t.stop());
        if(signal.aborted)return;
        payload={audio:await wav(blob)};
      }
      if(signal.aborted)return;
      status.textContent='正在识别…';stop=undefined;
      opened=false;
      const result=await call('record_stop',payload);
      if(signal.aborted)return;
      if(result.draft){
        draft.value=result.draft;accept.dataset.target=result.target;
        draft.hidden=accept.hidden=false;status.textContent='待发送至'+(result.target==='game'?'游戏':'手机');
      }else{status.textContent='已发送';done(result)}
    }catch(e){status.textContent=String(e)}
    finally{
      clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());
      if(opened)await call('record_stop',{cancel:true}).catch(()=>{});
      stop=cancel=undefined;busy=false;mic.textContent='🎙 语音输入';
    }
  }
  signal.addEventListener('abort',()=>cancel?.(),{once:true});
  void call('state').then(s=>{
    cfg=s.stt;
    if(cfg.ptt_enabled)status.textContent='按住 '+cfg.ptt_key+' 对讲';
  }).catch(e=>status.textContent=String(e));
  window.addEventListener('keydown',e=>{
    if(e.repeat||!cfg?.ptt_enabled||!box.getClientRects().length||e.key.toLowerCase()!==cfg.ptt_key.toLowerCase()
      ||(e.target as Element)?.closest?.('input,textarea,select,[contenteditable]'))return;
    e.preventDefault();held=true;void start();
  },{signal});
  window.addEventListener('keyup',e=>{
    if(held&&e.key.toLowerCase()===cfg.ptt_key.toLowerCase()){held=false;stop?.()}
  },{signal});
  window.addEventListener('blur',()=>{if(held){held=false;stop?.()}},{signal});
  box.append(mic,status,draft,accept);box.className='voice-input';return box;
}

export function mountVoice(root:HTMLElement,send:Send,signal:AbortSignal){
  let tab='对讲',current:AbortController|undefined;
  signal.addEventListener('abort',()=>current?.abort());
  return async(show=true)=>{
    current?.abort();
    if(!show)return;
    const page=current=new AbortController();
    try{
      const initial=await send({action:'state'});
      const call=async(action:string,data={})=>paint(await send({action,owner:initial.owner,...data}));
      function paint(s:any){
        if(page.signal.aborted||s.owner!==initial.owner)return;
        const tabs=el('nav'),body=el('section');
        tabs.className='voice-tabs';
        for(const name of ['对讲','状态','角色','记录']){
          tabs.append(button(name,()=>{tab=name;paint(s)},name===tab));
        }
        root.replaceChildren(tabs,body);
        if(tab==='对讲'){
          const c=s.stt,key=input(c.ptt_key),ptt=check(c.ptt_enabled),beep=check(c.beep_enabled);
          const mode={confirm:'确认发送',direct:'直接发送'};
          const backend=select({browser_speech:'浏览器识别',local_paraformer:'本地 Paraformer',openai_stt:'OpenAI STT'},c.backend);
          const target=select({auto:'自动',phone:'手机',game:'游戏'},c.ptt_target);
          const phone=select(mode,c.send_mode_phone),game=select(mode,c.send_mode_game);
          const msg=input();msg.placeholder='输入对讲文字…';
          body.append(voiceInput(send,s.owner,page.signal,paint),msg,button('发送到手机',()=>call('submit_transcript',{text:msg.value,target:'phone',confirmed:true})),
            ...s.talk.slice(-6).map((m:any)=>el('p',(names[m.role]||'主人')+' · '+m.text)),
            field('识别',backend),field('启用按键',ptt),field('按键',key),field('目标',target),field('手机',phone),field('游戏',game),field('提示音',beep),
            button('保存对讲',()=>call('configure_stt',{backend:backend.value,ptt_enabled:ptt.checked,ptt_key:key.value,
              ptt_target:target.value,send_mode_phone:phone.value,send_mode_game:game.value,beep_enabled:beep.checked}),true));
        }else if(tab==='状态'){
          const backend=select({local_8097:'本机 8097',remote:'远程 TTS',edge:'Edge',off:'关闭'},s.backend);
          const master=select({all_on:'开启',off:'静音'},s.master);
          body.append(field('总开关',master),field('合成',backend),
            button('保存设置',()=>call('configure',{master:master.value,backend:backend.value}),true),
            button('检查当前配置',()=>call('probe')),el('p',s.audio_disabled?'本机音频已禁用':s.available===undefined?'':s.available?'后端已配置':'后端不可用'));
        }else if(tab==='角色'){
          for(const [role,name] of Object.entries(names)){
            const cfg=s.roles[role],enabled=check(cfg.enabled),voice=input(cfg.voice),speed=input(cfg.speed,.5,2,.1);
            const card=el('article');
            card.append(field(name,enabled),field('音色',voice),field('语速',speed),
              button('保存',()=>call('set_role',{role,enabled:enabled.checked,voice:voice.value,speed:speed.valueAsNumber})),
              button('试听',()=>call('preview',{role})));body.append(card);
          }
        }else body.append(button('清空记录',()=>call('clear_log')), ...s.log.map((r:any)=>el('p',new Date(r.time).toLocaleTimeString()+' · '+names[r.role]+' · '+r.status+'　'+r.text)));
      }
      paint(initial);
    }catch(e){if(!page.signal.aborted)root.textContent=String(e)}
  };
}

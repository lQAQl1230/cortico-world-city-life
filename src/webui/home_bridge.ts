import * as THREE_MOD from './home/three.min.js';
import './home/home_layout.js';
import './home/home_adapter.js';
import './home/home_registry.js';
import './home/home_owner.js';
import './home/home_companion.js';
import './home/home_renderer.js';
import './home/home_scene.js';

// The scene modules look up THREE at mount time. esbuild wraps r147's UMD exports.
const globals = window as any;
globals.THREE = THREE_MOD;

type Options = {
  ctx: { invoke(action:string, args:unknown[]):Promise<any> };
  hostEl: HTMLElement;
  art: (cid:string)=>{sprite:string,folder?:string} | undefined;
  weather: ()=>string;
  onJump: (target:string, context:any)=>void;
  onFallback2d: (reason:string)=>void;
  onError: (message:string)=>void;
};

export function createCoopanionHome3D(opts:Options) {
  const {ctx,hostEl,onError}=opts;
  const scene=globals.CityLifeHomeScene;
  let destroyed=false, visible=false, serial=0, pendingSnapshot:unknown;
  const invoke=(action:string, fields:object={})=>ctx.invoke('homeAction',[{action,...fields}]);
  const cache=new Map<string,Promise<any>>();
  function cached(key:string, fetch:()=>Promise<any>) {
    if (!cache.has(key)) cache.set(key,fetch().catch(error=>{
      cache.delete(key);
      throw error;
    }));
    return cache.get(key)!;
  }
  // Coopanion member IDs identify instances, while pose folders identify artwork.
  const folder=(cid:string)=>opts.art(cid)?.folder ?? cid;
  const manifest=()=>cached('manifest',async()=>{
    const data=await invoke('poseManifest');
    return {...data,companions:new Proxy(data.companions,{
      get:(poses,cid:string)=>poses[folder(cid)]
    })};
  });
  const asset=(file:string)=>{
    if (/^pet_[^/]+\.png$/.test(file)) return opts.art(decodeURIComponent(file.slice(4,-4)))?.sprite || null;
    if (!file.startsWith('owner/')) file=file.replace(/^[^/]+/,id=>folder(decodeURIComponent(id)));
    return cached(file,async()=>(await invoke('poseAsset',{file})).dataUrl);
  };
  globals.__CITY_LIFE_POSE_MANIFEST__=manifest;
  globals.__CITY_LIFE_POSE_URL__=asset;

  const jump=(target:string, context:any={})=>opts.onJump(target,{
    ...context,homeSnapshot:context.homeSnapshot ?? scene.getViewSnapshot()
  });
  const guestbook=(target:string,text:string)=>change('guestbook',{target:target || 'all',text});
  const unsupported=()=>onError('当前版本暂不支持此操作');
  const callbacks={
    onSetTheme:(theme:string)=>change('theme',{theme}),
    onStartSession:(session_type:string,participants?:string[])=>change('sessionStart',{session_type,participants}),
    onEndSession:(session_id:string)=>change('sessionEnd',{session_id}),
    onInviteToZone:(cid:string,zone_id:string,activity:string)=>change('inviteZone',{cid,zone_id,activity}),
    onAddGuestbook:guestbook,
    onAddGuestbookNote:(text:string,target:string)=>guestbook(target,text),
    onTriggerTheater:()=>change('theaterTrigger'),
    onQuickChat:async(cid:string,text:string,_speak:boolean,request_id:string,history:{role:string;text:string}[]=[])=>({
      ...await invoke('quickChat',{cid,text,history:history.slice(-4).map(({role,text})=>({role,text:[...text].slice(0,80).join('')}))}),request_id
    }),
    onAddItem:(zone:string|{name:string},name?:string)=>change('item',{name:typeof zone==='string'?name:zone.name}),
    onRefresh:update, onJump:jump, onFallback2d:opts.onFallback2d,
    onOpenVoice:(cid:string)=>jump('voice',{cid}),
    onTakePhoto:(cid:string)=>jump('gallery',{cid}),
    onChangeOotd:(_:string,name:string)=>change('wear',{name}),
    onDeleteItem:unsupported,onPlaceFurniture:unsupported,onToggleFurniture:unsupported
  };

  // Reuse the scene envelope on polls to preserve focused forms and unsent drafts.
  const payload:any={today:{},name:(cid:string)=>payload.hub.members[cid]?.name || cid};
  function render(hub:any) {
    if (!visible || destroyed) return;
    // The shared renderer parses ISO timestamps. The engine stores epoch milliseconds.
    hub.server_time=new Date(hub.server_time).toISOString();
    for (const item of [hub.active_session,hub.mini_theater,...hub.scene_traces]) {
      if (item) item.expires_at=new Date(item.expires_at).toISOString();
    }
    hub.guestbook=hub.guestbook.map((n:any)=>({...n,target_cid:n.target==='all'?'':n.target}));
    hub.timeline=hub.timeline.map((event:any)=>typeof event==='string'?{summary:event}:event);
    payload.hub=hub;
    payload.today.weather=opts.weather();
    if (!scene.isMounted(hostEl)) scene.mount(hostEl,callbacks);
    if (!scene.isMounted(hostEl)) return;
    scene.update(payload);
    if (pendingSnapshot) {
      scene.restoreViewSnapshot(pendingSnapshot);
      pendingSnapshot=undefined;
    }
  }
  async function update() {
    if (!visible || destroyed) return;
    const ticket=++serial;
    try {
      const hub=await invoke('homeHub');
      if (ticket===serial) render(hub);
    } catch(error) {
      if (ticket!==serial) return;
      if (scene.isMounted(hostEl)) onError(String(error));
      else opts.onFallback2d(String(error));
    }
  }
  async function change(action:string,fields?:object) {
    try {
      await invoke(action,fields);
      await update();
      return true;
    } catch(error) {
      if (!destroyed) onError(String(error));
      return false;
    }
  }
  return {
    update,
    setVisible(value:boolean) {
      if (destroyed || visible===value) return;
      visible=value;
      ++serial;
      if (scene.isMounted(hostEl)) scene.setActive(value);
      if (value) void update();
    },
    restoreSnapshot(snap:unknown) {
      pendingSnapshot=snap;
      if (visible && scene.isMounted(hostEl)) scene.restoreViewSnapshot(snap);
    },
    destroy() {
      destroyed=true;
      ++serial;
      if (scene.isMounted(hostEl)) scene.destroy();
      cache.clear();
      if (globals.__CITY_LIFE_POSE_URL__===asset) {
        delete globals.__CITY_LIFE_POSE_MANIFEST__;
        delete globals.__CITY_LIFE_POSE_URL__;
      }
    }
  };
}

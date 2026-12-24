import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import type {BrowserContext,Page} from '../vendor/playwright-core/index.js';

export function directory(dataDir:string,owner:string){
 const tag=createHash('sha256').update(JSON.stringify([resolve(dataDir),owner])).digest('hex');
 return join(process.platform==='win32'&&process.env.LOCALAPPDATA||homedir(),'.coopanion-city','edge',tag);
}
export async function dedicated(path:string,visible:boolean){
 const {chromium}=await import('../vendor/playwright-core/index.mjs');
 const context=await chromium.launchPersistentContext(path,{channel:'msedge',headless:!visible,
   chromiumSandbox:true,timeout:15000,acceptDownloads:false,serviceWorkers:'block',
   args:['--mute-audio','--disable-sync','--disable-background-networking']});
 return context;
}
export async function signedIn(page:Page,ms:number){
 // Only the site's yes/no login indicator is used. Never export browser storage.
 const result=page.waitForResponse(r=>{
   const u=new URL(r.url());
   return u.origin==='https://api.bilibili.com'&&u.pathname==='/x/web-interface/nav'&&r.status()===200;
 },{timeout:ms}).then(async r=>(await r.json())?.data?.isLogin===true).catch(()=>false);
 await page.goto('https://www.bilibili.com/',{waitUntil:'commit',timeout:ms});
 return result;
}
export class Identity {
 private current?:{owner:string,stop:AbortController};
 private last?:{owner:string,message:string};
 open=dedicated;
 get busy(){return !!this.current;}
 stop(){this.current?.stop.abort();}
 status(owner:string){
   return {busy:this.busy,message:this.current?(this.current.owner===owner?'请在独立 Edge 登录，完成后关闭该窗口。':'其他伙伴的登录窗口尚未关闭。'):this.last?.owner===owner?this.last.message:''};
 }
 start(owner:string,dir:string){
   if(this.current)throw Error('正在登录');
   const stop=new AbortController();
   this.current={owner,stop};
   void (async()=>{
     let ctx:BrowserContext|undefined,message='未确认登录。请重新打开独立 Edge，完成登录后等待首页加载再关闭。';
     const close=()=>{void ctx?.close().catch(()=>{});};
     const timer=setTimeout(()=>stop.abort(),600000);
     try{
       ctx=await this.open(dir,true);
       if(stop.signal.aborted)return;
       stop.signal.addEventListener('abort',close,{once:true});
       const closed=new Promise<void>(done=>ctx!.once('close',()=>done()));
       const page=ctx.pages()[0]??await ctx.newPage();
       await page.goto('https://www.bilibili.com/',{waitUntil:'commit',timeout:20000});
       await closed;
       message='登录窗口已关闭。选择个人模式后，每次播放前会核实登录状态。';
     }catch{message='独立 Edge 未就绪，请检查浏览器、网络或关闭占用此配置的窗口。';}
     finally{
       clearTimeout(timer);stop.signal.removeEventListener('abort',close);
       await ctx?.close().catch(()=>{});
       this.last={owner,message:stop.signal.aborted?'登录已结束。':message};
       this.current=undefined;
     }
   })();
 }
}

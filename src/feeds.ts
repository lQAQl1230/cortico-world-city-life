import type {Page} from '../vendor/playwright-core/index.js';
export type Feed='search'|'popular'|'related'|'home';
export function source(v:unknown):Feed{return v==='home'||v==='related'||v==='popular'?v:'search';}
const BV=/^BV[a-zA-Z0-9]{10}$/;
export function endpoint(key:Feed,bv:string){
 const host='https://api.bilibili.com/x/web-interface/';
 if(key==='related'&&BV.test(bv))return host+'archive/related?bvid='+bv;
 if(key==='popular')return host+'popular?pn=1&ps=30';
 if(key==='home')return host+'index/top/feed/rcmd?ps=20&fresh_type=3';
 return '';
}
export function parse(data:any){
 const arr=data?.code===0&&(data.data?.list??data.data?.item??data.data);
 if(!Array.isArray(arr))return [];
 return arr.slice(0,30).filter(x=>typeof x?.bvid==='string'&&BV.test(x.bvid)&&typeof x.title==='string'&&
  !x.ad_info&&!x.is_ad&&(!x.goto||x.goto==='av')&&Number.isInteger(x.duration)&&x.duration<=1200&&x.duration>=60)
 .map(x=>({bvid:x.bvid,title:x.title.trim(),duration:Math.floor(x.duration/60)+':'+String(x.duration%60).padStart(2,'0')}));
}
export async function feed(page:Page,key:Feed,bv:string,signal:AbortSignal){
 const url=endpoint(key,bv);
 if(!url)return [];
 signal.throwIfAborted();
 const data=await page.evaluate('(async()=>{const r=await fetch('+JSON.stringify(url)+',{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(2500)});return r.ok?await r.json():null})()').catch(()=>null);
 signal.throwIfAborted();
 return parse(data);
}

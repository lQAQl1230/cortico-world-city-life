import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {request as http} from 'node:http';
import {request as https} from 'node:https';
import {publicIP} from './open_reader.ts';

type Kind = 'local' | 'comfy' | 'models' | 'public' | 'webhook';
const hostOf = (u:URL) => u.hostname.replace(/^\[|\]$/g,'');
const loopback = (h:string) => h==='localhost'||h==='::1'||(isIP(h)===4&&h.startsWith('127.'));
const denied = '禁止内网探测。云端只允许公网 HTTPS，本地服务只允许环回地址。';

export function checkedUrl(raw:string,kind:Kind){
  if(typeof raw!=='string'||raw.length>4096||!/^(https?):\/\/[^/?#@%]+(?:[/?]|$)/i.test(raw)||
     /[\s\\#\p{Cc}\p{Cf}]/u.test(raw))throw Error('地址格式无效，请检查协议、端口或凭据');
  let url:URL;
  try{url=new URL(raw)}catch{throw Error('地址格式无效，请检查协议和端口')}
  const host=hostOf(url);
  if(url.username||url.password||url.port==='0')throw Error('地址不能包含凭据或无效端口');
  if(kind==='local'||kind==='comfy'||kind==='webhook'&&loopback(host)){
    if(!loopback(host))throw Error(denied);
  }else if(url.protocol!=='https:'||(isIP(host)?!publicIP(host):
      !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(host)||/(^|\.)(localhost|local|internal|lan|home|arpa|onion)$/i.test(host))){
    throw Error(denied);
  }
  return url;
}

// Never echo embedded credentials, query strings, fragments or opaque path tokens.
export function maskedUrl(raw:string){
  if(!raw)return '';
  try{
    const u=new URL(raw);
    if(!/^https?:$/.test(u.protocol))return '';
    const path=u.pathname.replace(/\/(?:[^/]{32,}|(?:sk-|key=|token=)[^/]*)/gi,'/***');
    return u.origin+(path==='/'&&!raw.slice(raw.indexOf('://')+3).includes('/')?'':path)+(u.search?'?***':'');
  }catch{return ''}
}

export type Detail={ok:boolean,status:'ok'|'warning'|'error'|'unconfigured',latency_ms:number,http_status:number|null,message:string};
export function unconfigured(message='未配置地址'):Detail{
  return {ok:false,status:'unconfigured',latency_ms:0,http_status:null,message};
}
const resolveAll=async(host:string)=>(await lookup(host,{all:true,verbatim:true})).map(r=>r.address);

// The deadline includes DNS. Check every answer and dial only the selected literal.
// No proxy, cookies, redirects, response bodies or generation endpoints.
export async function probeLink(raw:string,kind:Kind,key='',resolve=resolveAll):Promise<Detail>{
  if(!raw)return unconfigured();
  const start=performance.now();
  const detail=(status:Detail['status'],message:string,http_status:number|null=null):Detail=>{
    const latency_ms=Math.round(performance.now()-start);
    return {ok:status==='ok',status,latency_ms,http_status,message:status==='ok'?'连通 · '+latency_ms+' ms':message};
  };
  let url:URL;
  try{url=checkedUrl(raw,kind)}catch(e){return detail('error',(e as Error).message)}
  const host=hostOf(url),local=loopback(host);
  const headers:Record<string,string>={Host:url.host,Connection:'close'};
  let method='HEAD',path=url.pathname;
  if(kind==='comfy'){
    method='GET';path='/system_stats';
  }else if(kind==='models'){
    method='GET';
    path=path.replace(/\/+$/,'').replace(/\/(?:chat\/completions|images\/(?:generations|edits)|models)$/,'')+'/models';
    if(key&&/^[\x21-\x7e]+$/.test(key))headers.Authorization='Bearer '+key;
  }
  const cancel=new AbortController();
  const timer=setTimeout(()=>cancel.abort(),2900);
  async function run(){
    const ips=local?[host==='localhost'?'127.0.0.1':host]:isIP(host)?[host]:await resolve(host);
    if(!ips.length||!local&&!ips.every(publicIP))return detail('error',denied);
    cancel.signal.throwIfAborted();
    const code=await new Promise<number>((done,fail)=>{
      const req=(url.protocol==='https:'?https:http)({
        hostname:ips[0],port:url.port||undefined,servername:isIP(host)?'':host,
        method,path,headers,signal:cancel.signal,agent:false,rejectUnauthorized:true,
      },res=>{done(res.statusCode||0);res.destroy()});
      req.on('error',fail);req.end();
    });
    if(code>=200&&code<300)return detail('ok','',code);
    const messages:Record<number,string>={
      401:'密钥错误或缺失，请核对已保存的密钥',403:'权限不足或服务拒绝访问',
      404:'路径错误，请核对 API 根地址',405:'服务可达，但不支持此检测方法',429:'服务限流，请稍后重试',
    };
    const redirect=code>=300&&code<400;
    return detail(redirect||code===405||code===429?'warning':'error',
      'HTTP '+code+' · '+(redirect?'未跟随重定向':messages[code]||'服务异常'),code);
  }
  try{
    return await Promise.race([run(),new Promise<Detail>(done=>{
      cancel.signal.addEventListener('abort',()=>done(detail('error','连接超时（3 秒）')),{once:true});
    })]);
  }catch(e){
    const code=(e as NodeJS.ErrnoException).code;
    return detail('error',cancel.signal.aborted||code==='ETIMEDOUT'?'连接超时（3 秒）':
      code==='ECONNREFUSED'?'端口未开，请确认本地服务和端口':
      code==='ENOTFOUND'||code==='EAI_AGAIN'?'域名解析失败，请核对地址':'连接失败，请检查网络或 HTTPS 证书');
  }finally{clearTimeout(timer)}
}

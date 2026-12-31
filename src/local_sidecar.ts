import {createServer,type Server} from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {resolveMediaPython} from './media_pipe.ts';

export type Think=(brief:string)=>Promise<string|null>;
export async function think(fn:Think,prompt:string,ms=12000){
  let timer:NodeJS.Timeout|undefined;
  try{
    return await Promise.race([fn(prompt),new Promise<null>(resolve=>{
      timer=setTimeout(()=>resolve(null),ms);
    })]);
  }catch{return null}finally{clearTimeout(timer)}
}
export const media=fileURLToPath(new URL('../media/',import.meta.url));
export function python(args:string[],env:Record<string,string>={}){
  const exe=resolveMediaPython();
  if(!exe)throw Error('请设置 CITY_MEDIA_PYTHON');
  const clean:Record<string,string>={PYTHONUTF8:'1',PYTHONNOUSERSITE:'1',...env};
  for(const key of ['CITYLIFE_DISABLE_REAL_INPUT','CITYLIFE_DISABLE_LOCAL_AUDIO','SystemRoot','WINDIR','PATH','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)','ProgramData','COMSPEC','SystemDrive']){
    if(process.env[key])clean[key]=process.env[key]!;
  }
  return spawn(exe,['-B',...args],{cwd:media,windowsHide:true,env:clean,stdio:'pipe'});
}
export function runPython(args:string[],env:Record<string,string>={},input='',timeout=20000):Promise<any>{
  return new Promise((resolve,reject)=>{
    const child=python(args,env);
    const timer=setTimeout(()=>child.kill(),timeout);
    let out='',err='';
    child.stdout.setEncoding('utf8').on('data',s=>out+=s);
    child.stderr.setEncoding('utf8').on('data',s=>err+=s);
    child.stdin.on('error',()=>{}).end(input);
    child.once('error',reject);
    child.once('close',code=>{
      clearTimeout(timer);
      try{
        const value=JSON.parse(out);
        if(code!==0||value.ok===false)reject(Error(value.error||'助手调用失败'));
        else resolve(value);
      }catch{reject(Error(err.trim().slice(-240)||'Python 助手未响应'))}
    });
  });
}

type Handler=(path:string,body:any)=>Promise<any>;
export class Loopback {
  readonly id=randomUUID();
  private server?:Server;
  private opening?:Promise<string>;
  constructor(private handler:Handler,private token=''){}
  open(){
    if(this.opening)return this.opening;
    const server=this.server=createServer(async(req,res)=>{
      res.setHeader('content-type','application/json; charset=utf-8');
      res.setHeader('cache-control','no-store');
      const deny=(code:number)=>{res.writeHead(code);res.end('{"ok":false}')};
      const addr=server.address();
      if(!addr||typeof addr==='string'||req.socket.remoteAddress!=='127.0.0.1'||
        req.headers.host!=='127.0.0.1:'+addr.port||req.headers.origin||req.headers['sec-fetch-site']==='cross-site')return deny(403);
      const path=req.url||'';
      const read=!this.token&&req.method==='GET'&&path==='/api/v2/real-game/state';
      if(!read&&(req.method!=='POST'||req.headers['x-citylife-server-id']!==this.id||
        this.token&&req.headers['x-couse-session-token']!==this.token))return deny(403);
      try{
        const chunks:Buffer[]=[];let size=0;
        for await(const chunk of req){
          if((size+=chunk.length)>65536)return deny(413);
          chunks.push(chunk);
        }
        const body=read?{}:JSON.parse(Buffer.concat(chunks).toString());
        if(!body||typeof body!=='object'||Array.isArray(body))return deny(400);
        const data=await this.handler(path,body);
        if(data===undefined)return deny(404);
        res.end(JSON.stringify({ok:true,data}));
      }catch{deny(400)}
    });
    server.requestTimeout=20000;
    return this.opening=new Promise<string>((resolve,reject)=>{
      server.once('error',reject);
      server.listen(0,'127.0.0.1',()=>{
        const addr=server.address();
        if(!addr||typeof addr==='string'||this.server!==server){server.close();reject(Error('服务已关闭'));return}
        server.unref();resolve('http://127.0.0.1:'+addr.port+'/');
      });
    });
  }
  close(){
    this.server?.close();this.server?.closeAllConnections();
    this.server=undefined;this.opening=undefined;
  }
}

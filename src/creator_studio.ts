import {randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {createReadStream,existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync,closeSync,openSync,readSync} from 'node:fs';
import {open} from 'node:fs/promises';
import {crc32} from 'node:zlib';
import {DeviceStore,type Echo} from './device_store.ts';
import {detectImageExt} from './image_studio.ts';
import {VideoBackends,clipExt,MAX_CLIP} from './video_backends.ts';

const COPY='caption_bilibili_douyin.txt',PROMPTS='prompt_pack_flow_muse_jimeng.txt';
const ratios=['9:16','16:9'];
type Shot={index:number,caption:string,visual_prompt:string,video_prompt:string,duration_sec:number,
  image_file:string,clip_file:string,clip_source:''|'manual'|'generated',manual_clip_stale:boolean,video_provider:string};
type Context={day:string,name:string,city:string,web:string[],active:()=>boolean,comfyUrl:string,
  draw:(shot:Shot,backend:string,style:string)=>Promise<Buffer>};
const outputs=()=>({cover_file:'',video_file:'',has_video:false,bundle_ready:false,video_error:''});
function clean(value:unknown,n:number){
  if(typeof value!=='string'||value.length>n)throw Error('请检查文本长度，上限 '+n+' 字');
  return value.replace(/[\s\p{Cc}\p{Cf}]+/gu,' ').trim();
}
function draft(a:any,c:Context){
  const topic=clean(a.topic??'',48),ratio=a.ratio??'9:16';
  let source=a.source_mode??'auto';
  if(source==='auto')source=c.web.length?'mixed':'city_life';
  if(!ratios.includes(ratio)||!['city_life','web_discovery','mixed','free'].includes(source))throw Error('请选择来源和画幅');
  if(source==='free'&&!topic)throw Error('请填写自由主题');
  const web=source==='city_life'||source==='free'?'':c.web.slice(0,2).join(' · ').slice(0,100)||topic;
  if(source==='web_discovery'&&!web)throw Error('请先阅读网页或填写网络选题');
  const seed=source==='free'?topic:source==='web_discovery'?web:c.city;
  const subject=topic||seed.slice(0,22)||'合租小窝';
  const title=subject+' · 光影手记';
  const beats=[
    ['如果给'+subject+'留一帧，你会选哪一秒？','窗边逆光，远景交代环境','slow push in'],
    ['我把'+seed.slice(0,32)+'留在了这一页。','手指划过速写本，纸面特写','rack focus to the sketch'],
    ...(web?[['让我停下来的，是'+web.slice(0,38)+'。','翻页，想象跃出纸面，'+web,'pan right, reveal the scene']]:[]),
    ['合上本子，光已经走到了另一边。','回到窗边，侧影和暮色同框','gentle pull back, fade out']
  ];
  const shots:Shot[]=beats.map(([caption,visual,motion],i)=>({index:i+1,caption,visual_prompt:[subject,visual,seed].join('，'),
    video_prompt:visual+'，'+motion+', continuous motion',duration_sec:5,image_file:'',clip_file:'',clip_source:'',manual_clip_stale:false,video_provider:''}));
  return {project_id:randomUUID(),title,source_theme:source,ratio,style:'cinematic',shots,revision:1,
    review:{approved:false,note:''},status:'draft',outputs:outputs(),created_at:new Date().toISOString()};
}
type Project=ReturnType<typeof draft>;
export type CreatorProject=Project & ReturnType<typeof texts>;
function texts(p:Project){
  const description=p.shots[0].caption+'\n#桌宠 #城市生活 #分镜短片';
  const bilibili=p.title+'\n'+description,douyin=Array.from(p.title).slice(0,30).join('')+'\n'+description;
  const prompts=[p.title+' · '+p.ratio+' · '+p.style+' · Flow / Muse / 即梦',
    ...p.shots.map(s=>'镜头 '+s.index+' · '+s.duration_sec+' 秒\n字幕　'+s.caption+'\n画面　'+s.visual_prompt+'\n运镜　'+s.video_prompt)].join('\n\n');
  let sec=0;
  const stamp=(t:number)=>'00:00:'+String(t).padStart(2,'0')+',000';
  const subtitles=p.shots.map(s=>s.index+'\n'+stamp(sec)+' --> '+stamp(sec+=s.duration_sec)+'\n'+s.caption.replace(/[<>{}]/g,'')+'\n').join('\n');
  return {bilibili,douyin,prompts,subtitles};
}
function invalidate(s:Shot){
  if(s.clip_source==='manual'&&s.clip_file)s.manual_clip_stale=true;
  else Object.assign(s,{clip_file:'',video_provider:'',clip_source:'',manual_clip_stale:false});
}
function shot(p:Project,index:number){
  if(!Number.isInteger(index)||!p.shots[index-1])throw Error('无效镜号');
  return p.shots[index-1];
}
function edit(p:Project,patch:any){
  if(!patch||Object.keys(patch).some(k=>!['title','style','ratio','shots'].includes(k)))throw Error('草稿字段无效');
  const reset=patch.style!==undefined&&patch.style!==p.style||patch.ratio!==undefined&&patch.ratio!==p.ratio;
  if(patch.title!==undefined)p.title=clean(patch.title,60);
  if(patch.ratio!==undefined)p.ratio=patch.ratio;
  if(patch.style!==undefined)p.style=patch.style;
  if(!ratios.includes(p.ratio)||!['cinematic','watercolor','anime','cyber','chibi'].includes(p.style))throw Error('画幅或画风无效');
  if(reset)for(const s of p.shots){s.image_file='';invalidate(s)}
  const list=patch.shots??[];
  if(!Array.isArray(list)||list.length>p.shots.length)throw Error('分镜无效');
  for(const [i,row] of list.entries()){
    const s=shot(p,row.index??i+1);
    for(const [k,v] of Object.entries(row)){
      if(k==='index')continue;
      if(k==='duration_sec'){
        if(typeof v!=='number'||!Number.isInteger(v)||v<3||v>8)throw Error('每镜 3 至 8 秒');
        if(v!==s.duration_sec){s.duration_sec=v;invalidate(s)}
      }else if(k==='visual_prompt'||k==='video_prompt'||k==='caption'){
        const next=clean(v,k==='caption'?80:800);
        if(next===s[k])continue;
        if(k==='visual_prompt')s.image_file='';
        s[k]=next;invalidate(s);
      }else throw Error('不允许修改素材或审批字段');
    }
  }
  p.review={approved:false,note:''};
}
function selfReview(p:Project,name:string){
  const total=p.shots.reduce((n,s)=>n+s.duration_sec,0);
  if(!p.title||p.shots.length<3||p.shots.length>6||total<9||total>45)throw Error('请检查标题和分镜，时长须在 9 至 45 秒之间');
  const seen=new Set<string>();
  for(const s of p.shots){
    if(!s.caption||!s.visual_prompt||!s.video_prompt||seen.has(s.caption)||seen.has(s.visual_prompt))
      throw Error('第 '+s.index+' 镜有空项、重复字幕或重复画面，请修订');
    seen.add(s.caption);seen.add(s.visual_prompt);
  }
  p.review={approved:true,note:(name||'伙伴')+'核过 '+p.shots.length+' 镜，共 '+total+' 秒。首镜「'+p.shots[0].caption.slice(0,20)+'」开场，画面与字幕无重复。'};
}

export function hasFFmpeg(){
  return spawnSync('ffmpeg',['-version'],{windowsHide:true,timeout:5000,stdio:'ignore'}).status===0;
}
function file(dir:string,name:string){
  if(!/^[a-z0-9_-]+\.(mp4|webm|jpg|webp|png|txt|srt)$/i.test(name))throw Error('素材名称无效');
  const path=join(dir,name);
  if(existsSync(path)){
    const st=lstatSync(path);
    if(!st.isFile()||st.nlink!==1)throw Error('素材不可使用链接');
  }
  return path;
}
function run(dir:string,args:string[],signal:AbortSignal){
  return new Promise<void>((ok,fail)=>{
    const child=spawn('ffmpeg',['-nostdin','-v','error','-n',...args],{cwd:dir,windowsHide:true,stdio:'ignore',timeout:300000,signal});
    child.on('error',fail);child.on('close',code=>code===0?ok():fail(Error('合成失败')));
  });
}
const formats:Record<string,string>={png:'png_pipe',jpg:'jpeg_pipe',webp:'webp_pipe',mp4:'mov',webm:'matroska'};
function source(dir:string,name:string){
  file(dir,name);
  return ['-protocol_whitelist','file','-f',formats[name.split('.').pop()!],'-i',name];
}
const sizeOf=(p:Project)=>p.ratio==='9:16'?'720:1280':'1280:720';
const fit=(size:string)=>'scale='+size+':force_original_aspect_ratio=increase,crop='+size;
async function render(dir:string,p:Project,signal:AbortSignal){
  const size=sizeOf(p),args:string[]=[],filters:string[]=[];
  for(const [i,s] of p.shots.entries()){
    const sec=s.duration_sec;
    args.push(...source(dir,s.clip_file||s.image_file));
    const motion=s.clip_file?'fps=25,tpad=stop_mode=clone:stop_duration='+sec+',trim=duration='+sec:
      "zoompan=z='min(zoom+0.0005,1.08)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d="+(sec*25)+':s='+size.replace(':','x')+':fps=25';
    filters.push('['+i+':v:0]setpts=PTS-STARTPTS,'+fit(size)+','+motion+',setsar=1,format=yuv420p[v'+i+']');
  }
  const n=p.shots.length;
  filters.push(p.shots.map((_,i)=>'[v'+i+']').join('')+'concat=n='+n+':v=1:a=0[out]');
  const tmp=randomUUID()+'.mp4',cover=randomUUID()+'.png';
  try{
    await run(dir,[...args,'-f','srt','-i','subtitles.srt','-filter_complex',filters.join(';'),'-map','[out]','-map',n+':s:0',
      '-c:s','mov_text','-metadata:s:s:0','language=zho','-disposition:s:0','default','-c:v','libx264','-preset','veryfast','-threads','3',
      '-maxrate','6M','-bufsize','12M','-movflags','+faststart',tmp,'-map','0:v:0','-frames:v','1','-vf',fit(size),'-update','1',cover],signal);
    if(lstatSync(file(dir,tmp)).size<32||!lstatSync(file(dir,cover)).size)throw Error();
    renameSync(file(dir,cover),file(dir,'cover.png'));
    renameSync(file(dir,tmp),file(dir,'final.mp4'));
  }finally{for(const name of [tmp,cover])if(existsSync(join(dir,name)))unlinkSync(join(dir,name))}
}

// Store one entry at a time and use ZIP data descriptors to avoid buffering a whole project in memory.
async function exportZip(dir:string,p:Project){
  const names=[...new Set([COPY,PROMPTS,'subtitles.srt',p.outputs.video_file,p.outputs.cover_file,...p.shots.flatMap(s=>[s.image_file,s.clip_file])].filter(Boolean))];
  const dest=join(dir,'creator-'+randomUUID()+'.zip'),tmp=dest+'.tmp';
  const output=await open(tmp,'wx'),central:Buffer[]=[];
  let offset=0;
  const put=async (buf:Buffer)=>{await output.writeFile(buf);offset+=buf.length};
  try{
    try{
      for(const key of names){
        const path=file(dir,key),name=Buffer.from(key),start=offset;
        const h=Buffer.alloc(30),c=Buffer.alloc(46);
        h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(8,6);h.writeUInt16LE(33,12);
        h.writeUInt16LE(name.length,26);await put(h);await put(name);
        let size=0,crc=0;
        for await(const chunk of createReadStream(path)){
          size+=chunk.length;crc=crc32(chunk,crc);await put(chunk);
        }
        const data=Buffer.alloc(16);
        data.writeUInt32LE(0x08074b50);data.writeUInt32LE(crc,4);data.writeUInt32LE(size,8);data.writeUInt32LE(size,12);await put(data);
        c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);h.copy(c,6,4);data.copy(c,16,4);c.writeUInt32LE(start,42);
        central.push(c,name);
      }
      const end=Buffer.alloc(22),index=Buffer.concat(central);
      end.writeUInt32LE(0x06054b50);end.writeUInt16LE(names.length,8);end.writeUInt16LE(names.length,10);
      end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
      await put(index);await put(end);
    }finally{await output.close()}
    renameSync(tmp,dest);
    return {path:dest,files:names,size:offset};
  }catch{if(existsSync(tmp))unlinkSync(tmp);throw Error('素材导出失败，请检查磁盘和项目文件')}
}

const initial=()=>({projects:[] as Project[]});
export class CreatorStudio{
  private db:DeviceStore<ReturnType<typeof initial>>;
  readonly video:VideoBackends;
  private pending?:AbortController;
  private available?:boolean;
  private latestZip?:{project:string,revision:number,path:string};
  constructor(root:string,owner:string,private echo:Echo,video?:VideoBackends,
    private encoder={available:hasFFmpeg,render}){
    this.db=new DeviceStore(root,owner,'creator',initial);
    this.video=video??new VideoBackends(root,owner);
  }
  cancel(){this.pending?.abort();this.video.cancel()}
  private folder(p:Project){
    if(!/^[\da-f-]{36}$/.test(p.project_id))throw Error('无效项目');
    const dir=resolve(this.db.dir,p.project_id);
    mkdirSync(dir,{recursive:true});
    if(realpathSync(dir)!==dir)throw Error('工坊目录不可使用链接');
    return dir;
  }
  async action(a:any,c:Context){
    const {day}=c,db=this.db,s=db.read();
    const state=()=>({projects:s.projects.map(p=>({...p,...texts(p)})),video:this.video.state(day),
      busy:!!this.pending,ffmpeg:this.available??=this.encoder.available(),web:c.web});
    if(a.action==='state')return state();
    if(this.pending)throw Error('工坊忙碌中，请稍后刷新');
    if(a.action==='settings'){this.video.update(a.settings);return state()}
    if(a.action==='workflow'){this.video.upload(a.filename,a.workflow_json);return state()}
    if(a.action==='create_draft'){
      if(s.projects.length>=30)throw Error('请先删除不需要的项目');
      s.projects.unshift(draft(a,c));db.save(s);return state();
    }
    const p=s.projects.find(row=>row.project_id===a.project_id);
    if(!p||a.revision!==p.revision)throw Error('项目已变更，请刷新');
    const dir=this.folder(p);
    if(a.action==='asset'||a.action==='download'){
      const name=a.filename;
      let path:string;
      if(a.action==='download'){
        const zip=this.latestZip;
        if(!zip||zip.project!==p.project_id||zip.revision!==p.revision||zip.path!==a.path)throw Error('请重新导出');
        path=zip.path;
      }else{
        if(!name||![p.outputs.video_file,p.outputs.cover_file,...p.shots.flatMap(x=>[x.image_file,x.clip_file])].includes(name))throw Error('素材不可用');
        path=file(dir,name);
      }
      const stat=lstatSync(path),size=stat.size,offset=a.offset??0;
      if(!stat.isFile()||stat.nlink!==1)throw Error('素材不可使用链接');
      if(!Number.isSafeInteger(offset)||offset<0||offset>=size)throw Error('读取位置无效');
      const buf=Buffer.alloc(Math.min(512*1024,size-offset)),fd=openSync(path,'r');
      try{
        if(readSync(fd,buf,0,buf.length,offset)!==buf.length)throw Error('素材已变更');
        return {size,data:buf.toString('base64')};
      }finally{closeSync(fd)}
    }
    if(a.action==='export'){
      if(!p.outputs.bundle_ready)throw Error('还没有素材包');
      this.pending=new AbortController();
      try{
        const zip=await exportZip(dir,p);
        this.latestZip={project:p.project_id,revision:p.revision,path:zip.path};
        return zip;
      }finally{this.pending=undefined}
    }
    const save=()=>{p.revision++;db.save(s)};
    if(a.action==='mark_status'){
      if(!p.outputs.has_video||!((p.status==='ready'&&a.status==='published')||(p.status==='published'&&a.status==='ready')))throw Error('请先出片并审片');
      p.status=a.status;save();return state();
    }
    if(p.status==='published')throw Error('已标记发布，请先撤回待审');
    if(a.action==='delete'){
      s.projects=s.projects.filter(x=>x!==p);db.save(s);
      for(const name of new Set([COPY,PROMPTS,'subtitles.srt','cover.png','final.mp4',...p.shots.flatMap(x=>[x.image_file,x.clip_file])])){
        if(name&&existsSync(file(dir,name)))unlinkSync(file(dir,name));
      }
      return state();
    }
    const reset=()=>{p.status=p.review.approved?'reviewed':'draft';p.outputs=outputs()};
    const storeClip=(row:Shot,raw:Buffer,provider:string)=>{
      const name='clip_'+row.index+clipExt(raw);
      const tmp=join(dir,randomUUID()+'.tmp');
      writeFileSync(tmp,raw,{flag:'wx'});renameSync(tmp,file(dir,name));
      Object.assign(row,{clip_file:name,video_provider:provider,clip_source:provider==='manual'?'manual':'generated',manual_clip_stale:false});
      reset();save();
    };
    if(a.action==='update_draft'){edit(p,a.patch);reset();save()}
    else if(a.action==='self_review'){selfReview(p,c.name);reset();save()}
    else if(a.action==='attach_clip'){
      const row=shot(p,a.index);
      if(typeof a.data!=='string'||a.data.length>4*Math.ceil(MAX_CLIP/3)||typeof a.filename!=='string'||!/^[^/\\:\p{Cc}]{1,240}\.(mp4|webm)$/iu.test(a.filename))throw Error('请选取本地 MP4 / WebM，最大 40 MiB');
      const bytes=Buffer.from(a.data,'base64');
      if(!a.filename.toLowerCase().endsWith(clipExt(bytes)))throw Error('片段格式与扩展名不符');
      storeClip(row,bytes,'manual');
    }else{
      if(!p.review.approved)throw Error('请先让伙伴自审分镜');
      const controller=this.pending=new AbortController();
      const active=()=>!controller.signal.aborted&&c.active();
      const check=()=>{if(!active())throw Error('伙伴或权限已变更')};
      const draw=async(row:Shot)=>{
        check();
        const bytes=await c.draw(row,a.backend??'comfy',p.style);
        check();
        const ext=detectImageExt(bytes);
        if(!ext)throw Error('画室未返回有效图片');
        const name='shot_'+row.index+ext,tmp=join(dir,randomUUID()+'.tmp');
        writeFileSync(tmp,bytes,{flag:'wx'});renameSync(tmp,file(dir,name));
        row.image_file=name;invalidate(row);reset();save();
      };
      try{
        check();
        if(a.action==='redraw_shot')await draw(shot(p,a.index));
        else if(a.action==='generate_shot_video'){
          const row=shot(p,a.index),cfg=this.video.state(day).config,provider=cfg.default_provider;
          if(a.provider!==provider)throw Error('视频引擎已变更，请刷新');
          let frame:Buffer|undefined;
          if(row.image_file&&(cfg.send_keyframe_image||provider==='comfy_i2v')){
            if(provider==='openai_compat'||!row.image_file.endsWith('.png')){
              const tmp=randomUUID()+'.png';
              try{
                await run(dir,[...source(dir,row.image_file),'-frames:v','1','-vf',fit(sizeOf(p)),'-update','1',tmp],controller.signal);
                frame=readFileSync(file(dir,tmp));
              }catch{throw Error('首帧转换需要可用的 FFmpeg')}
              finally{if(existsSync(join(dir,tmp)))unlinkSync(join(dir,tmp))}
            }else frame=readFileSync(file(dir,row.image_file));
          }
          const clip=await this.video.generate(day,{provider,frame,comfyUrl:c.comfyUrl,ratio:p.ratio,
            prompt:row.visual_prompt+'\n'+row.video_prompt,duration_sec:row.duration_sec},active);
          check();storeClip(row,clip.bytes,clip.provider);
        }else if(a.action==='produce'||a.action==='reencode'){
          if(p.shots.some(row=>row.manual_clip_stale)&&a.keep_stale!==true)throw Error('请先确认是否沿用过时手动片段');
          if(a.action==='produce')for(const row of p.shots)if(!row.clip_file&&!row.image_file)await draw(row);
          if(p.shots.some(row=>!row.clip_file&&!row.image_file))throw Error('请先补齐每个镜头的素材');
          check();
          const {bilibili,douyin,prompts,subtitles}=texts(p);
          writeFileSync(file(dir,COPY),'B站\n'+bilibili+'\n\n抖音\n'+douyin);
          writeFileSync(file(dir,PROMPTS),prompts);
          writeFileSync(file(dir,'subtitles.srt'),subtitles);
          reset();p.outputs.bundle_ready=true;
          this.available=this.encoder.available();
          try{
            if(!this.available)throw Error();
            await this.encoder.render(dir,p,controller.signal);
            p.status='ready';Object.assign(p.outputs,{has_video:true,video_file:'final.mp4',cover_file:'cover.png'});
          }catch{
            p.status='partial_ready';p.outputs.cover_file=p.shots[0].image_file;
            p.outputs.video_error=this.available?'FFmpeg 合成失败，请检查素材与编码器':'未检测到 FFmpeg，可先导出分镜素材';
          }
          check();save();
          if(p.status==='ready')this.echo('creator');
        }else throw Error('工坊操作无效');
      }finally{this.pending=undefined}
    }
    return state();
  }
}

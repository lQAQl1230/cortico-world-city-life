import {askPage} from './device_ui.ts';
import {fold} from './device_ui.ts';
type Send=(arg:any)=>Promise<any>;
const node=(tag:string,value='')=>{const a=document.createElement(tag);a.textContent=value;return a};
function select(options:Record<string,string>){
 const s=document.createElement('select');for(const [k,v] of Object.entries(options))s.add(new Option(v,k));return s
}
function field(text:string,type='text'){
 const f=document.createElement('input');f.type=type;f.placeholder=text;f.autocomplete='off';f.setAttribute('aria-label',text);return f
}
function group(title:string,open=false){
 const a=document.createElement('details');a.open=open;a.append(node('summary',title));return a
}
const shops={wx:'微信读书',fq:'番茄小说',qd:'起点读书'};
const players={netease:'网易云音乐',qq:'QQ 音乐',soda:'汽水音乐',kugou:'酷狗音乐',apple:'Apple Music',file:'本地音频'};
export function mountMedia(root:HTMLElement,invoke:Send,owner:()=>string){
 let epoch=0,token='',track='',timer:any,objectURL='',audio:HTMLAudioElement|undefined,ac:AudioContext|undefined;
 let hidden=()=>{};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hidden()});
 let previous='',active='',openKey='';
 const notice=node('p');notice.setAttribute('role','status');
 const clean=()=>{
   hidden();hidden=()=>{};epoch++;clearTimeout(timer);
   if(token)void invoke({owner:previous,op:'music',mode:'stop',token}).catch(()=>{});
   token='';track='';audio?.pause();audio=undefined;
   if(objectURL)URL.revokeObjectURL(objectURL);objectURL='';
   void ac?.close().catch(()=>{});ac=undefined;
   root.replaceChildren();notice.textContent='';
 };
 window.addEventListener('pagehide',clean);
 async function show(key:string){
   if(active===key&&previous===owner()&&root.childElementCount)return;
   clean();active=key;previous=owner();
   if(!['songs','shelf'].includes(key))return;
   const id=previous,ticket=epoch;
   const current=()=>owner()===id&&epoch===ticket;
   const call=async(arg:any)=>{
     if(!current())throw Error('角色已变化');
     const r=await invoke({...arg,owner:id});
     if(!current())throw Error('角色已变化');
     if(!r||r.error)throw Error(({offline:'请先允许手机联网',unavailable:'暂时无法连接书源',invalid:'请检查授权信息',rejected:'授权被拒绝',full:'最多追更五本'} as any)[r?.error]||r?.error||'操作失败');
     return r;
   };
   const run=(fn:()=>any)=>async()=>{
     try{notice.textContent='';await fn()}catch(e){if(current())notice.textContent=(e as Error).message||'操作未完成'}
   };
   const btn=(name:string,fn:()=>any)=>{
     const b=document.createElement('button');b.type='button';b.textContent=name;
     b.onclick=async()=>{b.disabled=true;try{await run(fn)()}finally{b.disabled=false}};return b;
   };
   const check=(name:string,yes:boolean,fn:(on:boolean)=>any)=>{
     const lab=node('label'),f=field(name,'checkbox');f.checked=yes;
     f.onchange=async()=>{f.disabled=true;try{await fn(f.checked)}catch(e){f.checked=!f.checked;notice.textContent=(e as Error).message}finally{f.disabled=false}};
     lab.append(f,document.createTextNode(name));return lab;
   };
   const refresh=()=>{active='';return show(key)};
   root.className='cm-media '+key;
   const top=node('header');top.append(node('small',key==='songs'?'NOW LISTENING':'READING ROOM'),node('h2',key==='songs'?'一起听':'口袋书房'));
   root.append(top,notice,btn('刷新',refresh));
   await run(async()=>{
    if(key==='songs'){
      const music=(mode:string,extra={})=>call({op:'music',mode,...extra});
      const prefs=(await music('prefs')).prefs;
      const source=select(players),title=node('strong','等待播放'),status=node('p','在客户端播放，再开始同听。'),members=node('div');
      const disc=node('div','♫');disc.className='cm-disc';top.append(disc,title);
      const files=field('本地歌曲','file');files.multiple=true;files.accept='audio/*';files.hidden=true;
      const auto=field('自主选曲','checkbox'),autoLabel=node('label');autoLabel.append(auto,'从本地文件自主选一首');autoLabel.hidden=true;
      const joined=field('同城同听','checkbox'),join=node('label');join.append(joined,'同城同听 · 最多四只');
      source.onchange=()=>{files.hidden=autoLabel.hidden=source.value!=='file'};
      const controls=node('div'),output=node('div');
      const start=btn('开始同听',async()=>{
        if(token)return;
        const items=new Map<string,File>();
        if(source.value==='file'){
          for(const f of Array.from(files.files||[]).slice(0,60)){
            const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([f.name,f.size,f.lastModified])));
            items.set(Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join(''),f);
          }
          if(!items.size)throw Error('请先选择有权播放的音频文件');
          ac=new AudioContext();await ac.resume();
        }
        const x=await music('start',{source:source.value,queue:[...items.keys()],auto:auto.checked,group:joined.checked});
        token=x.token;source.disabled=joined.disabled=true;start.hidden=true;
        let analyser:AnalyserNode|undefined;
        if(items.size){
          const f=items.get(x.song)!;track=x.song;title.textContent=f.name;
          objectURL=URL.createObjectURL(f);audio=new Audio(objectURL);audio.controls=true;output.append(audio);
          analyser=ac!.createAnalyser();ac!.createMediaElementSource(audio).connect(analyser).connect(ac!.destination);
          await audio.play().catch(()=>{status.textContent='请点击播放器播放'});
        }
        const pulse=async()=>{
          if(!current()||!token||!root.isConnected)return;
          let level=0;
          if(analyser){const v=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(v);for(const n of v)level=Math.max(level,Math.abs(n-128)/128)}
          try{
            const r=await music('pulse',{token,song:track,playing:audio?!audio.paused&&!audio.ended:false,position:audio?.currentTime,level,energy:level});
            track=r.song;
            if(!items.size)title.textContent=[r.snapshot.title,r.snapshot.artist].filter(Boolean).join(' · ')||'未检测到明确曲目';
            status.textContent=r.dynamics||(audio?(audio.paused?'已暂停':'本机播放中'):'')||({missing:'请安装音乐检测依赖',ambiguous:'请只保留一个播放来源',paused:'已暂停',playing:'播放中',signal:'检测到声音',silent:'暂无声音'} as any)[r.snapshot.state]||'等待连续播放';
            members.replaceChildren(...r.members.map((m:any)=>node('p',m.name+' · '+m.seconds+' 秒'+(m.estimated?' + 估计 '+m.estimated+' 秒':'')+' '+(m.opinion||''))));
            timer=setTimeout(pulse,1300);
          }catch(e){if(current()){clean();root.append(notice,btn('重新连接',refresh));notice.textContent=(e as Error).message}}
        };await pulse();
      });
      controls.append(start,btn('结束同听',refresh),btn('喜欢',async()=>{await music('like',{token,song:track});notice.textContent='已收藏'}),btn('切换想听',async()=>{
        if(!track)throw Error('请先播放');const r=await music('prefs',{field:'wish',value:track});notice.textContent=r.prefs.wishes.includes(track)?'已加入想听':'已移出想听';
      }));
      const taste=select({neutral:'随心',bright:'轻快',calm:'安静'});taste.value=prefs.taste||'neutral';
      taste.onchange=run(()=>music('prefs',{field:'taste',value:taste.value}));
      root.append(source,files,autoLabel,join,node('small','同城伙伴需各自勾选并播放同一首。仅共享昵称、曲目标识散列、计时和感受。离开应用会结束同听。'),
        controls,output,status,members,taste,
        check('自主判断喜好',prefs.independent,on=>music('prefs',{field:'independent',value:on})),
        check('情绪记忆 · 只发送固定摘要',prefs.echo,on=>music('prefs',{field:'echo',value:on})),
        btn('检测客户端',async()=>{if(source.value==='file')return;const r=await music('probe',{source:source.value});notice.textContent=r.running?'正在运行':r.installed?'已安装':'未确认，仍可直接试播'}));
      return;
    }
    const s=await call({op:'state'});
    const change=async(arg:any)=>{const r=await call(arg);await refresh();if(r.notice==='cooldown')notice.textContent='刚检查过，请稍后再试';return r};
    const section=(name:string)=>{
      const d=group(name,openKey===name);d.ontoggle=()=>{if(d.open)openKey=name};root.append(d);return d;
    };
    top.append(node('p','今日阅读 '+s.today+' / 2 · '+(s.online?'已联网':'本机模式')));
    root.append(check('空闲时自主阅读',s.auto,on=>change({op:'options',field:'novel_auto',value:on})),
      check('允许从公版目录自主选书',s.public,on=>change({op:'options',field:'novel_fetch_public',value:on})),
      btn('现在读一次',async()=>{const r=await change({op:'read'});notice.textContent=r.acted?'已阅读一段':'请检查续读开关、可读书籍和剩余次数'}));
    root.append(btn('清除书房与同听记录',async()=>await askPage('清空书单、追更、AI 授权、同听偏好及续读进度？保留导入文件、官网登录和今日次数。')&&change({op:'forget'})));
    const books=section('本地藏书'),file=field('导入 TXT 或 EPUB','file');file.accept='.txt,.epub';
    books.append(file,btn('导入',async()=>{
      const f=file.files?.[0];if(!f||f.size>4000000)throw Error('请选择 4 MB 以内的 TXT 或未加密 EPUB');
      const raw=await new Promise<string>((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(f)});
      await change({op:'library',action:'import',name:f.name,data:raw});
    }),check('喜欢时联动情绪 · AI 授权书另设',s.books.echo,on=>change({op:'library',action:'echo',enabled:on})));
    for(const b of s.books.books){
      const d=group(b.name+' · '+b.readCount+'/'+b.count);
      const text=node('p',b.excerpt||'');let page=b.page;
      const turn=async(i:number)=>{const r=await call({op:'library',action:'open',key:b.key,page:Math.max(0,Math.min(i,b.count-1))});page=r.current.page;text.textContent=r.current.text;text.scrollTop=0};
      d.append(check('允许追读',b.follow,on=>change({op:'library',action:'follow',key:b.key,enabled:on})),node('p',b.comment||''),fold(text),text,btn('翻开',()=>turn(page)),btn('上一页',()=>turn(page-1)),btn('下一页',()=>turn(page+1)),
        btn('移除',async()=>await askPage('移除这本书及其授权和感想？')&&change({op:'library',action:'remove',key:b.key})));
      books.append(d);
    }
    const pub=section('公版书目');
    if(s.latest){
      const text=node('p',s.latest.text||s.latest.excerpt);
      pub.append(node('strong',s.latest.title+' · '+s.latest.page+'/'+s.latest.total),fold(text),text);
    }
    for(const b of s.catalog)pub.append(node('p',b.title+' · '+b.author));
    const reviews=section('读后感与情绪记忆');
    reviews.append(node('small','每次最多发送 800 字正文和题材喜好给娱乐模型。情绪联动仅发送固定摘要。每本保留最近五次。'));
    for(const item of s.reviews.items){
      const d=node('article');const edit=async(enabled:boolean,echo:boolean)=>{
        if(enabled&&!await askPage('确认有权将本书选段发送给当前娱乐模型？'))return;
        return change({op:'review',action:'set',key:item.key,enabled,echo,model:s.reviews.model});
      };
      d.append(node('strong',item.title),node('small',item.changed?'模型变动，请重新授权':s.reviews.model==='host'?'宿主认知模型':s.reviews.model?'自选模型':'尚未接入模型'));
      if(s.reviews.model||item.changed)d.append(btn(item.enabled||item.changed?'撤销授权':'启用 AI 感想',()=>edit(!item.enabled&&!item.changed,false)));
      if(item.enabled)d.append(btn(item.echo?'关闭情绪记忆':'开启情绪记忆',()=>edit(true,!item.echo)));
      for(const r of item.rows)d.append(node('p',(r.title||'')+' · 第 '+r.page+' 段 · '+(r.error||r.label+' · '+r.comment)+' '+(r.receipt||'')));
      reviews.append(d);
    }
    reviews.append(btn('清空授权和感想',async()=>await askPage('清空本栏记录及所有 AI 授权？')&&change({op:'review',action:'clear'})));
    const shop=section('逛书城与独立登录'),site=select(shops),results=node('div');
    const card=(b:any,saved=false)=>{
      const d=node('article');
      d.append(node('strong',b.title),node('small',b.author||shops[b.site as keyof typeof shops]));
      if(b.url)d.append(btn('官网打开',()=>call({op:'window',site:b.site,url:b.url})),btn(saved?'移除':'加入想读',()=>change({op:saved?'remove':'save',title:b.title,url:b.url})));
      if(saved&&b.site!=='wx'){
        const w=b.watch;
        d.append(btn(w?'取消追更':'开启追更',()=>change({op:w?'untrack':'track',url:b.url})));
        if(w)d.append(node('p',(w.unread?'最新章有变化 · ':'')+(w.last||'待建立基线')+(w.failed?' · 暂不可用':'')),btn('检查更新',()=>change({op:'check',url:b.url})));
        if(w?.unread)d.append(btn('知道了',()=>change({op:'ack',url:b.url,last:w.last})));
      }
      return d;
    };
    shop.append(site,btn('官网登录',()=>call({op:'window',site:site.value})),btn('找书',async()=>{const r=await call({op:'discover',site:site.value});results.replaceChildren(...r.rows.map((x:any)=>card(x)))}),results);
    const wx=group('微信读书 · 单次授权'),secret=field('微信读书 API Key','password'),wxlist=node('div');
    hidden=()=>{secret.value='';wxlist.replaceChildren();wx.open=false};
    wx.ontoggle=()=>{if(!wx.open){secret.value='';wxlist.replaceChildren()}};
    wx.append(node('small','只请求官方书架一次，最多 50 条非私密书目。密钥不保存。'),secret,btn('查看书架',async()=>{
      const k=secret.value.trim();secret.value='';wxlist.replaceChildren();
      const r=await call({op:'wxShelf',key:k});if(wx.open&&!document.hidden)wxlist.replaceChildren(...r.rows.map((x:any)=>card(x)));
    }),wxlist);shop.append(wx);
    const saved=section('想读与追更'),batch=document.createElement('textarea');batch.placeholder='每行填写书名、空格和番茄或起点书页链接';
    saved.append(node('p',s.store.saved.length+' / 40 · 追更最多 5 本，每本约 12 小时检查一次。仅查看书目，不读取平台章节。'),batch,
      btn('导入书单',()=>change({op:'batch',items:batch.value.trim().split(/\r?\n/).map(l=>{const m=l.trim().match(/^(.+?)\s+(https:\/\/\S+)$/);if(!m)throw Error('请检查书单格式');return {title:m[1],url:m[2]}})})));
    for(const b of s.store.saved){const d=card(b,true);if(s.store.pick===b.url)d.prepend(node('small','此刻想看'));saved.append(d)}
   })();
 }
 return show;
}

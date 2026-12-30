import {askPage} from './device_ui.ts';
import type { WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import type { Movie, TvResult, TvSnapshot } from '../tv_hub.ts';
import { consoles } from './tv_assets.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',label='') {
  const n=document.createElement(tag);
  n.className=cls;
  n.textContent=label;
  return n;
}
function btn(label:string,fn:()=>void,cls='') {
  const n=el('button',cls,label);
  n.type='button';
  n.onclick=fn;
  return n;
}
function input(label:string,type='text') {
  const n=el('input');
  n.type=type;
  n.placeholder=label;
  n.setAttribute('aria-label',label);
  return n;
}
const money=(n:number)=>'¥'+n.toLocaleString('zh-CN',{maximumFractionDigits:2});

export function mountWallpaper(ctx:WebUiPanelContext,device:'phone'|'pc'|'tv',target:HTMLElement,box:HTMLElement) {
  const file=input('选择壁纸','file'),status=el('small');
  file.accept='image/png,image/jpeg,image/webp';
  file.id=device+'-wallpaper-input';
  const reset=btn('恢复默认',()=>void change('reset'));
  reset.id=device+'-wallpaper-reset';
  const pick=btn('更换壁纸',()=>file.click());
  file.hidden=true;
  status.setAttribute('role','status');
  box.classList.add('device-wall');
  box.append(file,pick,reset,status);
  let seq=0;
  async function change(action:string) {
    const id=++seq;
    pick.disabled=reset.disabled=true;
    try {
      let data_url='';
      if (action==='set') {
        const f=file.files?.[0];
        if (!f||!f.size||f.size>6*1024*1024||!['image/png','image/jpeg','image/webp'].includes(f.type))
          throw Error('请选择 6 MB 以内的 PNG、JPEG 或 WebP');
        data_url=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader();
          reader.onerror=()=>reject(Error('无法读取图片'));
          reader.onload=()=>resolve(String(reader.result));
          reader.readAsDataURL(f);
        });
        const img=new Image();
        img.src=data_url;
        await img.decode();
      }
      if (id!==seq||ctx.signal.aborted) return;
      const res=await ctx.invoke<{data_url:string}>('wallpaperAction',[{action,device,data_url}]);
      if (id!==seq||ctx.signal.aborted) return;
      target.style.setProperty('--device-wall',res.data_url?'url("'+res.data_url+'")':'');
      target.classList.toggle('custom-wall',!!res.data_url);
      status.textContent=action==='get'?'':action==='reset'?'已恢复':'已保存';
    } catch(e) { status.textContent=String(e); }
    finally {
      if (id===seq) {
        file.value='';
        pick.disabled=false;
        reset.disabled=!target.classList.contains('custom-wall');
      }
    }
  }
  file.onchange=()=>{if(file.files?.length)void change('set');};
  return ()=>void change('get');
}

export function mountTv(ctx:WebUiPanelContext,root:HTMLElement,changed:(s:unknown)=>void,cinema:()=>void) {
  const tv=el('div','tv-glass'), nav=el('nav'), pane=el('div','tv-pane'), status=el('div','tv-status');
  const wallet=el('span'), head=el('div','tv-head'), wall=el('div'), stage=el('div','tv-stage');
  tv.id='tv-display';
  head.append(el('strong','','◈　星海云电视'),wallet,btn('刷新',()=>void refresh()));
  status.setAttribute('role','status');
  tv.append(head,nav,pane,status,stage);
  stage.hidden=true;
  root.append(tv);
  const loadWall=mountWallpaper(ctx,'tv',tv,wall);
  let view:TvSnapshot, page='movies', platform='ns', busy=false, seq=0, objectUrl='';
  const selected=new Set<string>();
  const files=new Map<string,File>();
  function close() {
    stage.querySelector('video')?.pause();
    stage.replaceChildren();
    stage.hidden=true;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl='';
  }
  ctx.signal.addEventListener('abort',()=>{close();files.clear();},{once:true});
  function theater(m:Movie,file?:File) {
    close();
    if (!file&&!/^https?:\/\/[^/]/i.test(m.source_url)) return;
    const video=el('video');
    video.controls=true;
    video.playsInline=true;
    video.preload='metadata';
    video.src=file?(objectUrl=URL.createObjectURL(file)):m.source_url;
    const notice=el('small','',m.title);
    video.onerror=()=>{notice.textContent='无法播放，请检查视频格式或直链。';};
    stage.append(btn('关闭播放器',close),notice,video);
    stage.hidden=false;
  }
  function go(key:string) {
    if (page!==key) {selected.clear();status.textContent='';}
    page=key;
    pane.scrollTop=0;
    if(view) render();
  }
  for (const [key,label] of [['movies','共享片库'],['consoles','主机大厅'],['wishlist','愿望单'],['import','导入影片'],['history','客厅手记'],['settings','电视设置']]) {
    const b=btn(label,()=>go(key));
    b.dataset.tv=key;
    nav.append(b);
  }
  nav.append(btn('同城放映 ↗',cinema));
  function apply(next:TvSnapshot) {
    view=next;
    for (const id of selected) if (!Object.hasOwn(view.peers,id)) selected.delete(id);
    for (const id of files.keys()) if (!view.movies.some(m=>m.movie_id===id)) files.delete(id);
    render();
  }
  async function refresh() {
    if (busy) return;
    const id=++seq;
    try {
      const next=await ctx.invoke<TvSnapshot>('tvSnapshot');
      if (seq===id&&!ctx.signal.aborted) apply(next);
    } catch (e) { status.textContent=String(e); }
  }
  async function act(action:string,payload:Record<string,unknown>={},after?:(r:TvResult)=>void) {
    if (busy) return;
    busy=tv.inert=true;
    ++seq;
    status.textContent='正在处理…';
    try {
      const res=await ctx.invoke<{snapshot:TvSnapshot;result:TvResult;state:unknown}>('tvAction',[{action,payload}]);
      if (ctx.signal.aborted) return;
      apply(res.snapshot);
      changed(res.state);
      after?.(res.result);
      status.textContent=res.result.message;
    } catch(e) {status.textContent=String(e);}
    finally {busy=tv.inert=false;}
  }
  function friends(row:HTMLElement,single=false) {
    for (const [id,name] of Object.entries(view.peers)) {
      const b=btn(name,()=>{
        if (selected.has(id)) selected.delete(id); else {if(single)selected.clear();selected.add(id);}
        render();
      });
      b.setAttribute('aria-pressed',String(selected.has(id)));
      row.append(b);
    }
    if (!Object.keys(view.peers).length) row.append(el('small','','同一共享城市有室友后可邀约'));
  }
  function movies() {
    const row=el('div','tv-row');
    row.append(btn('让伙伴自己选片',()=>void act('pet_watch_now'), 'tv-primary'),el('span','','同看室友'));
    friends(row);
    const grid=el('div','tv-grid');
    pane.append(row,grid);
    for (const m of view.movies) {
      const card=el('article','tv-card'), poster=el('div','tv-poster'), actions=el('div','tv-row');
      poster.dataset.tone=m.poster_tone;
      if (m.builtin) poster.dataset.film=m.movie_id;
      poster.append(el('small','',m.genre+'　/　'+m.duration_min+' 分钟'),el('strong','',m.title));
      const watch=(mode:string)=>void act('watch_movie',{movie_id:m.movie_id,mode,companion_ids:[...selected]},()=>{
        if (mode!=='pet_solo'&&files.has(m.movie_id)) theater(m,files.get(m.movie_id));
      });
      const invite=btn('和室友看',()=>watch('friends'));
      invite.disabled=!selected.size;
      actions.append(btn('和主人看',()=>watch('owner')),invite,btn('独自看',()=>watch('pet_solo')));
      if (m.source_url) actions.append(btn('播放直链',()=>theater(m),'tv-primary'));
      if (m.source_kind==='local_file') {
        const local=input('重新选择本地视频','file');
        local.accept='video/*';
        local.hidden=true;
        local.onchange=()=>{
          const f=local.files?.[0];
          if (f) { files.set(m.movie_id,f); theater(m,f); }
        };
        actions.append(local,btn('本地播放',()=>{
          const f=files.get(m.movie_id);
          if (f) theater(m,f); else local.click();
        },'tv-primary'));
      }
      if (!m.builtin) actions.append(btn('移除',async()=>{
        if (await askPage('从共享片库删除《'+m.title+'》？')) void act('delete_movie',{movie_id:m.movie_id});
      }));
      card.append(poster,el('p','',m.synopsis||'自定义影片'),actions);
      grid.append(card);
    }
  }
  function importer() {
    const form=el('form','tv-card'), row=el('div','tv-row');
    const title=input('电影名称'),genre=input('类型'),duration=input('分钟','number'),url=input('http(s) 视频直链（可选）','url');
    const local=input('本地视频','file'),pack=input('影片包 JSON','file'), synopsis=el('textarea');
    title.required=true;
    title.maxLength=100;
    duration.value='90';
    duration.min='1';duration.max='1440';
    local.accept='video/*';pack.accept='.json,application/json';
    synopsis.placeholder='简介'; synopsis.maxLength=1000;
    local.onchange=()=>{
      const f=local.files?.[0];
      url.disabled=!!f;
      if (f&&!title.value) title.value=f.name.replace(/\.[^.]+$/,'');
    };
    const submit=el('button','tv-primary','加入共享片库');
    row.append(title,genre,duration);
    form.append(el('strong','','添加影片'),row,synopsis,url,el('small','','或选择本地视频，仅共享资料。重新打开时需再次选择文件。'),local,submit);
    form.onsubmit=e=>{
      e.preventDefault();
      const f=local.files?.[0];
      void act('import_movie',{title:title.value,genre:genre.value,duration_min:Number(duration.value),synopsis:synopsis.value,
        source_url:f?'':url.value,source_kind:f?'local_file':url.value?'url':'custom'},r=>{
          if (f&&r.movies) files.set(r.movies[0].movie_id,f);
          go('movies');
        });
    };
    const group=el('div','tv-card');
    group.append(el('strong','','批量导入 JSON'),el('p','','每包 1 至 20 部，片库最多导入 60 部。支持数组或带 movies 字段的对象。'),pack);
    pack.onchange=async()=>{
      const f=pack.files?.[0];
      if (!f) return;
      if (f.size>1024*1024) { status.textContent='影片包过大';return; }
      try { await act('import_movie_pack',{pack:await f.text()},()=>go('movies')); }
      catch {status.textContent='文件读取失败';}
      finally {pack.value='';}
    };
    const grid=el('div','tv-grid');
    grid.append(form,group);pane.append(grid);
  }
  type Item=TvSnapshot['games'][number]|TvSnapshot['consoles'][number];
  function product(item:Item) {
    const card=el('article','tv-card'), row=el('div','tv-row');
    const game='game_id' in item, title=game?item.title:item.name;
    const data=game?{game_id:item.game_id,platform:item.platform}:{platform:item.platform};
    const locked=game&&!view.consoles.find(c=>c.platform===item.platform)?.owned;
    card.append(el('strong','',title),el('small','', (game?item.genre: item.hdmi)+' · 原价 '+money(item.price)),
      el('p','',game?item.summary:item.tagline));
    if (item.owned) {
      if (game) {
        row.append(btn('单人游玩',()=>void act('play_game',data),'tv-primary'));
        const peer=[...selected][0];
        row.append(btn(peer?'和'+view.peers[peer]+'同玩':'双人同玩',()=>void act('play_game',{...data,mode:'coop',partner_id:peer||''})));
      } else row.append(el('span','','✓ 已接入'));
    } else {
      const buy=btn(locked?'请先购入主机':'购买 '+money(item.price),async()=>{
        if (await askPage('从伙伴钱包支付 '+money(item.price)+' 购买 '+title+'？')) void act(game?'buy_game':'buy_console',data);
      },'tv-primary');
      buy.disabled=locked||view.available_balance<item.price;
      row.append(buy,btn(item.wishlisted?'♥ 移出愿望单':'♡ 加入愿望单',()=>void act('toggle_wishlist',data)));
    }
    card.append(row);
    return card;
  }
  function hall() {
    const strip=el('div','tv-systems');
    for (const c of view.consoles) {
      const b=btn('',()=>{platform=c.platform;render();});
      b.append(consoles[c.platform](),el('strong','',c.name),el('small','',c.hdmi+' · '+(c.owned?'已接入':money(c.price))));
      b.dataset.platform=c.platform;
      b.setAttribute('aria-pressed',String(c.platform===platform));
      strip.append(b);
    }
    const row=el('div','tv-row'), grid=el('div','tv-grid');
    row.append(el('strong','','独占游戏 · 8 款'),el('span','','同玩室友'));
    friends(row,true);
    const device=product(view.consoles.find(c=>c.platform===platform)!);
    device.querySelector('.tv-row')!.append(btn('独占游戏 ↓',()=>{pane.scrollTop+=row.getBoundingClientRect().top-pane.getBoundingClientRect().top;}));
    pane.append(strip,device,row,grid);
    for (const g of view.games.filter(g=>g.platform===platform)) grid.append(product(g));
  }
  function render() {
    const scroll=pane.scrollTop;
    pane.dataset.page=page;
    tv.dataset.theme=view.settings.tv_theme;
    wallet.textContent=view.display_name+'　钱包 '+money(view.wallet_balance)+'　可用 '+money(view.available_balance);
    nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tv===page)));
    pane.replaceChildren();
    if (page==='movies') movies();
    if (page==='import') importer();
    if (page==='consoles') hall();
    if (page==='wishlist') {
      const grid=el('div','tv-grid');
      if (!view.wishlist.length) grid.append(el('p','','去主机大厅挑一件想要的吧。'));
      for (const w of view.wishlist) {
        const item=w.kind==='console'?view.consoles.find(c=>c.platform===w.id):view.games.find(g=>g.game_id===w.id);
        if (item) grid.append(product(item));
      }
      pane.append(grid);
    }
    if (page==='history') {
      const rows=[...view.watch_history,...view.play_history].sort((a,b)=>b.at.localeCompare(a.at));
      if (!rows.length) pane.append(el('p','','观影感想和游玩记录会留在这里。'));
      for (const r of rows) {
        const card=el('div','tv-card');
        card.append(el('small','',new Date(r.at).toLocaleString()),el('strong','',r.summary));
        if ('impression' in r) card.append(el('p','',r.impression));
        pane.append(card);
      }
    }
    if (page==='settings') {
      const box=el('div','tv-card'), themes=el('div','tv-row');
      for (const [key,label] of [['aurora','极光'],['warm','落日'],['midnight','午夜']]) {
        const b=btn(label,()=>void act('save_settings',{tv_theme:key}));
        b.setAttribute('aria-pressed',String(view.settings.tv_theme===key));
        themes.append(b);
      }
      box.append(el('strong','','电视背景'),themes,wall,el('small','','PNG、JPEG 或 WebP，最大 6 MB。恢复默认后显示所选主题。'));
      for (const k of ['tv_auto_movie','tv_auto_console'] as const) {
        const b=btn((k==='tv_auto_movie'?'自主选片观影':'自主收藏、购买与游玩')+(view.settings[k]?' · 开':' · 关'),
          ()=>void act('save_settings',{[k]:!view.settings[k]}));
        b.setAttribute('aria-pressed',String(view.settings[k]));
        box.append(b);
      }
      box.append(el('small','','居家空闲时每天各一次。自主购买会从真实城市钱包扣款，可用余额另留主机 ¥300、游戏 ¥150。'));
      pane.append(box);
    }
    pane.scrollTop=scroll;
  }
  return {open(){loadWall();void refresh();},close};
}


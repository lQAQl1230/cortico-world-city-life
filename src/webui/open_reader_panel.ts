import {askPage} from './device_ui.ts';
import {button,el,field,fold,group,input,panel,type Send} from './device_ui.ts';

export function mountOpenReader(root:HTMLElement,send:Send){
  const paint=(s:any,call:Send,selected='',feedURL='')=>{
    const change=async(a:any)=>{
      const next=await call(a);
      paint(next,call,a.action==='read'?next.stories[0].id:a.id,a.action==='subscribe'?next.feeds[0].url:'');
    };
    const head=el('header','开放阅读 · '+s.used+' / '+(s.daily_limit||'不限'));
    head.append(el('p',s.online?'匿名访问公开 HTTPS 页面，网站可见网络出口。':'请到「我」开启手机和真实网页阅读。'));
    const url=input();url.type='url';url.placeholder='https://…';
    const bar=el('article');
    bar.append(url,button('送读',()=>change({action:'read',url:url.value.trim()}),true),
      button('订阅 RSS / Atom',()=>change({action:'subscribe',url:url.value.trim()})));
    const prefs=group('额度与 Edge 送读'),cap=input(s.daily_limit);
    prefs.append(field('每日次数（0 不限）',cap),el('small','成功阅读或刷新订阅各计一次。收藏、读完仅联动一次固定情绪摘要。'),
      button('保存额度',()=>change({action:'settings',daily_limit:cap.valueAsNumber})),
      button('下载 Edge 扩展 ZIP',async()=>{
        const bytes=Uint8Array.from(atob(await call({action:'edge'})),c=>c.charCodeAt(0));
        const link=el('a');link.href=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
        link.download='city-reader-edge.zip';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      }),el('small','解压后在 Edge 扩展的开发人员模式加载目录。点扩展复制当前网址，再粘贴到这里。'));
    root.replaceChildren(head,bar,prefs);
    for(const f of s.feeds){
      const list=group('订阅 · '+new URL(f.url).hostname,feedURL===f.url);
      list.append(el('small',f.url),button('刷新',()=>change({action:'subscribe',url:f.url})),
        button('取消订阅',()=>change({action:'remove_feed',url:f.url})));
      for(const item of f.entries)list.append(button(item.title,()=>change({action:'read',url:item.url})));
      root.append(list);
    }
    root.append(el('strong','最近阅读与归档 · '+s.stories.length));
    for(const [idx,item] of s.stories.entries()){
      const id=item.id;
      const card=group((item.favorite?'★ ':'')+(item.done?'已读 · ':'')+item.title,selected?id===selected:idx===0);
      const text=el('p',item.text),note=el('p');
      card.append(el('small',new URL(item.url).hostname),fold(text),text);
      if(!item.favorite)card.append(button('收藏',()=>change({action:'favorite',id})));
      if(!item.done)card.append(button('读完归档',()=>change({action:'done',id})));
      card.append(button('请伙伴读一读',async()=>{
        if(await askPage('将最多 4000 字清洗后的正文交给当前娱乐模型概述？'))note.textContent=await call({action:'review',id})||'模型暂不可用';
      }),button('删除',async()=>await askPage('从本机移除文章？')&&change({action:'delete',id})),note);
      root.append(card);
    }
  };
  return panel(root,send,paint);
}

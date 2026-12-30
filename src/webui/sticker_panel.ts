import {askPage,notifyPage} from './device_ui.ts';
export function mountStickers(root:HTMLElement,invoke:(args:any)=>Promise<any>,sync:()=>unknown){
  const sources={owner_import:"主人导入",zip_import:"ZIP",bili_comment:"B站评论",bili_emote:"B站表情",virtual_qq:"虚拟QQ"};
  let album, modal, version=0, category="", source="", query="", catsExpanded=false;
  function enableHScroll(el){
    el.addEventListener("wheel",e=>{
      if(el.classList.contains("is-expanded"))return;
      if(el.scrollWidth<=el.clientWidth)return;
      if(Math.abs(e.deltaY)>=Math.abs(e.deltaX)&&e.deltaY!==0){
        el.scrollLeft+=e.deltaY;
        e.preventDefault();
      }
    },{passive:false});
    let down=false, startX=0, startLeft=0, dragged=false;
    el.addEventListener("pointerdown",e=>{
      if(el.classList.contains("is-expanded")||e.button!==0)return;
      down=true; dragged=false; startX=e.clientX; startLeft=el.scrollLeft;
    });
    el.addEventListener("pointermove",e=>{
      if(!down)return;
      const dx=e.clientX-startX;
      if(Math.abs(dx)>5)dragged=true;
      if(dragged)el.scrollLeft=startLeft-dx;
    });
    const stop=()=>{down=false;};
    el.addEventListener("pointerup",stop);
    el.addEventListener("pointercancel",stop);
    el.addEventListener("pointerleave",stop);
    el.addEventListener("click",e=>{
      if(dragged){e.preventDefault();e.stopPropagation();dragged=false;}
    },true);
  }

  function node(tag,cls,text){
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(text!==undefined)n.textContent=text;
    return n;
  }
  function button(label,fn,cls=""){
    const b=node("button",cls,label);
    b.type="button";
    b.onclick=async()=>{
      b.disabled=true;
      try{await fn();}catch(e){await notifyPage(e.message);}finally{b.disabled=false;}
    };
    return b;
  }
  function input(type,value){
    const n=node("input");
    n.type=type;
    if(type==="checkbox")n.checked=value;
    else n.value=value??"";
    return n;
  }
  function field(label,control){
    const row=node("label","sticker-field",label);
    row.append(control);
    modal.append(row);
    return control;
  }
  function select(options,value){
    const n=node("select");
    for(const [key,label] of options)n.add(new Option(label,key));
    if(value!==undefined)n.value=value;
    return n;
  }
  function dialog(title){
    modal?.remove();
    modal=node("dialog","sticker-dialog");
    const head=node("header","sticker-bar");
    head.append(node("strong","",title),button("关闭",()=>modal.close()));
    modal.append(head);
    root.append(modal);
    modal.showModal();
  }
  function image(item){
    const img=node("img","sticker-image");
    img.loading="lazy";
    const owner=album.owner;
    const load=()=>invoke({owner,action:'image',id:item.id}).then(url=>img.src=url).catch(()=>img.alt='图片不可用');
    if(typeof IntersectionObserver==='undefined')void load();
    else {
      const observer=new IntersectionObserver(entries=>{
        if(entries.some(e=>e.isIntersecting)){observer.disconnect();void load();}
      });
      observer.observe(img);
    }
    img.alt=item.caption||"表情包";
    return img;
  }
  async function send(action,args={},token=version){
    if(token!==version)throw Error("角色已切换");
    const result=await invoke({owner:album.owner,action,...args});
    if(token!==version)throw Error("面板已切换");
    return result;
  }
  async function change(action,args){
    await send(action,args);
    await refresh();
  }
  const categories=()=>album.categories.map(c=>[c.key,c.name]);
  function detail(i){
    dialog("表情详情");
    modal.append(image(i),node("p","sticker-reason",i.like_reason),node("small","",sources[i.source]+" · "+i.source_ref));
    const cat=field("分类",select(categories(),i.category));
    const caption=field("备注",input("text",i.caption));
    const tags=field("标签",input("text",i.tags.join("，")));
    modal.append(button("保存",()=>change("update_item",{id:i.id,category:cat.value,caption:caption.value,tags:tags.value})));
    const peer=field("虚拟 QQ",select([...album.peers.map(k=>[k,album.names[k]||k]),["group","同城小群"]]));
    const text=field("附言",input("text",""));
    modal.append(button("发送",async()=>{
      await change("send_virtual_qq",{id:i.id,to_cid:peer.value,text:text.value});
      void sync();
      await notifyPage("已发送");
    }),button("删除",async()=>await askPage("删除这张表情？")&&change("delete_item",{id:i.id}),"sticker-danger"));
  }
  function read(file){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  function importer(){
    dialog("导入表情");
    const files=field("多选图片或 ZIP 分类包",input("file"));
    files.multiple=true;
    files.accept=".png,.jpg,.jpeg,.webp,.gif,.zip";
    const cat=field("单图分类",select([["","自动识别"],...categories()]));
    const all=field("同时导入给全部伙伴",input("checkbox",false));
    const progress=node("p","sticker-progress");
    modal.append(progress,button("开始导入",async()=>{
      const token=version, list=Array.from(files.files);
      if(!list.length)throw Error("请先选择文件");
      let count=0;
      for(const [idx,file] of list.entries()){
        const zip=/\.zip$/i.test(file.name);
        if(file.size>(zip?10:4)*1048576)throw Error("图片上限 4MB，ZIP 上限 10MB");
        progress.textContent=(idx+1)+" / "+list.length;
        const result=await send(zip?"import_zip":"upload",{data:await read(file),filename:file.name,
          category:cat.value,caption:file.name.replace(/\.[^.]+$/,""),broadcast_all:all.checked},token);
        count+=result.imported;
      }
      await refresh();
      await notifyPage("当前角色新增 "+count+" 张，重复图片已跳过");
    }));
  }
  function settings(){
    dialog("设置与收录记录");
    const controls={};
    const modes=node("select");
    for(const [key,label] of Object.entries({off:"关闭",free:"随想法自由发",prob:"按概率发",both:"自由发与概率发"}))
      modes.add(new Option(label,key));
    modes.value=album.settings.send_mode;
    field("伙伴发图模式",modes);
    controls.free_cooldown=field("自由发冷却秒数（0 不限）",input("number",album.settings.free_cooldown));
    controls.free_cooldown.min=0;
    controls.send_prob=field("概率（%）",input("number",album.settings.send_prob));
    controls.send_prob.min=0;controls.send_prob.max=100;
    for(const [k,label] of Object.entries({like_threshold:"喜好门槛",bili_auto_collect:"B站自动收录",bili_daily_limit:"B站每日上限",
      virtual_qq_enabled:"虚拟 QQ 斗图"})){
      const v=album.settings[k], slider=typeof v==="number";
      const control=input(slider?"range":"checkbox",v);
      if(slider){
        control.min=0;
        control.max={like_threshold:100,bili_daily_limit:10}[k];
        control.step=1;
        control.value=v;
        const out=node("output","",v);
        control.oninput=()=>out.value=control.value;
        field(label,control);
        control.after(out);
      }else field(label,control);
      controls[k]=control;
    }
    modal.append(button("保存设置",()=>change("update_settings",{settings:{send_mode:modes.value,...Object.fromEntries(
      Object.entries(controls).map(([k,n])=>[k,n.type==="checkbox"?n.checked:Number(n.value)]))}})));
    const name=field("分类名称",input("text",""));
    const desc=field("情绪词（用、分隔）",input("text",""));
    modal.append(button("新增分类",()=>change("add_category",{name:name.value,desc:desc.value})));
    const cat=field("管理分类",select(categories()));
    modal.append(button("删除分类",async()=>await askPage("删除后图片将移到剩余分类，继续？")&&change("delete_category",{key:cat.value}),"sticker-danger"));
    modal.append(node("h3","","最近收录与划走"));
    for(const log of album.collect_log){
      modal.append(node("p","sticker-log",new Date(log.at*1000).toLocaleString()+" · "+sources[log.source]+" · "+
        (log.accepted?"收了":"划走")+" "+log.like_score+" · "+log.caption+" · "+log.reason));
    }
    if(!album.collect_log.length)modal.append(node("p","","还没有收录记录"));
  }
  function render(){
    const bar=node("header","sticker-bar"), daily=album.bili_daily;
    bar.append(node("strong","","共 "+album.total+" 张"),
      node("small","","B站今日 "+daily.count+"/"+album.settings.bili_daily_limit),button("导入",importer),button("设置",settings));
    const search=input("search",query);
    search.placeholder="搜索备注、标签或分类";
    const origins=node("div","sticker-sources"), catWrap=node("div","sticker-cat-wrap"), cats=node("div","sticker-categories"), grid=node("div","sticker-grid");
    if(catsExpanded)cats.classList.add("is-expanded");
    enableHScroll(origins);
    enableHScroll(cats);
    const catHead=node("div","sticker-cat-head");
    const catHint=node("small","sticker-cat-hint","滚轮/拖动横滑分类");
    const toggleBtn=button(catsExpanded?"收起分类 ▴":"展开全部 ▾",()=>{
      catsExpanded=!catsExpanded;
      cats.classList.toggle("is-expanded",catsExpanded);
      toggleBtn.textContent=catsExpanded?"收起分类 ▴":"展开全部 ▾";
      catHint.textContent=catsExpanded?"已展开全部分类":"滚轮/拖动横滑分类";
    },"sticker-expand-btn");
    catHead.append(catHint,toggleBtn);
    catWrap.append(catHead,cats);
    root.replaceChildren(bar,search,origins,catWrap,grid);
    const names=Object.fromEntries(categories());
    function chips(row,options,value,update){
      const prevLeft=row.scrollLeft;
      row.replaceChildren();
      for(const [key,label] of options){
        const b=button(label,()=>{update(key);filter();},"sticker-chip");
        b.setAttribute("aria-pressed",key===value);
        row.append(b);
      }
      row.scrollLeft=prevLeft;
    }
    function filter(){
      const items=album.items.filter(i=>(!source||i.source===source||source==="bili"&&i.source.startsWith("bili_")||
        source==="qq"&&i.source.endsWith("_qq"))&&[i.caption,i.category,names[i.category],...i.tags].join(" ").toLowerCase().includes(query.toLowerCase()));
      const match=(i,k)=>!k||(k==="favorite"?i.favorite:i.category===k);
      chips(origins,[["","全部"],["owner_import","主人导入"],["zip_import","ZIP"],["bili","B站收录"],["qq","QQ收藏"]],source,k=>source=k);
      chips(cats,[["","全部"],["favorite","收藏"],...categories()].map(([k,n])=>[k,n+" "+items.filter(i=>match(i,k)).length]),category,k=>category=k);
      grid.replaceChildren();
      for(const i of items.filter(i=>match(i,category)).reverse()){
        const card=node("article","sticker-card"), open=button("",()=>detail(i),"sticker-preview");
        open.append(image(i),node("span","sticker-category",names[i.category]),node("small","sticker-score","喜欢 "+i.like_score));
        const heart=button(i.favorite?"♥":"♡",()=>change("update_item",{id:i.id,favorite:!i.favorite}),"sticker-heart");
        heart.title=i.favorite?"取消收藏":"收藏";
        card.append(open,node("small","sticker-source",sources[i.source]),heart);
        grid.append(card);
      }
      if(!grid.childElementCount)grid.append(node("p","sticker-empty",album.total?"没有匹配的表情":"点「导入」添加第一张表情"));
    }
    search.oninput=()=>{query=search.value;filter();};
    filter();
  }
  async function refresh(){
    const token=++version;
    modal?.remove();
    root.textContent="正在读取表情包…";
    try{
      const data=await invoke({action:"state"});
      if(token!==version)return;
      if(album?.owner!==data.owner)category=source=query="";
      album=data;
      if(category!=="favorite"&&!album.categories.some(c=>c.key===category))category="";
      render();
    }catch(e){
      if(token===version)root.replaceChildren(node("p","",e.message),button("重试",refresh));
    }
  }
  return refresh;
}

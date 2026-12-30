import {askPage} from './device_ui.ts';
import {button,el,field,group,input,panel,select,type Send} from './device_ui.ts';

export function mountDraw(root:HTMLElement,send:Send,wall:(device:string)=>void){
  return panel(root,send,(s,call)=>{
    const head=el('header','灵感画室');
    const status=el('p'),usage=el('small');
    status.setAttribute('role','status');
    head.append(usage,status);
    const form=el('article'),gallery=el('article');
    root.replaceChildren(head,form,gallery);
    const title=input(),prompt=el('textarea');
    title.maxLength=80;title.placeholder='为作品取个名字';
    prompt.maxLength=2000;prompt.rows=4;prompt.placeholder='想画些什么？试试「雨后的海边车站，暖黄灯光」';
    const backend=select({comfy:'本地 ComfyUI',cloud:'云端 · OpenAI 兼容'},s.backend);
    const style=el('select'),character=el('select'),source=el('small');
    const advanced=group('⚙ 高级选项'),settings=group('每日配图与画室额度');
    const mode=select({default:'默认画风',rotate:'按日轮换',fixed:'固定为选中画风'},s.daily_style_mode);
    const cap=input(s.daily_limit),cloudCap=input(s.cloud_daily_limit);
    const values={
      style_strength_model:input(s.style_strength_model,0,1.5,.05),style_strength_clip:input(s.style_strength_clip,0,1.5,.05),
      character_strength_model:input(.85,0,1.5,.05),character_strength_clip:input(.85,0,1.5,.05),
      steps:input(20,1,60),cfg:input(6.5,1,15,.1),seed:input(-1,-1,2147483647),
    };
    const negative=input();negative.maxLength=500;
    const labels=['画风 Model','画风 CLIP','人物 Model','人物 CLIP','步数','CFG','种子（-1 随机）'];
    Object.values(values).forEach((n,i)=>advanced.append(field(labels[i],n)));
    advanced.append(field('额外负面词',negative));
    const args=()=>({style:style.value,character:character.value,negative_extra:negative.value,
      ...Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.valueAsNumber]))});
    const person=field('人物 LoRA',character);
    let library:any;
    const update=()=>{
      const cloud=backend.value==='cloud';
      advanced.hidden=person.hidden=cloud;
      localButton.hidden=cloud;cloudButton.hidden=!cloud;
      if(!library)return;
      const chosen=style.value||s.style;
      style.replaceChildren(...Object.entries(library.styles).map(([k,v])=>new Option(String(v),k)));
      if(!cloud)for(const name of library.style)style.add(new Option(name,name));
      if([...style.options].some(x=>x.value===chosen))style.value=chosen;
      character.replaceChildren(new Option('不加载',''));
      if(!cloud)for(const name of library.character)character.add(new Option(name,name));
      source.textContent=cloud?'仅发送描述与内置画风，使用云端配置的尺寸。':
        library.source+' · '+library.style.length+' 个画风，'+library.character.length+' 个人物 LoRA';
    };
    backend.onchange=update;
    const discover=async()=>{
      source.textContent='正在查找 LoRA…';
      library=await call({action:'discover'});update();
    };
    settings.append(field('每日配图',mode),el('small','保存当前画风和强度。轮换优先使用本地画风库，云端只用内置画风。'),
      field('画室每日总数',cap),field('其中云端上限',cloudCap),el('small','0 不限。仅成功出图计次。'),
      button('保存设置',async()=>{
        if(!library)throw Error('请先刷新画风');
        const state=await call({action:'settings',...args(),daily_style_mode:mode.value,daily_limit:cap.valueAsNumber,cloud_daily_limit:cloudCap.valueAsNumber});
        render(state);status.textContent='设置已保存';
      }));
    const render=(state:any)=>{
      usage.textContent='今日 '+state.used+' / '+(state.daily_limit||'不限')+' 张 · 云端 '+state.cloud+' / '+(state.cloud_daily_limit||'不限');
      gallery.replaceChildren(el('strong','作品相册 · '+state.works.length));
      if(!state.works.length)gallery.append(el('p','完成的画会自动保存到这里。'));
      for(const [i,work] of state.works.entries()){
        const id=work.id,card=group(work.title+' · '+work.day,i===0),img=el('img');
        img.alt=work.title;
        card.ontoggle=async()=>{
          if(!card.open||img.src)return;
          try{img.src=await call({action:'image',id})}catch{img.alt='作品暂不可用'}
        };
        card.append(img);
        for(const [device,label] of Object.entries({phone:'手机',pc:'电脑',tv:'电视'})){
          card.append(button('设为'+label+'壁纸',async()=>{
            await call({action:'wallpaper',id,device});wall(device);status.textContent=label+'壁纸已更新';
          }));
        }
        card.append(button('加入表情包',async()=>{await call({action:'sticker',id});status.textContent='已加入表情包'}));
        gallery.append(card);
      }
    };
    const draw=async()=>{
      if(!library)throw Error('请先刷新画风');
      const cloud=backend.value==='cloud';
      if(cloud&&!s.cloudReady)throw Error('请先配置云端生图接口和密钥');
      if(cloud&&!await askPage('发送画面描述到已配置的云端接口？可能产生费用。'))return;
      status.textContent=cloud?'云端绘制中，可切回本地继续创作。':'本地绘制中…';
      try{
        const state=await call({action:'draw',...args(),backend:backend.value,title:title.value,prompt:prompt.value});
        render(state);status.textContent='已存入作品相册';
      }catch(e){status.textContent=String(e)}
    };
    const localButton=button('本地绘制',draw,true),cloudButton=button('云端绘制',draw,true);
    localButton.disabled=cloudButton.disabled=!s.enabled;
    update();
    if(!s.enabled)status.textContent='请在设置中开启生图总开关。';
    form.append(field('后端',backend),title,prompt,field('画风',style),person,source,button('刷新 LoRA',discover),advanced,settings,localButton,cloudButton);
    render(s);void discover().catch(e=>source.textContent=String(e));
  });
}

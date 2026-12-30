import {button,el,field,input,panel,select,type Send} from './device_ui.ts';

export function mountPresence(host:HTMLElement,send:Send,couse:Send){
  const tabs=el('nav'),root=el('section'),borrow=el('section');
  tabs.className='presence-tabs';
  const a=button('投屏陪伴',()=>open(false)),b=button('借电脑',()=>open(true));
  tabs.append(a,b);host.replaceChildren(tabs,root,borrow);
  const paint=(s:any,call:Send)=>{
    const change=async(a:any)=>paint(await call(a),call);
    const head=el('header','投屏 · '+(s.enabled?s.label||'等待报备':'未开启'));
    head.append(el('p',s.hint||'只分享活动类别，不采集截图、标题或文件名。'));
    root.replaceChildren(head);
    const checks:Record<string,HTMLInputElement>={};
    for(const [k,label] of Object.entries({enabled:'启用投屏',detect:'Windows 前台识别（可选助手）',auto_peek:'允许伙伴自主查看',emotion_link:'结束专注或游戏时联动情绪'})){
      const n=el('input');n.type='checkbox';n.checked=s[k];checks[k]=n;
      root.append(field(label,n));
    }
    const cool=input(s.cooldown),cap=input(s.daily_limit);
    root.append(field('查看冷却（秒）',cool),field('每日查看上限',cap),
      el('small','0 不限 · 今天已查看 '+s.count+' 次。没有助手时可直接手动报备。'),
      button('保存投屏设置',()=>change({action:'settings',settings:{
        ...Object.fromEntries(Object.entries(checks).map(([k,n])=>[k,n.checked])),
        cooldown:cool.valueAsNumber,daily_limit:cap.valueAsNumber,
      }}),true));
    if(s.enabled){
      const controls=el('article');
      controls.append(el('strong','手动报备 · 优先于自动识别'));
      for(const [category,label] of Object.entries({focus:'专注学习',game:'玩游戏',create:'创作',music:'听歌',video:'看视频',rest:'休息'})){
        const b=button(label,()=>change({action:'start',category}));
        b.setAttribute('aria-pressed',String(s.session?.category===category));controls.append(b);
      }
      if(s.session)controls.append(button('结束陪伴',()=>change({action:'stop'})));
      root.append(controls);
    }
    if(s.receipt)root.append(el('p','上次回执 · '+s.receipt));
  };
  const showCast=panel(root,send,paint),showBorrow=panel(borrow,couse,paintBorrow);
  function open(lend:boolean){
    root.hidden=lend;borrow.hidden=!lend;
    a.setAttribute('aria-pressed',String(!lend));b.setAttribute('aria-pressed',String(lend));
    return lend?showBorrow():showCast();
  }
  function paintBorrow(s:any,call:Send){
    const c=s.config;
    const change=async(action:string,args={})=>paintBorrow(await call({action,...args}),call);
    const head=el('header','借电脑 '),badge=el('span',s.message);
    badge.className='couse-badge';
    const revoke=button('立即收回',()=>change('revoke'),true);
    revoke.disabled=!s.running;
    head.append(badge,el('p','仅在沙盒中活动。空闲轮候时可轮换伙伴。'),revoke,
      button('刷新状态',()=>change('state')));
    const pet=select({hajimi:'哈基米',feiyu:'大飞鱼',gpt:'龙娘GPT',mang:'芒'},c.pet_id);
    const target=select({auto:'自动',notepad:'记事本',paint:'画板',music:'音乐',edge:'Edge'},c.target);
    const style=select({arrow:'箭头',ring:'圆环',...(s.custom?{custom:'自定义'}:{})},c.cursor_style);
    const color=input(c.cursor_color),size=input(c.cursor_size,24,56),idle=input(c.idle_min,1,60);
    color.type='color';
    const rotate=input(),ai=input();
    rotate.type=ai.type='checkbox';rotate.checked=c.rotate;ai.checked=c.ai_mode;
    const preview=el('div'),cursor=el('span');
    preview.className='couse-preview';preview.append(cursor);
    function draw(){
      cursor.className='couse-'+style.value;
      cursor.style.color=color.value;
      cursor.style.width=cursor.style.height=(size.validity.valid&&size.value?size.value:32)+'px';
      cursor.textContent=style.value==='custom'?'自定义':'';
    }
    style.onchange=color.oninput=size.oninput=draw;draw();
    const form=el('fieldset');
    form.disabled=s.running;
    const save=()=>call({action:'save_config',config:{pet_id:pet.value,target:target.value,
      cursor_style:style.value,cursor_color:color.value,cursor_size:size.valueAsNumber,
      idle_min:idle.valueAsNumber,rotate:rotate.checked,ai_mode:ai.checked}});
    const run=async(action:string,watch=false)=>{
      form.disabled=true;
      try{
        const saved=await save();
        if(action)await change(action,{watch});else paintBorrow(saved,call);
      }finally{form.disabled=false}
    };
    form.append(field('伙伴',pet),field('沙盒目标',target),preview,field('光标样式',style),
      field('颜色',color),field('尺寸（像素）',size),field('空闲分钟',idle),field('轮换伙伴',rotate),
      field('AI 模式',ai),el('small','演示与借用会先保存当前配置。'),
      button('保存配置',()=>run('')),button('演示光标',()=>run('demo_overlay')),
      button('启动沙盒借用',()=>run('start_sandbox'),true),button('空闲时借用',()=>run('start_sandbox',true)));
    const notes=el('article'),clear=button('清空便签',()=>change('clear_notes'));
    clear.disabled=s.running||!s.notes.length;
    notes.append(el('strong','沙盒便签'),clear);
    for(const note of s.notes)notes.append(el('p',note.summary));
    if(!s.notes.length)notes.append(el('p','暂无便签'));
    borrow.replaceChildren(head,form,notes);
    if(s.running){
      const refresh=async()=>{
        if(!head.isConnected||borrow.hidden||!borrow.getClientRects().length)return;
        try{
          const next=await call({action:'state'});
          if(!head.isConnected)return;
          if(!next.running||next.notes.length!==s.notes.length)paintBorrow(next,call);
          else{badge.textContent=next.message;setTimeout(refresh,2000)}
        }catch{badge.textContent='请刷新状态'}
      };
      setTimeout(refresh,2000);
    }
  }
  return ()=>open(false);
}

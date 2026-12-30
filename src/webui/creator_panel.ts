import {askPage,button,el,field,group,input,panel,select,type Send} from './device_ui.ts';
import type {CreatorProject} from '../creator_studio.ts';

const sources={city_life:'城市生活',web_discovery:'网页灵感',free:'自由主题',mixed:'城市与网页'};
const ratios={'9:16':'9:16 竖屏','16:9':'16:9 横屏'};
const engines:Record<string,string>={ffmpeg_only:'仅本地合成',openai_compat:'OpenAI 兼容',jimeng:'即梦 · Seedance',
  veo:'Google Veo',custom_http:'自定义 HTTP',comfy_i2v:'本机 ComfyUI 图生视频'};
const stages:Record<string,string>={draft:'草稿',reviewed:'已自审',ready:'待审片',partial_ready:'仅素材',published:'已发布'};
const styles={cinematic:'电影',watercolor:'水彩',anime:'动漫',cyber:'赛博',chibi:'Q 版'};
const MB=1024*1024;
function check(value:boolean){
  const n=input();n.type='checkbox';n.checked=value;return n;
}
function warn(text:string){
  const n=el('p',text);n.className='creator-warning';return n;
}
function fileInput(accept:string){
  const n=input();n.type='file';n.accept=accept;return n;
}
function asBase64(file:File){
  return new Promise<string>((resolve,reject)=>{
    const r=new FileReader();
    r.onerror=()=>reject(Error('文件读取失败'));
    r.onload=()=>resolve(String(r.result).split(',')[1]);
    r.readAsDataURL(file);
  });
}
async function readBlob(call:Send,request:object,type:string){
  const parts:Blob[]=[];
  let offset=0,size=0;
  do{
    const chunk=await call({...request,offset});
    if(!chunk.data||offset&&size!==chunk.size)throw Error('文件有变，请重新读取');
    size=chunk.size;
    const bytes=Uint8Array.from(atob(chunk.data),c=>c.charCodeAt(0));
    parts.push(new Blob([bytes]));offset+=bytes.length;
  }while(offset<size);
  return new Blob(parts,{type});
}

function videoSettings(video:any,save:Send,upload:Send,test?:Send){
  function link(title:string,target:string,n:HTMLInputElement){
    if(!test)return field(title,n);
    const box=el('div'),result=el('small');
    box.className='creator-link';
    const idle=()=>{result.dataset.status='unconfigured';result.textContent=n.value?'待检测':'未配置'};
    n.oninput=idle;idle();
    box.append(field(title,n),button('🔗 检测',async()=>{
      const url=n.value;
      result.dataset.status='warning';result.textContent='检测中…';
      try{
        const d=await test({action:'test_target',target:'video:'+target,url});
        if(url===n.value){result.dataset.status=d.status;result.textContent=d.message}
      }catch{result.dataset.status='error';result.textContent='检测失败'}
    }),result);
    return box;
  }
  const cfg=video.config,box=group('视频引擎 · '+engines[cfg.default_provider]+' · 今日 '+video.used+' / '+(cfg.daily_limit||'不限'));
  const enabled=check(cfg.enabled),auto=check(cfg.allow_autonomous_video),frame=check(cfg.send_keyframe_image);
  const provider=select(engines,cfg.default_provider),cap=input(cfg.daily_limit,0,100),seconds=input(cfg.max_shot_duration_sec,3,15);
  const options=el('div'),forms=new Map<string,HTMLElement>();
  const values:Record<string,()=>object>={};
  box.append(field('启用 AI 视频',enabled),field('默认引擎',provider),field('每日提交（0 = 不限）',cap),
    field('单镜上限（秒）',seconds),field('允许发送首帧',frame),field('允许伙伴自主生成视频',auto),
    el('small','按提交计次，失败也可能扣费。本机图生视频必须提供首帧。'),options);
  for(const [key,p] of Object.entries<any>(cfg.providers)){
    const form=el('div');forms.set(key,form);
    if(key==='comfy_i2v'){
      const workflow=select({'':'选择工作流',...Object.fromEntries(video.workflows.map((x:string)=>[x,x]))},p.workflow_name);
      const file=fileInput('.json'),positive=input(p.positive_node_id),image=input(p.image_node_id),seed=input(p.seed_node_id),free=input(p.min_free_mb);
      form.append(el('small','使用画室的本机 ComfyUI 地址。请仅导入可信的 API 格式 JSON，最大 1 MiB。'),file,
        button('导入工作流',async()=>{
          const f=file.files?.[0];
          if(!f||f.size>MB)throw Error('请选择 1 MiB 以内的工作流');
          const exists=Array.from(workflow.options).some(o=>o.value===f.name);
          if(exists&&!await askPage('覆盖同名工作流？'))return;
          await upload({action:'workflow',filename:f.name,workflow_json:await f.text()});
          if(!exists)workflow.add(new Option(f.name,f.name));
          workflow.value=f.name;
        }),field('工作流',workflow),field('正向词节点 ID',positive),field('首帧节点 ID',image),
        field('种子节点 ID',seed),field('空闲显存下限（MiB）',free));
      values[key]=()=>({workflow_name:workflow.value,positive_node_id:positive.value,image_node_id:image.value,
        seed_node_id:seed.value,min_free_mb:free.valueAsNumber});
    }else{
      const custom=key==='custom_http',url=input(custom?p.submit_url:p.api_base),model=input(p.model),secret=input();
      const poll=input(p.poll_url_template),auth=input(p.auth_header),local=check(p.allow_local_webhook),clear=check(false);
      secret.type='password';secret.autocomplete='new-password';secret.placeholder=p.has_api_key?'已设置，留空保留':'未设置';
      form.append(link(custom?'提交 URL':'API 根地址',key,url));
      if(custom){
        poll.placeholder='异步任务地址，含 {id} 或 {task_id}';
        form.append(link('轮询地址','custom_http_poll',poll),field('认证头',auth),field('允许本机回环服务',local));
      }
      form.append(field('模型',model),field('API 密钥',secret),field('清除已有密钥',clear),
        el('small','密钥留空保留。换域名或端口会清除旧密钥。已保存的查询参数显示为 ***，修改地址时请重新填写参数。'));
      values[key]=()=>({model:model.value,api_key:secret.value,clear_api_key:clear.checked,...(custom?
        {submit_url:url.value,poll_url_template:poll.value,auth_header:auth.value,allow_local_webhook:local.checked}:{api_base:url.value})});
    }
  }
  const show=()=>options.replaceChildren(...(forms.has(provider.value)?[forms.get(provider.value)!]:[]));
  provider.onchange=show;show();
  box.append(button('保存视频设置',async()=>{
    const key=provider.value;
    if(auto.checked&&(!cfg.allow_autonomous_video||key!==cfg.default_provider)&&!await askPage('允许伙伴自主提交视频任务？可能产生费用。'))return;
    await save({enabled:enabled.checked,default_provider:key,daily_limit:cap.valueAsNumber,max_shot_duration_sec:seconds.valueAsNumber,
      allow_autonomous_video:auto.checked,send_keyframe_image:frame.checked,providers:values[key]?{[key]:values[key]()}:{}});
  },true));
  return box;
}

export function mountCreator(root:HTMLElement,send:Send,signal?:AbortSignal,test?:Send){
  const urls=new Set<string>();
  function release(){
    for(const video of root.querySelectorAll('video'))video.pause();
    for(const url of urls)URL.revokeObjectURL(url);
    urls.clear();
  }
  signal?.addEventListener('abort',release,{once:true});
  const open=panel(root,send,(initial,call)=>{
    const head=el('header','创作工坊'),status=el('p'),settings=el('div'),work=el('article'),inbox=el('article');
    status.setAttribute('role','status');
    head.append(el('small','仅本机保存，绝不自动发布'),status);
    const fresh=group('新建草稿',!initial.projects.length),mode=select(sources),topic=input(),ratio=select(ratios);
    topic.placeholder='可选 · 自由主题必填';topic.maxLength=48;
    const inspiration=el('small');
    mode.onchange=()=>{inspiration.hidden=!['web_discovery','mixed'].includes(mode.value)};
    inspiration.hidden=true;
    fresh.append(field('灵感来源',mode),inspiration,field('选题',topic),field('画幅',ratio),
      button('创建草稿',async()=>{
        if(!await leave())return;
        if(await change({action:'create_draft',source_mode:mode.value,topic:topic.value,ratio:ratio.value},'草稿已创建')){
          fresh.open=false;topic.value='';
        }
      },true));
    root.replaceChildren(head,fresh,settings,work,inbox);
    const backend=select({comfy:'本地 ComfyUI',cloud:'云端生图'});
    let state=initial,id='',dirty=false,engineDirty=false;
    const leave=async()=>!dirty||await askPage('分镜还未保存，放弃这些修改？');
    const guarded:Send=async a=>{
      if(root.inert)throw Error('工坊忙碌中');
      root.inert=true;
      status.textContent='处理中，请稍候…';
      try{return await call(a)}
      catch(e){status.textContent='操作未完成，请检查设置或刷新项目。';throw e}
      finally{root.inert=false}
    };
    const change=async(a:any,message:string)=>{
      if(a.action!=='settings'&&engineDirty&&!await askPage('视频设置尚未保存，放弃设置修改？'))return false;
      try{
        state=await guarded(a);
      }catch(e){
        // A failed render may already have persisted individual keyframes.
        if(['produce','reencode','redraw_shot','generate_shot_video'].includes(a.action)){
          state=await call({action:'state'});render();
        }
        throw e;
      }
      if(a.action==='create_draft')id=state.projects[0].project_id;
      render();status.textContent=message;
      return true;
    };
    function render(){
      release();
      dirty=engineDirty=false;
      const projects:CreatorProject[]=state.projects;
      const p=projects.find(x=>x.project_id===id)??projects[0];
      id=p?.project_id??'';
      const expanded=work.dataset.project===id
        ?Array.from(work.querySelectorAll<HTMLDetailsElement>('fieldset details'),card=>card.open):[];
      work.dataset.project=id;
      const cfg=state.video.config,provider=cfg.default_provider;
      inspiration.textContent=state.web.join(' · ')||'暂无阅读记录，可填写网页选题。';
      const prefs=videoSettings(state.video,async settings=>{
        if(await leave())await change({action:'settings',settings},'视频设置已保存');
      },async a=>{
        state=await guarded(a);status.textContent='工作流已导入，请保存视频设置';engineDirty=true;
      },test);
      prefs.oninput=()=>{engineDirty=true};
      settings.replaceChildren(prefs);
      const refresh=button('刷新',async()=>{
        if(await leave())await change({action:'state'},'已刷新');
      });
      work.replaceChildren(el('strong','01　工作台'),refresh);
      inbox.replaceChildren(el('strong','04　待审片箱'));
      if(state.busy){
        work.append(el('p','工坊正在处理任务，请稍后刷新。'));return;
      }
      if(!p){
        work.append(el('p','从今天的城市行程、最近读过的网页或一句选题开始。'));
        inbox.append(el('small','出片后，在这里审片和导出。'));return;
      }
      const picker=select(Object.fromEntries(projects.map(x=>[x.project_id,stages[x.status]+' · '+x.title])),id);
      picker.onchange=async()=>{
        if(await leave()&&(!engineDirty||await askPage('放弃未保存的视频设置？'))){
          id=picker.value;render();status.textContent='';
        }else picker.value=id;
      };
      work.append(field('项目',picker));
      const ref=(x:CreatorProject)=>({project_id:x.project_id,revision:x.revision});
      const act=(action:string,data={},msg='已更新')=>change({action,...ref(p),...data},msg);
      const locked=p.status==='published',reviewed=p.review.approved;
      const form=el('fieldset'),title=input(p.title),style=select(styles,p.style),aspect=select(ratios,p.ratio);
      title.maxLength=60;form.disabled=locked;
      form.append(field('片名',title),field('画幅',aspect),field('画风',style),field('补画方式',backend));
      const gated:HTMLButtonElement[]=[];
      const gate=(b:HTMLButtonElement,disabled=false)=>{
        b.disabled=disabled;gated.push(b);return b;
      };
      const preview=(x:CreatorProject,filename:string,label:string)=>{
        const box=el('div'),video=/\.(mp4|webm)$/i.test(filename);
        box.append(button(label,async()=>{
          const ext=filename.split('.').pop();
          const blob=await readBlob(call,{action:'asset',...ref(x),filename},video?'video/'+ext:'image/'+(ext==='jpg'?'jpeg':ext));
          if(!box.isConnected||signal?.aborted)return;
          const url=URL.createObjectURL(blob);urls.add(url);
          const media=video?el('video'):el('img');
          if(media instanceof HTMLVideoElement){media.controls=true;media.playsInline=true}
          else media.alt=label;
          media.src=url;
          box.replaceChildren(media,button('关闭预览',()=>{
            URL.revokeObjectURL(url);urls.delete(url);box.replaceWith(preview(x,filename,label));
          }));
        }));
        return box;
      };
      const fields=p.shots.map(s=>{
        const asset=s.manual_clip_stale?'手动片段已过时':s.clip_file?(s.clip_source==='manual'?'手动片段':'AI 片段'):s.image_file?'已有首帧':'待补画';
        const index=s.index,card=group('镜头 '+String(index).padStart(2,'0')+' · '+s.duration_sec+' 秒 · '+asset+' · '+s.caption,expanded[index-1]??index===1);
        const visual=el('textarea'),motion=el('textarea'),caption=input(s.caption),duration=input(s.duration_sec,3,8);
        visual.maxLength=motion.maxLength=800;caption.maxLength=80;
        visual.value=s.visual_prompt;motion.value=s.video_prompt;
        card.append(field('画面词',visual),field('运镜词 · Flow / Muse / 即梦',motion),field('字幕',caption),field('时长（秒）',duration));
        if(s.image_file)card.append(preview(p,s.image_file,'查看首帧'));
        if(s.clip_file)card.append(preview(p,s.clip_file,s.clip_source==='manual'?'预览手动片段':'预览 AI 片段 · '+engines[s.video_provider]));
        if(s.manual_clip_stale)card.append(warn('手动片段已过时，仍为你保留。请重新回填或在合成时确认沿用。'));
        const file=fileInput('.mp4,.webm');
        card.append(field('手动片段（≤ 40 MiB）',file),gate(button('回填片段',async()=>{
          const f=file.files?.[0];
          if(!f||!(/\.(mp4|webm)$/i.test(f.name))||f.size>40*MB)throw Error('请选择 40 MiB 以内的 MP4 或 WebM');
          if(s.clip_file&&!await askPage('替换这个镜头的原片段？'))return;
          await act('attach_clip',{index,filename:f.name,data:await asBase64(f)},'片段已回填');
        })),gate(button('单镜重画',async()=>{
          const note=backend.value==='cloud'?'画面词将发送到云端，可能产生费用。':'使用本机画室。';
          if(await askPage(note+'重画将使自动片段失效，手动片段会标为过时。继续？'))
            await act('redraw_shot',{index,backend:backend.value},'首帧已更新');
        }),!reviewed),gate(button('生成 AI 视频',async()=>{
          const material=s.image_file&&(cfg.send_keyframe_image||provider==='comfy_i2v')?'画面词、运镜词和首帧':'画面词和运镜词';
          if(await askPage('向「'+engines[provider]+'」提交'+material+'？将计一次额度，可能产生费用，并替换已有片段。'))
            await act('generate_shot_video',{index,provider},'AI 片段已生成');
        }),!reviewed||!cfg.enabled||provider==='ffmpeg_only'||provider==='comfy_i2v'&&!s.image_file||!!cfg.daily_limit&&state.video.used>=cfg.daily_limit));
        if(provider==='comfy_i2v'&&!s.image_file)card.append(el('small','图生视频需要先重画本镜首帧。'));
        form.append(card);
        return ()=>({index,visual_prompt:visual.value,video_prompt:motion.value,caption:caption.value,duration_sec:duration.valueAsNumber});
      });
      const save=button('保存分镜',async()=>{
        if(!title.value.trim()||![...form.querySelectorAll('input')].every(n=>n.checkValidity()))throw Error('请填写片名，每镜时长为 3 至 8 整秒');
        if(reviewed&&!await askPage('保存后须重新自审。修改过的镜头将清除自动片段，保留并标记过时的手动片段。继续？'))return;
        await act('update_draft',{patch:{title:title.value,style:style.value,ratio:aspect.value,shots:fields.map(read=>read())}},'分镜已保存，请重新自审');
      },true);
      save.disabled=true;
      form.oninput=e=>{
        if(e.target===backend||(e.target as HTMLInputElement).type==='file')return;
        dirty=true;save.disabled=false;
        for(const b of gated)b.disabled=true;
        note.textContent='分镜有改动，请保存后重新自审。';
      };
      const note=el('p',p.review.note||'保存改动后，请伙伴检查分镜。自审通过才能重画、生成视频或合成。');
      form.append(save,gate(button('删除项目',async()=>{
        if(await askPage('删除项目和当前素材？此操作无法撤销。'))await act('delete',{},'项目已移除');
      })),el('strong','02　伙伴自审'),note,gate(button(reviewed?'自审已通过':'伙伴自审',()=>act('self_review',{},'自审已通过'),true),reviewed));
      const missing=p.shots.filter(s=>!s.image_file&&!s.clip_file).length;
      const stale=p.shots.filter(s=>s.manual_clip_stale).map(s=>s.index);
      const produce=async(action:string)=>{
        if(stale.length&&!await askPage('第 '+stale.join('、')+' 镜手动片段已过时，确认仍沿用这些片段？'))return;
        if(missing&&backend.value==='cloud'&&!await askPage('将 '+missing+' 镜的画面词发送到云端补画，可能产生费用。继续？'))return;
        if(await act(action,{backend:backend.value,keep_stale:!!stale.length},'请在待审片箱查看结果'))
          inbox.scrollIntoView({block:'nearest'});
      };
      form.append(el('strong','03　出片合成'),el('small',missing?'出片时将用所选画室补画 '+missing+' 镜。':'素材已齐，可直接重合成。'),
        gate(button('出片合成',()=>produce('produce'),true),!reviewed),
        gate(button('重合成',()=>produce('reencode')),!reviewed||!!missing));
      if(!state.ffmpeg)form.append(warn('未检测到 FFmpeg，出片将仅生成分镜素材包。'));
      if(locked)work.append(el('p','已标记发布。请在待审片箱撤回后再编辑。'));
      work.append(form);

      const ready=projects.filter(x=>x.outputs.bundle_ready);
      if(!ready.length)inbox.append(el('small','完成合成后可在这里审片、复制文案和下载素材。'));
      for(const x of ready){
        const card=group(stages[x.status]+' · '+x.title,x===p),info=el('p');
        if(x.status==='partial_ready')card.append(warn('仅素材 · '+x.outputs.video_error+'。可导出素材包，修复后重合成。'));
        if(x.outputs.has_video)card.append(preview(x,x.outputs.video_file,'本地审片'));
        if(x.outputs.cover_file)card.append(preview(x,x.outputs.cover_file,'查看封面'));
        const copy=(label:string,value:string)=>button('复制'+label+'文案',async()=>{
          try{await navigator.clipboard.writeText(value);info.textContent=label+'文案已复制'}
          catch{
            const text=el('textarea');text.readOnly=true;text.value=value;
            info.replaceChildren('请手动复制',text);text.focus();text.select();
          }
        });
        card.append(copy('B站',x.bilibili),copy('抖音',x.douyin),button('下载发布素材包',async()=>{
          const zip=await guarded({action:'export',...ref(x)});
          info.textContent='本机 ZIP · '+zip.path;
          status.textContent='素材包已保存到项目目录';
          const blob=await readBlob(call,{action:'download',...ref(x),path:zip.path},'application/zip');
          const link=el('a');link.href=URL.createObjectURL(blob);link.download='creator-'+x.project_id+'.zip';
          link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }));
        if(x.outputs.has_video){
          const published=x.status==='published',label=published?'撤回待审':'标记已发布';
          card.append(button(label,async()=>{
            if(await leave()&&await askPage(label+'？仅修改本机记录，不影响任何平台上的视频。'))
              await change({action:'mark_status',...ref(x),status:published?'ready':'published'},'本机状态已更新');
          }));
        }
        card.append(info);inbox.append(card);
      }
    }
    render();
  });
  return ()=>{release();return open()};
}

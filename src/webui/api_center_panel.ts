import {askPage,button,el,input,select,type Send} from './device_ui.ts';
import type {Detail} from '../api_probe.ts';

const names:Record<string,string>={text:'文本',vision:'视觉',image:'生图',video:'视频',map:'地图'};
const engines:Record<string,string>={ffmpeg_only:'FFmpeg 本地合成',openai_compat:'OpenAI 兼容',jimeng:'即梦',
  veo:'Google Veo',custom_http:'自定义 HTTP',comfy_i2v:'ComfyUI 图生视频'};
const switches={enableTavern:'酒馆',enableTrpg:'跑团',enableWallet:'钱包',enableCareer:'职业',
  enableBank:'银行',enableTravel:'旅行',enableOwnerObservation:'主人状态'};
const colors:Record<string,string>={ok:'green',warning:'yellow',error:'red',unconfigured:'gray'};
function paint(node:HTMLElement,color:string,text:string){
  node.className='ac-status';node.dataset.color=color;node.textContent=text;
}
function action(text:string,fn:()=>unknown,main=false){
  const b=button(text,fn);b.className='cl-btn'+(main?' primary':'');return b;
}

export function mountApiCenter(root:HTMLElement,send:Send,refresh:()=>Promise<void>,
  preview:(key:string,code:string)=>void){
  let dirty=false,busy=false;
  const open=new Set<string>();
  return async()=>{
    if(dirty||busy)return;
    busy=true;
    try{render(await send({action:'state'}))}
    catch{root.textContent='API 中心加载失败，请重新进入设置。'}
    finally{busy=false}
  };

  function render(s:any,message=''){
    root.replaceChildren();
    const cfg=s.config,vc=s.video;
    const bar=el('div'),notice=el('span',message),body=el('fieldset');
    bar.className='ac-bar';notice.setAttribute('role','status');
    const rows=new Map<string,HTMLElement>(),lamps=new Map<string,HTMLElement>();
    const fields=new Map<string,HTMLInputElement|HTMLSelectElement>();
    const changes=new Map<string,()=>void>();
    const patch:any={};
    const urls:Record<string,string>={};
    const results:Record<string,Detail>={};
    const preset=select({zero_config:'零配置',single_key:'单 Key',expert:'专家'},s.preset);
    const mode=select({slim:'精简',all:'全量'},s.toolMountMode);
    function track(id:string,n:HTMLInputElement|HTMLSelectElement,save:()=>void){
      fields.set(id,n);
      const initial=n instanceof HTMLInputElement&&n.type==='checkbox'?n.checked:n.value;
      n.oninput=()=>{
        const value=n instanceof HTMLInputElement&&n.type==='checkbox'?n.checked:n.value;
        if(value===initial)changes.delete(id);else changes.set(id,save);
        dirty=!!changes.size;
        notice.textContent=dirty?'有未保存的更改':'';
        const affected=id==='comfyUrl'?[id,'video:comfy_i2v']:[id];
        for(const key of affected){
          const row=rows.get(key);
          if(!row)continue;
          delete results[key];
          paint(row,'gray','待检测');
          for(const [g,lamp] of lamps)if(s.groupTargets[g].includes(key))paint(lamp,'gray','待检测');
        }
      };
    }
    track('preset',preset,()=>patch.preset=preset.value);
    track('toolMountMode',mode,()=>patch.toolMountMode=mode.value);
    const presetLabel=el('label','预设 '),modeLabel=el('label','工具 ');
    presetLabel.append(preset);modeLabel.append(mode);
    const all=action('🔗 一键全部检测',()=>diagnose('all'));
    bar.append(el('strong','API 中心'),presetLabel,modeLabel,all);
    const hint=el('p');hint.className='cl-muted';
    const hints:Record<string,string>={
      zero_config:'使用宿主认知与已有服务。生图、视频沿用各自开关。',
      single_key:'在文本组填写共享地址和密钥。按需填写视觉与生图模型，留空沿用原服务。',
      expert:'分别设置自主生活文本、观影视觉和生图服务。模型调用可能产生费用。',
    };
    preset.onchange=()=>{hint.textContent=hints[preset.value]};
    hint.textContent=hints[preset.value];
    const tools=el('details'),options=el('div');
    options.className='ac-options';
    tools.append(el('summary','当前挂载 '+s.tools.length+' 项工具 · 配置精简模式'),
      el('p',s.tools.join(' · ')),options,el('small','表情工具随相册库存及自由发模式自动挂载。'));
    for(const [id,title] of Object.entries(switches))control(options,id,title,'check');
    body.append(bar,hint,tools);
    const drawers:Record<string,HTMLElement>={};
    for(const [g,title] of Object.entries(names)){
      const fold=el('details'),head=el('summary'),lamp=el('span'),grid=el('div');
      fold.className='ac-drawer';grid.className='ac-grid';
      fold.open=open.has(g);fold.ontoggle=()=>{if(fold.open)open.add(g);else open.delete(g)};
      drawers[g]=grid;lamps.set(g,lamp);
      paint(lamp,s.groups[g].status,s.groups[g].summary);
      const test=action('🔗 检测',()=>diagnose(g));
      test.setAttribute('aria-label','检测'+title+'组');
      test.addEventListener('click',e=>e.preventDefault());
      head.append(el('strong',title),lamp,test);fold.append(head,grid);body.append(fold);
    }
    function control(box:HTMLElement,id:string,title:string,type:'text'|'key'|'url'|'check'|Record<string,string>='text',
      source=cfg,field=id,path:string[]=[]){
      const label=el('label',title),wrap=el('div'),line=el('div'),value=source[field]??'';
      line.className='ac-line';wrap.className='ac-field';
      const n=typeof type==='object'?select(type,value):input();
      n.id='ac-'+id;label.htmlFor=n.id;
      n.className=n instanceof HTMLSelectElement?'cl-select':'cl-input';
      if(n instanceof HTMLInputElement){
        if(type==='key'){
          n.type='password';n.autocomplete='new-password';
          n.placeholder=s.hasKey[id.replace(/:key$/,'')]?'已保存 · 留空保留':'未配置';
        }else if(type==='check'){n.type='checkbox';n.checked=!!value;n.className=''}
        else{n.value=value;if(type==='url'){n.type='url';n.placeholder='未配置';n.autocomplete='off'}}
      }
      track(id,n,()=>{
        let dst=patch;
        for(const k of path)dst=dst[k]??={};
        if(type==='key'&&n.value==='__CLEAR__'&&field==='api_key')dst.clear_api_key=true;
        else dst[field]=type==='check'?(n as HTMLInputElement).checked:n.value.trim();
      });
      if(type==='check'){label.prepend(n);wrap.append(label)}
      else{line.append(n);wrap.append(label,line)}
      if(type==='url'||type==='key'&&id in mapLabels){
        const out=el('span'),b=action('🔗 检测',()=>diagnose('',id));
        b.setAttribute('aria-label','检测'+title);
        line.append(b);wrap.append(out);rows.set(id,out);
        paint(out,'gray',value||s.hasKey[id]?'待检测':'未配置');
        if(type==='url')urls[id]=value;
      }
      box.append(wrap);
    }
    const mapLabels={amapWebKey:'高德 Web Key',amapJsKey:'高德 JS Key',baiduAk:'百度 AK'};
    const {text,vision,image,video,map}=drawers;
    function heading(box:HTMLElement,title:string){const h=el('strong',title);h.className='ac-wide';box.append(h)}
    heading(text,'单 Key · OpenAI 兼容服务');
    control(text,'singleBase','共享 API 根地址','url');control(text,'singleKey','共享密钥','key');
    control(text,'singleTextModel','文本模型');control(text,'singleVisionModel','视觉模型');
    control(text,'singleImageModel','生图模型（填写后优先使用云端）');
    heading(text,'专家 · 自主生活决策');
    control(text,'cloudTextBase','文本 API 根地址','url');control(text,'cloudTextKey','文本密钥','key');
    control(text,'cloudTextModel','文本模型');
    heading(text,'本地联动 · 仅允许环回地址');
    control(text,'emotionEngineUrl','情绪引擎','url');control(text,'engineUrl','共享引擎','url');
    control(vision,'cloudVisionBase','视觉 API 根地址','url');control(vision,'cloudVisionKey','视觉密钥','key');
    control(vision,'cloudVisionModel','观影视觉模型');
    control(image,'enableComfy','启用配图、画室与漫画生图','check');
    control(image,'imageBackend','生图后端',{comfy:'本机 ComfyUI',cloud:'云端生图'});
    control(image,'comfyUrl','本机 ComfyUI 地址','url');
    control(image,'cloudImageApiBase','云端生图 API 根地址','url');control(image,'cloudImageApiKey','云端生图密钥','key');
    control(image,'cloudImageModel','云端模型');control(image,'cloudImageSize','尺寸');
    control(image,'cloudImageUseRef','允许向云端上传参考图','check');
    control(video,'videoEnabled','启用 AI 视频','check',vc,'enabled',['video']);
    control(video,'defaultProvider','默认引擎',engines,vc,'default_provider',['video']);
    for(const [id,p] of Object.entries<any>(vc.providers)){
      const prefix='video:'+id,path=['video','providers',id];
      heading(video,engines[id]);
      if(id==='comfy_i2v'){
        control(video,prefix+':workflow','工作流（在创作工坊导入）',{'':'未选择',...Object.fromEntries(s.workflows.map((w:string)=>[w,w]))},p,'workflow_name',path);
        const out=el('span');rows.set(prefix,out);paint(out,'gray','复用生图组的本机地址');
        const row=el('div');row.append(out,action('🔗 检测',()=>diagnose('',prefix)));video.append(row);
        continue;
      }
      const custom=id==='custom_http';
      control(video,prefix,custom?'提交 URL':'API 根地址','url',p,custom?'submit_url':'api_base',path);
      if(custom){
        control(video,prefix+'_poll','轮询地址模板','url',p,'poll_url_template',path);
        control(video,prefix+':local','允许本机环回服务','check',p,'allow_local_webhook',path);
        control(video,prefix+':header','认证头','text',p,'auth_header',path);
      }
      control(video,prefix+':key','密钥','key',p,'api_key',path);
      control(video,prefix+':model','模型','text',p,'model',path);
    }
    for(const [id,title] of Object.entries(mapLabels))control(map,id,title,'key');
    control(map,'amapJsSecurityCode','高德 JS 安全码','key');
    heading(map,'地图检测只检查服务可达性。在线预览需在本页输入 JS 凭据并保存，刷新后需重填。');
    const footer=el('div');footer.className='ac-bar';
    footer.append(action('保存 API 设置',()=>submit(false),true),action('重置覆盖项',()=>submit(true)),notice);
    body.append(el('p','只做连接检查，不生成内容。检测使用当前地址，密钥保存后生效。更换域名或端口时留空会清除旧密钥，输入 __CLEAR__ 可主动清除。'),footer);
    root.append(body);

    async function diagnose(group:string,id?:string){
      if(busy)return;
      busy=body.disabled=true;
      const ids:string[]=id?[id]:group==='all'?[...rows.keys()]:s.groupTargets[group];
      const show=(key:string,color:string,msg:string)=>{const row=rows.get(key);if(row)paint(row,color,msg)};
      for(const key of ids)show(key,'yellow','检测中…');
      const draft=Object.fromEntries(Object.keys(urls).map(k=>[k,fields.get(k)!.value]));
      try{
        const checks:Record<string,Detail>=id?{[id]:await send({action:'test_target',target:id,
          url:draft[id==='video:comfy_i2v'?'comfyUrl':id],owner:s.owner})}:
          (await send({action:'test_group',group,urls:draft,owner:s.owner})).checks;
        if(checks.comfyUrl)checks['video:comfy_i2v']=checks.comfyUrl;
        if(checks['video:comfy_i2v'])checks.comfyUrl=checks['video:comfy_i2v'];
        Object.assign(results,checks);
        for(const [key,d] of Object.entries(checks))show(key,colors[d.status],d.message);
        for(const [g,lamp] of lamps){
          if(!s.groupTargets[g].some((k:string)=>checks[k]))continue;
          const list:Detail[]=s.groupTargets[g].map((k:string)=>results[k]).filter((d:Detail)=>d&&d.status!=='unconfigured');
          const fail=list.find(d=>d.status==='error')||list.find(d=>!d.ok);
          paint(lamp,fail?colors[fail.status]:list.length?'green':'gray',
            fail?.message||(list.length?list.length+' 条连通':'无已配置链接'));
        }
      }catch{for(const key of ids)show(key,'red','检测失败，请重新打开设置')}
      finally{busy=body.disabled=false}
    }
    async function submit(reset:boolean){
      if(busy)return;
      if(reset&&!await askPage('清除 API 中心覆盖项和密钥，恢复宿主设置？创作工坊的视频配置和原存档会保留。'))return;
      busy=body.disabled=true;
      try{
        for(const k of Object.keys(patch))delete patch[k];
        for(const save of changes.values())save();
        if(!reset&&vc.allow_autonomous_video&&patch.video&&(patch.video.enabled||patch.video.default_provider)&&
          !await askPage('创作工坊已允许自主视频。使用新设置后可能自动计费，继续保存？'))return;
        const action=reset?'reset_overrides':patch.preset?'apply_preset':'save';
        const data=await send({action,owner:s.owner,patch:reset?{}:patch});
        if(reset||patch.amapJsKey||patch.amapJsSecurityCode)
          preview(reset?'':patch.amapJsKey||'',reset?'':patch.amapJsSecurityCode||'');
        dirty=false;
        render(data,reset?'已恢复宿主设置':'设置已保存');
        await refresh();
      }catch(e){notice.textContent=e instanceof Error?e.message:'保存失败，请核对配置'}
      finally{busy=body.disabled=false}
    }
  }
}

import {button,el,field,group,input,select,type Send} from './device_ui.ts';

export function mountRealGame(root:HTMLElement,send:Send,signal:AbortSignal){
  let timer:ReturnType<typeof setTimeout>,version=0;
  signal.addEventListener('abort',()=>{version++;clearTimeout(timer)});
  return async(show=true)=>{
    const id=++version;
    clearTimeout(timer);
    if(!show)return;
    root.replaceChildren(el('p','正在探测牌桌…'));
    const head=el('header'),board=el('section'),buttons=el('div'),settings=group('席位与离开设置',true);
    const feed=el('div'),history=group('共同记忆与累计战绩'),chat=el('article'),text=input();
    board.className='rg-board';feed.className='rg-feed';buttons.className='rg-actions';
    text.placeholder='和同桌的伙伴聊两句…';text.maxLength=400;
    const owner=(await send({action:'state'}).catch(e=>{if(id===version)root.textContent=String(e)}))?.owner;
    if(!owner||id!==version)return;
    let seq=0,controls='',lines='',dirty=false;
    const update=async(action:string,patch:any={})=>{
      const request=++seq;
      const s=await send({action,owner,...patch});
      if(id!==version||request!==seq||owner!==s.owner)return;
      const game=s.game,mode=s.match_mode==='pet_vs_pet';
      head.replaceChildren(el('strong','同席 · 真实游戏　/　恶魔轮盘'),
        el('p',s.player_name+' 对阵庄家 '+s.dealer_name+'　·　'+(s.auto_close_pending?'结算完成，即将退出游戏':s.auto_game_pid?'自动一局':s.in_match?'对局中':'等待开局')),
        el('small',(game.running?'游戏运行中':game.ready?'已找到游戏':'未探测到游戏')+' · '+(game.installed?'已挂载':game.override?'存在其他或旧版挂载':'未挂载')));
      head.title=game.exe||'';
      board.replaceChildren();
      for(const [key,label] of Object.entries({health_player:mode?'玩家席血量':'主人血量',health_dealer:'庄家血量',live_count:'实弹',blank_count:'空弹'})){
        const tile=el('article');tile.append(el('small',label),el('b',String(s.in_match?s.live[key]??'—':'—')));board.append(tile);
      }
      const signature=JSON.stringify([s.takeover,s.overlay_running,game.installed,s.match_mode,s.player_cid,s.dealer_cid,
        s.voice_enabled,s.bubble_enabled,s.idle_autoplay,s.idle_minutes,s.idle_cooldown_minutes,s.auto_game_pid]);
      if(signature!==controls){
        buttons.replaceChildren();
        for(const [key,label] of Object.entries({launch_game:'启动游戏',launch_auto_match:'试跑自动一局',
          toggle_takeover:s.takeover?'交还控制 · ESC':'开启接管',[s.overlay_running?'stop_overlay':'open_overlay']:s.overlay_running?'关闭悬浮条':'打开悬浮条',
          detect:'重新探测',install_mod:'挂载 / 更新补丁',uninstall_mod:'卸载补丁',simulate_turn:'模拟自测',clear_log:'清空日志'})){
          buttons.append(button(label,()=>update(key,key==='toggle_takeover'?{value:!s.takeover}:{}),key==='launch_game'));
        }
        if(!dirty){
          controls=signature;
          const match=select({human_vs_pet:'主人与桌宠',pet_vs_pet:'双宠互玩'},s.match_mode);
          const dealer=select(s.pets,s.dealer_cid),player=select(s.pets,s.player_cid);
          const idle=input(s.idle_minutes,3,60),cool=input(s.idle_cooldown_minutes,15,720);
          const checks:Record<string,HTMLInputElement>={};
          settings.querySelectorAll('label,button,p').forEach(n=>n.remove());
          settings.append(field('模式',match),field('庄家',dealer),field('双宠玩家席',player));
          for(const [key,label] of Object.entries({bubble_enabled:'游戏内气泡',voice_enabled:'Windows 语音',idle_autoplay:'离开后自动互玩一局'})){
            const n=checks[key]=input();n.type='checkbox';n.checked=s[key];settings.append(field(label,n));
          }
          settings.oninput=()=>dirty=true;
          settings.append(field('空闲分钟',idle),field('冷却分钟',cool),
            el('p','自动局结束只退出本次启动的游戏。按 ESC 交还控制并取消自动退出。'),
            button('保存设置',async()=>{
              dirty=false;controls='';
              try{await update('configure',{match_mode:match.value,dealer_cid:dealer.value,player_cid:player.value,
                idle_minutes:idle.valueAsNumber,idle_cooldown_minutes:cool.valueAsNumber,
                ...Object.fromEntries(Object.entries(checks).map(([k,n])=>[k,n.checked]))})}
              catch(e){dirty=true;throw e}
            },true));
        }
      }
      const next=JSON.stringify([s.log,s.games]);
      if(lines!==next){
        lines=next;feed.replaceChildren(...s.log.map((line:string)=>el('p',line)));feed.scrollTop=feed.scrollHeight;
        history.querySelectorAll('p').forEach(n=>n.remove());
        history.append(el('p','共 '+s.games+' 局 · '+Object.entries({owner:'主人',...s.pets}).map(([k,v])=>v+' '+(s.wins[k]||0)+' 胜').join(' / ')),
          ...s.memories.slice().reverse().map((m:string)=>el('p',m)));
      }
    };
    const submit=button('发送',async()=>{
      const value=text.value;if(!value.trim())return;
      await update('owner_chat',{text:value});if(text.value===value)text.value='';
    },true);
    text.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click()};
    chat.append(el('strong','对局聊天'),feed,text,submit);
    root.replaceChildren(head,board,buttons,chat,settings,history);
    const refresh=async(first=false)=>{
      if(signal.aborted||id!==version||!root.isConnected)return;
      try{if(first||!root.hidden&&!document.hidden)await update(first?'detect':'state')}
      catch(e){if(id===version)head.textContent=String(e)}
      if(id===version)timer=setTimeout(()=>void refresh(),1500);
    };
    await refresh(true);
  };
}

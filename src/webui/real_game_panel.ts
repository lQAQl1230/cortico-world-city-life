import {button,el,field,group,input,select,type Send} from './device_ui.ts';
import {voiceInput} from './voice_panel.ts';

const kgTactics:Record<string,string>={
  pay_coins:'🏗️ 投币建造',patrol_left:'← 巡西',patrol_right:'→ 巡东',retreat:'🏰 回城',
  drop_coin:'🪙 投一枚',sprint_left:'⚡ 西冲',sprint_right:'⚡ 东冲',mount_ability:'✨ 放技能',hold:'⏹ 停步',
};
const kgTasks:Record<string,string>={
  task_buy_hammer:'🔨 去买锤',task_buy_bow:'🏹 去买弓',task_recruit:'⛺ 招游民',
  task_collect_coins:'💰 巡逻收钱',task_upgrade_wall:'🧱 修城墙',task_upgrade_camp:'🔥 升营火',
  task_pay_merchant:'🛒 投商人',
};
const kgSeats:Record<string,string>={
  bottom_hjk:'下屏（H/K/J）',top_wasd:'上屏（WASD）',top_arrows:'上屏（方向键）',
};
const skyNames:Record<string,string>={day:'白天',dusk:'黄昏',night:'夜晚',blood_moon:'血月'};

export function mountRealGame(root:HTMLElement,send:Send,signal:AbortSignal,voiceSend?:Send){
  let timer:ReturnType<typeof setTimeout>,version=0;
  signal.addEventListener('abort',()=>{version++;clearTimeout(timer)});
  return async(show=true)=>{
    const id=++version;
    clearTimeout(timer);
    if(!show)return;
    root.replaceChildren(el('p','正在探测真实游戏…'));
    const tabs=el('nav'),head=el('header'),board=el('section'),kgBox=el('section');
    const buttons=el('div'),kgTacticRow=el('div'),kgTaskRow=el('div');
    const settings=group('席位与玩法设置',true),feed=el('div'),history=group('共同记忆与累计战绩');
    const chat=el('article'),text=input();
    tabs.className='rg-tabs';board.className='rg-board';kgBox.className='kg-summary';
    feed.className='rg-feed';buttons.className='rg-actions';
    kgTacticRow.className='rg-actions kg-commands';kgTaskRow.className='rg-actions kg-tasks';
    text.placeholder='和同席伙伴说两句…';text.maxLength=400;
    const owner=(await send({action:'state'}).catch(e=>{if(id===version)root.textContent=String(e)}))?.owner;
    if(!owner||id!==version)return;
    let seq=0,controls='',lines='',dirty=false,activeGame='buckshot_roulette';

    const update=async(action:string,patch:any={})=>{
      const request=++seq;
      const s=await send({action,owner,...patch});
      if(id!==version||request!==seq||owner!==s.owner)return;
      const isKg=s.active_game==='kingdom_two_crowns';
      activeGame=s.active_game||'buckshot_roulette';
      tabs.replaceChildren(
        button('恶魔轮盘',()=>update('select_game',{active_game:'buckshot_roulette'}),!isKg),
        button('王国：两位君主',()=>update('select_game',{active_game:'kingdom_two_crowns'}),isKg),
      );
      board.hidden=isKg;history.hidden=isKg;
      kgBox.hidden=!isKg;kgTacticRow.hidden=!isKg;kgTaskRow.hidden=!isKg;

      if(isKg){
        const k=s.kingdom||{};
        const vis=k.vision||{},save=k.save||{},ledger=k.ledger||{};
        head.replaceChildren(
          el('strong','同席 · 真实游戏　/　王国：两位君主'),
          el('p',(s.pets?.[s.dealer_cid]||'伙伴')+' 共玩 · '+(k.running?'接管中':'待机')+' · '+(kgSeats[k.pet_seat||s.kingdom_seat]||k.pet_seat||'下屏（H/K/J）')),
          el('small',(k.window_online?'窗口在线':'未检测到游戏窗口')+' · 天色 '+(skyNames[vis.sky]||vis.sky||'未知')
            +' · 岛 '+String(save.land??'—')+' 第 '+String(save.day??'—')+' 天'
            +(k.position?.x!=null?' · x='+Number(k.position.x).toFixed(1):'')),
        );
        kgBox.replaceChildren(
          el('strong','当前目标：'+(k.goal||'等待接管')),
          el('p','思考：'+(k.thought||'—')),
          el('p','画面观察：'+(k.observation||'—')),
          el('small','账本：锤 '+String(ledger.hammers||0)+' / 弓 '+String(ledger.bows||0)
            +' / 墙 '+String(ledger.walls||0)+' / 游民 '+String(ledger.recruits||0)
            +' / 收币 '+String(ledger.coins_runs||0)
            +(k.avoid?.length?' · 避买：'+k.avoid.join('、'):'')
            +(k.last_brain_role||k.last_hand_role?' · 通道 '+[k.last_brain_role,k.last_hand_role].filter(Boolean).join('/'):'')),
        );
        const sig=JSON.stringify(['kg',k.running,s.autonomous,s.kingdom_seat,s.dealer_cid,s.speech_mode,s.voice_enabled,k.window_online]);
        if(sig!==controls){
          buttons.replaceChildren(
            button(k.running?'停止接管':'开始接管',()=>update(k.running?'kingdom_stop':'kingdom_start'),!k.running),
            button('启动游戏',()=>update('kingdom_launch')),
            button('探测窗口',()=>update('kingdom_probe')),
            button('清空聊天',()=>update('kingdom_clear_chat')),
          );
          kgTacticRow.replaceChildren(...Object.entries(kgTactics).map(([cmd,label])=>
            button(label,()=>update('kingdom_command',{command:cmd}))));
          kgTaskRow.replaceChildren(...Object.entries(kgTasks).map(([cmd,label])=>
            button(label,()=>update('kingdom_command',{command:cmd}))));
          if(!dirty){
            controls=sig;
            const seatSel=select(kgSeats,s.kingdom_seat||'bottom_hjk');
            const dealer=select(s.pets,s.dealer_cid);
            const speech=select({normal:'正常（节制）',chatty:'话痨（全播）'},s.speech_mode||'normal');
            const autoChk=input();autoChk.type='checkbox';autoChk.checked=s.autonomous!==false;
            const voiceChk=input();voiceChk.type='checkbox';voiceChk.checked=!!s.voice_enabled;
            settings.querySelectorAll('label,button,p').forEach(n=>n.remove());
            settings.append(
              field('伙伴',dealer),field('操控分屏',seatSel),field('发言频率',speech),
              field('双脑自主行动',autoChk),field('语音播报',voiceChk),
              el('p','按 ESC 随时紧急停手；在面板点按钮会自动挂起，切回游戏立即执行。'),
              button('保存设置',async()=>{
                dirty=false;controls='';
                try{await update('kingdom_config',{dealer_cid:dealer.value,kingdom_seat:seatSel.value,
                  speech_mode:speech.value,autonomous:autoChk.checked,voice_enabled:voiceChk.checked})}
                catch(e){dirty=true;throw e}
              },true),
            );
            settings.oninput=()=>dirty=true;
          }
        }
        const kgChat=Array.isArray(k.chat)?k.chat:[];
        const next=JSON.stringify(['kg',kgChat]);
        if(lines!==next){
          lines=next;
          feed.replaceChildren(...kgChat.map((m:any)=>el('p',(m.role==='owner'?'主人':(s.pets?.[m.character_id]||'伙伴'))+' · '+(m.text||''))));
          feed.scrollTop=feed.scrollHeight;
        }
        return;
      }

      const game=s.game,mode=s.match_mode==='pet_vs_pet';
      head.replaceChildren(el('strong','同席 · 真实游戏　/　恶魔轮盘'),
        el('p',s.player_name+' 对阵庄家 '+s.dealer_name+'　·　'+(s.auto_close_pending?'结算完成，即将退出游戏':s.auto_game_pid?'自动一局':s.in_match?'对局中':'等待开局')),
        el('small',(game.running?'游戏运行中':game.ready?'已找到游戏':'未探测到游戏')+' · '+(game.installed?'已挂载':game.override?'存在其他或旧版挂载':'未挂载')));
      head.title=game.exe||'';
      board.replaceChildren();
      for(const [key,label] of Object.entries({health_player:mode?'玩家席血量':'主人血量',health_dealer:'庄家血量',live_count:'实弹',blank_count:'空弹'})){
        const tile=el('article');tile.append(el('small',label),el('b',String(s.in_match?s.live[key]??'—':'—')));board.append(tile);
      }
      const signature=JSON.stringify(['bs',s.takeover,s.overlay_running,game.installed,s.match_mode,s.player_cid,s.dealer_cid,
        s.speech_mode,s.voice_enabled,s.bubble_enabled,s.idle_autoplay,s.idle_minutes,s.idle_cooldown_minutes,s.auto_game_pid]);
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
          const speech=select({normal:'正常（约 50% 发言）',chatty:'话痨（每步发言）'},s.speech_mode||'normal');
          const idle=input(s.idle_minutes,3,60),cool=input(s.idle_cooldown_minutes,15,720);
          const checks:Record<string,HTMLInputElement>={};
          settings.querySelectorAll('label,button,p').forEach(n=>n.remove());
          settings.append(field('模式',match),field('庄家',dealer),field('双宠玩家席',player),field('发言频率',speech));
          for(const [key,label] of Object.entries({bubble_enabled:'游戏内气泡',voice_enabled:'语音播报',idle_autoplay:'离开后自动互玩一局'})){
            const n=checks[key]=input();n.type='checkbox';n.checked=s[key];settings.append(field(label,n));
          }
          settings.oninput=()=>dirty=true;
          settings.append(field('空闲分钟',idle),field('冷却分钟',cool),
            el('p','自动局结束只退出本次启动的游戏。按 ESC 交还控制并取消自动退出。'),
            button('保存设置',async()=>{
              dirty=false;controls='';
              try{await update('configure',{match_mode:match.value,dealer_cid:dealer.value,player_cid:player.value,
                speech_mode:speech.value,idle_minutes:idle.valueAsNumber,idle_cooldown_minutes:cool.valueAsNumber,
                ...Object.fromEntries(Object.entries(checks).map(([k,n])=>[k,n.checked]))})}
              catch(e){dirty=true;throw e}
            },true));
        }
      }
      const next=JSON.stringify(['bs',s.log,s.games]);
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
    const voiceBox=voiceSend?voiceInput(voiceSend,owner,signal,()=>void update('state'),true):null;
    chat.append(el('strong','对局聊天'),feed,...(voiceBox?[voiceBox]:[]),text,submit);
    root.replaceChildren(tabs,head,board,kgBox,buttons,kgTacticRow,kgTaskRow,chat,settings,history);
    const refresh=async(first=false)=>{
      if(signal.aborted||id!==version||!root.isConnected)return;
      try{if(first||!root.hidden&&!document.hidden)await update(first?(activeGame==='kingdom_two_crowns'?'kingdom_probe':'detect'):'state')}
      catch(e){if(id===version)head.textContent=String(e)}
      if(id===version)timer=setTimeout(()=>void refresh(),1500);
    };
    await refresh(true);
  };
}

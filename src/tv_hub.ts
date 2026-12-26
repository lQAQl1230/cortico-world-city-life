/** Personal TV purchases live with the wallet. Only the movie shelf and joint sessions are room data. */
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Input = Record<string, unknown>;
type Platform = 'ns' | 'ps' | 'xbox';
const price = (price:number) => ({price, original_price:price, final_price:price, on_sale:false, discount_pct:0});
function hardware(platform:Platform,name:string,cost:number,hdmi:string,tagline:string) {
  return {platform,name,...price(cost),hdmi,tagline};
}
export const CONSOLES = [
  hardware("ns", "Switch（NS）", 2199, "HDMI 1", "掌机 / 电视双模 · 任天堂第一方合家欢与开放世界独占"),
  hardware("ps", "PlayStation 5（PS）", 3599, "HDMI 2", "次世代光追 · 电影级单机叙事与动作独占大作"),
  hardware("xbox", "Xbox Series X（Xbox）", 3899, "HDMI 3", "旗舰性能塔机 · 车枪球与硬核科幻独占阵营"),
];
function game(game_id:string,title:string,genre:string,cost:number,summary:string) {
  const prefix = game_id.split('_')[0];
  const platform:Platform = prefix === 'xb' ? 'xbox' : prefix as Platform;
  return {game_id,title,genre,...price(cost),platform,summary};
}
export const GAMES = [
 game("ns_hyrule_wild", "海拉鲁旷野行", "开放世界", 429, "驾着滑翔翼探寻草原深处的古代遗迹。"),
 game("ns_star_island", "星之森屿物语", "生活模拟", 359, "和小岛邻居一起种花、赶海、经营露天市集。"),
 game("ns_ink_arena", "喷墨都市大乱斗", "射击派对", 369, "组队横穿霓虹街区，用彩墨抢下地盘。"),
 game("ns_rainbow_kart", "彩虹卡丁巡回赛", "竞速派对", 379, "漂移穿过云端弯道，在终点前用道具逆转。"),
 game("ns_cloud_blade", "异度云海编年史", "JRPG", 419, "踏上浮空列岛，组合队友的剑技破解古老预言。"),
 game("ns_party_night", "星光客厅大派对", "聚会多人", 349, "在星光棋盘上挑战一轮轮默契小游戏。"),
 game("ns_pocket_atlas", "星灵图鉴：苍穹篇", "收集冒险", 399, "跟随气流追踪罕见星灵，补全天空图鉴。"),
 game("ns_fire_oath", "苍星纹章：骑士誓约", "战棋策略", 389, "指挥骑士团守住山口，抉择盟友的命运。"),
 game("ps_frost_god", "北欧战神：霜烬", "动作史诗", 498, "穿越极夜冰原，在巨兽的追击下护送最后的火种。"),
 game("ps_sakura_ghost", "对马夜樱记", "开放武士", 468, "独行剑客在夜樱中潜行，夺回被占领的村落。"),
 game("ps_iron_wilds", "机械荒野：地平线", "科幻动作", 488, "追踪机械兽群，在废墟里寻找失落的生态密码。"),
 game("ps_blood_moon", "血月猎人：旧城", "魂系动作", 398, "在钟声响起前掌握反击节奏，逃出血月迷城。"),
 game("ps_last_firefly", "最后的萤火", "叙事生存", 468, "与同行者分配稀缺物资，穿过沉寂多年的城区。"),
 game("ps_spider_harbor", "蛛影侠：新港", "都市动作", 568, "在摩天楼间飞荡，追查新港断电的幕后黑手。"),
 game("ps_astro_voyage", "星际小机器人", "平台冒险", 398, "利用重力机关跳跃星球，找回失散的机械伙伴。"),
 game("ps_ash_tower", "恶魔之塔：灰烬重铸", "动作RPG", 498, "收集残火重铸兵器，逐层挑战高塔守卫。"),
 game("xb_star_ring", "星环守望：无限", "科幻射击", 418, "空降环形要塞，与小队合力夺回通讯塔。"),
 game("xb_horizon_sea", "极限竞速：星海地平线", "开放竞速", 368, "调校爱车，从沿海公路一路冲上雪山之巅。"),
 game("xb_deep_starfield", "深空航路：群星", "太空RPG", 498, "改装飞船探索陌生星系，选择自己的阵营。"),
 game("xb_red_gears", "赤潮战甲：第五小队", "掩体射击", 358, "交替掩护推进，突破敌军的钢铁防线。"),
 game("xb_blue_sails", "蓝帆海盗团", "联机航海", 298, "分工掌舵扬帆，循着藏宝图驶向风暴中心。"),
 game("xb_sky_flight", "寰宇云端飞行模拟", "飞行模拟", 448, "规划洲际航线，在变化的天气中平稳着陆。"),
 game("xb_north_echo", "北境回声：女武神", "心理动作", 348, "在北境幻象中分辨回声，直面心底的恐惧。"),
 game("xb_ancient_seal", "古印谜踪：探险家", "动作解谜", 468, "深入地下神殿，拼合石刻解锁尘封的机关。"),
];
export interface Movie {
  movie_id:string; title:string; genre:string; duration_min:number; poster_tone:string;
  synopsis:string; builtin:boolean; source_url:string; source_kind:'url'|'local_file'|'custom';
}
function film(movie_id:string,title:string,genre:string,duration_min:number,poster_tone:string,synopsis:string):Movie {
  return {movie_id,title,genre,duration_min,poster_tone,synopsis,builtin:true,source_url:'',source_kind:'custom'};
}
export const BUILTIN_MOVIES = [
 film("orbit", "第七次日出", "科幻", 116, "blue", "轨道邮差收到一封来自明天的求救信。"),
 film("rain", "借一朵雨云", "治愈动画", 84, "mint", "小刺猬推着雨云，为山顶的花园送水。"),
 film("platform", "零号站台", "悬疑", 102, "violet", "末班车停靠在地图上不存在的站台。"),
 film("letter", "沿海慢信", "文艺", 98, "rose", "回乡的摄影师沿老街逐一寻访信中的人。"),
 film("soup", "汤锅大逃亡", "喜剧", 91, "amber", "两位新手厨师追着装错车的汤锅跑遍全城。"),
 film("tide", "潮间带的一年", "纪录片", 68, "teal", "镜头跟随一只寄居蟹走过四季的潮汐。"),
];

type Item = typeof CONSOLES[number] | typeof GAMES[number];
const keyOf = (item:Item) => 'game_id' in item ? item.game_id : item.platform;
const labelOf = (item:Item) => 'game_id' in item ? '《'+item.title+'》' : item.name;
interface Wish {
  kind:'console'|'game'; id:string; platform:Platform; title:string; price:number; added_at:string; note:string;
}
interface Goal {
  id:string; title:string; target_amount:number; progress:number; status:'active'|'completed'|'cancelled';
  created_at:string; updated_at:string; note:string;
}
interface Entry { at:string; host_id:string; title:string; mode:string; summary:string }
interface Watch extends Entry { movie_id:string; companion_ids:string[]; impression:string }
interface Play extends Entry { platform:Platform; game_id:string; partner_id:string }
interface Diary { watch_history:Watch[]; play_history:Play[]; seen:{id:string;at:string}[] }
export interface TvState extends Diary {
  owned:Record<string,{paid_price:number;purchased_at:string}>;
  wishlist:Wish[];
  goals:Goal[];
  settings:{ tv_auto_movie:boolean; tv_auto_console:boolean; tv_theme:string };
  auto_days:{movie?:string;console?:string};
}
const diary = ():Diary => ({ watch_history:[], play_history:[], seen:[] });
export function createTvState():TvState {
  return { ...diary(), owned:{}, wishlist:[], goals:[], auto_days:{},
    settings:{tv_auto_movie:false,tv_auto_console:false,tv_theme:'aurora'} };
}
export interface TvContext {
  cid:string; name:string; trait:string; peers:Record<string,string>; now:string; day:string;
  balance:number; available:number; root:string;
}
interface Shelf { movies:Movie[]; joint:Record<string,Diary> }

function atomicWrite(path:string,data:Buffer|string) {
  const tmp = path+'.'+randomUUID()+'.tmp';
  try { writeFileSync(tmp,data,{flag:'wx'}); renameSync(tmp,path); }
  finally { rmSync(tmp,{force:true}); }
}
function shelf(root:string):Shelf {
  const path = join(root,'tv-v530.json');
  return existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : { movies:[], joint:{} };
}
// The lock covers read, validation and replacement, including the 60-film capacity check.
function updateShelf<T>(root:string,edit:(s:Shelf)=>T) {
  mkdirSync(root,{recursive:true});
  const path = join(root,'tv-v530.json'), lock = path+'.lock';
  try { writeFileSync(lock,String(process.pid),{flag:'wx'}); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    const pid = Number(readFileSync(lock,'utf8'));
    if (!Number.isInteger(pid) || pid<=0 || Date.now()-lstatSync(lock).mtimeMs<60000) throw Error('片库正在使用，请稍后重试');
    try { process.kill(pid,0); throw Error('片库正在使用，请稍后重试'); }
    catch (e) { if ((e as NodeJS.ErrnoException).code!=='ESRCH') throw e; }
    rmSync(lock);
    writeFileSync(lock,String(process.pid),{flag:'wx'});
  }
  try {
    const s = shelf(root), result = edit(s);
    atomicWrite(path,JSON.stringify(s));
    return result;
  } finally { rmSync(lock,{force:true}); }
}
function text(value:unknown='',limit:number) {
  if (typeof value !== 'string'||value.length>limit*2||[...value].length>limit||/[\0\p{Cs}]/u.test(value))
    throw Error('文字格式有误或超过 '+limit+' 字');
  return value.trim();
}
function movie(data:Input):Movie {
  if (!data || typeof data!=='object' || Array.isArray(data)) throw Error('每部影片都需要电影资料');
  const { duration_min=90,source_url='',title='',source_kind=source_url?'url':'custom' } = data;
  const name = text(title,100);
  if (!name) throw Error('请填写电影名称');
  if (typeof duration_min!=='number'||!Number.isInteger(duration_min)||duration_min<1||duration_min>1440)
    throw Error('片长应为 1 至 1440 分钟的整数');
  if (source_kind!=='url'&&source_kind!=='local_file'&&source_kind!=='custom') throw Error('不支持的电影来源');
  if (text(source_url,2048)!==source_url || typeof source_url!=='string') throw Error('电影地址不能含空白字符');
  if (source_url) {
    const authority = /^https?:\/\/([^/?#]+)/i.exec(source_url)?.[1];
    const url = URL.canParse(source_url) ? new URL(source_url) : null;
    if (!authority || /[@%<>"|^]/.test(authority) || /[\\\s\p{C}]/u.test(source_url) ||
        !url?.hostname || url.port==='0' || source_kind==='local_file')
      throw Error('电影地址仅支持有效的 https:// 或 http:// 链接');
  }
  return {movie_id:'film_'+randomUUID().replaceAll('-',''),title:name,duration_min,source_url,source_kind,
    genre:text(data.genre,32)||'其他',synopsis:text(data.synopsis,1000),poster_tone:text(data.poster_tone??'blue',32),builtin:false};
}
function editMovies(s:Shelf,action:string,data:Input) {
  if (action==='delete_movie') {
    const index = s.movies.findIndex(m=>m.movie_id===data.movie_id);
    if (index<0) throw Error('影片不存在或属于内置影片，无法删除');
    s.movies.splice(index,1);
    return {message:'已从共享片库移除影片'};
  }
  let pack:unknown = [data];
  if (action==='import_movie_pack') {
    pack = data.pack ?? data.movies;
    if (typeof pack==='string') {
      try { pack=JSON.parse(pack); } catch { throw Error('影片包 JSON 格式有误'); }
    }
    if (pack && !Array.isArray(pack)) pack=(pack as Input).movies;
  }
  if (!Array.isArray(pack)||pack.length<1||pack.length>20) throw Error('每次可导入 1 至 20 部电影');
  if (s.movies.length+pack.length>60) throw Error('共享片库最多可导入 60 部电影');
  const movies = Array.from(pack,movie);
  s.movies.unshift(...movies);
  return {message:'已向共享片库添加 '+movies.length+' 部电影',movies};
}
function record(d:Diary,entry:Watch|Play) {
  if ('movie_id' in entry) {
    d.watch_history.unshift(entry);
    d.watch_history.splice(30);
    d.seen=[{id:entry.movie_id,at:entry.at},...d.seen.filter(x=>x.id!==entry.movie_id).slice(0,65)];
  } else {
    d.play_history.unshift(entry);
    d.play_history.splice(30);
  }
}
function recent<T extends {at:string}>(a:T[],b:T[]=[]) {
  return [...a,...b].sort((x,y)=>y.at.localeCompare(x.at));
}
function guests(c:TvContext,ids:unknown):string[] {
  if (!Array.isArray(ids)||!ids.length||ids.length>32||new Set(ids).size!==ids.length||
      ids.some(k=>typeof k!=='string'||k===c.cid||!Object.hasOwn(c.peers,k))) throw Error('请选择有效且不重复的室友');
  return ids;
}
function share(s:Shelf,ids:string[],entry:Play|Watch) {
  for (const id of [entry.host_id,...ids]) record(s.joint[id]??=diary(),entry);
}
function watch(st:TvState,c:TvContext,s:Shelf,p?:Input) {
  const mode = p ? (p.mode??'owner') : 'pet_solo';
  if (mode!=='owner'&&mode!=='pet_solo'&&mode!=='friends') throw Error('请选择有效的观影方式');
  const ids = mode==='friends' ? guests(c,p?.companion_ids) : [];
  const movies = [...s.movies,...BUILTIN_MOVIES];
  const seen = [...new Set(recent(st.seen,s.joint[c.cid]?.seen).map(x=>x.id))];
  const m = p ? movies.find(x=>x.movie_id===p.movie_id) :
    movies.find(x=>!seen.includes(x.movie_id)) ?? movies.sort((a,b)=>seen.indexOf(b.movie_id)-seen.indexOf(a.movie_id))[0];
  if (!m) throw Error('找不到这部电影');
  const company = mode==='owner'?'和主人':mode==='friends'?'和'+ids.map(k=>c.peers[k]).join('、'):'自己';
  const opening = /安静|内向/.test(c.trait)?'让我缓一缓，':/活泼|外向/.test(c.trait)?'快听我说，':'看完啦，';
  const reactions = new Map([
    ['科幻','要是能去那个世界，我想带你一起去。'],['治愈动画','看完心里软乎乎的，想抱抱。'],
    ['悬疑','我竟然到最后才把线索串起来！'],['文艺','那些没说出口的话，我还想再琢磨一会儿。'],
    ['喜剧','我笑得差点打翻爆米花！'],['纪录片','下次出门，我也要仔细看看身边的小生命。'],
  ]);
  const fallback = ['片尾都走完了，我还想拉着你聊聊结局。','有几个镜头，我想倒回去再看一遍。','要是换我来写结尾，故事会走到哪儿呢？'];
  const count = Math.min(30,st.watch_history.length+(s.joint[c.cid]?.watch_history.length??0));
  const review='《'+m.title+'》'+opening+(reactions.get(m.genre)??fallback[count%3]);
  const screening:Watch = {at:c.now,host_id:c.cid,movie_id:m.movie_id,title:m.title,mode,companion_ids:ids,
    impression:review,summary:c.name+company+'看了《'+m.title+'》'};
  if (ids.length) share(s,ids,screening); else record(st,screening);
  return {message:review,review,screening};
}

function lookup(p:Input,kind:unknown):Item {
  if (kind==='console') {
    const key = text(p.platform??p.console_id,16);
    const item = CONSOLES.find(x=>x.platform===key);
    if (!item) throw Error('请选择有效主机');
    return item;
  }
  if (kind!=='game') throw Error('请选择有效愿望单类型');
  const g = GAMES.find(x=>x.game_id===p.game_id);
  if (!g || (p.platform!==undefined&&p.platform!==g.platform)) throw Error('未找到对应的主机游戏');
  return g;
}
function finish(st:TvState,c:TvContext,key:string,status:'cancelled'|'completed') {
  st.wishlist = st.wishlist.filter(w=>w.id!==key);
  const goal = st.goals.find(g=>g.id===key&&g.status==='active');
  if (goal) {
    goal.status=status;
    goal.progress=status==='completed'?goal.target_amount:Math.max(0,c.balance);
    goal.updated_at=c.now;
  }
}
function toggle(st:TvState,c:TvContext,item:Item,note:string) {
  const key=keyOf(item), title=labelOf(item), kind='game_id' in item?'game':'console';
  if (st.owned[key]) throw Error('已经拥有，无需加入愿望单');
  if (st.wishlist.some(w=>w.id===key)) {
    finish(st,c,key,'cancelled');
    return {wishlisted:false,kind,key,message:'已将'+title+'移出愿望单'};
  }
  st.wishlist.push({kind,id:key,platform:item.platform,title,price:item.price,added_at:c.now,note});
  st.goals=st.goals.filter(g=>g.id!==key);
  st.goals.push({id:key,title,target_amount:item.price,progress:Math.max(0,c.balance),status:'active',
    created_at:c.now,updated_at:c.now,note:note||'客厅电视愿望单 · 原价 ¥'+item.price});
  return {wishlisted:true,kind,key,message:'已将'+title+'加入愿望单（原价 ¥'+item.price+'）'};
}
function buy(st:TvState,c:TvContext,item:Item) {
  const key=keyOf(item);
  if ('game_id' in item&&!st.owned[item.platform]) throw Error('请先购入对应主机');
  if (st.owned[key]) throw Error('已经购入，不能重复购买');
  if (!(c.available>=item.price)) throw Error('可用余额不足（已保护保底金与储蓄心愿）');
  st.owned[key]={paid_price:item.price,purchased_at:c.now};
  finish(st,c,key,'completed');
  return {paid_price:item.price,message:'已购入'+labelOf(item)+' · ¥'+item.price};
}
function play(st:TvState,c:TvContext,item:Item,p:Input={}) {
  if (!('game_id' in item)||!st.owned[item.platform]) throw Error('请先购入对应主机');
  if (!st.owned[item.game_id]) throw Error('请先购买游戏和对应主机');
  const {mode='solo',partner_id}=p;
  if (mode!=='coop'&&mode!=='solo') throw Error('请选择单人或同玩模式');
  const ids = mode==='coop'&&partner_id ? guests(c,[partner_id]) : [];
  const summary=(mode==='coop'?'和'+(c.peers[ids[0]]||'伙伴')+'窝在客厅沙发上同玩':'在客厅玩了')+labelOf(item);
  const session:Play={at:c.now,host_id:c.cid,mode,partner_id:ids[0]||'',platform:item.platform,game_id:item.game_id,title:item.title,summary};
  if (ids.length) updateShelf(c.root,s=>share(s,ids,session)); else record(st,session);
  return {message:summary,session};
}


export interface TvResult {
  message:string; paid_price?:number; acted?:boolean; summary?:string; kind?:string; sub_action?:string;
  review?:string; screening?:Watch; session?:Play; movies?:Movie[]; wishlisted?:boolean; key?:string;
}
function consoleDecision(st:TvState,c:TvContext):TvResult|undefined {
  const ordinal=Math.floor(Date.parse(c.day+'T00:00:00Z')/86400000)+719163;
  function decide(item:Item,purchase:boolean) {
    const game='game_id' in item, kind=game?'game':'console';
    const result=purchase?buy(st,c,item):toggle(st,c,item,game?'看中了这款主机独占，先放进愿望单':'逛客厅主机商城时看中，攒够钱就自己买');
    const platform=CONSOLES.find(x=>x.platform===item.platform)!.name;
    const cost='（¥'+item.price.toLocaleString('zh-CN')+'）';
    const message=purchase
      ? game?'心心念念好久，自己买下了'+platform+'独占'+labelOf(item)+cost:'攒够预算啦！自己决定买下了 '+platform+cost
      : game?'翻看'+platform+'独占库时把'+labelOf(item)+cost+'加入了愿望单':'逛客厅主机商城时看中了 '+platform+cost+'，先加入愿望单慢慢攒钱';
    const session:Play={at:c.now,host_id:c.cid,mode:purchase?'auto_buy':'auto_wish',partner_id:'',
      platform:item.platform,game_id:game?item.game_id:'',title:game?item.title:item.name,summary:message};
    record(st,session);
    return {...result,sub_action:(purchase?'auto_buy_':'auto_wish_')+kind,message,session};
  }
  for (const kind of ['console','game']) {
    for (const w of st.wishlist) {
      if (w.kind!==kind || (kind==='game'&&!st.owned[w.platform])) continue;
      const item=lookup({...w,game_id:w.id},kind);
      if (c.available>=item.price+(kind==='console'?300:150)) return decide(item,true);
    }
  }
  const traits=c.trait+' '+c.name;
  const shift=([...c.cid].reduce((n,ch)=>n+ch.codePointAt(0)!,ordinal))%3;
  const order=/剧情|动作|史诗|文艺|沉稳|书卷|孤独|冷/.test(traits)?['ps','ns','xbox']:
    /科幻|赛车|竞速|射击|硬核|飞行|龙/.test(traits)?['xbox','ps','ns']:
    /可爱|治愈|猫|聚会|轻松|海|甜|活泼/.test(traits)?['ns','ps','xbox']:
    [0,1,2].map(i=>CONSOLES[(i+shift)%3].platform);
  const next=order.find(k=>!st.owned[k]);
  if (next&&!st.wishlist.some(w=>w.kind==='console')&&(!order.some(k=>st.owned[k])||ordinal%4===0))
    return decide(lookup({platform:next},'console'),false);
  const library=GAMES.filter(g=>st.owned[g.platform]);
  const owned=library.filter(g=>st.owned[g.game_id]);
  const candidates=library.filter(g=>!st.owned[g.game_id]&&!st.wishlist.some(w=>w.id===g.game_id));
  if (candidates.length&&(!owned.length||(!st.wishlist.some(w=>w.kind==='game')&&ordinal%3===0)))
    return decide(candidates[(ordinal+owned.length)%candidates.length],false);
  if (owned.length) return play(st,c,owned[ordinal%owned.length]);
}
export function pendingTv(st:TvState|undefined,day:string) {
  if (st?.settings.tv_auto_movie&&st.auto_days.movie!==day) return 'movie';
  if (st?.settings.tv_auto_console&&st.auto_days.console!==day) return 'console';
}
export function runTvAction(st:TvState,c:TvContext,action:string,p:Input={}):TvResult {
  switch (action) {
    case 'buy_console': return buy(st,c,lookup(p,'console'));
    case 'buy_game': return buy(st,c,lookup(p,'game'));
    case 'play_game': return play(st,c,lookup(p,'game'),p);
    case 'toggle_wishlist': return toggle(st,c,lookup(p,p.kind??(p.game_id?'game':'console')),text(p.note,160));
    case 'import_movie': case 'import_movie_pack': case 'delete_movie':
      return updateShelf(c.root,s=>editMovies(s,action,p));
    case 'pet_watch_now': return watch(st,c,shelf(c.root));
    case 'watch_movie': return p.mode==='friends'?updateShelf(c.root,s=>watch(st,c,s,p)):watch(st,c,shelf(c.root),p);
    case 'save_settings': {
      const input = (p.settings??p) as Input;
      const settings = {...st.settings};
      if (typeof input!=='object'||!Object.keys(settings).some(k=>Object.hasOwn(input,k))) throw Error('请选择电视设置');
      for (const key of ['tv_auto_movie','tv_auto_console','tv_theme'] as const) {
        if (!Object.hasOwn(input,key)) continue;
        const value=input[key];
        if (key==='tv_theme') {
          if (value!=='aurora'&&value!=='warm'&&value!=='midnight') throw Error('未知电视背景');
          settings[key]=value;
        } else {
          if (typeof value!=='boolean') throw Error('自主开关需为布尔值');
          settings[key]=value;
        }
      }
      st.settings=settings;
      return {message:'电视设置已保存'};
    }
    case 'run_autonomy': {
      const kind=pendingTv(st,c.day);
      const result=kind==='movie'?watch(st,c,shelf(c.root)):kind==='console'?consoleDecision(st,c):undefined;
      if (!result||!kind) return {acted:false,message:'今天没有待办的电视活动'};
      st.auto_days[kind]=c.day;
      return {...result,acted:true,kind:'tv_'+kind,summary:result.message};
    }
    default: throw Error('未知电视操作');
  }
}
export function tvGoals(st:TvState|undefined,balance:number) {
  return (st?.goals??[]).map(g=>({...g,progress:g.status==='active'?Math.max(0,balance):g.progress}));
}
export function tvSnapshot(st:TvState,c:TvContext) {
  const s=shelf(c.root), joint=s.joint[c.cid];
  function flags<T extends Item>(item:T) {
    const id=keyOf(item);
    return {...item,owned:!!st.owned[id],wishlisted:st.wishlist.some(w=>w.id===id)};
  }
  return structuredClone({
    character_id:c.cid,display_name:c.name,wallet_balance:c.balance,available_balance:c.available,
    settings:st.settings,peers:c.peers,consoles:CONSOLES.map(flags),games:GAMES.map(flags),
    wishlist:[...st.wishlist].reverse(),wish_goals:tvGoals(st,c.balance),movies:[...s.movies,...BUILTIN_MOVIES],
    watch_history:recent(st.watch_history,joint?.watch_history).slice(0,30),
    play_history:recent(st.play_history,joint?.play_history).slice(0,30),
  });
}
export type TvSnapshot = ReturnType<typeof tvSnapshot>;

const maxBytes=6*1024*1024;
function imageMime(b:Buffer) {
  if (!b.length||b.length>maxBytes) throw Error('图片最大 6 MB');
  if (b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'image/png';
  if (b.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) return 'image/jpeg';
  if (b.length>=20&&b.toString('latin1',0,4)==='RIFF'&&b.readUInt32LE(4)===b.length-8&&
      /^WEBPVP8[ LX]$/.test(b.toString('latin1',8,16))) return 'image/webp';
  throw Error('只支持 PNG、JPEG 或 WebP 图片');
}
// One binary file per device in the character's private data directory. Never include images in polling snapshots.
export function wallpaper(root:string,cid:string,action:string,device:unknown,data?:unknown) {
  if (device!=='phone'&&device!=='pc'&&device!=='tv') throw Error('未知壁纸设备');
  if (!/^[a-f0-9]{64}$/.test(cid)) throw Error('无效角色');
  const path=join(root,'wallpaper-'+cid+'-'+device);
  const stat=lstatSync(path,{throwIfNoEntry:false});
  if (stat&&(!stat.isFile()||stat.nlink!==1)) throw Error('无效壁纸文件');
  let bytes:Buffer|undefined;
  if (action==='reset') rmSync(path,{force:true});
  else if (action==='set') {
    if (typeof data!=='string'||data.length>4*maxBytes/3+32) throw Error('图片最大 6 MB');
    const header=/^data:(image\/(?:png|jpeg|webp));base64,/.exec(data);
    if (!header) throw Error('无效图片');
    const body=data.slice(header[0].length);
    bytes=Buffer.from(body,'base64');
    if (imageMime(bytes)!==header[1]||bytes.toString('base64')!==body) throw Error('壁纸格式不匹配');
    atomicWrite(path,bytes);
  } else if (action==='get') {
    if (stat && stat.size>maxBytes) throw Error('图片最大 6 MB');
    if (stat) bytes=readFileSync(path);
  } else throw Error('未知壁纸操作');
  return {device,character_id:cid,has_wallpaper:!!bytes,data_url:bytes?'data:'+imageMime(bytes)+';base64,'+bytes.toString('base64'):''};
}


import type {LifeBlock} from './engine.ts';
import type {LifeCtx,LifeState} from './living.ts';
import {createHash} from 'node:crypto';
const roll=(key:string)=>createHash('sha256').update(key).digest().readUInt32BE(0);
const at=(s:string)=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
export function schedule(plan:{blocks:LifeBlock[]}|null|undefined, clock:string){
 const blocks=plan?.blocks??[];
 const live=blocks.filter(b=>b.status!=='cancelled'&&b.status!=='completed');
 const active=live.find(b=>b.start_at<=clock&&clock<b.end_at)??null;
 const next=live.filter(b=>b.start_at>clock).sort((a,b)=>a.start_at.localeCompare(b.start_at))[0]??null;
 const next_start=next?.start_at.slice(11,16)??'';
 const started=blocks.some(b=>b.status!=='cancelled'&&b.start_at<=clock);
 const phase=active?'active':!plan?'missing':!blocks.length?'empty':next?(started?'between':'upcoming'):
   blocks.every(b=>b.status==='cancelled')?'cancelled':'finished';
 const labels={active:active?.activity??'',missing:'待生成今日剧本',empty:'今日暂无安排',
   between:'行程间歇 · '+next_start+' 下一段',upcoming:'今日行程 '+next_start+' 开始',
   cancelled:'今日行程已取消',finished:'今日行程已结束'};
 return {active,next,has_plan:!!plan,plan_phase:phase,next_start,label:labels[phase]};
}
export function route(blocks:LifeBlock[],map:any,c:{day:string;hour:number;minute:number}){
 const list=blocks.filter(b=>b.status!=='cancelled').sort((a,b)=>a.start_at.localeCompare(b.start_at));
 const now=c.hour*60+c.minute;
 for(let i=0;i<list.length;i++){
  const b=list[i],prev=list[i-1];
  if(!b.start_at.startsWith(c.day)||b.status==='completed'||!(b.travel_minutes>0)||b.block_kind==='travel')continue;
  const end=at(b.end_at),start=at(b.start_at);
  const depart=prev?Math.max(at(prev.end_at),start-b.travel_minutes):start;
  const arrival=Math.min(end,depart+b.travel_minutes);
  if(now<depart||now>=arrival)continue;
  const from=map.pois.find((p:any)=>p.poi_id===(prev?.poi_id??map.home_poi_id));
  const to=map.pois.find((p:any)=>p.poi_id===b.poi_id);
  if(!from||!to||from.poi_id===to.poi_id)continue;
  const t=(now-depart)/(arrival-depart);
  return {id:b.block_id,from:from.name,to:to.name,remaining:arrival-now,progress:Math.floor(t*100),
    x:from.norm_x+(to.norm_x-from.norm_x)*t,y:from.norm_y+(to.norm_y-from.norm_y)*t,
    text:'从'+from.name+'前往'+to.name+'，约剩 '+(arrival-now)+' 分钟'};
 }
}
const tags:Record<string,string>={commute:'通勤老手',rain:'雨天老司机',food:'探店行家',work:'职场熟手',craft:'专注达人',budget:'省钱能手',social:'熟客达人',explore:'街巷向导'};
export function mastery(s:any){return Object.keys(tags).filter(k=>s?.wins?.[k]>=5).map(k=>tags[k])}
export function domain(text:string){
 for(const [k,re] of Object.entries({work:/上班|工作|职场|加班/,food:/餐|吃|美食/,craft:/手工|练习|制作|练功/,budget:/零钱|优惠|购物|捡到|打折/,social:/朋友|遇到|偶遇|搭话/}))if(re.test(text))return k;
 return 'explore';
}
export function learn(s:any,k:string,pass:boolean){
 if(!pass||!Object.hasOwn(tags,k))return '';
 const wins=s.wins??={};
 wins[k]=Math.min(9999,(wins[k]||0)+1);
 return wins[k]===5?' · 解锁'+tags[k]:'';
}
export function check(seed:string,trait:string,experience:number,hard=false,k='explore',wins=0){
 const die=roll(seed)%100+1,skill=Math.max(0,Math.min(15,Math.floor(experience)*3));
 const affinity=/谨慎|细心|耐心|稳重|机灵|熟练/.test(trait)?10:
   trait==='好奇'&&['explore','food'].includes(k)?8:trait==='勇敢'&&['commute','social'].includes(k)?8:
   trait==='随性'?(hard?-5:k==='social'?9:0):0;
 const masteryBonus=wins>=5?8:0;
 const pass=die<=Math.min(95,55+skill+affinity+masteryBonus-(hard?15:0));
 const grade=die<=5?'大成功':die>=96?'大失败':pass?'成功':'失手';
 return {die,skill,affinity,grade,pass,masteryBonus};
}
export function visit(s:LifeState,c:LifeCtx,map:any,blocks:LifeBlock[]){
 if(!c.enabled||c.care||s.health?.sick)return;
 const t=route(blocks,map,c),now=c.hour*60+c.minute;
 const b=blocks.find(x=>x.status!=='cancelled'&&x.status!=='completed'&&x.start_at.startsWith(c.day)&&at(x.start_at)<=now&&now<at(x.end_at));
 const poi=map.pois.find((x:any)=>x.poi_id===b?.poi_id);
 if(!t&&(!b||b.block_kind&&b.block_kind!=='leisure'||!poi||!['mall','food_street'].includes(poi.category)))return;
 const ledger=s.streets??={day:c.day,seen:[],shops:[],log:[],experience:0};
 if(c.day<ledger.day)return;
 if(c.day!==ledger.day){ledger.day=c.day;ledger.seen=[]}
 const id=JSON.stringify([map.city_name,t?'road':'shop',t?.id??b?.start_at,t?.to??poi.name]);
 if(ledger.seen.includes(id))return;
 ledger.seen.push(id);
 const seed=c.id+c.day+id;
 const k=t?(c.rain?'rain':'commute'):poi.category==='mall'?'social':'food';
 const result=check(seed,s.characterTrait||'',ledger.experience,c.rain,k,ledger.wins?.[k]);
 let line='',joy=0;
 if(t){
   if(roll(seed+'road')%100>=(c.rain?22:10)||ledger.incident===c.day)return;
   ledger.incident=c.day;
   const loss=Math.min(Math.max(0,Math.floor(c.balance-150)),result.grade==='大失败'?12:4);
   if(result.pass){line='认出了近路，避开拥挤路段';joy=1}
   else if(loss&&c.pay(loss,'途中换乘')){line='临时换乘，多花了 '+loss+' 元';joy=-1}
   else{line='绕了点路，保留生活费';joy=-1}
   ledger.experience=Math.min(5,ledger.experience+1);
   line=t.to+' · '+line+'（'+result.grade+'，点数 '+result.die+'）';
 }else{
   const key=JSON.stringify([map.city_name,poi.category,poi.name.trim()]);
   let shop=ledger.shops.find((x:any)=>x.key===key);
   if(!shop){
    const prefix=['木棉','春和','向晚','青禾','月白','南风','阿禾','小满'][roll(key)%8];
    shop={key,name:prefix+(poi.category==='mall'?'杂货铺':'小食堂'),place:poi.name,count:0};
    ledger.shops.unshift(shop);
   }
   shop.count++;shop.last=c.day;
   shop.rank=shop.count>=7||shop.rank==='常驻'||result.grade==='大成功'?'常驻':shop.count>=3?'熟客':'初识';
   line=shop.place+' · '+shop.name+' 第 '+shop.count+' 次到访 · '+shop.rank;
   if([1,3,7].includes(shop.count))joy=1;
 }
 line+=learn(ledger,k,result.pass);
 ledger.log=[c.day+' '+line,...ledger.log].slice(0,12);
 c.emit(line,joy);
}

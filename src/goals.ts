import {TRAVEL_DESTINATIONS} from './career_travel.ts';
type Offer={name:string;price:number};
export const clothes=[
  {
    "item_id": "home_cotton",
    "outfit_id": "home_cotton",
    "name": "棉质家居套装",
    "category": "home",
    "price": 35,
    "prompt_en": "loose cotton lounge shirt, matching lounge trousers",
    "style_tags": [
      "舒适",
      "简约"
    ],
    "rain_shield": false
  },
  {
    "item_id": "home_knit",
    "outfit_id": "home_knit",
    "name": "柔软针织家居服",
    "category": "home",
    "price": 55,
    "prompt_en": "cream knitted cardigan, soft lounge trousers",
    "style_tags": [
      "温柔",
      "舒适"
    ],
    "rain_shield": false
  },
  {
    "item_id": "home_pajamas",
    "outfit_id": "home_pajamas",
    "name": "格纹睡衣",
    "category": "home",
    "price": 40,
    "prompt_en": "checked cotton pajama shirt, matching pajama trousers",
    "style_tags": [
      "宅家",
      "可爱"
    ],
    "rain_shield": false
  },
  {
    "item_id": "casual_denim",
    "outfit_id": "casual_denim",
    "name": "牛仔休闲装",
    "category": "casual",
    "price": 65,
    "prompt_en": "blue denim jacket, white cotton shirt, straight trousers, canvas sneakers",
    "style_tags": [
      "休闲",
      "实用"
    ],
    "rain_shield": false
  },
  {
    "item_id": "casual_hoodie",
    "outfit_id": "casual_hoodie",
    "name": "宽松连帽卫衣",
    "category": "casual",
    "price": 50,
    "prompt_en": "loose gray hoodie, dark jogger trousers, canvas sneakers",
    "style_tags": [
      "舒适",
      "运动"
    ],
    "rain_shield": false
  },
  {
    "item_id": "casual_dress",
    "outfit_id": "casual_dress",
    "name": "棉麻日常裙装",
    "category": "casual",
    "price": 70,
    "prompt_en": "sage linen midi dress, cotton cardigan, flat shoes",
    "style_tags": [
      "自然",
      "温柔"
    ],
    "rain_shield": false
  },
  {
    "item_id": "work_suit",
    "outfit_id": "work_suit",
    "name": "简约通勤套装",
    "category": "work",
    "price": 120,
    "prompt_en": "navy tailored blazer, white shirt, matching suit trousers, leather loafers",
    "style_tags": [
      "工作",
      "简约"
    ],
    "rain_shield": false
  },
  {
    "item_id": "work_cardigan",
    "outfit_id": "work_cardigan",
    "name": "针织通勤装",
    "category": "work",
    "price": 80,
    "prompt_en": "beige cardigan, collared cotton shirt, charcoal trousers, loafers",
    "style_tags": [
      "工作",
      "温柔"
    ],
    "rain_shield": false
  },
  {
    "item_id": "work_apron",
    "outfit_id": "work_apron",
    "name": "工坊围裙装",
    "category": "work",
    "price": 55,
    "prompt_en": "canvas apron, rolled sleeve cotton shirt, sturdy trousers, work shoes",
    "style_tags": [
      "手作",
      "实用"
    ],
    "rain_shield": false
  },
  {
    "item_id": "rain_coat",
    "outfit_id": "rain_coat",
    "name": "雨衣雨靴套装",
    "category": "rain",
    "price": 65,
    "prompt_en": "yellow waterproof raincoat, dark trousers, rubber rain boots",
    "style_tags": [
      "雨天",
      "实用"
    ],
    "rain_shield": true
  },
  {
    "item_id": "rain_shell",
    "outfit_id": "rain_shell",
    "name": "防水冲锋衣",
    "category": "rain",
    "price": 110,
    "prompt_en": "teal waterproof shell jacket, water resistant trousers, waterproof boots",
    "style_tags": [
      "户外",
      "运动"
    ],
    "rain_shield": true
  },
  {
    "item_id": "cold_puffer",
    "outfit_id": "cold_puffer",
    "name": "轻暖羽绒套装",
    "category": "cold",
    "price": 150,
    "prompt_en": "quilted puffer jacket, wool sweater, thermal trousers, insulated boots",
    "style_tags": [
      "保暖",
      "实用"
    ],
    "rain_shield": false
  },
  {
    "item_id": "cold_coat",
    "outfit_id": "cold_coat",
    "name": "羊毛大衣套装",
    "category": "cold",
    "price": 180,
    "prompt_en": "camel wool coat, cable knit sweater, lined trousers, leather boots",
    "style_tags": [
      "复古",
      "保暖"
    ],
    "rain_shield": false
  },
  {
    "item_id": "cold_fleece",
    "outfit_id": "cold_fleece",
    "name": "抓绒休闲套装",
    "category": "cold",
    "price": 85,
    "prompt_en": "zippered fleece jacket, thermal shirt, corduroy trousers, warm boots",
    "style_tags": [
      "舒适",
      "户外"
    ],
    "rain_shield": false
  },
  {
    "item_id": "hot_linen",
    "outfit_id": "hot_linen",
    "name": "清凉亚麻套装",
    "category": "hot",
    "price": 60,
    "prompt_en": "loose linen shirt, lightweight linen shorts, woven sandals",
    "style_tags": [
      "自然",
      "简约"
    ],
    "rain_shield": false
  },
  {
    "item_id": "hot_cotton",
    "outfit_id": "hot_cotton",
    "name": "夏日棉质休闲装",
    "category": "hot",
    "price": 40,
    "prompt_en": "white cotton tee, lightweight shorts, canvas slip-on shoes",
    "style_tags": [
      "休闲",
      "舒适"
    ],
    "rain_shield": false
  },
  {
    "item_id": "hot_skirt",
    "outfit_id": "hot_skirt",
    "name": "夏日百褶裙装",
    "category": "hot",
    "price": 65,
    "prompt_en": "pastel cotton blouse, light pleated skirt, flat sandals",
    "style_tags": [
      "可爱",
      "清新"
    ],
    "rain_shield": false
  },
  {
    "item_id": "sport_tracksuit",
    "outfit_id": "sport_tracksuit",
    "name": "轻便运动套装",
    "category": "sport",
    "price": 75,
    "prompt_en": "zippered athletic jacket, track trousers, running sneakers",
    "style_tags": [
      "运动",
      "实用"
    ],
    "rain_shield": false
  },
  {
    "item_id": "sport_training",
    "outfit_id": "sport_training",
    "name": "训练短袖套装",
    "category": "sport",
    "price": 55,
    "prompt_en": "breathable athletic tee, training shorts, running sneakers",
    "style_tags": [
      "运动",
      "简约"
    ],
    "rain_shield": false
  },
  {
    "item_id": "special_formal",
    "outfit_id": "special_formal",
    "name": "正式场合礼装",
    "category": "special",
    "price": 180,
    "prompt_en": "black formal blazer, ivory dress shirt, tailored trousers, polished shoes",
    "style_tags": [
      "正式",
      "简约"
    ],
    "rain_shield": false
  },
  {
    "item_id": "special_festival",
    "outfit_id": "special_festival",
    "name": "节日刺绣套装",
    "category": "special",
    "price": 130,
    "prompt_en": "embroidered festive jacket, matching wide trousers, fabric shoes",
    "style_tags": [
      "节日",
      "复古"
    ],
    "rain_shield": false
  }
];
export function dress(s:any,c:{day:string;rain:boolean}){
 if(!Array.isArray(s.wardrobe)||s.wornDay>=c.day)return;
 const owned=clothes.filter(x=>s.wardrobe.includes(x.name));
 if(!owned.length)return;
 const rain=c.rain&&owned.find(x=>x.rain_shield);
 const day=Math.floor(Date.parse(c.day)/86400000);
 s.wearing=(rain||owned[Math.abs(day||0)%owned.length]).name;
 s.wornDay=c.day;
}
const trips=Object.values(TRAVEL_DESTINATIONS).filter(d=>d.isDomestic&&d.routes.train)
 .map(d=>({name:d.name,price:d.routes.train!.roundTripFare}));
const keys=['travel','goods','outfit'] as const;
const cents=(v:number)=>Number.isFinite(v)?Math.max(0,Math.min(1e10,Math.round(v*100))):0;
// One wallet. Reserve living expenses, preserve previous shares, then distribute new cents.
export function allocate(balance:number,goals:{price:number;saved:number;weight:number}[]){
 const cap=goals.map(g=>cents(g.price)),saved=goals.map((g,i)=>Math.min(cap[i],cents(g.saved)));
 const sum=(a:number[])=>a.reduce((v,n)=>v+n,0);
 let available=Math.max(0,cents(balance)-15000);
 if(sum(saved)>available){
   const total=sum(saved);
   const amounts=saved.map(n=>Number(BigInt(n)*BigInt(available)/BigInt(total)));
   let extra=available-sum(amounts);
   for(let i=0;i<saved.length&&extra;i++)if(amounts[i]<saved[i]){amounts[i]++;extra--}
   return amounts.map(n=>n/100);
 }
 available-=sum(saved);
 while(available>0){
  const weights=goals.map((g,i)=>saved[i]<cap[i]?g.weight:0),total=sum(weights);
  if(!total)break;
  const parts=weights.map(w=>Math.floor(available*w/total));
  let rest=available-sum(parts);
  for(let i=0;i<parts.length&&rest;i++)if(weights[i]){parts[i]++;rest--}
  const before=available;
  for(let i=0;i<parts.length;i++){const n=Math.min(parts[i],cap[i]-saved[i]);saved[i]+=n;available-=n}
  if(before===available)break;
 }
 return saved.map(n=>n/100);
}
export function choices(s:any,goods:readonly Offer[]){
 const owned=new Set((Array.isArray(s.assets)?s.assets:[]).map((a:any)=>a?.name));
 return {travel:trips,goods:goods.filter(x=>!owned.has(x.name)),outfit:clothes.filter(x=>!s.wardrobe?.includes(x.name)).map(({name,price})=>({name,price}))};
}
function chooseTrip(rows:Offer[],last:string|undefined,seed:number){
 const pool=rows.filter(x=>x.name!==last);
 const cheap=pool.filter(x=>x.price<=520);
 const available=cheap.length?cheap:pool;
 return available[seed%available.length];
}
export function project(s:any,c:{balance:number;id:string;rain:boolean;debt?:number},goods:readonly Offer[],pref:any={}){
 const pool=choices(s,goods);
 const focus=keys.includes(pref?.focus)?pref.focus:s.focus;
 const rows=keys.map((key,i)=>{
   const old=s.funds?.[key],options=pool[key];
   const seed=Array.from(c.id+key).reduce((a,b)=>(a*31+b.charCodeAt(0))>>>0,0);
   const item=options.find(x=>x.name===pref?.[key])??options.find(x=>x.name===(old?.name??(i===1?s.wish?.name:'')))??
    (i===2&&c.rain?options.find(x=>x.name==='雨衣雨靴套装'):undefined)??(i===0?chooseTrip(options,s.lastCity,seed):undefined)??options[seed%options.length];
   return {key,label:['旅行','物品','衣服'][i],name:item?.name||'',price:item?.price||0,
     saved:pref?.rebalance===true&&keys.includes(pref?.focus)?0:old?.saved||0,weight:[5,3,2][i]+(key===focus?9:0)};
 });
 const parts=allocate(c.balance,rows);
 return rows.map((r,i)=>({...r,saved:parts[i],status:!r.price?'暂无候选':c.debt?'先还贷':parts[i]>=r.price?'已攒够，等决定':'储蓄中'}));
}
export function arrange(s:any,c:any,goods:readonly Offer[],pref?:any){
 const rows=project(s,c,goods,pref);
 s.funds=Object.fromEntries(rows.map(r=>[r.key,r]));
 if(keys.includes(pref?.focus))s.focus=pref.focus;
 const g=rows[1];s.wish=g.price?{name:g.name,price:g.price}:{};
 return rows;
}
export function purchase(s:any,c:any,goods:readonly Offer[],key:string,name:string){
 if(!c.enabled||c.hour<6||c.busy||c.care||c.debt||s.health?.sick||s.spentDay>=c.day||!['goods','outfit'].includes(key))return '';
 const goal=project(s,c,goods).find(g=>g.key===key);
 if(!goal?.price||goal.saved<goal.price||goal.name!==name||!c.pay(goal.price,'心愿购入 · '+name))return '';
 if(key==='goods')(s.assets??=[]).push({name,last_use:null});
 else{(s.wardrobe??=[]).push(name);s.wearing=name;s.wornDay=c.day}
 s.spentDay=c.day;delete s.funds[key];if(key==='goods')s.wish={};
 s.lastGoal=c.day+' 买到了'+name;arrange(s,c,goods);
 return s.lastGoal;
}
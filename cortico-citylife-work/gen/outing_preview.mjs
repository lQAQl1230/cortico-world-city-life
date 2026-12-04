import { planDay, plannerSelfCheck } from 'file:///F:/cortico-citylife-work/cortico-world-city-life/src/planner.ts';
const errs = plannerSelfCheck();
console.log('selfCheck 错误数:', errs.length);
const poi=(id,cat,ind,price=20)=>({poi_id:id,name:id,category:cat,norm_x:0,norm_y:0,is_indoor:ind,services:[],price_min:price,price_max:price,gift_candidates:[]});
const home=poi('家','home',true,0);
const pois=[poi('慢屿手冲','cafe',true),poi('白蛇塘公园','park',false),poi('旧书店','bookstore',true),poi('湾悦天地','mall',true)];
for (const seed of [1, 2, 3, 4]) {
  const plan=planDay({date:'2026-12-06',weather:{condition:'多云',temp_min_c:15,temp_max_c:23,is_rain:false},pois,home,recent:[],favorite_poi_ids:[],wake_hour:8,sleep_hour:23,seed});
  const trips=plan.blocks.filter(b=>b.poi_id!==home.poi_id);
  console.log('seed',seed, '外出去', trips.map(t=>t.poi_name).join(' / '));
  for (const t of trips) console.log('   ·', t.activity);
}

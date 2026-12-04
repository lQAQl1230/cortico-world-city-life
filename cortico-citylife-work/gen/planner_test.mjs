import { plannerSelfCheck, planDay } from 'file:///F:/cortico-citylife-work/cortico-world-city-life/src/planner.ts';
const errs = plannerSelfCheck();
console.log('selfCheck 错误数:', errs.length);
for (const e of errs.slice(0, 10)) console.log('  -', e);
const poi = (id, cat, indoor) => ({poi_id:id,name:id,category:cat,norm_x:0,norm_y:0,is_indoor:indoor,services:[],price_min:0,price_max:0,gift_candidates:[]});
const home = poi('家','home',true);
const plan = planDay({date:'2026-12-06',weather:{condition:'小雨',temp_min_c:12,temp_max_c:16,is_rain:true},pois:[poi('咖啡馆','cafe',true),poi('书店','bookstore',true),poi('公园','park',false)],home,recent:[],favorite_poi_ids:[],wake_hour:8,sleep_hour:23,seed:7});
console.log('样例计划块数:', plan.blocks.length, '| 外出:', plan.blocks.filter(b=>b.poi_id!==home.poi_id).length);
for (const b of plan.blocks) console.log('  ', b.start_at.slice(11,16), '-', b.end_at.slice(11,16), b.poi_name, '|', b.activity.slice(0,38), '| ¥'+b.activity_cost);

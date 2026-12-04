import { weeklySelfCheck, buildWeekSummary } from 'file:///F:/cortico-citylife-work/gen/weekly.ts';
const errs = weeklySelfCheck();
console.log('selfCheck 错误数:', errs.length);
for (const e of errs.slice(0,8)) console.log('  -', e);
const blk = (poi, act) => ({block_id:'b',start_at:'2026-12-03T10:00:00',end_at:'2026-12-03T12:00:00',poi_id:poi,poi_name:poi,is_indoor:true,activity:act,mood:'平静',status:'completed',is_highlight:true,transport_mode:'',travel_minutes:0,travel_cost:0,activity_cost:0});
const input = {
  week_start:'2026-12-01', week_end:'2026-12-07',
  days:[
    {date:'2026-12-01', blocks:[blk('慢屿手冲','喝咖啡'), blk('白蛇塘公园','散步')], spend: 32.5},
    {date:'2026-12-02', blocks:[blk('慢屿手冲','又去了')], spend: 18},
  ],
  memories:[
    {date:'2026-12-01',category:'location',summary:'【新探索】第一次来到白蛇塘公园：水面很静'},
    {date:'2026-12-01',category:'relation',summary:'在湾悦天地碰见了哈基米'},
    {date:'2026-12-02',category:'mood',summary:'阴天有点闷'},
  ],
  companion_names:['哈基米'], character_name:'大肥鱼',
};
const r = buildWeekSummary(input);
console.log('stats:', JSON.stringify(r.stats));
console.log('highlights:'); r.highlights.forEach(h=>console.log('  ·',h));
console.log('card_html 长度:', r.card_html.length);
console.log(r.card_html.slice(0,600));

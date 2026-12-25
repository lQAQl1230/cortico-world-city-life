/** Annual occasions use city civil dates, never the host's local time zone. */
import type { LifeBlock } from './engine.ts';

export interface FestivalEvent {
  kind:'festival'|'birthday';
  date:string;
  name:string;
  hint:string;
}
export interface FestivalSettings { enabled:boolean; builtins:boolean; holidayDayOff?:boolean; events:FestivalEvent[] }
export interface StatutoryHoliday {
  name: string;
  start: string;
  end: string;
  day_index: number;
  total_days: number;
  label: string;
}
const fixed:Record<string,string> = {"01-01": "元旦", "02-14": "情人节", "05-01": "劳动节", "06-01": "儿童节", "09-10": "教师节", "10-01": "国庆节", "12-24": "平安夜", "12-25": "圣诞节", "12-31": "跨年灯会"};
// Generated from .NET ChineseLunisolarCalendar, skipping leap months; same data as AstrBot.
const lunarNames = ["春节", "元宵节", "端午节", "七夕", "中秋节", "重阳节"];
const lunarDays:Record<string,string> = {
  "2000": "0205 0219 0606 0806 0912 1006",
  "2001": "0124 0207 0625 0825 1001 1025",
  "2002": "0212 0226 0615 0815 0921 1014",
  "2003": "0201 0215 0604 0804 0911 1004",
  "2004": "0122 0205 0622 0822 0928 1022",
  "2005": "0209 0223 0611 0811 0918 1011",
  "2006": "0129 0212 0531 0731 1006 1030",
  "2007": "0218 0304 0619 0819 0925 1019",
  "2008": "0207 0221 0608 0807 0914 1007",
  "2009": "0126 0209 0528 0826 1003 1026",
  "2010": "0214 0228 0616 0816 0922 1016",
  "2011": "0203 0217 0606 0806 0912 1005",
  "2012": "0123 0206 0623 0823 0930 1023",
  "2013": "0210 0224 0612 0813 0919 1013",
  "2014": "0131 0214 0602 0802 0908 1002",
  "2015": "0219 0305 0620 0820 0927 1021",
  "2016": "0208 0222 0609 0809 0915 1009",
  "2017": "0128 0211 0530 0828 1004 1028",
  "2018": "0216 0302 0618 0817 0924 1017",
  "2019": "0205 0219 0607 0807 0913 1007",
  "2020": "0125 0208 0625 0825 1001 1025",
  "2021": "0212 0226 0614 0814 0921 1014",
  "2022": "0201 0215 0603 0804 0910 1004",
  "2023": "0122 0205 0622 0822 0929 1023",
  "2024": "0210 0224 0610 0810 0917 1011",
  "2025": "0129 0212 0531 0829 1006 1029",
  "2026": "0217 0303 0619 0819 0925 1018",
  "2027": "0206 0220 0609 0808 0915 1008",
  "2028": "0126 0209 0528 0826 1003 1026",
  "2029": "0213 0227 0616 0816 0922 1016",
  "2030": "0203 0217 0605 0805 0912 1005",
  "2031": "0123 0206 0624 0824 1001 1024",
  "2032": "0211 0225 0612 0812 0919 1012",
  "2033": "0131 0214 0601 0801 0908 1001",
  "2034": "0219 0305 0620 0820 0927 1020",
  "2035": "0208 0222 0610 0810 0916 1009",
  "2036": "0128 0211 0530 0828 1004 1027",
  "2037": "0215 0301 0618 0817 0924 1017",
  "2038": "0204 0218 0607 0807 0913 1007",
  "2039": "0124 0207 0527 0826 1002 1026",
  "2040": "0212 0226 0614 0814 0920 1014",
  "2041": "0201 0215 0603 0803 0910 1003",
  "2042": "0122 0205 0622 0822 0928 1022",
  "2043": "0210 0224 0611 0811 0917 1011",
  "2044": "0130 0213 0531 0731 1005 1029",
  "2045": "0217 0303 0619 0819 0925 1018",
  "2046": "0206 0220 0608 0808 0915 1008",
  "2047": "0126 0209 0529 0827 1004 1027",
  "2048": "0214 0228 0615 0816 0922 1016",
  "2049": "0202 0216 0604 0805 0911 1005",
  "2050": "0123 0206 0623 0823 0930 1024",
  "2051": "0211 0225 0613 0812 0919 1013",
  "2052": "0201 0215 0601 0801 0907 1030",
  "2053": "0219 0305 0620 0820 0926 1020",
  "2054": "0208 0222 0610 0810 0916 1009",
  "2055": "0128 0211 0530 0829 1005 1028",
  "2056": "0215 0229 0617 0817 0924 1017",
  "2057": "0204 0218 0606 0806 0913 1007",
  "2058": "0124 0207 0625 0825 1002 1025",
  "2059": "0212 0226 0614 0814 0921 1014",
  "2060": "0202 0216 0603 0802 0909 1002",
  "2061": "0121 0204 0622 0821 0928 1021",
  "2062": "0209 0223 0611 0811 0917 1011",
  "2063": "0129 0212 0601 0801 1006 1030",
  "2064": "0217 0302 0619 0819 0925 1018",
  "2065": "0205 0219 0608 0808 0915 1008",
  "2066": "0126 0209 0528 0827 1003 1027",
  "2067": "0214 0228 0616 0816 0923 1016",
  "2068": "0203 0217 0604 0804 0911 1004",
  "2069": "0123 0206 0623 0823 0929 1023",
  "2070": "0211 0225 0613 0812 0919 1012",
  "2071": "0131 0214 0602 0802 0908 1031",
  "2072": "0219 0304 0620 0820 0926 1020",
  "2073": "0207 0221 0610 0810 0916 1009",
  "2074": "0127 0210 0530 0828 1005 1028",
  "2075": "0215 0301 0617 0818 0924 1018",
  "2076": "0205 0219 0606 0806 0912 1006",
  "2077": "0124 0207 0624 0824 1001 1025",
  "2078": "0212 0226 0614 0814 0920 1014",
  "2079": "0202 0216 0604 0803 0910 1003",
  "2080": "0122 0205 0622 0821 0928 1021",
  "2081": "0209 0223 0611 0811 0917 1011",
  "2082": "0129 0212 0601 0731 1006 1030",
  "2083": "0217 0303 0619 0819 0926 1019",
  "2084": "0206 0220 0607 0808 0914 1008",
  "2085": "0126 0209 0527 0826 1003 1027",
  "2086": "0214 0228 0615 0815 0922 1016",
  "2087": "0203 0217 0605 0805 0911 1005",
  "2088": "0124 0207 0623 0823 0929 1022",
  "2089": "0210 0224 0613 0812 0918 1012",
  "2090": "0130 0213 0602 0802 0908 1031",
  "2091": "0218 0304 0621 0821 0927 1021",
  "2092": "0207 0221 0609 0809 0916 1009",
  "2093": "0127 0210 0529 0828 1005 1028",
  "2094": "0215 0301 0617 0817 0924 1017",
  "2095": "0205 0219 0606 0806 0913 1006",
  "2096": "0125 0208 0624 0824 0930 1024",
  "2097": "0212 0226 0614 0813 0920 1013",
  "2098": "0201 0215 0604 0803 0909 1003",
  "2099": "0121 0204 0623 0822 0929 1022"
};
export const presets = [...Object.entries(fixed).map(([md,name])=>md+' '+name),
  '农历 · 除夕、'+lunarNames.join('、')+'（2000–2099）'];

export function presetFor(day:string):string {
  const days = (lunarDays[day.slice(0,4)]??'').split(' ');
  const key = day.slice(5);
  const names = lunarNames.filter((_,index)=>days[index]===key.replace('-',''));
  if(days[0] && key<'03-01'){
    const next = new Date(day+'T00:00:00Z');
    next.setUTCDate(next.getUTCDate()+1);
    if(next.toISOString().slice(5,10).replace('-','')===days[0]) names.push('除夕');
  }
  if(fixed[key]) names.push(fixed[key]);
  return names.join('、');
}

function addDaysIso(ymd: string, delta: number): string {
  const dt = new Date(ymd + 'T00:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400_000);
}

/** 中国法定节假日正常放假周期（元旦/春节/清明/劳动/端午/中秋/国庆），2000–2099 全覆盖。 */
export function statutoryHolidayFor(day: string): StatutoryHoliday | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const y = day.slice(0, 4);
  const ranges: Array<[string, string, string]> = [
    ['元旦假期', `${y}-01-01`, `${y}-01-03`],
    ['清明假期', `${y}-04-04`, `${y}-04-06`],
    ['劳动节假期', `${y}-05-01`, `${y}-05-05`],
    ['国庆假期', `${y}-10-01`, `${y}-10-07`],
  ];
  const days = (lunarDays[y] ?? '').split(' ').filter(Boolean);
  if (days.length >= 5) {
    const cny = `${y}-${days[0].slice(0, 2)}-${days[0].slice(2, 4)}`;
    const duanwu = `${y}-${days[2].slice(0, 2)}-${days[2].slice(2, 4)}`;
    const zhongqiu = `${y}-${days[4].slice(0, 2)}-${days[4].slice(2, 4)}`;
    ranges.push(
      ['春节假期', addDaysIso(cny, -1), addDaysIso(cny, 6)],
      ['端午假期', duanwu, addDaysIso(duanwu, 2)],
      ['中秋假期', zhongqiu, addDaysIso(zhongqiu, 2)],
    );
  }
  const hits = ranges.filter(([, start, end]) => day >= start && day <= end);
  if (!hits.length) return null;
  const name = [...new Set(hits.map((h) => h[0]))].join('、');
  const start = hits.map((h) => h[1]).sort()[0];
  const end = hits.map((h) => h[2]).sort().at(-1)!;
  const total = diffDaysIso(start, end) + 1;
  const idx = diffDaysIso(start, day) + 1;
  return { name, start, end, day_index: idx, total_days: total, label: `${name}（第 ${idx}/${total} 天）` };
}

export function isStatutoryHoliday(day: string): boolean {
  return statutoryHolidayFor(day) !== null;
}

export function validateCalendar(value:unknown):FestivalSettings {
  const v=value as Partial<FestivalSettings>;
  if(typeof v?.enabled!=='boolean'||typeof v.builtins!=='boolean'||!Array.isArray(v.events)||v.events.length>64)
    throw Error('请核对开关，节日或生日最多共 64 个。');
  const seen=new Set<string>();
  const events = v.events.map(item=>{
    if(item?.kind!=='birthday'&&item?.kind!=='festival') throw Error('请指定节日或生日。');
    const date=item.date;
    if(typeof date!=='string'||!/^[0-9]{2}-[0-9]{2}$/.test(date)||
      !Number.isFinite(Date.parse('2000-'+date))||new Date('2000-'+date).toISOString().slice(5,10)!==date)
      throw Error('请填写有效的公历月日，如 05-20。');
    const name=typeof item.name==='string'?item.name.trim():'';
    const hint=item.hint??'';
    if(!name||name.length>32||typeof hint!=='string'||hint.length>80||/[\p{C}\p{Zl}\p{Zp}]/u.test(name+hint))
      throw Error('名称需 1 至 32 字，灵感最多 80 字，请勿换行。');
    const key=item.kind+date+name;
    if(seen.has(key)) throw Error('同一天的同名节日或生日请只保留一次。');
    seen.add(key);
    return {date,kind:item.kind,name,hint:hint.trim()};
  });
  if(v.holidayDayOff!==undefined && typeof v.holidayDayOff!=='boolean')
    throw Error('请核对开关，节日或生日最多共 64 个。');
  return v.holidayDayOff===undefined
    ? {enabled:v.enabled,builtins:v.builtins,events}
    : {enabled:v.enabled,builtins:v.builtins,holidayDayOff:v.holidayDayOff,events};
}

// A malformed optional calendar must never cause other saved city data to reset.
export function loadCalendar(value?:unknown):FestivalSettings {
  if(value!==undefined){
    try{return validateCalendar(value);}catch{return {enabled:false,builtins:false,events:[]};}
  }
  return {enabled:true,builtins:true,events:[]};
}

export function occasion(day:string,cfg:FestivalSettings):string {
  if(!cfg.enabled)return '';
  const matches=cfg.events.filter(row=>row.date===day.slice(5));
  const selected=matches.find(row=>row.kind==='birthday')??matches[0];
  if(selected){
    const birthday=selected.kind==='birthday';
    const title=birthday?selected.name+'的生日':selected.name;
    return title+' · '+(selected.hint||(birthday?'写一张生日卡，想想送上怎样的祝福':'给这一天留一段小记'));
  }
  const festival=cfg.builtins?presetFor(day):'';
  if(!festival)return '';
  const idea=festival.includes('中秋')?'在窗边赏月，给远方的朋友写下祝福':
    /春节|除夕/.test(festival)?'写春联，准备几句新年祝福':
    festival.includes('端午')?'学着折一片粽叶，记下粽子的包法':
    /灯会|元宵/.test(festival)?'猜灯谜，画下今晚喜欢的灯笼':
    /重阳/.test(festival)?'翻翻旧相册，惦记家里的长辈':'写一张节日明信片';
  return festival+' · '+idea;
}

export function includeOccasion(blocks:LifeBlock[],label:string,clock:string) {
  if(!label)return;
  const choices=blocks.filter(b=>(b.block_kind??'leisure')==='leisure'&&!b.job_id&&!b.meetup_id&&!b.trip_id&&
    b.status==='planned'&&b.start_at.slice(0,16)>clock&&b.start_at.slice(11,16)>='08:00'&&
    !/睡觉|午睡|入睡|看病|就医|赶路/.test(b.activity));
  const slot=choices.find(b=>b.start_at.slice(11,16)>='17:00')??choices[0];
  if(slot){
    slot.activity+=' · '+label;
    slot.is_highlight=true;
  }
}

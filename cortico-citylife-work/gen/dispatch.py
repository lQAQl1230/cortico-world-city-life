# -*- coding: utf-8 -*-
"""调度两个中转站写代码：A 站写行程生成器，B 站写周报模块。"""
import io
import json
import os
import sys
import time
import urllib.request

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

WORK = r"F:\cortico-citylife-work"
OUT = os.path.join(WORK, "gen")
os.makedirs(OUT, exist_ok=True)

RELAYS = {
    "planner": {
        "base": "https://docode.cc/v1",
        "key": "sk-dgVmOIw7x9cIyNeXF2ofYpj7kfgZDyMlV57yyp3W9rdefjSC",
        "model": "gpt-6.2-sol",
        "file": "planner.ts",
    },
    "weekly": {
        "base": "https://api.xingchiapi.com/v1",
        "key": "sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652",
        "model": "gpt-6.1-sol",
        "file": "weekly.ts",
    },
}

TYPES = """```ts
// src/presets.ts
export type PoiCategory = 'home' | 'cafe' | 'park' | 'mall' | 'food_street' | 'bookstore' | 'gym' | 'metro' | 'bus_stop' | 'other';
export interface CityPoi {
  poi_id: string;
  name: string;
  category: PoiCategory;
  norm_x: number;      // 0-1000 地图坐标
  norm_y: number;
  is_indoor: boolean;
  services: string[];  // 例如 ['咖啡','阅读']
  price_min: number;
  price_max: number;
  gift_candidates: string[];
}

// src/engine.ts（只需引用类型，不要 import 运行时值）
export interface LifeBlock {
  block_id: string;
  start_at: string;    // "2026-12-05T08:00:00"（本地时间，无时区后缀）
  end_at: string;
  poi_id: string;
  poi_name: string;
  is_indoor: boolean;
  activity: string;    // 中文，写清"为什么来这儿"
  mood: string;        // 2-3 字中文
  status: 'planned' | 'active' | 'completed' | 'modified' | 'cancelled';
  is_highlight: boolean;
  transport_mode: string;  // 可留空字符串
  travel_minutes: number;  // 可填 0
  travel_cost: number;     // 可填 0
  activity_cost: number;   // 预计消费，0 表示不花钱
  image_file?: string;
}
export interface DailyPlan {
  date: string;        // "2026-12-05"
  summary: string;     // 例如 "星月市 多云 14~24°C"
  weather_note: string;
  reject_round: number;
  locked: boolean;
  blocks: LifeBlock[];
}
```"""

PLANNER_PROMPT = """你是资深 TypeScript 工程师。为 Coopanion 的「城市生活」World 扩展写一个新模块 `src/planner.ts`。

## 背景
现在的行程是写死的 7 段时间模板，只是轮换地点，第三周就腻了。你要改成"有理由的约束采样"：
同一天为什么去这些地方，要能从天气、最近的记忆、常去地点推出来。

## 现有类型（直接引用，不要重定义）
{types}

## 你要实现的接口（必须完全一致）
```ts
export interface PlanRequest {{
  date: string;                 // "2026-12-05"
  weather: {{ condition: string; temp_min_c: number; temp_max_c: number; is_rain: boolean }};
  pois: CityPoi[];              // 可去的地点（已排除家、地铁、公交站）
  home: CityPoi;
  recent: Array<{{ date: string; poi_ids: string[] }}>;  // 最近 7 天去过的点位（按日期倒序）
  favorite_poi_ids: string[];   // 记忆里"常去"的地点
  wake_hour: number;            // 例如 8
  sleep_hour: number;           // 例如 23
  seed: number;                 // 同 seed + 同输入 → 同输出
}}

export function planDay(req: PlanRequest): DailyPlan;
```

## 规则（很重要，逐条满足）
1. **纯函数**：不读文件、不联网、不用 Date.now()/Math.random()。随机只能用 seed（自己写一个 mulberry32 之类的 PRNG）。
2. **时间轴完整**：blocks 按时间升序，覆盖 00:00 到 23:59，块之间不重叠、不留空档。最后一块 end_at 用 "T23:59:00"。
3. 睡觉时间（23:00-次日 wake_hour）在家；wake_hour 后 1-2 小时在家（早饭/收拾）。
4. 白天 2-3 次外出，每段 1-2 小时；外出地点从 `pois` 里选。
5. **下雨**（is_rain=true）：外出只能选 `is_indoor === true` 的点；没有合适的就减少外出、加长在家时间。
6. **避免重复**：最近 3 天去过的点，除非在 `favorite_poi_ids`（常去）里，否则今天不选。
7. **有理由**：activity 必须写出理由，例如"昨天在公园没逛够，今天换个街角咖啡馆坐坐"，"下毛毛雨，室内喝杯热的"。不要只写"在某某地闲逛"。
8. 每天 2-3 段 `is_highlight: true`。
9. `activity_cost`：cafe/food_street 填 10-40，bookstore 填 0-60，park 填 0，mall 填 0-120，其他 0-50。用 seed 微调。
10. `summary` 用 "{{城市没给就省略}} {{condition}} {{temp_min_c}}~{{temp_max_c}}°C" 的格式；`weather_note` 写一句天气影响（如"下雨，外出都在室内"）。
11. `reject_round: 0`，`locked: false`。
12. 中文文案，语气自然，不要"作为一个 AI"之类。

## 代码要求
- 文件顶部：`import type {{ CityPoi }} from './presets.ts';` 和 `import type {{ DailyPlan, LifeBlock }} from './engine.ts';`（只 import type，避免运行时循环依赖）
- 不引入任何第三方依赖
- 关键逻辑写中文注释
- 导出 `planDay`，另外导出一个 `plannerSelfCheck(): string[]`，返回空数组表示内部不变量（时间连续、无重叠）都通过——给我写测试用

## 输出
只输出一个完整的 TypeScript 文件内容，用 ```ts 包裹，不要任何解释文字。
"""

WEEKLY_PROMPT = """你是资深 TypeScript + 前端工程师。为 Coopanion 的「城市生活」World 扩展写一个新模块 `src/weekly.ts`。

## 背景
桌宠每天在城市里生活、消费、和另一个伙伴偶遇，但用户没有地方回看。你要做一个"这周过得怎么样"的回顾卡片。

## 现有类型
{types}

## 你要实现的接口（必须完全一致）
```ts
export interface WeekDay {{
  date: string;              // "2026-12-03"
  blocks: LifeBlock[];       // 当天的行程块
  spend: number;             // 当天花的钱
}}
export interface WeekMemory {{
  date: string;
  category: string;          // location / relation / mood
  summary: string;           // 一句话记忆
}}
export interface WeekInput {{
  week_start: string;        // "2026-12-01"（周一）
  week_end: string;          // "2026-12-07"
  days: WeekDay[];
  memories: WeekMemory[];
  companion_names: string[]; // 例如 ['哈基米']
  character_name: string;    // 例如 '大肥鱼'
}}

export interface WeekSummary {{
  stats: {{ places: number; spend: number; meetups: number; new_spots: number; top_poi: string }};
  highlights: string[];      // 3-5 条，中文，一句话，像她自己在回忆
  card_html: string;         // 自包含卡片 HTML（内联样式，无外部依赖）
}}

export function buildWeekSummary(input: WeekInput): WeekSummary;
```

## 规则
1. **纯函数**：不联网、不读文件、不用当前时间。
2. `places` = 去过的不重复地点数（排除家、地铁、公交站）。
3. `spend` = 所有 days 的 spend 之和，四舍五入到 1 位小数。
4. `meetups` = 记忆里 category=relation 的条数（没有就 0）。
5. `new_spots` = 记忆里 category=location 且 summary 含"新探索"的条数。
6. `top_poi` = 出现次数最多的地点名；并列取字典序最小的；没有就空字符串。
7. `highlights`：3-5 条，用第一人称、口语、带一点她的性格（傲娇但心软），只能基于输入数据，不许编造不存在的地点或事件。没素材就少写几条，宁可 3 条也别凑。
8. `card_html`：一张 320-520px 宽的卡片，结构清晰：标题（"{{character_name}} 的一周"）、日期范围、四个数字统计、地点列表、亮点句子。**所有样式写在标签的 style 属性里**，不引用外部 CSS/字体/图片。颜色用暖色系（#fff7f1 / #4e8065 / #24332a）。禁止 `<script>`。
9. 金额显示成 `¥12.5` 这种；数字用 `toLocaleString` 不要，直接保留原始精度。

## 代码要求
- `import type {{ LifeBlock }} from './engine.ts';`
- 无第三方依赖
- 关键逻辑中文注释
- 额外导出 `weeklySelfCheck()` 返回 `string[]`，空数组表示内部不变量（stats 非负、highlights ≤ 5、card_html 含统计数字）都通过

## 输出
只输出一个完整的 TypeScript 文件内容，用 ```ts 包裹，不要任何解释文字。
"""


def call(relay: dict, prompt: str, timeout: int = 600) -> str:
    body = json.dumps({
        "model": relay["model"],
        "messages": [
            {"role": "system", "content": "你是资深工程师，直接输出代码，不要客套。"},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
        "max_tokens": 8000,
    }).encode()
    req = urllib.request.Request(
        relay["base"] + "/chat/completions", body,
        {"Content-Type": "application/json",
         "Authorization": "Bearer " + relay["key"]})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.loads(r.read().decode("utf-8", "ignore"))
    msg = data["choices"][0]["message"]
    content = msg.get("content") or ""
    reasoning = msg.get("reasoning_content") or ""
    usage = data.get("usage") or {}
    print(f"[{relay['model']}] 完成，内容 {len(content)} 字，推理 {len(reasoning)} 字，"
          f"tokens {usage.get('total_tokens')}")
    return content


def extract_code(text: str) -> str:
    if "```" not in text:
        return text.strip()
    parts = text.split("```")
    for i in range(1, len(parts), 2):
        block = parts[i]
        if block.startswith("ts") or block.startswith("typescript"):
            block = block.split("\n", 1)[1] if "\n" in block else block
        if "export" in block:
            return block.strip()
    return parts[1].strip()


def main() -> None:
    prompts = {"planner": PLANNER_PROMPT, "weekly": WEEKLY_PROMPT}
    for name, relay in RELAYS.items():
        prompt = prompts[name].replace("{types}", TYPES)
        # 模板里的双花括号还原成单花括号（保持接口字面量正确）
        prompt = prompt.replace("{{", "{").replace("}}", "}")
        t0 = time.time()
        try:
            text = call(relay, prompt)
        except Exception as exc:
            print(f"[{name}] 调用失败: {type(exc).__name__} {exc}")
            continue
        code = extract_code(text)
        path = os.path.join(OUT, relay["file"])
        with open(path, "w", encoding="utf-8") as f:
            f.write(code + "\n")
        print(f"[{name}] 写入 {path}（{len(code)} 字，{time.time()-t0:.0f}s）")


if __name__ == "__main__":
    main()

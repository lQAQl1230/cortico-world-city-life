import io,json,sys,time,urllib.request
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")

src=open(r"F:\cortico-citylife-work\cortico-world-city-life\src\planner.ts",encoding="utf-8").read()
i=src.find("function outingActivity(")
j=src.find("function activityCost(")
current=src[i:j].strip()

prompt = f"""你是资深 TypeScript 工程师 + 中文文案作者。重写下面这个函数，解决"两段外出文案开头一模一样"的问题。

## 现在的问题
同一天两次外出时，活动文案都以天气理由开头，读起来机械：
- 「外面下雨，想找个室内地方待一会儿。这几天没去过，想换个环境，去书店翻翻新书」
- 「外面下雨，想找个室内地方待一会儿。这几天没去过，想换个环境，去咖啡馆坐坐，喝杯热的」

## 现有函数
```ts
{current}
```

## 要求
1. 保持函数名 `outingActivity`，签名改成：
```ts
function outingActivity(
  poi: CityPoi,
  weather: PlanRequest['weather'],
  favorite: boolean,
  age: number | undefined,
  variant: number,
): string
```
   `variant` 是 0/1/2 的整数，调用方保证同一天不同外出用不同 variant。
2. 三种 variant 要有**不同的开头结构**：
   - 0：以天气/体感开头（"外面下雨…" / "今天不冷不热…"）
   - 1：以念头/回忆开头（"想起…" / "忽然想去…" / "上次没待够…"）
   - 2：直接说动作与期待（"拐进…" / "去…待一会儿，顺便…"）
3. 每个 variant 里，按 `poi.category`（cafe/park/mall/food_street/bookstore/gym/其他）给出对应动作，不要一句话套所有品类。
4. 一句话说完，20-45 个汉字，口语，不用 emoji，不用「作为一个」。句末有句号。
5. 不要重复词：同一条文案里不要出现两次同一个动作词（如"逛逛…逛逛"）。
6. 确定性：函数内部只用传入参数，不调用 Math.random/Date。
7. 保留"雨天只能说室内"的逻辑一致性：is_rain 为真时文案不要出现户外动作词（散步/透气/外面走走）。

## 输出
只输出替换用的完整函数源码（从 `function outingActivity(` 开始到它的右括号），用 ```ts 包裹，不要解释、不要 import。
"""

body=json.dumps({"model":"gpt-6.2-sol","messages":[
  {"role":"system","content":"你是资深工程师，直接输出代码。"},
  {"role":"user","content":prompt}],"temperature":0.5,"max_tokens":3000}).encode()
req=urllib.request.Request("https://docode.cc/v1/chat/completions", body,
  {"Content-Type":"application/json","Authorization":"Bearer sk-dgVmOIw7x9cIyNeXF2ofYpj7kfgZDyMlV57yyp3W9rdefjSC"})
t0=time.time()
try:
    with urllib.request.urlopen(req,timeout=300) as r:
        d=json.loads(r.read().decode("utf-8","ignore"))
    txt=d["choices"][0]["message"].get("content") or ""
    open(r"F:\cortico-citylife-work\gen\outing_v2.txt","w",encoding="utf-8").write(txt)
    print(f"OK {time.time()-t0:.0f}s, {len(txt)} 字, tokens {(d.get('usage') or {}).get('total_tokens')}")
except Exception as e:
    print("失败:", type(e).__name__, e)

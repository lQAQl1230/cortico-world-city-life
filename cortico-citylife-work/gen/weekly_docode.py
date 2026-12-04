# -*- coding: utf-8 -*-
import json, sys, time, urllib.request
sys.path.insert(0, r"F:\cortico-citylife-work\gen")
import dispatch

LOG = r"F:\cortico-citylife-work\gen\weekly_result.txt"
prompt = dispatch.WEEKLY_PROMPT.replace("{types}", dispatch.TYPES).replace("{{","{").replace("}}","}")
key = "sk-dgVmOIw7x9cIyNeXF2ofYpj7kfgZDyMlV57yyp3W9rdefjSC"
body = json.dumps({
    "model": "gpt-6.2-sol",
    "messages": [
        {"role": "system", "content": "你是资深工程师，直接输出代码，不要客套。"},
        {"role": "user", "content": prompt},
    ],
    "temperature": 0.3,
    "max_tokens": 7000,
}).encode()
req = urllib.request.Request("https://docode.cc/v1/chat/completions", body,
    {"Content-Type": "application/json", "Authorization": "Bearer " + key})
t0 = time.time()
try:
    with urllib.request.urlopen(req, timeout=600) as r:
        d = json.loads(r.read().decode("utf-8", "ignore"))
    content = d["choices"][0]["message"].get("content") or ""
    code = dispatch.extract_code(content)
    open(r"F:\cortico-citylife-work\gen\weekly.ts", "w", encoding="utf-8").write(code + "\n")
    msg = f"docode 完成：{len(content)} 字 -> weekly.ts（{len(code)} 字），{time.time()-t0:.0f}s，tokens {(d.get('usage') or {}).get('total_tokens')}"
except Exception as e:
    msg = f"docode 失败：{type(e).__name__} {e}"
open(LOG, "w", encoding="utf-8").write(msg)
print(msg[:400])

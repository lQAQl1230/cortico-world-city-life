# -*- coding: utf-8 -*-
import json, sys, time, urllib.request, os
sys.path.insert(0, r"F:\cortico-citylife-work\gen")
import dispatch

LOG = r"F:\cortico-citylife-work\gen\weekly_result.txt"
prompt = dispatch.WEEKLY_PROMPT.replace("{types}", dispatch.TYPES).replace("{{","{").replace("}}","}")
key = "sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652"
headers = {"Content-Type":"application/json","Authorization":"Bearer "+key,
           "originator":"codex_cli_rs","User-Agent":"codex_cli_rs/0.20.0"}

def attempt(mt):
    payload = {"model":"gpt-6.1-sol",
               "instructions":"你是资深工程师，直接输出代码，不要客套。",
               "input":[{"role":"user","content":[{"type":"input_text","text":prompt}]}],
               "max_output_tokens":mt}
    req = urllib.request.Request("https://api.xingchiapi.com/v1/responses",
        json.dumps(payload).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=420) as r:
            return json.loads(r.read().decode("utf-8","ignore")), None
    except urllib.error.HTTPError as e:
        try: body = e.read().decode("utf-8","ignore")[:200]
        except Exception: body = ""
        return None, f"HTTP {e.code} {body}"
    except Exception as e:
        return None, f"{type(e).__name__} {e}"

out = []
for mt in (6000, 3500):
    d, err = attempt(mt)
    out.append(f"mt={mt} -> {'OK' if d else err}")
    if d:
        text = ""
        for item in d.get("output") or []:
            if item.get("type") == "message":
                for c in item.get("content") or []:
                    if c.get("type") == "output_text":
                        text += c.get("text") or ""
        code = dispatch.extract_code(text)
        open(r"F:\cortico-citylife-work\gen\weekly.ts","w",encoding="utf-8").write(code+"\n")
        out.append(f"输出 {len(text)} 字，写入 weekly.ts（{len(code)} 字），usage {d.get('usage')}")
        break
    time.sleep(2)
open(LOG,"w",encoding="utf-8").write("\n".join(out))
print("\n".join(out)[:800])

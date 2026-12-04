import io,json,sys,time,urllib.request
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")
sys.path.insert(0, r"F:\cortico-citylife-work\gen")
import dispatch
prompt = dispatch.WEEKLY_PROMPT.replace("{types}", dispatch.TYPES).replace("{{","{").replace("}}","}")
key="sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652"
headers={"Content-Type":"application/json","Authorization":"Bearer "+key,
         "originator":"codex_cli_rs","User-Agent":"codex_cli_rs/0.20.0"}
def attempt(mt, store=False, with_instr=True):
    payload={"model":"gpt-6.1-sol",
             "input":[{"role":"user","content":[{"type":"input_text","text":prompt}]}],
             "max_output_tokens":mt}
    if with_instr: payload["instructions"]="你是资深工程师，直接输出代码，不要客套。"
    if store: payload["store"]=False
    req=urllib.request.Request("https://api.xingchiapi.com/v1/responses",
        json.dumps(payload).encode(), headers)
    try:
        with urllib.request.urlopen(req,timeout=600) as r:
            return json.loads(r.read().decode("utf-8","ignore")), None
    except urllib.error.HTTPError as e:
        try: body=e.read().decode("utf-8","ignore")[:200]
        except Exception: body=""
        return None, f"HTTP {e.code} {body}"
    except Exception as e:
        return None, f"{type(e).__name__} {e}"

for mt, store, instr in ((6000,False,True),(4000,False,True),(3000,True,False)):
    d, err = attempt(mt, store, instr)
    print(f"mt={mt} store={store} instr={instr} ->", "OK" if d else err)
    if d:
        text=""
        for item in d.get("output") or []:
            for c in (item.get("content") or []) if item.get("type")=="message" else []:
                if c.get("type")=="output_text": text += c.get("text") or ""
        print("  输出:", len(text), "字 | usage:", (d.get("usage") or {}).get("total_tokens"))
        code=dispatch.extract_code(text)
        open(r"F:\cortico-citylife-work\gen\weekly.ts","w",encoding="utf-8").write(code+"\n")
        print("  写入 weekly.ts", len(code), "字")
        break
    time.sleep(3)

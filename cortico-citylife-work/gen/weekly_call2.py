import io,json,os,sys,urllib.request
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")
sys.path.insert(0, r"F:\cortico-citylife-work\gen")
import dispatch

prompt = dispatch.WEEKLY_PROMPT.replace("{types}", dispatch.TYPES).replace("{{","{").replace("}}","}")
payload={
  "model":"gpt-6.1-sol",
  "instructions":"你是资深工程师，直接输出代码，不要客套。",
  "input":[{"role":"user","content":[{"type":"input_text","text":prompt}]}],
  "max_output_tokens":9000,
  "store":False,
}
req=urllib.request.Request("https://api.xingchiapi.com/v1/responses",
  json.dumps(payload).encode(),
  {"Content-Type":"application/json",
   "Authorization":"Bearer sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652",
   "originator":"codex_cli_rs",
   "User-Agent":"codex_cli_rs/0.20.0"})
try:
    with urllib.request.urlopen(req,timeout=900) as r:
        d=json.loads(r.read().decode("utf-8","ignore"))
except urllib.error.HTTPError as e:
    body=""
    try: body=e.read().decode("utf-8","ignore")[:300]
    except Exception: pass
    print("HTTP", e.code, body); raise SystemExit(1)

text=""
for item in d.get("output") or []:
    if item.get("type")=="message":
        for c in item.get("content") or []:
            if c.get("type")=="output_text":
                text += c.get("text") or ""
print("输出长度:", len(text), "| usage:", (d.get("usage") or {}).get("total_tokens"))
code=dispatch.extract_code(text)
path=r"F:\cortico-citylife-work\gen\weekly.ts"
open(path,"w",encoding="utf-8").write(code+"\n")
print("写入", path, len(code), "字")

import io,json,os,sys,time,urllib.request
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")
prompt_path=r"F:\cortico-citylife-work\gen\outing_prompt.txt"
if not os.path.exists(prompt_path):
    print("缺 prompt 文件"); raise SystemExit(1)
prompt=open(prompt_path,encoding="utf-8").read()

def docode():
    body=json.dumps({"model":"gpt-6.2-sol","messages":[
        {"role":"system","content":"你是资深工程师，直接输出代码。"},
        {"role":"user","content":prompt}],"temperature":0.5,"max_tokens":3000}).encode()
    req=urllib.request.Request("https://docode.cc/v1/chat/completions", body,
        {"Content-Type":"application/json","Authorization":"Bearer sk-dgVmOIw7x9cIyNeXF2ofYpj7kfgZDyMlV57yyp3W9rdefjSC"})
    with urllib.request.urlopen(req,timeout=240) as r:
        d=json.loads(r.read().decode("utf-8","ignore"))
    return d["choices"][0]["message"].get("content") or ""

def xingchi():
    payload={"model":"gpt-6.1-sol","input":[{"role":"user","content":[{"type":"input_text","text":prompt}]}],
             "instructions":"你是资深工程师，直接输出代码。","max_output_tokens":3000}
    req=urllib.request.Request("https://api.xingchiapi.com/v1/responses", json.dumps(payload).encode(),
        {"Content-Type":"application/json",
         "Authorization":"Bearer sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652",
         "originator":"codex_cli_rs","User-Agent":"codex_cli_rs/0.20.0"})
    with urllib.request.urlopen(req,timeout=300) as r:
        d=json.loads(r.read().decode("utf-8","ignore"))
    out=""
    for item in d.get("output") or []:
        if item.get("type")=="message":
            for c in item.get("content") or []:
                if c.get("type")=="output_text": out+=c.get("text") or ""
    return out

last=None
for attempt in range(1,4):
    for name, fn in (("docode",docode),("xingchi",xingchi)):
        try:
            txt=fn()
            if len(txt)>200:
                open(r"F:\cortico-citylife-work\gen\outing_v2.txt","w",encoding="utf-8").write(txt)
                print(f"{name} OK, {len(txt)} 字 (attempt {attempt})")
                raise SystemExit(0)
            print(f"{name} 输出过短 {len(txt)}")
        except SystemExit:
            raise
        except Exception as e:
            last=f"{name}: {type(e).__name__} {str(e)[:80]}"
            print(f"{name} 失败: {last}")
    time.sleep(4)
print("全部失败:", last)

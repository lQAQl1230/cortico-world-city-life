import io,json,sys,urllib.request
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")
base="https://api.xingchiapi.com/v1"
key="sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652"
for model in ("gpt-6.1-sol",):
    for mt in (2000, 4000):
        body=json.dumps({"model":model,"messages":[{"role":"user","content":"用一句话解释什么是纯函数"}],"max_tokens":mt}).encode()
        req=urllib.request.Request(base+"/chat/completions", body,
            {"Content-Type":"application/json","Authorization":"Bearer "+key})
        try:
            with urllib.request.urlopen(req,timeout=60) as r:
                d=json.loads(r.read().decode("utf-8","ignore"))
            print(f"{model} mt={mt}: OK ->", (d["choices"][0]["message"].get("content") or "")[:60])
        except urllib.error.HTTPError as e:
            print(f"{model} mt={mt}: HTTP {e.code} ->", e.read().decode("utf-8","ignore")[:300])
        except Exception as e:
            print(f"{model} mt={mt}: {type(e).__name__} {e}")

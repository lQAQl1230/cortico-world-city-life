import io,json,sys,urllib.request
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")
key="sk-67568f98d717bc9d6a0a497eaa682cc4e672d8fdb455f05c76acb0b25e796652"
url="https://api.xingchiapi.com/v1/responses"
variants=[
 ("minimal", {"model":"gpt-6.1-sol","input":"说一个字：好"}),
 ("originator", {"model":"gpt-6.1-sol","input":"说一个字：好"}, {"originator":"codex_cli_rs","User-Agent":"codex_cli_rs/0.20.0"}),
 ("store_false", {"model":"gpt-6.1-sol","input":"说一个字：好","store":False}),
]
for v in variants:
    name=v[0]; payload=v[1]; extra=v[2] if len(v)>2 else {}
    headers={"Content-Type":"application/json","Authorization":"Bearer "+key}
    headers.update(extra)
    req=urllib.request.Request(url, json.dumps(payload).encode(), headers)
    try:
        with urllib.request.urlopen(req,timeout=60) as r:
            d=json.loads(r.read().decode("utf-8","ignore"))
        print(name, "OK:", json.dumps(d, ensure_ascii=False)[:200])
    except urllib.error.HTTPError as e:
        body=""
        try: body=e.read().decode("utf-8","ignore")[:220]
        except Exception: pass
        print(name, "HTTP", e.code, body)
    except Exception as e:
        print(name, type(e).__name__, str(e)[:120])

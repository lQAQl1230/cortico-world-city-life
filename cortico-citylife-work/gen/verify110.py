import io,json,zipfile,sys
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8",errors="replace")
z=zipfile.ZipFile(r"F:\cortico-citylife-work\cortico-world-city-life-v1.1.0.zip")
names=z.namelist()
print("条目:", len(names))
print("反斜杠条目:", sum(1 for n in names if "\\" in n))
d=json.loads(z.read("cortico-world-city-life/package.json").decode("utf-8"))
print("版本:", d["version"], "| 显示名:", d["cortico"]["displayName"])
print("新文件:", [n for n in names if "planner" in n or "weekly" in n])

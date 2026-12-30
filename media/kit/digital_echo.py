"""Post-commit, at-most-once local digital life events. Never import message text."""
import hashlib
import json
from urllib.parse import urlencode


EVENTS={
    "reading":("自主阅读","读到喜欢的题材，想继续探索同类作品。","valence"),
    "listening":("音乐同听","空闲时一起听了音乐，收到了一次喜欢的反馈。","valence"),
    "revision":("专栏改稿","完成了一次专栏改稿，练习有了成果。","valence"),
    "review":("读到点评","读到了伙伴对自己作品的点评，停下来想了想。","calmness"),
    "circle":("小群交流","和几位伙伴一起聊了一个话题。","valence"),
}
KEY="city:echo:v1:"


def read(db,cid):
    row=db.execute("SELECT value FROM meta WHERE key=?",(KEY+cid,)).fetchone()
    return json.loads(row[0]) if row else {}


def save(db,cid,data):
    db.execute("INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)",(KEY+cid,json.dumps(data)))


def panel(db,cid,state,day):
    ledger=read(db,cid)
    rows=ledger.get("rows",[]) if ledger.get("day")==day else []
    return dict(enabled=state.get("digital_echo",True) is True,
                today=[dict(label=EVENTS[r["kind"]][0],status=r["status"]) for r in rows])


def eligible(state,kind):
    if not state.get("enabled") or state.get("digital_echo",True) is not True:
        return False
    if kind in ("listening","reading"):
        return True
    if kind=="circle":
        return bool(state.get("group_epoch") and state.get("auto_mail"))
    if kind=="review":
        return bool(state.get("work_share") and state.get("auto_mail"))
    return kind=="revision" and bool(state.get("writing_scope"))


def reserve(db,cid,state,kind,source,now):
    if not source or not eligible(state,kind):
        return
    day=now.date().isoformat()
    ledger=read(db,cid)
    if ledger.get("day","")>day:
        return
    if ledger.get("day")!=day:
        ledger=dict(day=day,rows=[],seen=ledger.get("seen",[]))
    rows=ledger["rows"]
    token=hashlib.sha256(json.dumps([cid,kind,source]).encode()).hexdigest()
    if len(rows)>=2 or token in ledger["seen"] or any(r["kind"]==kind for r in rows):
        return
    rows.append(dict(kind=kind,id=token,status="待确认"))
    ledger["seen"]=(ledger["seen"]+[token])[-32:]
    save(db,cid,ledger)
    return cid,kind,token,day



def deliver(engine,job):
    cid,kind,token,day=job[:4]
    _,reason,axis=EVENTS[kind]
    direction="up"
    if kind=="reading" and len(job)==7:
        from .reading_review import FEELINGS,valid
        if not valid(engine,cid,job[4],job[5]):
            return "授权已撤销"
        _,reason,axis,direction=FEELINGS[job[6]]
    elif kind=="listening" and len(job)==7:
        from .listening_choices import feedback
        reason,axis,direction=feedback(job[4],job[5])
    ok=engine.send("echo",dict(kind=kind,reason=reason,axis=axis,direction=direction))
    status="已接收" if ok else "未确认"
    with engine._connect() as db:
        d=read(db,cid)
        for row in d.get("rows",[]):
            if row["id"]==token:row["status"]=status
        save(db,cid,d)
    return status

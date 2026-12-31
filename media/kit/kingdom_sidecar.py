"""Persistent RPC host for the staged controller."""
import json
import queue
import sys
import threading
import uuid
from types import SimpleNamespace

import kit
from . import real_game_kingdom as game

lock = threading.Lock()
pending = {}


def emit(**data):
    with lock:
        print(json.dumps(data, allow_nan=False), flush=True)


class Models:
    def sync(self, role, prompt, stop, system="", images=(), tokens=260, timeout=9, **opts):
        if stop():
            return ""
        key = uuid.uuid4().hex
        replies = pending[key] = queue.Queue()
        try:
            emit(model=key, system=system, prompt=prompt, image=next(iter(images), ""), tokens=tokens)
            return replies.get(timeout=timeout)
        except queue.Empty:
            return ""
        finally:
            pending.pop(key, None)


engine = SimpleNamespace(cloud_models=Models())
# Package callbacks replace AstrBot's host within this dedicated process.
kit.real_game = SimpleNamespace(
    KINGDOM="kingdom_two_crowns", CHARACTERS={}, _BOT_KEYS={},
    _character_profile=lambda e, cid: e.profile,
    _remember_match=lambda e, match, cid: emit(summary=match["summary"]) if cid == match["dealer_cid"] else None)
kit.voice_hub = SimpleNamespace(speak_for_scene=lambda e, cid, text, **kw: emit(speech=text, role=cid))


def handle(data):
    action, cfg = data["action"], data["config"]
    engine._real_game_state = cfg
    engine.profile = cfg["pets"][cfg["dealer_cid"]]
    kit.real_game.CHARACTERS = cfg["pets"]
    kit.real_game._BOT_KEYS = {k: k for k in cfg["pets"]}
    session = getattr(engine, "_kingdom_session", None)
    dry = game._disabled()
    if action == "probe":
        info = game.probe(engine)
        return {k: info[k] for k in ("installed", "input_enabled", "window_online")}
    if action == "launch":
        if dry:
            raise ValueError("已禁止真实输入和启动游戏")
        game.launch_game(engine)
    elif action == "start":
        if session and session.thread.is_alive():
            raise ValueError("王国共玩尚未退出")
        if not dry and not game._window()["hwnd"]:
            raise ValueError("请先打开王国并进入分屏")
        session = engine._kingdom_session = game.Session(engine, cfg, {} if dry else game.read_save_snapshot())
        if dry:
            session.reason = ""
            session.keyboard = game.Keyboard(sender=lambda *_: None)
        else:
            session.thread.start()
    elif action == "stop":
        if session and dry:
            session.done.set()
            session.reason = "stopped"
        else:
            game.stop(engine)
    elif action == "config" and game.is_active(engine):
        session.set_autonomous(cfg["autonomous"])
    elif action == "clear_chat":
        game.handle_action(engine, dict(action="clear_chat"))
    elif action in ("owner_chat", "command"):
        text = data["text"]
        if action == "command" and text not in game._REPLIES:
            raise ValueError("未知战术")
        game.receive_owner_message(engine, text, data.get("source", "text"))
    state = session.state() if session else game.get_state(engine)
    for key in ("save", "window", "vision"):
        state.pop(key, None)
    state["simulation"] = dry
    if dry and state["running"]:
        state["reason"] = "模拟 · 无输入"
    return state


try:
    for line in sys.stdin:
        data = json.loads(line)
        if "model" in data:
            waiter = pending.get(data["model"])
            if waiter:
                waiter.put(data["reply"])
            continue
        try:
            emit(id=data["id"], state=handle(data))
        except ValueError as exc:
            emit(id=data["id"], error=str(exc)[:100])
        except Exception:
            emit(id=data["id"], error="王国助手操作失败")
finally:
    if not game._disabled():
        game.stop(engine)

"""Single audio request. Service URLs and keys come only from the host."""
import asyncio
import base64
import ctypes
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import urllib.request
import uuid


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("redirect")


def request(url, body=None, key="", mime="application/json"):
    headers = {"Content-Type": mime}
    if key:
        headers["Authorization"] = "Bearer " + key
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    req = urllib.request.Request(url, body, headers)
    with urllib.request.build_opener(NoRedirect).open(req, timeout=35) as response:
        data = response.read(16 * 1024 * 1024 + 1)
        if len(data) > 16 * 1024 * 1024:
            raise ValueError("audio too large")
        return data


def transcribe(data):
    wav = base64.b64decode(data["wav"], validate=True)
    if not wav.startswith(b"RIFF") or wav[8:12] != b"WAVE":
        raise ValueError("wav")
    if data["backend"] == "local_paraformer":
        import contextlib
        from .stt_worker import model_path
        os.environ.update(CUDA_VISIBLE_DEVICES="", HF_HUB_OFFLINE="1", MODELSCOPE_OFFLINE="1")
        with contextlib.redirect_stdout(sys.stderr):
            from funasr import AutoModel
            model = AutoModel(model=str(model_path(os.environ["CITY_PARAFORMER_DIR"])),
                              device="cpu", disable_update=True, trust_remote_code=False)
            return model.generate(input=wav)[0]["text"]
    if data["backend"] != "openai_stt":
        raise ValueError("backend")
    b = uuid.uuid4().hex
    body = (f'--{b}\r\nContent-Disposition: form-data; name="model"\r\n\r\nwhisper-1\r\n'
            f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="voice.wav"\r\n'
            'Content-Type: audio/wav\r\n\r\n').encode() + wav + f'\r\n--{b}--\r\n'.encode()
    return json.loads(request(os.environ["CITY_STT_URL"], body, os.getenv("CITY_STT_KEY"),
                              "multipart/form-data; boundary=" + b))["text"]


def main(data):
    if os.getenv("CITYLIFE_DISABLE_LOCAL_AUDIO") == "1":
        raise ValueError("disabled")
    backend = data["backend"]
    local = "http://127.0.0.1:8097"
    if data["op"] == "stt":
        return transcribe(data)
    if data["op"] == "probe":
        if backend == "local_8097":
            request(local + "/health")
        elif backend == "remote":
            return "ok" if os.getenv("CITY_VOICE_URL") else ""
        elif not importlib.util.find_spec("edge_tts"):
            return ""
        return "ok"
    text, speed = data["text"], data["speed"]
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "speech.mp3"
        if backend == "local_8097":
            role = data["role"]
            result = json.loads(request(local + "/say", dict(text=text, speed=speed, emotion="neutral",
                                speaker="feiyu" if role == "dafeiyu" else role)))
            path = Path(result["wav"])
            if not result["ok"] or path.suffix.lower() != ".wav" or not path.is_file():
                raise ValueError("invalid sound")
        elif backend == "edge":
            import edge_tts
            asyncio.run(edge_tts.Communicate(text, data["voice"], rate=f"{round((speed-1)*100):+d}%").save(str(path)))
        elif backend == "remote":
            path.write_bytes(request(os.environ["CITY_VOICE_URL"],
                             dict(input=text, voice=data["voice"], model="tts-1", speed=speed),
                             os.getenv("CITY_VOICE_KEY")))
        else:
            raise ValueError("backend")
        mci = ctypes.windll.winmm.mciSendStringW
        if mci(f'open "{path}" alias speech', None, 0, None):
            raise ValueError("open")
        try:
            if mci("play speech wait", None, 0, None):
                raise ValueError("play")
        finally:
            mci("close speech", None, 0, None)
    return "ok"


if __name__ == "__main__":
    print(main(json.load(sys.stdin)))

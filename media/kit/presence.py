"""Local only. Never inspect a window title or return the executable path."""
import sys

def foreground():
    if sys.platform != 'win32':
        return ''
    import ctypes as c
    from ctypes import wintypes as w
    from pathlib import PureWindowsPath
    user, kernel = c.windll.user32, c.windll.kernel32
    user.GetForegroundWindow.restype = w.HWND
    user.GetWindowThreadProcessId.argtypes = (w.HWND, c.POINTER(w.DWORD))
    pid = w.DWORD()
    user.GetWindowThreadProcessId(user.GetForegroundWindow(), c.byref(pid))
    kernel.OpenProcess.restype = w.HANDLE
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return ''
    try:
        length = w.DWORD(32768)
        buf = c.create_unicode_buffer(length.value)
        if not kernel.QueryFullProcessImageNameW(w.HANDLE(handle), 0, buf, c.byref(length)):
            return ''
        name = PureWindowsPath(buf.value).stem.lower()
        groups = {
            'focus': ('code','winword','excel','powerpnt','onenote','obsidian','typora','wps','pycharm64'),
            'game': ('steam','minecraft','league of legends','cs2','dota2','genshinimpact','yuanshen'),
            'create': ('photoshop','krita','blender','illustrator','clipstudiopaint','jianyingpro'),
            'music': ('spotify','cloudmusic','qqmusic','kugou','sodamusic'),
            'video': ('vlc','mpv','potplayermini64','bilibili','qqlive'),
        }
        return next((key for key, apps in groups.items() if name in apps), '')
    finally:
        kernel.CloseHandle(w.HANDLE(handle))

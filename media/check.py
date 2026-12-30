import sys
from pathlib import Path
if sys.version_info < (3,10):
    raise SystemExit("Requires Python 3.10 or newer")
sys.path.insert(0,str(Path(__file__).resolve().parent))
import worker
print("OK: library, public books, music tracker")
if "--books" not in sys.argv:
    import psutil,win32gui,win32process,win32api
    from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager
    from pycaw.pycaw import AudioUtilities, IAudioMeterInformation
    print("OK: Windows media sessions and app meters")

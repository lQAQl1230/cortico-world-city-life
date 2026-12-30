@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
set "V=%LOCALAPPDATA%\CityLife\media-venv"
if exist "%V%\Scripts\python.exe" goto deps
if defined CITY_MEDIA_PYTHON (
  "%CITY_MEDIA_PYTHON%" -I -m venv "%V%"
) else (
  where py.exe >nul 2>&1
  if errorlevel 1 (
    python.exe -I -m venv "%V%"
  ) else (
    py.exe -3 -I -m venv "%V%"
  )
)
if not exist "%V%\Scripts\python.exe" goto failed
:deps
"%V%\Scripts\python.exe" -I -B check.py --books
if errorlevel 1 goto failed
"%V%\Scripts\python.exe" -I -m pip install -r "%~dp0requirements.txt"
if errorlevel 1 goto failed
"%V%\Scripts\python.exe" -I -B check.py
if errorlevel 1 goto failed
echo Ready. Restart Coopanion.
pause
exit /b 0
:failed
echo Check Python 3.12 x64 and network access. See README.md.
pause
exit /b 1

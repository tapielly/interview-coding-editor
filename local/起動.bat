@echo off
setlocal
cd /d "%~dp0"
py -3 -c "import sys;sys.exit(sys.version_info < (3,10))" >nul 2>&1
if not errorlevel 1 (
  py -3 server.py
  goto end
)
if exist "%ProgramFiles%\Blender Foundation\Blender 3.1\3.1\python\bin\python.exe" (
  "%ProgramFiles%\Blender Foundation\Blender 3.1\3.1\python\bin\python.exe" server.py
  goto end
)
python server.py
:end
if errorlevel 1 pause

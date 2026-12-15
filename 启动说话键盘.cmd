@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PY_CMD="
if exist "%USERPROFILE%\miniforge3\python.exe" (
  set "PY_CMD=%USERPROFILE%\miniforge3\python.exe"
) else (
  where py >nul 2>nul
  if not errorlevel 1 (
    set "PY_CMD=py -3"
  ) else (
    where python >nul 2>nul
    if not errorlevel 1 set "PY_CMD=python"
  )
)

if "%PY_CMD%"=="" (
  echo 未找到 Python 3。请先安装 Python 或 Miniforge3。
  pause
  exit /b 1
)

%PY_CMD% -B launch.py
if errorlevel 1 (
  echo 启动说话键盘失败。
  pause
  exit /b 1
)

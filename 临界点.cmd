@echo off
setlocal
chcp 65001 >nul
set "app=%~dp0release\临界点-DCIM-Lab.exe"
if /i "%~1"=="--self-test" goto selftest
if /i "%~1"=="--safe" goto safe
if not "%~1"=="" goto console
if not exist "%app%" goto fallback
start "" "%app%"
exit /b
:safe
start "" "%app%" --safe
exit /b
:selftest
start "" /wait "%app%" --self-test
exit /b %ERRORLEVEL%
:console
python -X utf8 -B "%~dp0compare.py" "%~1"
set "code=%ERRORLEVEL%"
echo.
pause
exit /b %code%
:fallback
echo The desktop EXE was not found. Build it with npm run desktop.
echo Starting the independent Python calculator.
call "%~dp0拍数复算.cmd"
exit /b %ERRORLEVEL%

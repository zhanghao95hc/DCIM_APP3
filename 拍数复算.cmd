@echo off
setlocal
if "%~1"=="" (
    python -X utf8 -B "%~dp0compare.py"
) else (
    python -X utf8 -B "%~dp0compare.py" "%~1"
)
set "exitcode=%ERRORLEVEL%"
echo.
pause
exit /b %exitcode%

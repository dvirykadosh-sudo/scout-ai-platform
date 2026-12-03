@echo off
cd /d "%~dp0"
echo === Stage 126 upload ===
if not exist stage126.zip (echo stage126.zip not found & pause & exit /b 1)
if exist _apply rmdir /s /q _apply
powershell -NoProfile -Command "Expand-Archive -LiteralPath 'stage126.zip' -DestinationPath '_apply' -Force" || (echo EXTRACT FAILED & pause & exit /b 1)
xcopy /e /y /q "_apply\scout-ai-platform-changes\*" "." >nul
powershell -NoProfile -Command "Get-Content -LiteralPath '_apply\scout-ai-platform-changes\DELETED.txt' | Where-Object { $_ } | ForEach-Object { if (Test-Path -LiteralPath $_) { Remove-Item -LiteralPath $_ -Force } }"
del /f /q DELETED.txt APPLY.txt 2>nul
rmdir /s /q _apply
del stage126.zip
git add -A
git reset -q -- upload-101.bat upload-101.done.txt upload-75-85.bat upload-75-85.done.txt upload-86-100.bat upload-86-100b.bat upload-86-100c.bat upload-86-100b.done.txt upload-86-100c.done.txt before-86-100.txt upload-102.bat upload-102.done.txt upload-103.bat upload-103.done.txt upload-108.bat upload-108.done.txt upload-109.bat upload-109.done.txt upload-110.bat upload-110.done.txt upload-111.bat upload-111.done.txt upload-112.bat upload-112.done.txt upload-113.bat upload-113.done.txt upload-114.bat upload-114.done.txt upload-115.bat upload-115.done.txt upload-116.bat upload-116.done.txt upload-117.bat upload-117.done.txt upload-118.bat upload-118.done.txt upload-119.bat upload-119.done.txt upload-122.bat upload-122.done.txt upload-123.bat upload-123.done.txt upload-124.bat upload-124.done.txt upload-126.bat upload-126.done.txt upload-104.bat upload-104.done.txt upload-105.bat upload-105.done.txt upload-106.bat upload-106.done.txt upload-107.bat upload-107.done.txt
git commit -m "stage 126: live backdrop"
git push origin main
set RC=%ERRORLEVEL%
echo.
echo === git push exit code: %RC% ===
git log --oneline -3
git status --short
echo PUSH_RC=%RC% > upload-126.done.txt
git log --oneline -1 >> upload-126.done.txt
pause

@echo off
rem Called daily by Windows Task Scheduler: send Binance Japan balance to Telegram.
rem Output is saved to private\binance-task.log (not uploaded to GitHub).
cd /d "%~dp0.."
if not exist private mkdir private
echo ==== %date% %time% >> private\binance-task.log
call npm run binance:send >> private\binance-task.log 2>&1

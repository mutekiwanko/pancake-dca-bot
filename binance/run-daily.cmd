@echo off
rem Windows のタスクスケジューラから毎日呼び出す用。Binance Japan の残高を Telegram に送る。
cd /d "%~dp0.."
call npm run binance:send >> private\binance-task.log 2>&1

@echo off
rem Windows のタスクスケジューラから毎日呼び出す用。Binance Japan の残高を Telegram に送る。
rem 実行結果は private\binance-task.log に残る（GitHub には上がらない）。
cd /d "%~dp0.."
if not exist private mkdir private
echo ==== %date% %time% >> private\binance-task.log
call npm run binance:send >> private\binance-task.log 2>&1

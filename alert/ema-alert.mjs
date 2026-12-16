// EMA20/50 クロスのアラート（売買はしません。サインが出たら知らせるだけ）
//
// - 価格データ: Binance の公開マーケットデータ（data-api.binance.vision）。APIキー不要
// - 判定: 確定した15分足で EMA20 が EMA50 を上抜け（ゴールデンクロス）/ 下抜け（デッドクロス）
// - 通知: 画面表示＋音、Windows のデスクトップ通知、（設定すれば）Discord
// - 記録: logs/alerts.csv
//
// 使い方:
//   npm run alert             … 起動して15分ごとに監視（止めるときは Ctrl + C）
//   npm run alert:test        … 通知が届くかのテスト（1回鳴らして終了）
//   npm run alert:once        … 1回だけチェックして終了
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closedCandles, detectCross, ema } from './ema.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALERT_LOG = join(ROOT, 'logs', 'alerts.csv');
const STATE_FILE = join(ROOT, 'alert', '.state.json'); // 同じサインを二重に通知しないための記憶（GitHubには上げない）
const API = 'https://data-api.binance.vision/api/v3/klines';

const SYMBOLS = (process.env.ALERT_SYMBOLS || 'CAKEUSDT,BNBUSDT,BTCUSDT,NEARUSDT,ARBUSDT')
  .split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const INTERVAL = process.env.ALERT_INTERVAL || '15m';
const FAST = Number(process.env.ALERT_FAST || 20);
const SLOW = Number(process.env.ALERT_SLOW || 50);
const DISCORD = (process.env.DISCORD_WEBHOOK_URL || '').trim();
const DESKTOP = (process.env.DESKTOP_NOTIFY || 'true').toLowerCase() !== 'false';
const INTERVAL_MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '4h': 144e5 }[INTERVAL];
if (!INTERVAL_MS) throw new Error(`ALERT_INTERVAL は 1m/5m/15m/30m/1h/4h のどれかにしてください（今: ${INTERVAL}）`);

const LABEL = { GOLDEN: '🟢 ゴールデンクロス（買いサイン）', DEAD: '🔴 デッドクロス（売りサイン）' };
const fmt = (n) => (n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n.toPrecision(4));
const jst = (ms) => new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });

function loadState() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function fetchKlines(symbol) {
  const url = `${API}?symbol=${encodeURIComponent(symbol)}&interval=${INTERVAL}&limit=300`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${symbol}: HTTP ${res.status} ${body.slice(0, 120)}`);
  }
  return res.json();
}

// ---------- 通知 ----------
function beep() {
  process.stdout.write('\x07');
}

// Windows のデスクトップ通知（Windows PowerShell 5.1 の機能を使う。文字は環境変数で渡すので安全）
function desktopNotify(title, body) {
  if (!DESKTOP || process.platform !== 'win32') return;
  const script = `
$ErrorActionPreference = 'Stop'
try {
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  $x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
  $t = $x.GetElementsByTagName('text')
  [void]$t.Item(0).AppendChild($x.CreateTextNode($env:ALERT_TITLE))
  [void]$t.Item(1).AppendChild($x.CreateTextNode($env:ALERT_BODY))
  $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))
} catch { }
[System.Media.SystemSounds]::Exclamation.Play()
Start-Sleep -Milliseconds 800`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, ALERT_TITLE: title, ALERT_BODY: body },
    stdio: 'ignore',
    windowsHide: true,
  });
  child.on('error', () => {}); // 通知に失敗しても監視は止めない
}

async function discordNotify(text) {
  if (!DISCORD) return;
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(DISCORD)) {
    console.log('  （DISCORD_WEBHOOK_URL の形式が違うので Discord には送りませんでした）');
    return;
  }
  try {
    const res = await fetch(DISCORD, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) console.log(`  （Discord への送信に失敗: HTTP ${res.status}）`);
  } catch (e) {
    console.log(`  （Discord への送信に失敗: ${e.message}）`);
  }
}

async function notify(title, body) {
  beep();
  desktopNotify(title, body);
  await discordNotify(`**${title}**\n${body}`);
}

function logAlert(row) {
  if (!existsSync(ALERT_LOG)) {
    writeFileSync(ALERT_LOG, 'timestamp_utc,symbol,interval,signal,candle_open_utc,close,ema_fast,ema_slow\n');
  }
  appendFileSync(ALERT_LOG, [
    new Date().toISOString(), row.symbol, INTERVAL, row.signal,
    new Date(row.openTime).toISOString(), row.close, row.fast, row.slow,
  ].join(',') + '\n');
}

// ---------- 1回分のチェック ----------
async function checkAll(state, { quietStart = false } = {}) {
  const now = Date.now();
  console.log(`\n[${jst(now)}] チェック（${INTERVAL}足・EMA${FAST}/${SLOW}）`);
  for (const symbol of SYMBOLS) {
    try {
      const candles = closedCandles(await fetchKlines(symbol), now);
      const closes = candles.map((c) => c.close);
      const f = ema(closes, FAST);
      const s = ema(closes, SLOW);
      const last = candles[candles.length - 1];
      const fLast = f[f.length - 1];
      const sLast = s[s.length - 1];
      if (fLast === null || sLast === null) {
        console.log(`  ${symbol.padEnd(9)} データ不足`);
        continue;
      }
      const signal = detectCross(f, s);
      const trend = fLast > sLast ? '上向き（EMA20 > EMA50）' : '下向き（EMA20 < EMA50）';
      console.log(`  ${symbol.padEnd(9)} 終値 ${fmt(last.close).padStart(10)}  ${trend}${signal ? '  ← ' + LABEL[signal] : ''}`);

      const key = `${symbol}:${INTERVAL}`;
      if (signal && state[key] !== last.openTime) {
        state[key] = last.openTime;
        saveState(state);
        if (quietStart) continue; // 起動直後の足は記録だけ（古いサインで鳴らさない）
        const title = `${symbol} ${LABEL[signal]}`;
        const body = `${INTERVAL}足 ${jst(last.openTime)}〜 終値 ${fmt(last.close)} USDT / EMA${FAST} ${fmt(fLast)} ・ EMA${SLOW} ${fmt(sLast)}`;
        await notify(title, body);
        logAlert({ symbol, signal, openTime: last.openTime, close: last.close, fast: fLast, slow: sLast });
      }
    } catch (e) {
      console.log(`  ${symbol.padEnd(9)} 取得失敗: ${e.message}`);
    }
  }
}

// 次の足が確定した少しあと（+10秒）まで待つ
function msUntilNextCandle() {
  const now = Date.now();
  return INTERVAL_MS - (now % INTERVAL_MS) + 10_000;
}

async function main() {
  const args = process.argv.slice(2);
  console.log('EMAクロス アラート（売買はしません。判断はご自身で）');
  console.log(`銘柄: ${SYMBOLS.join(', ')}`);
  console.log(`通知: 画面＋音${DESKTOP && process.platform === 'win32' ? '、デスクトップ通知' : ''}${DISCORD ? '、Discord' : ''}`);

  if (args.includes('--test-notify')) {
    await notify('テスト通知', 'アラートツールからの通知が届くかの確認です。');
    console.log('テスト通知を送りました。');
    return;
  }

  const state = loadState();
  // 起動直後に「すでに出ていたサイン」で鳴らないよう、最初の1回は記録だけ
  await checkAll(state, { quietStart: !args.includes('--once') });
  if (args.includes('--once')) return;

  console.log('\n監視中です。止めるときは Ctrl + C を押してください。');
  for (;;) {
    await new Promise((r) => setTimeout(r, msUntilNextCandle()));
    await checkAll(state);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`[停止] ${e.message}`);
    process.exit(1);
  });
}

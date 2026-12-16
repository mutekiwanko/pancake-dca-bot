// EMA20/50 クロスのアラート（売買はしません。サインが出たら知らせるだけ）
//
// - 価格データ: Binance の公開マーケットデータ（data-api.binance.vision）。APIキー不要
// - 判定: 確定した足で EMA20 が EMA50 を上抜け（ゴールデンクロス）/ 下抜け（デッドクロス）
// - 通知: 画面表示＋音、Windows のデスクトップ通知、Telegram、Discord（設定したものだけ）
// - 記録: logs/alerts.csv（同じサインを二重に通知しないための記録も兼ねる）
//
// 使い方:
//   npm run alert             … パソコンで監視（15分ごと。止めるときは Ctrl + C）
//   npm run alert:test        … 通知が届くかのテスト（1回送って終了）
//   npm run alert:once        … 1回だけチェックして終了
//   node alert/ema-alert.mjs --ci … GitHub Actions 用（1回チェック。実行の遅れに備えて直近1時間の足も見返す）
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closedCandles, detectCross, ema } from './ema.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALERT_LOG = join(ROOT, 'logs', 'alerts.csv');
const API = 'https://data-api.binance.vision/api/v3/klines';

const SYMBOLS = (process.env.ALERT_SYMBOLS || 'CAKEUSDT,BNBUSDT,BTCUSDT,NEARUSDT,ARBUSDT,XRPUSDT,ZECUSDT,LTCUSDT,ADAUSDT')
  .split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const INTERVAL = process.env.ALERT_INTERVAL || '15m';
const FAST = Number(process.env.ALERT_FAST || 20);
const SLOW = Number(process.env.ALERT_SLOW || 50);
const DISCORD = (process.env.DISCORD_WEBHOOK_URL || '').trim();
const TG_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TG_CHAT = (process.env.TELEGRAM_CHAT_ID || '').trim();
// 通知するサインの種類（既定は買いサインのみ。売りサインも欲しいときは GOLDEN,DEAD）
const SIGNALS = (process.env.ALERT_SIGNALS || 'GOLDEN').split(',').map((s) => s.trim().toUpperCase());
const DESKTOP = (process.env.DESKTOP_NOTIFY || 'true').toLowerCase() !== 'false';
const INTERVAL_MS = { '1m': 6e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '4h': 144e5 }[INTERVAL];
if (!INTERVAL_MS) throw new Error(`ALERT_INTERVAL は 1m/5m/15m/30m/1h/4h のどれかにしてください（今: ${INTERVAL}）`);

const LABEL = { GOLDEN: '🟢 ゴールデンクロス（買いサイン）', DEAD: '🔴 デッドクロス（売りサイン）' };
const fmt = (n) => (n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n.toPrecision(4));
const jst = (ms) => new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false });
const keyOf = (symbol, openTime) => `${symbol}|${INTERVAL}|${new Date(openTime).toISOString()}`;

// これまでに通知したサイン（alerts.csv から読む）
function loadSent() {
  const sent = new Set();
  if (!existsSync(ALERT_LOG)) return sent;
  for (const line of readFileSync(ALERT_LOG, 'utf8').split(/\r?\n/).slice(1)) {
    const c = line.split(',');
    if (c.length >= 5) sent.add(`${c[1]}|${c[2]}|${c[4]}`);
  }
  return sent;
}

async function fetchKlines(symbol) {
  const url = `${API}?symbol=${encodeURIComponent(symbol)}&interval=${INTERVAL}&limit=300`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${body.slice(0, 120)}`);
  }
  return res.json();
}

// ---------- 通知 ----------
function desktopNotify(title, body) {
  if (!DESKTOP || process.platform !== 'win32') return;
  process.stdout.write('\x07');
  // Windows PowerShell 5.1 のデスクトップ通知。文字は環境変数で渡すので、内容がコマンドとして実行されることはない
  const script = `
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

export async function telegramNotify(text, token = TG_TOKEN, chatId = TG_CHAT) {
  if (!token || !chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      // エラー表示にトークンが混ざらないよう、ステータスだけ出す
      console.log(`  （Telegram への送信に失敗: HTTP ${res.status}）`);
      return false;
    }
    return true;
  } catch {
    console.log('  （Telegram への送信に失敗: 通信エラー）');
    return false;
  }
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
  } catch {
    console.log('  （Discord への送信に失敗: 通信エラー）');
  }
}

async function notify(title, body) {
  desktopNotify(title, body);
  await telegramNotify(`${title}\n${body}`);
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
// lookback: 直近の何本の確定足までクロスを見返すか（CI は実行の遅れに備えて多めに見る）
// silent: true なら通知せず「通知済み」として覚えるだけ（パソコン版の起動直後に古いサインで鳴らさないため）
async function checkAll(sent, { lookback = 1, silent = false } = {}) {
  const now = Date.now();
  console.log(`\n[${jst(now)}] チェック（${INTERVAL}足・EMA${FAST}/${SLOW}）`);
  let alerts = 0;
  for (const symbol of SYMBOLS) {
    try {
      const candles = closedCandles(await fetchKlines(symbol), now);
      const closes = candles.map((c) => c.close);
      const f = ema(closes, FAST);
      const s = ema(closes, SLOW);
      const n = candles.length;
      if (f[n - 1] === null || s[n - 1] === null) {
        console.log(`  ${symbol.padEnd(9)} データ不足`);
        continue;
      }
      const trend = f[n - 1] > s[n - 1] ? '上向き（EMA20 > EMA50）' : '下向き（EMA20 < EMA50）';
      console.log(`  ${symbol.padEnd(9)} 終値 ${fmt(closes[n - 1]).padStart(10)}  ${trend}`);

      for (let i = Math.max(SLOW, n - lookback); i < n; i++) {
        const signal = detectCross(f.slice(0, i + 1), s.slice(0, i + 1));
        if (!signal || !SIGNALS.includes(signal)) continue;
        const c = candles[i];
        const key = keyOf(symbol, c.openTime);
        if (sent.has(key)) continue;
        sent.add(key);
        if (silent) continue;
        const title = `${symbol} ${LABEL[signal]}`;
        const body = `${INTERVAL}足 ${jst(c.openTime)}〜 終値 ${fmt(c.close)} USDT\nEMA${FAST} ${fmt(f[i])} ・ EMA${SLOW} ${fmt(s[i])}`;
        console.log(`    → ${title}`);
        await notify(title, body);
        logAlert({ symbol, signal, openTime: c.openTime, close: c.close, fast: f[i], slow: s[i] });
        alerts++;
      }
    } catch (e) {
      console.log(`  ${symbol.padEnd(9)} 取得失敗: ${e.message}`);
    }
  }
  return alerts;
}

function msUntilNextCandle() {
  return INTERVAL_MS - (Date.now() % INTERVAL_MS) + 10_000; // 次の足が確定した10秒後
}

async function main() {
  const args = process.argv.slice(2);
  const ci = args.includes('--ci');
  console.log('EMAクロス アラート（売買はしません。判断はご自身で）');
  console.log(`銘柄: ${SYMBOLS.join(', ')}`);
  console.log(`サイン: ${SIGNALS.map((x) => (x === 'GOLDEN' ? '買い（ゴールデンクロス）' : x === 'DEAD' ? '売り（デッドクロス）' : x)).join('、')}`);
  const routes = [
    !ci && DESKTOP && process.platform === 'win32' ? 'デスクトップ通知' : null,
    TG_TOKEN && TG_CHAT ? 'Telegram' : null,
    DISCORD ? 'Discord' : null,
  ].filter(Boolean);
  console.log(`通知: 画面表示${routes.length ? '、' + routes.join('、') : ''}`);

  if (args.includes('--test-notify')) {
    await notify('テスト通知', 'EMAクロス アラートからの通知が届くかの確認です。');
    console.log('テスト通知を送りました。');
    return;
  }

  const sent = loadSent();
  if (ci) {
    if (!(TG_TOKEN && TG_CHAT) && !DISCORD) {
      // 通知先がないまま記録だけ進むとサインを取りこぼすので、何もせずに終わる
      console.log('\n通知先（TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID）が未設定のため、チェックを省略しました。');
      return;
    }
    // GitHub Actions: 実行が遅れたり飛んだりしても取りこぼさないよう、直近6時間ぶんの足を見返す
    // （同じサインは alerts.csv で二重に通知しない）
    const n = await checkAll(sent, { lookback: Math.max(2, Math.round((6 * 36e5) / INTERVAL_MS)) });
    console.log(`\n通知 ${n} 件`);
    return;
  }
  if (args.includes('--once')) {
    await checkAll(sent);
    return;
  }

  // パソコンで常駐: 起動直後の古いサインでは鳴らさない
  await checkAll(sent, { silent: true });
  console.log('\n監視中です。止めるときは Ctrl + C を押してください。');
  for (;;) {
    await new Promise((r) => setTimeout(r, msUntilNextCandle()));
    await checkAll(sent);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`[停止] ${e.message}`);
    process.exit(1);
  });
}

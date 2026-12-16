// Binance Japan の残高を読み取り専用APIキーで取得して、Telegram に送る（あなたのパソコンで動かす）
//
// なぜパソコンで？
//   Binance の口座用API（api.binance.com）は、アメリカなど一部の地域のサーバーからは使えません。
//   GitHub Actions のサーバーはアメリカにあるため、口座の残高はパソコン（日本）から読みます。
//
// 安全のための決まりごと:
//   - キーは .env.binance にだけ置く（GitHubには上がらない）。画面にもログにも出さない
//   - キーに「売買」や「出金」の権限が付いていたら、使わずに止まる（読み取り専用のキーだけを使う）
//   - 残高は GitHub には記録しない（公開リポジトリのため）。記録は private/ フォルダ（GitHubに上がらない）だけ
//
// 使い方:
//   npm run binance          … 残高を画面に表示するだけ
//   npm run binance:send     … 残高を Telegram に送り、private/binance-daily.csv に記録
import { createHmac } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { telegramNotify } from '../alert/ema-alert.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.BINANCE_API_BASE || 'https://api.binance.com').replace(/\/$/, '');
const KEY = (process.env.BINANCE_API_KEY || '').trim();
const SECRET = (process.env.BINANCE_API_SECRET || '').trim();
const SEND = process.argv.includes('--send');

class StopError extends Error {}
const fail = (m) => { throw new StopError(m); };

export function sign(query, secret) {
  return createHmac('sha256', secret).update(query).digest('hex');
}

async function signedGet(path, params = {}) {
  const query = new URLSearchParams({ ...params, recvWindow: '10000', timestamp: String(Date.now()) }).toString();
  const url = `${BASE}${path}?${query}&signature=${sign(query, SECRET)}`;
  const res = await fetch(url, { headers: { 'X-MBX-APIKEY': KEY }, signal: AbortSignal.timeout(15000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 451) fail('この場所（国・地域）からは Binance の口座APIを使えません。日本のパソコンで実行してください');
    // Binance のエラーメッセージにキーは含まれないので、そのまま表示してよい
    fail(`${path} に失敗（HTTP ${res.status}）: ${body.msg || '不明なエラー'}`);
  }
  return body;
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// キーの権限を確認。読み取り以外が付いていたら止める
async function checkReadOnly() {
  let r;
  try {
    r = await signedGet('/sapi/v1/account/apiRestrictions');
  } catch (e) {
    // 地域の制限やキーの間違いは止める。権限確認の窓口自体がない場合（404）だけ先に進む
    if (!(e instanceof StopError) || !/HTTP 404/.test(e.message)) throw e;
    console.log('（キーの権限を確認できませんでした。読み取り専用で作ったことを確認してください）');
    return;
  }
  const danger = Object.entries(r).filter(([k, v]) => v === true && k.startsWith('enable') && k !== 'enableReading');
  if (danger.length) {
    fail(`このAPIキーには読み取り以外の権限（${danger.map(([k]) => k).join(', ')}）が付いています。安全のため使いません。読み取り専用のキーを作り直してください`);
  }
  console.log('キーの権限: 読み取り専用 ✅');
}

async function main() {
  if (!KEY || !SECRET) fail('.env.binance に BINANCE_API_KEY と BINANCE_API_SECRET を入れてください');
  await checkReadOnly();

  const account = await signedGet('/api/v3/account', { omitZeroBalances: 'true' });
  const holdings = (account.balances || [])
    .map((b) => ({ asset: b.asset, amount: Number(b.free) + Number(b.locked) }))
    .filter((b) => b.amount > 0);

  // 価格（USDT建て・公開データ）とドル円
  const priced = holdings.filter((h) => !['JPY', 'USDT', 'USDC'].includes(h.asset));
  const symbols = priced.map((h) => `${h.asset}USDT`);
  const prices = {};
  if (symbols.length) {
    // 1銘柄ずつ聞く（Binance Japan にあって本家にないペアが混ざっても、ほかの銘柄は表示できるように）
    await Promise.all(symbols.map(async (s) => {
      try {
        const t = await getJson(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${s}`);
        prices[s.replace(/USDT$/, '')] = { usd: Number(t.lastPrice), change: Number(t.priceChangePercent) };
      } catch { /* 価格が取れない銘柄は数量だけ表示 */ }
    }));
  }
  let fx = null;
  try {
    fx = Number((await getJson('https://open.er-api.com/v6/latest/USD')).rates?.JPY) || null;
  } catch { /* 円換算なしで続ける */ }

  const rows = holdings.map((h) => {
    let jpy = null;
    if (h.asset === 'JPY') jpy = h.amount;
    else if (['USDT', 'USDC'].includes(h.asset) && fx) jpy = h.amount * fx;
    else if (prices[h.asset] && fx) jpy = h.amount * prices[h.asset].usd * fx;
    return { ...h, jpy, change: prices[h.asset]?.change ?? null };
  }).sort((a, b) => (b.jpy ?? -1) - (a.jpy ?? -1));

  const total = rows.reduce((a, r) => a + (r.jpy ?? 0), 0);
  const yen = (n) => `${Math.round(n).toLocaleString('ja-JP')}円`;
  const now = new Date(Date.now() + 9 * 36e5);
  const lines = [`🏦 Binance Japan 残高 ${now.getUTCMonth() + 1}/${now.getUTCDate()} ${now.getUTCHours()}:${String(now.getUTCMinutes()).padStart(2, '0')}`, ''];
  for (const r of rows) {
    const share = r.jpy !== null && total > 0 ? `${((r.jpy / total) * 100).toFixed(1)}%` : '—';
    const ch = r.change !== null ? `  24h ${r.change >= 0 ? '+' : ''}${r.change.toFixed(1)}%` : '';
    lines.push(`${r.asset.padEnd(5)} ${r.amount.toPrecision(6)}  ${r.jpy !== null ? `約${yen(r.jpy)}` : '（円換算なし）'}  配分 ${share}${ch}`);
  }
  lines.push('', `合計 約${yen(total)}${fx ? `（ドル円 ${fx.toFixed(2)}）` : ''}`);
  const text = lines.join('\n');
  console.log(`\n${text}\n`);

  if (!SEND) return;
  const dir = join(ROOT, 'private'); // .gitignore 済み（GitHubには上がらない）
  mkdirSync(dir, { recursive: true });
  const csv = join(dir, 'binance-daily.csv');
  if (!existsSync(csv)) writeFileSync(csv, 'timestamp_utc,asset,amount,value_jpy\n');
  const ts = new Date().toISOString();
  for (const r of rows) appendFileSync(csv, `${ts},${r.asset},${r.amount},${r.jpy !== null ? Math.round(r.jpy) : ''}\n`);
  const ok = await telegramNotify(text);
  console.log(ok ? 'Telegram に送りました。' : 'Telegram に送れませんでした（.env.binance の TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID を確認）');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`\n[停止] ${e.message}\n`);
    process.exit(1);
  });
}

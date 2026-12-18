// 積立日記レポート（日報・週報）
//
//   node report/report.mjs --daily   … 日報: Telegram に送信し、logs/daily.csv に1行記録
//   node report/report.mjs --weekly  … 週報: docs/weekly/YYYY-MM-DD.md（ブログ記事の下書き）を作り、Telegram に知らせる
//   --dry を付けると、送信も保存もせずに画面に表示するだけ
//
// データの出どころ（どれもAPIキー不要）:
//   価格と変化率 … Binance 公開マーケットデータ（data-api.binance.vision）
//   ドル円       … ExchangeRate-API の無料版（open.er-api.com、1日1回更新）
//   保有量       … BNB Smart Chain 上のボット用ウォレット（公開情報。秘密鍵は使わない）
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, erc20Abi, formatUnits, getAddress, http, parseAbi } from 'viem';
import { bsc } from 'viem/chains';
import { NETWORKS } from '../bot/tokens.mjs';
import { telegramNotify } from '../alert/ema-alert.mjs';
import { activePools } from './syrup-watch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://mutekiwanko.github.io/pancake-dca-bot';
const WATCH = (process.env.REPORT_SYMBOLS || process.env.ALERT_SYMBOLS || 'CAKEUSDT,BNBUSDT,BTCUSDT,NEARUSDT,ARBUSDT,XRPUSDT,ZECUSDT,LTCUSDT,ADAUSDT')
  .split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const WALLET = (process.env.REPORT_WALLET || '').trim();
const RPC = (process.env.REPORT_RPC_URL || '').trim() || NETWORKS.bsc.defaultRpc;
const args = process.argv.slice(2);
const DRY = args.includes('--dry');

// ---------- 日付（日本時間） ----------
const nowJst = () => new Date(Date.now() + 9 * 36e5); // getUTC* で日本時間の値を読むためのずらし
const ymd = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const md = (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${'日月火水木金土'[d.getUTCDay()]}）`;

// ---------- 表示用 ----------
const pct = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const arrow = (v) => (v >= 3 ? '🚀' : v > 0 ? '📈' : v <= -3 ? '🧊' : v < 0 ? '📉' : '➖');
const usd = (n) => (n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n.toPrecision(4));
const yen = (n) => (n >= 10000 ? `${(n / 10000).toFixed(2)}万円` : `${Math.round(n).toLocaleString('ja-JP')}円`);
const name = (s) => s.replace(/USDT$/, '');

// ---------- データ取得 ----------
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url.split('?')[0]}`);
  return res.json();
}

async function tickers(windowParam) {
  const q = `symbols=${encodeURIComponent(JSON.stringify(WATCH))}`;
  const url = windowParam
    ? `https://data-api.binance.vision/api/v3/ticker?${q}&windowSize=${windowParam}`
    : `https://data-api.binance.vision/api/v3/ticker/24hr?${q}`;
  const rows = await getJson(url);
  return Object.fromEntries(rows.map((r) => [r.symbol, { price: Number(r.lastPrice), change: Number(r.priceChangePercent) }]));
}

async function usdJpy() {
  try {
    const d = await getJson('https://open.er-api.com/v6/latest/USD');
    return Number(d.rates?.JPY) || null;
  } catch {
    return null; // ドル円が取れなくても、ドル建てでレポートは出す
  }
}

async function walletBalances() {
  if (!WALLET) return null;
  try {
    const client = createPublicClient({ chain: bsc, transport: http(RPC) });
    const owner = getAddress(WALLET);
    const CAKE = getAddress(NETWORKS.bsc.tokens.CAKE);
    const PAIR = getAddress(NETWORKS.bsc.v2Pairs['CAKE-BNB']);
    const pairAbi = parseAbi(['function getReserves() view returns (uint112, uint112, uint32)', 'function token0() view returns (address)', 'function totalSupply() view returns (uint256)']);
    const [bnb, cake, lp, reserves, token0, supply] = await Promise.all([
      client.getBalance({ address: owner }),
      client.readContract({ address: CAKE, abi: erc20Abi, functionName: 'balanceOf', args: [owner] }),
      client.readContract({ address: PAIR, abi: erc20Abi, functionName: 'balanceOf', args: [owner] }),
      client.readContract({ address: PAIR, abi: pairAbi, functionName: 'getReserves' }),
      client.readContract({ address: PAIR, abi: pairAbi, functionName: 'token0' }),
      client.readContract({ address: PAIR, abi: pairAbi, functionName: 'totalSupply' }),
    ]);
    // LP として預けている分の中身（CAKE と BNB）
    const cakeIs0 = getAddress(token0) === CAKE;
    const lpCake = supply ? (lp * (cakeIs0 ? reserves[0] : reserves[1])) / supply : 0n;
    const lpBnb = supply ? (lp * (cakeIs0 ? reserves[1] : reserves[0])) / supply : 0n;
    return {
      bnb: Number(formatUnits(bnb, 18)), cake: Number(formatUnits(cake, 18)),
      lpCake: Number(formatUnits(lpCake, 18)), lpBnb: Number(formatUnits(lpBnb, 18)),
    };
  } catch (e) {
    console.log(`（ウォレット残高の取得に失敗: ${e.shortMessage || e.message}）`);
    return null;
  }
}

// 本番の積立記録（logs/trades.csv の mode=live）
function liveTrades() {
  const p = join(ROOT, 'logs', 'trades.csv');
  if (!existsSync(p)) return [];
  const [head, ...lines] = readFileSync(p, 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i], v])))
    .filter((r) => r.mode === 'live' && r.network === 'bsc' && r.note !== 'REVERTED');
}

// ブログのトップに出す「今の積立状況」（docs/_data/status.json）
export function writeStatus(extra = {}) {
  const trades = liveTrades();
  const status = {
    updated_jst: ymd(new Date()),
    buys: trades.length,
    bnb_in: Number(trades.reduce((a, r) => a + Number(r.amount_in), 0).toFixed(4)),
    cake_out: Number(trades.reduce((a, r) => a + Number(r.actual_out || 0), 0).toFixed(4)),
    first_buy: trades[0]?.timestamp_utc?.slice(0, 10) ?? null,
    ...extra,
  };
  const dir = join(ROOT, 'docs', '_data');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status, null, 2) + '\n');
  return status;
}

// 期間内に通知した買いサイン（logs/alerts.csv）
function signalsSince(sinceMs) {
  const p = join(ROOT, 'logs', 'alerts.csv');
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8').trim().split(/\r?\n/).slice(1)
    .map((l) => l.split(','))
    .filter((c) => c[3] === 'GOLDEN' && Date.parse(c[4]) >= sinceMs)
    .map((c) => ({ symbol: name(c[1]), at: new Date(Date.parse(c[4]) + 9 * 36e5) }));
}

// ---------- 日報 ----------
async function daily() {
  // 同じ日に二重に送らない（定期実行と外部からの起動が重なったとき用）
  const csvPath = join(ROOT, 'logs', 'daily.csv');
  if (!DRY && !args.includes('--force') && existsSync(csvPath) && readFileSync(csvPath, 'utf8').includes(`\n${ymd(nowJst())},`)) {
    console.log('今日の日報は送信済みなので、何もしません。');
    return;
  }
  const [d24, d7, fx, bal] = await Promise.all([tickers(null), tickers('7d'), usdJpy(), walletBalances()]);
  const today = nowJst();
  const cake = d24.CAKEUSDT;
  const bnb = d24.BNBUSDT;
  const lines = [`📊 無敵わんこの積立日記 ${md(today)}`, ''];

  for (const [sym, label] of [['CAKEUSDT', 'CAKE'], ['BNBUSDT', 'BNB']]) {
    const t = d24[sym];
    if (!t) continue;
    const jp = fx ? `（約${yen(t.price * fx)}）` : '';
    lines.push(`${arrow(t.change)} ${label} ${usd(t.price)}ドル${jp}  24h ${pct(t.change)} ／ 7日 ${pct(d7[sym]?.change ?? 0)}`);
  }

  let valueJpy = null;
  if (bal && cake && bnb) {
    const lpUsd = bal.lpCake * cake.price + bal.lpBnb * bnb.price;
    const vUsd = bal.cake * cake.price + bal.bnb * bnb.price + lpUsd;
    valueJpy = fx ? vUsd * fx : null;
    lines.push('', '👛 ボット用ウォレット');
    lines.push(`  CAKE ${bal.cake.toFixed(4)}${fx ? `（約${yen(bal.cake * cake.price * fx)}）` : ''}`);
    lines.push(`  BNB ${bal.bnb.toFixed(5)}${fx ? `（約${yen(bal.bnb * bnb.price * fx)}）` : ''}`);
    if (lpUsd > 0) lines.push(`  🌊 LP預け入れ中 CAKE ${bal.lpCake.toFixed(4)} + BNB ${bal.lpBnb.toFixed(5)}${fx ? `（約${yen(lpUsd * fx)}）` : ''}`);
    if (valueJpy !== null) lines.push(`  合計 約${yen(valueJpy)}`);
  }

  const trades = liveTrades();
  if (trades.length) {
    const inBnb = trades.reduce((a, r) => a + Number(r.amount_in), 0);
    const outCake = trades.reduce((a, r) => a + Number(r.actual_out || 0), 0);
    lines.push('', `🐷 積立累計 ${trades.length}回：${inBnb.toFixed(4)} BNB → ${outCake.toFixed(4)} CAKE`);
  }

  const others = WATCH.filter((s) => !['CAKEUSDT', 'BNBUSDT'].includes(s) && d24[s])
    .map((s) => `${name(s)} ${pct(d24[s].change)}`);
  if (others.length) lines.push('', `👀 ウォッチ銘柄 24h：${others.join(' / ')}`);

  const sig = signalsSince(Date.now() - 864e5);
  if (sig.length) {
    lines.push(`🟢 この24時間の買いサイン：${sig.map((x) => `${x.symbol}(${x.at.getUTCHours()}:${String(x.at.getUTCMinutes()).padStart(2, '0')})`).join('、')}`);
  }

  try {
    const pools = (await activePools()).filter((p) => p.stakingIsCake);
    lines.push(`🍯 Syrup Pool（CAKEを預ける）: ${pools.length}件${pools.length ? `（報酬: ${pools.map((p) => p.earning).join('、')}）` : ''}`);
  } catch { /* 取れなくても日報は出す */ }

  // そのまま X などに貼れる短い文
  const post = cake
    ? `#積立日記 ${md(today)}\nCAKE ${usd(cake.price)}ドル（24h ${pct(cake.change)}）${valueJpy !== null ? `\n積立中のウォレット 約${yen(valueJpy)}` : ''}\nPancakeSwapで毎月5,000円をボットで積立中🐶\n${SITE}/`
    : null;
  if (post) lines.push('', '—— 投稿用 ——', post);
  if (fx) lines.push('', `（ドル円 ${fx.toFixed(2)}・Rates By Exchange Rate API）`);

  const text = lines.join('\n');
  console.log(text);
  if (DRY) return;

  const csv = join(ROOT, 'logs', 'daily.csv');
  if (!existsSync(csv)) writeFileSync(csv, 'date_jst,cake_usd,bnb_usd,usdjpy,wallet_cake,wallet_bnb,value_jpy\n');
  appendFileSync(csv, [ymd(today), cake?.price ?? '', bnb?.price ?? '', fx ?? '', bal ? bal.cake + bal.lpCake : '', bal ? bal.bnb + bal.lpBnb : '', valueJpy !== null ? Math.round(valueJpy) : ''].join(',') + '\n');
  writeStatus({ cake_usd: cake?.price ?? null });
  await telegramNotify(text);
}

// ---------- 週報（ブログ記事の下書き） ----------
async function weekly() {
  const [d7, fx, bal] = await Promise.all([tickers('7d'), usdJpy(), walletBalances()]);
  const today = nowJst();
  const date = ymd(today);
  const start = new Date(today.getTime() - 6 * 864e5);
  const rows = WATCH.filter((s) => d7[s]).sort((a, b) => d7[b].change - d7[a].change);
  const sig = signalsSince(Date.now() - 7 * 864e5);
  const trades = liveTrades();
  const weekTrades = trades.filter((r) => Date.parse(r.timestamp_utc) >= Date.now() - 7 * 864e5);
  const cake = d7.CAKEUSDT;
  const bnb = d7.BNBUSDT;

  const md2 = [];
  md2.push('---', `title: "【仮想通貨】週刊 積立日記 ${md(start)}〜${md(today)}"`, `date: ${date}`, 'author: 無敵わんこ', 'layout: default', 'category: 積立日記', `description: "${md(start)}〜${md(today)}のCAKE・BNBの値動き、積立、LPの成績をまとめた週報です。"`, '---', '');
  md2.push(`# 【仮想通貨】週刊 積立日記 ${md(start)}〜${md(today)}`, '');
  md2.push('> ※個人の実験記録です。投資の勧誘や助言ではありません。', '');
  md2.push('## 今週のCAKEとBNB', '');
  md2.push('| 銘柄 | 価格（ドル） | 円換算 | 7日間の変化 |', '|---|---|---|---|');
  for (const [sym, label] of [['CAKEUSDT', 'CAKE'], ['BNBUSDT', 'BNB']]) {
    const t = d7[sym];
    if (t) md2.push(`| ${label} | ${usd(t.price)} | ${fx ? `約${yen(t.price * fx)}` : '—'} | ${arrow(t.change)} ${pct(t.change)} |`);
  }
  md2.push('');
  if (bal && cake && bnb) {
    const lpUsd = bal.lpCake * cake.price + bal.lpBnb * bnb.price;
    const vUsd = bal.cake * cake.price + bal.bnb * bnb.price + lpUsd;
    md2.push('## ボット用ウォレット', '');
    md2.push(`- CAKE：${bal.cake.toFixed(4)}`, `- BNB：${bal.bnb.toFixed(5)}（次の積立とガス代用）`);
    if (lpUsd > 0) md2.push(`- LP（CAKE-BNBプールに預け入れ中）：CAKE ${bal.lpCake.toFixed(4)} + BNB ${bal.lpBnb.toFixed(5)}（約${lpUsd.toFixed(2)}ドル）`);
    md2.push(`- 合計：約${vUsd.toFixed(2)}ドル${fx ? `（約${yen(vUsd * fx)}）` : ''}`, '');
  }
  md2.push('## 今週の積立', '');
  if (weekTrades.length) {
    for (const r of weekTrades) md2.push(`- ${r.timestamp_utc.slice(0, 10)}：${r.amount_in} BNB → ${Number(r.actual_out).toFixed(4)} CAKE（[取引](https://bscscan.com/tx/${r.tx_hash})）`);
  } else {
    md2.push('- 今週の積立はありませんでした');
  }
  md2.push(`- 累計：${trades.length}回`, '');
  md2.push('## ウォッチ銘柄の7日間', '');
  md2.push('| 銘柄 | 価格（ドル） | 7日間の変化 |', '|---|---|---|');
  for (const s of rows) md2.push(`| ${name(s)} | ${usd(d7[s].price)} | ${arrow(d7[s].change)} ${pct(d7[s].change)} |`);
  md2.push('');
  md2.push('## 今週の買いサイン（15分足 EMA20/50 ゴールデンクロス）', '');
  if (sig.length) {
    const count = {};
    for (const x of sig) count[x.symbol] = (count[x.symbol] || 0) + 1;
    md2.push(`合計 ${sig.length} 回：${Object.entries(count).map(([k, v]) => `${k} ${v}回`).join('、')}`);
  } else {
    md2.push('今週の買いサインはありませんでした。');
  }
  md2.push('', '## ひとこと', '', '<!-- ここに今週の感想を書く -->', '');
  md2.push('🐶 **毎日の積立日記は X で発信中**：[@super_neet_30](https://x.com/super_neet_30)　／　📝 **初心者向けのやさしい解説は Note で**：[note.com/superwanko](https://note.com/superwanko)', '');
  md2.push('---', '', `*データ：Binance 公開マーケットデータ、BNB Smart Chain 上のウォレット残高${fx ? `、ドル円 ${fx.toFixed(2)}（[Rates By Exchange Rate API](https://www.exchangerate-api.com)）` : ''}*`);

  const body = md2.join('\n') + '\n';
  if (DRY) {
    console.log(body);
    return;
  }
  const dir = join(ROOT, 'docs', 'weekly');
  mkdirSync(dir, { recursive: true });
  if (existsSync(join(dir, `${date}.md`)) && !args.includes('--force')) {
    console.log(`docs/weekly/${date}.md はもうあるので、作り直しません。`);
    return;
  }
  writeFileSync(join(dir, `${date}.md`), body);

  // 記事一覧（トップページ）は docs/weekly/ の中身から自動で作られるので、index.md は書き換えない
  console.log(`docs/weekly/${date}.md を作成しました`);
  await telegramNotify(`📝 週報の下書きができました（${md(start)}〜${md(today)}）\n「ひとこと」を書き足して公開しましょう。\n${SITE}/weekly/${date}.html`);
}

try {
  if (args.includes('--weekly')) await weekly();
  else await daily();
} catch (e) {
  console.error(`[停止] ${e.message}`);
  process.exit(1);
}

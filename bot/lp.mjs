// 流動性提供（LP）: CAKE と BNB を PancakeSwap V2 の CAKE-BNB プールに預ける／引き出す／成績を見る
//
// 使い方（設定は .env の秘密鍵と .env.mainnet の二重ロックをそのまま使う）:
//   npm run lp -- status                  … 今の預け入れ状況と「ただ持っていた場合」との比較（読み取りのみ）
//   npm run lp -- add --cake all          … 手持ちのCAKE全部と、同じ価値のBNBを預ける
//   npm run lp -- add --cake 1.0          … CAKE 1.0枚と、同じ価値のBNBを預ける
//   npm run lp -- remove --percent 100    … 預けた分を引き出す（100 = 全部）
//
// 安全のための決まりごと:
//   - 本番ネットワーク（bsc）だけ。DRY_RUN=true のあいだは見積もりだけで、何も送らない
//   - 実際に送るには DRY_RUN=false と CONFIRM_MAINNET=yes の両方が必要（積立ボットと同じ）
//   - ペアのアドレスは実行のたびにルーターのファクトリーから読み直し、許可リストと一致しなければ止まる
//   - approve は今回使う量だけ。1回に預けるBNBの上限（LP_MAX_BNB）と、ガス用のBNB予備を守る
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, getAddress, http, parseAbi, parseUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bsc } from 'viem/chains';
import { NETWORKS } from './tokens.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOG = join(ROOT, 'logs', 'lp.csv');
const NET = NETWORKS.bsc;
const ROUTER = getAddress(NET.v2Router);
const CAKE = getAddress(NET.tokens.CAKE);
const WBNB = getAddress(NET.tokens.WBNB);
const PAIR = getAddress(NET.v2Pairs['CAKE-BNB']);

const ROUTER_ABI = parseAbi([
  'function factory() view returns (address)',
  'function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity)',
  'function removeLiquidityETH(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) returns (uint256 amountToken, uint256 amountETH)',
]);
const FACTORY_ABI = parseAbi(['function getPair(address, address) view returns (address)']);
const PAIR_ABI = parseAbi([
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 ts)',
  'function token0() view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
]);

class StopError extends Error {}
const fail = (m) => { throw new StopError(m); };
const f = (v, d = 18, n = 6) => Number(formatUnits(v, d)).toFixed(n);

export function parseArgs(argv) {
  const [cmd = 'status', ...rest] = argv;
  const opt = {};
  for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
  if (!['status', 'add', 'remove'].includes(cmd)) fail(`使い方: status / add --cake <量|all> / remove --percent <1-100>（今: ${cmd}）`);
  if (cmd === 'add' && !opt.cake) fail('add には --cake <量|all> が必要です');
  if (cmd === 'remove') {
    const p = Number(opt.percent);
    if (!(p > 0 && p <= 100)) fail('remove には --percent 1〜100 を指定してください');
  }
  return { cmd, opt };
}

function config(env = process.env) {
  if ((env.NETWORK || '').trim() !== 'bsc') fail('LP は本番ネットワーク（NETWORK=bsc）専用です。npm run lp で .env.mainnet を読み込んでください');
  const dryRun = (env.DRY_RUN ?? 'true').trim().toLowerCase() !== 'false';
  if (!dryRun && env.CONFIRM_MAINNET !== 'yes') fail('実際に送るには CONFIRM_MAINNET=yes が必要です');
  const slippageBps = Number(env.SLIPPAGE_BPS ?? 50);
  if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > 300) fail('SLIPPAGE_BPS は 1〜300 にしてください');
  let pk = (env.PRIVATE_KEY || '').trim();
  if (pk && !pk.startsWith('0x')) pk = `0x${pk}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) fail('.env の PRIVATE_KEY が読めません（中身は表示しません）');
  return {
    dryRun,
    slippageBps,
    gasReserve: parseUnits(String(env.GAS_RESERVE_BNB ?? '0.0005'), 18),
    maxBnb: parseUnits(String(env.LP_MAX_BNB ?? '0.01'), 18),
    rpc: (env.RPC_URL || '').trim() || NET.defaultRpc,
    account: privateKeyToAccount(pk),
  };
}

async function usdPrices() {
  const q = encodeURIComponent(JSON.stringify(['CAKEUSDT', 'BNBUSDT']));
  try {
    const rows = await (await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbols=${q}`, { signal: AbortSignal.timeout(10000) })).json();
    const m = Object.fromEntries(rows.map((r) => [r.symbol, Number(r.price)]));
    return { cake: m.CAKEUSDT, bnb: m.BNBUSDT };
  } catch {
    return null;
  }
}

function readLog() {
  if (!existsSync(LOG)) return [];
  const [head, ...lines] = readFileSync(LOG, 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i], v])));
}
function writeLog(row) {
  if (!existsSync(LOG)) writeFileSync(LOG, 'timestamp_utc,action,cake,bnb,lp_tokens,cake_usd,bnb_usd,gas_bnb,tx_hash\n');
  appendFileSync(LOG, [new Date().toISOString(), row.action, row.cake, row.bnb, row.lp, row.cakeUsd ?? '', row.bnbUsd ?? '', row.gas, row.tx].join(',') + '\n');
}

async function main() {
  const { cmd, opt } = parseArgs(process.argv.slice(2));
  const cfg = config();
  const client = createPublicClient({ chain: bsc, transport: http(cfg.rpc) });
  const me = cfg.account.address;

  // ペアの確認（ルーター → ファクトリー → getPair）
  const factory = await client.readContract({ address: ROUTER, abi: ROUTER_ABI, functionName: 'factory' });
  const pairOnChain = await client.readContract({ address: factory, abi: FACTORY_ABI, functionName: 'getPair', args: [CAKE, WBNB] });
  if (getAddress(pairOnChain) !== PAIR) fail(`ペアのアドレスが許可リストと一致しません（チェーン上: ${pairOnChain}）`);

  const [reserves, token0, supply, myLp, myCake, myBnb, px] = await Promise.all([
    client.readContract({ address: PAIR, abi: PAIR_ABI, functionName: 'getReserves' }),
    client.readContract({ address: PAIR, abi: PAIR_ABI, functionName: 'token0' }),
    client.readContract({ address: PAIR, abi: PAIR_ABI, functionName: 'totalSupply' }),
    client.readContract({ address: PAIR, abi: PAIR_ABI, functionName: 'balanceOf', args: [me] }),
    client.readContract({ address: CAKE, abi: erc20Abi, functionName: 'balanceOf', args: [me] }),
    client.getBalance({ address: me }),
    usdPrices(),
  ]);
  const cakeIs0 = getAddress(token0) === CAKE;
  const rCake = cakeIs0 ? reserves[0] : reserves[1];
  const rBnb = cakeIs0 ? reserves[1] : reserves[0];
  const myPoolCake = supply ? (myLp * rCake) / supply : 0n;
  const myPoolBnb = supply ? (myLp * rBnb) / supply : 0n;

  console.log(`CAKE-BNB プール（PancakeSwap V2） ${PAIR}`);
  console.log(`  プール全体: ${f(rCake, 18, 0)} CAKE / ${f(rBnb, 18, 0)} BNB（1 CAKE = ${(Number(rBnb) / Number(rCake)).toFixed(6)} BNB）`);
  console.log(`ウォレット ${me}`);
  console.log(`  手持ち: CAKE ${f(myCake, 18, 4)} / BNB ${f(myBnb, 18, 5)}`);
  console.log(`  預け入れ中: LPトークン ${f(myLp, 18, 8)}（プールの ${supply ? ((Number(myLp) / Number(supply)) * 100).toExponential(2) : 0}%） = CAKE ${f(myPoolCake, 18, 4)} + BNB ${f(myPoolBnb, 18, 6)}`);

  if (cmd === 'status') {
    // 「預けた量をそのまま持っていた場合」と比べる（手数料の上乗せと、インパーマネントロスの両方を含んだ差）
    const log = readLog();
    let inCake = 0, inBnb = 0;
    for (const r of log) {
      const sign = r.action === 'add' ? 1 : r.action === 'remove' ? -1 : 0;
      inCake += sign * Number(r.cake); inBnb += sign * Number(r.bnb);
    }
    if (myLp > 0n && px && (inCake > 0 || inBnb > 0)) {
      const nowUsd = Number(formatUnits(myPoolCake, 18)) * px.cake + Number(formatUnits(myPoolBnb, 18)) * px.bnb;
      const holdUsd = inCake * px.cake + inBnb * px.bnb;
      const d = (nowUsd / holdUsd - 1) * 100;
      const diff = `${d >= 0.005 ? '+' : d <= -0.005 ? '' : '±'}${Math.abs(d) < 0.005 ? '0.00' : d.toFixed(2)}`;
      console.log(`\n成績（今の価格で計算）`);
      console.log(`  LPとして預けている分: 約${nowUsd.toFixed(2)}ドル`);
      console.log(`  預けずに持っていた場合: 約${holdUsd.toFixed(2)}ドル`);
      console.log(`  差: ${diff}%（手数料収入 − インパーマネントロス）`);
    }
    return;
  }

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const keep = (x) => (x * BigInt(10_000 - cfg.slippageBps)) / 10_000n;

  if (cmd === 'add') {
    const cakeAmt = opt.cake === 'all' ? myCake : parseUnits(String(opt.cake), 18);
    if (cakeAmt <= 0n) fail('預けるCAKEがありません');
    if (cakeAmt > myCake) fail(`CAKE が足りません（手持ち ${f(myCake, 18, 4)}）`);
    const bnbAmt = (cakeAmt * rBnb) / rCake + 1n; // 今の比率で必要なBNB
    if (bnbAmt > cfg.maxBnb) fail(`1回に預けるBNB（${f(bnbAmt)}）が上限 LP_MAX_BNB（${f(cfg.maxBnb)}）を超えています`);
    if (myBnb - bnbAmt < cfg.gasReserve) fail(`預けたあとに残るBNBがガス代の予備（${f(cfg.gasReserve)}）を下回ります`);
    console.log(`\n預け入れ: CAKE ${f(cakeAmt, 18, 4)} + BNB ${f(bnbAmt)}（最低受付 ${cfg.slippageBps / 100}% 引き）`);
    if (px) console.log(`  価値: 約${(Number(formatUnits(cakeAmt, 18)) * px.cake * 2).toFixed(2)}ドル`);
    if (cfg.dryRun) { console.log('\nDRY RUN のため何も送っていません。'); return; }

    const wallet = createWalletClient({ account: cfg.account, chain: bsc, transport: http(cfg.rpc) });
    let gas = 0n;
    const allowance = await client.readContract({ address: CAKE, abi: erc20Abi, functionName: 'allowance', args: [me, ROUTER] });
    if (allowance < cakeAmt) {
      const h = await wallet.writeContract({ address: CAKE, abi: erc20Abi, functionName: 'approve', args: [ROUTER, cakeAmt] });
      const r = await client.waitForTransactionReceipt({ hash: h });
      if (r.status !== 'success') fail(`approve に失敗: ${h}`);
      gas += r.gasUsed * r.effectiveGasPrice;
    }
    const hash = await wallet.writeContract({
      address: ROUTER, abi: ROUTER_ABI, functionName: 'addLiquidityETH',
      args: [CAKE, cakeAmt, keep(cakeAmt), keep(bnbAmt), me, deadline], value: bnbAmt,
    });
    console.log(`送信しました: ${NET.explorer}/tx/${hash}`);
    const rc = await client.waitForTransactionReceipt({ hash });
    gas += rc.gasUsed * rc.effectiveGasPrice;
    if (rc.status !== 'success') fail(`預け入れに失敗（revert）: ${hash}`);
    const lpAfter = await client.readContract({ address: PAIR, abi: PAIR_ABI, functionName: 'balanceOf', args: [me] });
    const cakeAfter = await client.readContract({ address: CAKE, abi: erc20Abi, functionName: 'balanceOf', args: [me] });
    const usedCake = myCake - cakeAfter;
    const bnbAfter = await client.getBalance({ address: me });
    const usedBnb = myBnb - bnbAfter - gas;
    writeLog({ action: 'add', cake: formatUnits(usedCake, 18), bnb: formatUnits(usedBnb, 18), lp: formatUnits(lpAfter - myLp, 18), cakeUsd: px?.cake, bnbUsd: px?.bnb, gas: formatUnits(gas, 18), tx: hash });
    console.log(`預け入れ完了: CAKE ${f(usedCake, 18, 4)} + BNB ${f(usedBnb)} → LPトークン ${f(lpAfter - myLp, 18, 8)}（ガス代 ${f(gas, 18, 8)} BNB）`);
    console.log('logs/lp.csv に記録しました。');
    return;
  }

  if (cmd === 'remove') {
    const lpAmt = (myLp * BigInt(Math.round(Number(opt.percent) * 100))) / 10_000n;
    if (lpAmt <= 0n) fail('引き出すLPトークンがありません');
    const expCake = (lpAmt * rCake) / supply;
    const expBnb = (lpAmt * rBnb) / supply;
    console.log(`\n引き出し: LPトークン ${f(lpAmt, 18, 8)}（${opt.percent}%） → 見込み CAKE ${f(expCake, 18, 4)} + BNB ${f(expBnb)}`);
    if (cfg.dryRun) { console.log('\nDRY RUN のため何も送っていません。'); return; }

    const wallet = createWalletClient({ account: cfg.account, chain: bsc, transport: http(cfg.rpc) });
    let gas = 0n;
    const allowance = await client.readContract({ address: PAIR, abi: erc20Abi, functionName: 'allowance', args: [me, ROUTER] });
    if (allowance < lpAmt) {
      const h = await wallet.writeContract({ address: PAIR, abi: erc20Abi, functionName: 'approve', args: [ROUTER, lpAmt] });
      const r = await client.waitForTransactionReceipt({ hash: h });
      if (r.status !== 'success') fail(`approve に失敗: ${h}`);
      gas += r.gasUsed * r.effectiveGasPrice;
    }
    const hash = await wallet.writeContract({
      address: ROUTER, abi: ROUTER_ABI, functionName: 'removeLiquidityETH',
      args: [CAKE, lpAmt, keep(expCake), keep(expBnb), me, deadline],
    });
    console.log(`送信しました: ${NET.explorer}/tx/${hash}`);
    const rc = await client.waitForTransactionReceipt({ hash });
    gas += rc.gasUsed * rc.effectiveGasPrice;
    if (rc.status !== 'success') fail(`引き出しに失敗（revert）: ${hash}`);
    const cakeAfter = await client.readContract({ address: CAKE, abi: erc20Abi, functionName: 'balanceOf', args: [me] });
    const bnbAfter = await client.getBalance({ address: me });
    const gotCake = cakeAfter - myCake;
    const gotBnb = bnbAfter - myBnb + gas;
    writeLog({ action: 'remove', cake: formatUnits(gotCake, 18), bnb: formatUnits(gotBnb, 18), lp: formatUnits(lpAmt, 18), cakeUsd: px?.cake, bnbUsd: px?.bnb, gas: formatUnits(gas, 18), tx: hash });
    console.log(`引き出し完了: CAKE ${f(gotCake, 18, 4)} + BNB ${f(gotBnb)}（ガス代 ${f(gas, 18, 8)} BNB）`);
    console.log('logs/lp.csv に記録しました。');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`\n[停止] ${e.shortMessage || e.message}\n`);
    process.exit(1);
  });
}

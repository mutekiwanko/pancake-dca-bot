// PancakeSwap 積立（DCA）ボット — 1回分の購入を実行するスクリプト
//
// 使い方:
//   npm install
//   copy .env.example .env   （Windows。Mac/Linux は cp）
//   npm run dca              （既定はテストネット＋DRY_RUN＝見積もりのみ）
//
// 安全のための決まりごと:
//   - 既定はテストネット、かつ DRY_RUN=true（実際には何も送らない）
//   - 本番は NETWORK=bsc と CONFIRM_MAINNET=yes の両方がそろったときだけ
//   - トークンは bot/tokens.mjs の許可リストにある記号だけ
//   - approve（使用許可）は今回使う金額ぶんだけ。無制限の許可は出さない
//   - 1回の金額に上限（MAX_AMOUNT_IN）
//   - 秘密鍵はログにもファイルにも一切出さない

import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  erc20Abi,
  formatUnits,
  getAddress,
  http,
  parseUnits,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bsc, bscTestnet } from 'viem/chains';
import { NATIVE, NETWORKS } from './tokens.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOG_FILE = join(ROOT, 'logs', 'trades.csv');
const CSV_HEADER =
  'timestamp_utc,network,mode,token_in,amount_in,token_out,expected_out,min_out,actual_out,gas_cost_bnb,tx_hash,note\n';

const ROUTER_ABI = [
  {
    name: 'getAmountsOut',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'path', type: 'address[]' },
    ],
    outputs: [{ name: 'amounts', type: 'uint256[]' }],
  },
  {
    name: 'swapExactTokensForTokens',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'amountOutMin', type: 'uint256' },
      { name: 'path', type: 'address[]' },
      { name: 'to', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amounts', type: 'uint256[]' }],
  },
  {
    name: 'swapExactETHForTokens',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      { name: 'amountOutMin', type: 'uint256' },
      { name: 'path', type: 'address[]' },
      { name: 'to', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amounts', type: 'uint256[]' }],
  },
  {
    name: 'swapExactTokensForETH',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'amountOutMin', type: 'uint256' },
      { name: 'path', type: 'address[]' },
      { name: 'to', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amounts', type: 'uint256[]' }],
  },
];

export class StopError extends Error {}

function fail(message) {
  throw new StopError(message);
}

// ---------- 設定の読み込みと検証 ----------
export function loadConfig(env = process.env) {
  const networkKey = (env.NETWORK || 'bsc-testnet').trim();
  const net = NETWORKS[networkKey];
  if (!net) fail(`NETWORK は bsc-testnet か bsc を指定してください（今: ${networkKey}）`);

  const dryRun = (env.DRY_RUN ?? 'true').trim().toLowerCase() !== 'false';
  if (networkKey === 'bsc' && !dryRun && env.CONFIRM_MAINNET !== 'yes') {
    fail('本番(bsc)で実取引するには CONFIRM_MAINNET=yes が必要です');
  }

  const tokenIn = (env.TOKEN_IN || '').trim().toUpperCase();
  const tokenOut = (env.TOKEN_OUT || '').trim().toUpperCase();
  const allowed = [NATIVE, ...Object.keys(net.tokens)];
  for (const [label, sym] of [['TOKEN_IN', tokenIn], ['TOKEN_OUT', tokenOut]]) {
    if (!allowed.includes(sym)) fail(`${label}=${sym} は許可リストにありません。使えるのは ${allowed.join(', ')}`);
  }
  if (tokenIn === tokenOut) fail('TOKEN_IN と TOKEN_OUT が同じです');
  const isWrapPair = [tokenIn, tokenOut].includes(NATIVE) && [tokenIn, tokenOut].includes('WBNB');
  if (isWrapPair) fail('BNB と WBNB の交換はスワップ不要なので対象外です');

  const amountIn = Number(env.AMOUNT_IN);
  const maxAmountIn = Number(env.MAX_AMOUNT_IN);
  if (!(amountIn > 0)) fail('AMOUNT_IN には 0 より大きい数を入れてください');
  if (!(maxAmountIn > 0)) fail('MAX_AMOUNT_IN を設定してください（打ち間違い防止の上限）');
  if (amountIn > maxAmountIn) fail(`AMOUNT_IN(${amountIn}) が上限 MAX_AMOUNT_IN(${maxAmountIn}) を超えています`);

  const slippageBps = Number(env.SLIPPAGE_BPS ?? 50);
  if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > 300) {
    fail('SLIPPAGE_BPS は 1〜300 の整数にしてください（50 = 0.5%）');
  }

  // ガス代のために必ず残しておく BNB（既定 0.0005 BNB）
  const gasReserveText = String(env.GAS_RESERVE_BNB ?? '0.0005').trim();
  if (!(Number(gasReserveText) >= 0)) fail('GAS_RESERVE_BNB には 0 以上の数を入れてください');

  let privateKey = null;
  if (!dryRun) {
    privateKey = (env.PRIVATE_KEY || '').trim();
    if (!privateKey.startsWith('0x')) privateKey = `0x${privateKey}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) fail('PRIVATE_KEY の形式が正しくありません（中身は表示しません）');
  }

  return {
    networkKey,
    net,
    chain: networkKey === 'bsc' ? bsc : bscTestnet,
    rpcUrl: (env.RPC_URL || '').trim() || net.defaultRpc,
    dryRun,
    tokenIn,
    tokenOut,
    amountInText: String(env.AMOUNT_IN).trim(),
    slippageBps,
    gasReserve: parseUnits(gasReserveText, 18),
    privateKey,
  };
}

export const addr = (cfg, sym) => getAddress(sym === NATIVE ? cfg.net.tokens.WBNB : cfg.net.tokens[sym]);

async function decimalsOf(client, cfg, sym) {
  if (sym === NATIVE) return 18;
  return client.readContract({ address: addr(cfg, sym), abi: erc20Abi, functionName: 'decimals' });
}

async function balanceOf(client, cfg, sym, owner) {
  if (sym === NATIVE) return client.getBalance({ address: owner });
  return client.readContract({ address: addr(cfg, sym), abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
}

export function buildPath(cfg) {
  const a = addr(cfg, cfg.tokenIn);
  const b = addr(cfg, cfg.tokenOut);
  const wbnb = getAddress(cfg.net.tokens.WBNB);
  // どちらかが BNB/WBNB なら直接、そうでなければ WBNB を経由する
  if (a === wbnb || b === wbnb) return [a, b];
  return [a, wbnb, b];
}

function appendLog(row) {
  if (!existsSync(LOG_FILE)) writeFileSync(LOG_FILE, CSV_HEADER);
  const cells = [
    new Date().toISOString(),
    row.network,
    row.mode,
    row.tokenIn,
    row.amountIn,
    row.tokenOut,
    row.expectedOut,
    row.minOut,
    row.actualOut ?? '',
    row.gasCostBnb ?? '',
    row.txHash ?? '',
    row.note ?? '',
  ].map((v) => String(v).replaceAll(',', ' '));
  appendFileSync(LOG_FILE, cells.join(',') + '\n');
}

// ---------- メイン ----------
async function main() {
  const cfg = loadConfig();
  const transport = http(cfg.rpcUrl);
  const client = createPublicClient({ chain: cfg.chain, transport });

  const chainId = await client.getChainId();
  if (chainId !== cfg.net.chainId) fail(`RPC のチェーンID(${chainId})が ${cfg.net.name}(${cfg.net.chainId}) と一致しません`);

  const [decIn, decOut] = await Promise.all([decimalsOf(client, cfg, cfg.tokenIn), decimalsOf(client, cfg, cfg.tokenOut)]);
  const amountIn = parseUnits(cfg.amountInText, decIn);
  const path = buildPath(cfg);
  const router = getAddress(cfg.net.v2Router);

  const amounts = await client.readContract({ address: router, abi: ROUTER_ABI, functionName: 'getAmountsOut', args: [amountIn, path] });
  const expectedOut = amounts[amounts.length - 1];
  const minOut = (expectedOut * BigInt(10_000 - cfg.slippageBps)) / 10_000n;

  console.log(`ネットワーク : ${cfg.net.name}${cfg.dryRun ? '（DRY RUN：見積もりのみ）' : ''}`);
  console.log(`売る        : ${cfg.amountInText} ${cfg.tokenIn}`);
  console.log(`見積もり    : ${formatUnits(expectedOut, decOut)} ${cfg.tokenOut}`);
  console.log(`最低受取    : ${formatUnits(minOut, decOut)} ${cfg.tokenOut}（スリッページ ${cfg.slippageBps / 100}%）`);

  const base = {
    network: cfg.networkKey,
    tokenIn: cfg.tokenIn,
    amountIn: cfg.amountInText,
    tokenOut: cfg.tokenOut,
    expectedOut: formatUnits(expectedOut, decOut),
    minOut: formatUnits(minOut, decOut),
  };

  if (cfg.dryRun) {
    appendLog({ ...base, mode: 'dry-run', note: 'quote only' });
    console.log('\nDRY RUN のため取引は送っていません。logs/trades.csv に見積もりを記録しました。');
    return;
  }

  // ---- ここから実取引 ----
  const account = privateKeyToAccount(cfg.privateKey);
  const wallet = createWalletClient({ account, chain: cfg.chain, transport });
  const me = account.address;
  console.log(`ウォレット  : ${me}`);

  const balIn = await balanceOf(client, cfg, cfg.tokenIn, me);
  if (balIn < amountIn) fail(`${cfg.tokenIn} の残高が足りません（残高 ${formatUnits(balIn, decIn)}）`);
  const gasBal = await client.getBalance({ address: me });
  const bnbAfter = cfg.tokenIn === NATIVE ? gasBal - amountIn : gasBal;
  if (bnbAfter < cfg.gasReserve) {
    fail(`取引後に残る BNB が少なすぎます（ガス代用に ${formatUnits(cfg.gasReserve, 18)} BNB 以上残す設定）`);
  }

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600); // 10分
  let gasCost = 0n;

  // ERC20 を売るときは、今回の金額ぶんだけ使用許可（approve）を出す
  if (cfg.tokenIn !== NATIVE) {
    const tokenInAddr = addr(cfg, cfg.tokenIn);
    const allowance = await client.readContract({ address: tokenInAddr, abi: erc20Abi, functionName: 'allowance', args: [me, router] });
    if (allowance < amountIn) {
      const approveHash = await wallet.writeContract({ address: tokenInAddr, abi: erc20Abi, functionName: 'approve', args: [router, amountIn] });
      const r = await client.waitForTransactionReceipt({ hash: approveHash });
      if (r.status !== 'success') fail(`approve に失敗しました: ${approveHash}`);
      gasCost += r.gasUsed * r.effectiveGasPrice;
      console.log(`approve 完了: ${approveHash}`);
    }
  }

  const outBefore = await balanceOf(client, cfg, cfg.tokenOut, me);

  let hash;
  if (cfg.tokenIn === NATIVE) {
    hash = await wallet.writeContract({ address: router, abi: ROUTER_ABI, functionName: 'swapExactETHForTokens', args: [minOut, path, me, deadline], value: amountIn });
  } else if (cfg.tokenOut === NATIVE) {
    hash = await wallet.writeContract({ address: router, abi: ROUTER_ABI, functionName: 'swapExactTokensForETH', args: [amountIn, minOut, path, me, deadline] });
  } else {
    hash = await wallet.writeContract({ address: router, abi: ROUTER_ABI, functionName: 'swapExactTokensForTokens', args: [amountIn, minOut, path, me, deadline] });
  }
  console.log(`送信しました: ${cfg.net.explorer}/tx/${hash}`);

  const receipt = await client.waitForTransactionReceipt({ hash });
  const swapGas = receipt.gasUsed * receipt.effectiveGasPrice;
  gasCost += swapGas;
  if (receipt.status !== 'success') {
    appendLog({ ...base, mode: 'live', gasCostBnb: formatUnits(gasCost, 18), txHash: hash, note: 'REVERTED' });
    fail(`取引が失敗（revert）しました: ${hash}`);
  }

  const outAfter = await balanceOf(client, cfg, cfg.tokenOut, me);
  // BNB で受け取る場合、スワップのガス代ぶん残高が減っているので足し戻す
  const actualOut = outAfter - outBefore + (cfg.tokenOut === NATIVE ? swapGas : 0n);

  appendLog({ ...base, mode: 'live', actualOut: formatUnits(actualOut, decOut), gasCostBnb: formatUnits(gasCost, 18), txHash: hash });
  console.log(`受け取り    : ${formatUnits(actualOut, decOut)} ${cfg.tokenOut}`);
  console.log(`ガス代      : ${formatUnits(gasCost, 18)} BNB`);
  console.log('logs/trades.csv に記録しました。');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    // エラー全文には設定値が含まれることがあるので、メッセージだけ表示する
    console.error(`\n[停止] ${err?.shortMessage || err?.message || String(err)}\n`);
    process.exit(1);
  });
}

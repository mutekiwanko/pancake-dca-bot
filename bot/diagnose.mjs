// 診断ツール：許可リスト（bot/tokens.mjs）のアドレスが、選んだネットワーク上に
// 本当に存在するか、取引できる状態かを調べます。取引は一切しません（読み取りのみ）。
//
// 使い方:
//   npm run diagnose
//   別のRPCで試すとき（PowerShell）: $env:RPC_URL="https://bsc-testnet-rpc.publicnode.com"; npm run diagnose
import { createPublicClient, erc20Abi, formatUnits, getAddress, http, parseEther, zeroAddress } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { NETWORKS } from './tokens.mjs';

const ROUTER_ABI = [
  { name: 'WETH', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { name: 'factory', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  {
    name: 'getAmountsOut', type: 'function', stateMutability: 'view',
    inputs: [{ name: 'amountIn', type: 'uint256' }, { name: 'path', type: 'address[]' }],
    outputs: [{ type: 'uint256[]' }],
  },
];
const FACTORY_ABI = [
  {
    name: 'getPair', type: 'function', stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'address' }],
  },
];

const networkKey = (process.env.NETWORK || 'bsc-testnet').trim();
const net = NETWORKS[networkKey];
if (!net) {
  console.error(`NETWORK は bsc-testnet か bsc を指定してください（今: ${networkKey}）`);
  process.exit(1);
}
const rpcUrl = (process.env.RPC_URL || '').trim() || net.defaultRpc;
const client = createPublicClient({ chain: networkKey === 'bsc' ? bsc : bscTestnet, transport: http(rpcUrl) });

const short = (e) => (e?.shortMessage || e?.message || String(e)).split('\n')[0];
const hasCode = async (a) => {
  const code = await client.getCode({ address: a });
  return !!code && code !== '0x';
};

console.log(`診断: ${net.name}`);
console.log(`RPC : ${rpcUrl}\n`);

try {
  const id = await client.getChainId();
  console.log(`[${id === net.chainId ? 'OK' : 'NG'}] チェーンID ${id}（期待値 ${net.chainId}）`);
} catch (e) {
  console.log(`[NG] RPCにつながりません: ${short(e)}`);
  process.exit(1);
}

const router = getAddress(net.v2Router);
let weth = null;
let factory = null;
if (await hasCode(router)) {
  try {
    weth = await client.readContract({ address: router, abi: ROUTER_ABI, functionName: 'WETH' });
    factory = await client.readContract({ address: router, abi: ROUTER_ABI, functionName: 'factory' });
    console.log(`[OK] V2ルーター ${router}`);
    console.log(`     ルーターが使うWBNB: ${weth}`);
    console.log(`     ファクトリー     : ${factory}`);
    const listed = getAddress(net.tokens.WBNB);
    console.log(`[${listed === weth ? 'OK' : 'NG'}] 許可リストのWBNBがルーターと${listed === weth ? '一致' : '不一致'}`);
  } catch (e) {
    console.log(`[NG] V2ルーターの読み取りに失敗: ${short(e)}`);
  }
} else {
  console.log(`[NG] V2ルーター ${router} にコントラクトがありません`);
}

console.log('\nトークン（0.01 BNB で買う場合の見積もり）');
for (const [sym, a] of Object.entries(net.tokens)) {
  const t = getAddress(a);
  if (!(await hasCode(t))) {
    console.log(`  [NG] ${sym.padEnd(5)} ${t} … コントラクトがありません`);
    continue;
  }
  let info = '';
  try {
    const [onchainSym, dec] = await Promise.all([
      client.readContract({ address: t, abi: erc20Abi, functionName: 'symbol' }),
      client.readContract({ address: t, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    info = `symbol=${onchainSym} decimals=${dec}`;
    if (weth && factory && t !== weth) {
      const pair = await client.readContract({ address: factory, abi: FACTORY_ABI, functionName: 'getPair', args: [weth, t] });
      if (pair === zeroAddress) {
        info += ' / BNBとのペアなし';
      } else {
        try {
          const out = await client.readContract({ address: router, abi: ROUTER_ABI, functionName: 'getAmountsOut', args: [parseEther('0.01'), [weth, t]] });
          info += ` / 見積もり ${formatUnits(out[1], dec)} ${sym}`;
        } catch (e) {
          info += ` / ペアはあるが見積もり不可（流動性不足の可能性）`;
        }
      }
    }
    console.log(`  [OK] ${sym.padEnd(5)} ${t} … ${info}`);
  } catch (e) {
    console.log(`  [??] ${sym.padEnd(5)} ${t} … 読み取り失敗: ${short(e)}`);
  }
}
// ボット用ウォレットの残高（.env に PRIVATE_KEY があるときだけ。鍵そのものは表示しない）
let pk = (process.env.PRIVATE_KEY || '').trim();
if (pk) {
  if (!pk.startsWith('0x')) pk = `0x${pk}`;
  try {
    const { address } = privateKeyToAccount(pk);
    const bal = await client.getBalance({ address });
    console.log(`\nボット用ウォレット ${address}`);
    console.log(`  BNB残高: ${formatUnits(bal, 18)}${bal === 0n ? '（まだ届いていません）' : ''}`);
  } catch (e) {
    console.log('\n[NG] PRIVATE_KEY の形式が正しくありません（中身は表示しません）');
  }
}
console.log('\n診断おわり（取引は送っていません）');

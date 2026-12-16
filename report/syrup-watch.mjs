// 新しい Syrup Pool の見張り
//
// PancakeSwap 公式の設定データ（configs.pancakeswap.com）から、BNB Smart Chain で稼働中の Syrup Pool を取得し、
// まだ記録にないプールが見つかったら Telegram に知らせて logs/syrup-pools.csv に記録する。
// 記録ファイルがまだない最初の1回は、今あるプールを記録するだけで通知しない。
//
//   node report/syrup-watch.mjs          … 見張り（新しいプールがあれば通知）
//   node report/syrup-watch.mjs --dry    … 画面に表示するだけ
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { telegramNotify } from '../alert/ema-alert.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOG = join(ROOT, 'logs', 'syrup-pools.csv');
const API = 'https://configs.pancakeswap.com/api/data/cached/syrup-pools?chainId=56&isFinished=false';
const CAKE = '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82';
const DRY = process.argv.includes('--dry');

export async function activePools() {
  const res = await fetch(API, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Syrup Pool の取得に失敗（HTTP ${res.status}）`);
  const list = await res.json();
  return list
    .filter((p) => p && !p.isFinished && p.contractAddress)
    .map((p) => ({
      sousId: String(p.sousId),
      contract: p.contractAddress,
      staking: p.stakingToken?.symbol || '?',
      stakingIsCake: (p.stakingToken?.address || '').toLowerCase() === CAKE,
      earning: p.earningToken?.symbol || '?',
      earningName: p.earningToken?.name || '',
      earningAddress: p.earningToken?.address || '',
      projectLink: p.earningToken?.projectLink || '',
      perSecond: p.tokenPerSecond ?? '',
    }));
}

function knownIds() {
  if (!existsSync(LOG)) return null;
  return new Set(readFileSync(LOG, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(',')[1]));
}

async function main() {
  const pools = await activePools();
  console.log(`稼働中の Syrup Pool（BSC）: ${pools.length}件`);
  for (const p of pools) console.log(`  #${p.sousId} ${p.staking} → ${p.earning}（${p.earningName}） ${p.contract}`);
  if (DRY) return;

  const known = knownIds();
  const first = known === null;
  if (first) writeFileSync(LOG, 'first_seen_utc,sous_id,contract,staking_token,earning_token,earning_name,earning_address,token_per_second\n');
  const fresh = pools.filter((p) => first || !known.has(p.sousId));
  const now = new Date().toISOString();
  for (const p of fresh) {
    appendFileSync(LOG, [now, p.sousId, p.contract, p.staking, p.earning, `"${p.earningName.replaceAll('"', "'")}"`, p.earningAddress, p.perSecond].join(',') + '\n');
  }
  if (first) {
    console.log('最初の実行なので、今あるプールを記録しました（通知はしません）。');
    return;
  }
  for (const p of fresh) {
    const text = [
      '🍯 新しい Syrup Pool が始まりました',
      `${p.staking} を預けて ${p.earning}（${p.earningName}）がもらえるプールです`,
      `プール番号: #${p.sousId}`,
      `コントラクト: ${p.contract}`,
      p.projectLink ? `報酬トークンのプロジェクト: ${p.projectLink}` : null,
      '',
      '⚠️ 参加する前に、報酬トークンに値段が付いているか（売れるか）と、日本から受け取って問題ないトークンかを確認しましょう。',
      'https://pancakeswap.finance/pools?chain=bsc',
    ].filter((l) => l !== null).join('\n');
    console.log(`\n${text}`);
    await telegramNotify(text);
  }
  if (!fresh.length) console.log('新しいプールはありません。');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`[停止] ${e.message}`);
    process.exit(1);
  });
}

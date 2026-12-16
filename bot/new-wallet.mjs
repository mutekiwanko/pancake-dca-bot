// ボット専用の新しいウォレットを作り、秘密鍵を .env に直接書き込みます。
//
// - 秘密鍵は画面に一切表示しません（スクリーンショットやコピペでの流出を防ぐため）
// - 表示するのはアドレス（＝口座番号のようなもの。公開しても問題ない）だけです
// - .env にすでに秘密鍵が入っている場合は、上書きせずに止まります
//
// 使い方: npm run new-wallet
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, '.env');
const EXAMPLE_FILE = join(ROOT, '.env.example');

// .env の文字列に秘密鍵を書き込んだ結果を返す。すでに鍵があれば null（上書きしない）。
export function putPrivateKey(envText, key) {
  const lines = envText.split(/\r?\n/);
  const idx = lines.findIndex((l) => /^\s*PRIVATE_KEY\s*=/.test(l));
  if (idx >= 0) {
    const current = lines[idx].split('=').slice(1).join('=').trim();
    if (current !== '') return null;
    lines[idx] = `PRIVATE_KEY=${key}`;
  } else {
    lines.push(`PRIVATE_KEY=${key}`);
  }
  return lines.join('\n');
}

function main() {
  if (!existsSync(ENV_FILE)) {
    copyFileSync(EXAMPLE_FILE, ENV_FILE);
    console.log('.env がなかったので .env.example から作りました。');
  }
  const key = generatePrivateKey();
  const updated = putPrivateKey(readFileSync(ENV_FILE, 'utf8'), key);
  if (updated === null) {
    console.error('\n[停止] .env にはすでに PRIVATE_KEY が入っています。上書きはしません。');
    console.error('       作り直したい場合は、今の鍵が不要なことを確認してから自分で消してください。\n');
    process.exit(1);
  }
  writeFileSync(ENV_FILE, updated);
  const { address } = privateKeyToAccount(key);
  console.log('\nボット専用ウォレットを作りました。秘密鍵は .env にだけ保存しています（表示はしません）。');
  console.log(`\nアドレス: ${address}`);
  console.log(`テストネットでの確認: https://testnet.bscscan.com/address/${address}`);
  console.log('\n※ .env を消すとこのウォレットは二度と使えません。テストネット用なので、それで問題ありません。');
  console.log('※ 本番（本物のお金）用のウォレットは、あとで別に作り直します。\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

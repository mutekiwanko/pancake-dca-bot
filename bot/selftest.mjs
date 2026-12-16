// ネットにつながずに「安全装置」が効いているかを確かめるテスト。
// 使い方: npm run check
import assert from 'node:assert/strict';
import { getAddress } from 'viem';
import { StopError, buildPath, loadConfig } from './dca.mjs';
import { NETWORKS } from './tokens.mjs';
import { putPrivateKey } from './new-wallet.mjs';

const ok = (name, fn) => {
  fn();
  console.log(`  ✓ ${name}`);
};
const stops = (env) => assert.throws(() => loadConfig(env), StopError);

const base = { NETWORK: 'bsc-testnet', TOKEN_IN: 'BNB', TOKEN_OUT: 'BUSD', AMOUNT_IN: '0.01', MAX_AMOUNT_IN: '0.05' };

console.log('安全装置のテスト');
ok('既定はテストネット＋DRY RUN', () => {
  const c = loadConfig({ TOKEN_IN: 'BNB', TOKEN_OUT: 'BUSD', AMOUNT_IN: '0.01', MAX_AMOUNT_IN: '0.05' });
  assert.equal(c.networkKey, 'bsc-testnet');
  assert.equal(c.dryRun, true);
});
ok('本番は CONFIRM_MAINNET=yes がないと実取引できない', () =>
  stops({ ...base, NETWORK: 'bsc', TOKEN_IN: 'USDT', TOKEN_OUT: 'BNB', DRY_RUN: 'false', PRIVATE_KEY: '0x' + '1'.repeat(64) }));
ok('許可リストにないトークンは拒否', () => stops({ ...base, TOKEN_OUT: 'SCAMCOIN' }));
ok('テストネットで存在しなかったCAKEは拒否', () => stops({ ...base, TOKEN_OUT: 'CAKE' }));
ok('金額が上限を超えたら停止', () => stops({ ...base, AMOUNT_IN: '1', MAX_AMOUNT_IN: '0.05' }));
ok('スリッページ 3% 超は拒否', () => stops({ ...base, SLIPPAGE_BPS: '500' }));
ok('秘密鍵の形式が違えば停止', () => stops({ ...base, DRY_RUN: 'false', PRIVATE_KEY: 'abc' }));
ok('BNB↔WBNB はスワップ対象外', () => stops({ ...base, TOKEN_OUT: 'WBNB' }));
ok('USDT→CAKE は WBNB 経由のルート', () => {
  const c = loadConfig({ ...base, NETWORK: 'bsc', TOKEN_IN: 'USDT', TOKEN_OUT: 'CAKE' });
  assert.equal(buildPath(c).length, 3);
  assert.equal(buildPath(c)[1], getAddress(NETWORKS.bsc.tokens.WBNB));
});
ok('許可リストのアドレスはすべて正しい形式', () => {
  for (const n of Object.values(NETWORKS)) {
    getAddress(n.v2Router);
    Object.values(n.tokens).forEach((a) => getAddress(a));
  }
});
ok('新しいウォレット作成: 空欄の PRIVATE_KEY にだけ書き込む', () => {
  assert.match(putPrivateKey('A=1\nPRIVATE_KEY=\nB=2', '0xabc'), /^PRIVATE_KEY=0xabc$/m);
});
ok('新しいウォレット作成: 既存の鍵は上書きしない', () => {
  assert.equal(putPrivateKey('PRIVATE_KEY=0xold', '0xnew'), null);
});
ok('ガス代の予備 BNB は既定 0.0005', () => {
  assert.equal(loadConfig(base).gasReserve, 500000000000000n);
});
ok('本番の設定例（BNB→CAKE）が許可リストで通る', () => {
  const c = loadConfig({ ...base, NETWORK: 'bsc', TOKEN_IN: 'BNB', TOKEN_OUT: 'CAKE' });
  assert.equal(buildPath(c).length, 2);
});
console.log('すべて合格');

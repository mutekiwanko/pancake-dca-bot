// ネットにつながずに「安全装置」が効いているかを確かめるテスト。
// 使い方: npm run check
import assert from 'node:assert/strict';
import { getAddress } from 'viem';
import { StopError, buildPath, loadConfig } from './dca.mjs';
import { NETWORKS } from './tokens.mjs';
import { putPrivateKey } from './new-wallet.mjs';
import { closedCandles, detectCross, ema } from '../alert/ema.mjs';
import { sign } from '../binance/balance.mjs';
import { parseArgs as lpArgs } from './lp.mjs';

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
console.log('アラートの計算テスト');
ok('EMA: 一定の値ならEMAも同じ値', () => {
  const e = ema(Array(60).fill(5), 20);
  assert.equal(e[18], null);
  assert.ok(Math.abs(e[59] - 5) < 1e-12);
});
ok('EMA: 起点は最初の期間の単純平均', () => {
  const e = ema([1, 2, 3, 4], 3);
  assert.equal(e[2], 2);
  assert.equal(e[3], 4 * 0.5 + 2 * 0.5);
});
ok('クロス判定: 下から上はゴールデンクロス', () => assert.equal(detectCross([1, 3], [2, 2]), 'GOLDEN'));
ok('クロス判定: 上から下はデッドクロス', () => assert.equal(detectCross([3, 1], [2, 2]), 'DEAD'));
ok('クロス判定: 交差しなければ何もしない', () => assert.equal(detectCross([3, 4], [2, 2]), null));
ok('クロス判定: データ不足なら何もしない', () => assert.equal(detectCross([null, 3], [2, 2]), null));
ok('確定していない最新の足は使わない', () => {
  const k = [[0, '', '', '', '10', '', 899], [900, '', '', '', '11', '', 1799]];
  assert.deepEqual(closedCandles(k, 1000), [{ openTime: 0, close: 10 }]);
});
ok('価格が上がり続けたあと下がるとデッドクロスが出る', () => {
  const closes = [...Array(80).keys()].map((i) => 100 + i).concat([...Array(40).keys()].map((i) => 179 - i * 3));
  const f = ema(closes, 20), s = ema(closes, 50);
  let found = null;
  for (let i = 51; i <= closes.length; i++) found = found || detectCross(f.slice(0, i), s.slice(0, i));
  assert.equal(found, 'DEAD');
});
ok('Binance APIの署名が公式ドキュメントの例と一致する', () => {
  const secret = 'NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j';
  const q = 'symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559';
  assert.equal(sign(q, secret), 'c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71');
});
ok('LP: 知らないコマンドは拒否', () => assert.throws(() => lpArgs(['swapall'])));
ok('LP: add には量の指定が必要', () => assert.throws(() => lpArgs(['add'])));
ok('LP: remove は1〜100%だけ', () => { assert.throws(() => lpArgs(['remove', '--percent', '150'])); assert.equal(lpArgs(['remove', '--percent', '100']).opt.percent, '100'); });
ok('LP: 許可リストのペアのアドレスは正しい形式', () => getAddress(NETWORKS.bsc.v2Pairs['CAKE-BNB']));
console.log('すべて合格');

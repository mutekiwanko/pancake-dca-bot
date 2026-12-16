// 使ってよいトークンとコントラクトの一覧（許可リスト）。
// ここにないトークンはボットが受け付けません。偽トークンを掴まないための仕組みです。
//
// 出典: PancakeSwap 公式リポジトリ pancakeswap/pancakeswap-ai
//   packages/plugins/pancakeswap-driver/skills/swap-integration/SKILL.md
// 追加・変更するときは、必ず公式ドキュメントと BscScan の両方で確認すること。

export const NETWORKS = {
  'bsc-testnet': {
    chainId: 97,
    name: 'BSC Testnet',
    defaultRpc: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    explorer: 'https://testnet.bscscan.com',
    v2Router: '0x9Ac64Cc6e4415144C455BD8E4837Fea55603e5c3',
    tokens: {
      // 2026-12-16 npm run diagnose で確認: ルーター・WBNB・BUSD は存在し、BNB→BUSD の見積もりが取れた。
      // 公式資料にあった CAKE（0xFa60…0C73）はテストネット上にコントラクトがなかったため外した。
      WBNB: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd',
      BUSD: '0xeD24FC36d5Ee211Ea25A80239Fb8C4Cfd80f12Ee',
    },
  },
  bsc: {
    chainId: 56,
    name: 'BNB Smart Chain',
    defaultRpc: 'https://bsc-dataseed1.binance.org',
    explorer: 'https://bscscan.com',
    v2Router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
    tokens: {
      WBNB: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
      USDT: '0x55d398326f99059fF775485246999027B3197955', // BSC上のUSDTは小数点18桁
      USDC: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
      CAKE: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
      ETH: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
      BTCB: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c',
    },
    // 流動性提供（LP）で使ってよいペア。
    // 2026-12-16 に V2 ルーターの factory()（0xcA14…0c73）→ getPair(CAKE, WBNB) をチェーン上で読んで確認。
    // bot/lp.mjs は実行のたびに同じ確認をして、一致しなければ止まる。
    v2Pairs: {
      'CAKE-BNB': '0x0eD7e52944161450477ee417DE9Cd3a859b14fD0',
    },
  },
};

// "BNB" はネイティブ通貨（ガス代にも使う本物のBNB）を表す特別な記号。
export const NATIVE = 'BNB';

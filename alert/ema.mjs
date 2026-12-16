// EMA（指数移動平均）とクロス判定。ネットにつながない純粋な計算だけを置いています（テストしやすくするため）。

// EMA を計算する。最初の period 本の単純平均を起点にし、そこから指数平滑していく。
// 返り値は closes と同じ長さの配列で、計算できない最初の period-1 本は null。
export function ema(closes, period) {
  const out = new Array(closes.length).fill(null);
  if (closes.length < period) return out;
  const k = 2 / (period + 1);
  let prev = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < closes.length; i++) {
    prev = closes[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

// 最後の2本でクロスを判定する。
//   'GOLDEN' … 短期が長期を下から上に抜けた（買いサイン）
//   'DEAD'   … 短期が長期を上から下に抜けた（売りサイン）
//   null     … クロスなし
export function detectCross(fast, slow) {
  const n = fast.length;
  if (n < 2) return null;
  const [f0, f1, s0, s1] = [fast[n - 2], fast[n - 1], slow[n - 2], slow[n - 1]];
  if ([f0, f1, s0, s1].some((v) => v === null || v === undefined)) return null;
  if (f0 <= s0 && f1 > s1) return 'GOLDEN';
  if (f0 >= s0 && f1 < s1) return 'DEAD';
  return null;
}

// Binance の klines 応答から「確定した足」だけを取り出す（今まさに動いている最新の足は除く）。
export function closedCandles(klines, nowMs) {
  return klines
    .filter((k) => Number(k[6]) < nowMs) // k[6] = 足の終了時刻
    .map((k) => ({ openTime: Number(k[0]), close: Number(k[4]) }));
}

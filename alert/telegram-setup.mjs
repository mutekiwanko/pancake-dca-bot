// Telegram の準備を手伝うスクリプト（パソコンで1回だけ使う）
//
// やること:
//   1. .env.alert の TELEGRAM_BOT_TOKEN が正しいか確認する（ボット名を表示）
//   2. ボットに届いたメッセージから「あなたのチャットID」を見つけて表示する
//   3. そのチャットIDにテスト通知を送る
//
// トークンは画面に表示しません。チャットIDは GitHub の Secrets に登録するために表示します。
//
// 使い方: 先にスマホの Telegram から自分のボットに何か1通送ってから
//   npm run telegram:setup
import { telegramNotify } from './ema-alert.mjs';

const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
if (!token) {
  console.error('\n[停止] .env.alert に TELEGRAM_BOT_TOKEN を入れてください（BotFather からもらったトークン）\n');
  process.exit(1);
}

async function call(method) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { signal: AbortSignal.timeout(10000) });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`${method} に失敗（HTTP ${res.status}）。トークンが正しいか確認してください`);
  return data.result;
}

try {
  const me = await call('getMe');
  console.log(`\nボット: @${me.username}（${me.first_name}）… トークンOK`);

  const updates = await call('getUpdates');
  const chats = new Map();
  for (const u of updates) {
    const m = u.message || u.channel_post;
    if (m?.chat) chats.set(String(m.chat.id), m.chat.username ? `@${m.chat.username}` : m.chat.first_name || m.chat.title || '');
  }
  if (chats.size === 0) {
    console.log('\nまだボットにメッセージが届いていません。');
    console.log(`スマホの Telegram で @${me.username} を開いて「スタート」を押し、何か1通送ってから、もう一度実行してください。\n`);
    process.exit(1);
  }
  for (const [id, who] of chats) {
    console.log(`\nチャットID: ${id}  （${who}）`);
    const ok = await telegramNotify('✅ EMAクロス アラートの接続テストです。この通知が届けば設定完了です。', token, id);
    console.log(ok ? '  → テスト通知を送りました。スマホに届いたか確認してください' : '  → テスト通知の送信に失敗しました');
  }
  console.log('\nこのチャットIDを .env.alert の TELEGRAM_CHAT_ID と、GitHub の Secrets に登録してください。\n');
} catch (e) {
  console.error(`\n[停止] ${e.message}\n`);
  process.exit(1);
}

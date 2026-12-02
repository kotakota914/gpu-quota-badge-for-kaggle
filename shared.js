// 3か所(Kaggle のページ内の content.js、ポップアップの popup.js、裏方の background.js)から使う共通部品。

const STORAGE_KEY = 'quota';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

// 最後に読んでからこの時間が過ぎたら「古いかもしれない」として扱う。
const AGING_AFTER = DAY;

// 利用枠は毎週土曜 0:00(協定世界時)にリセットされる。2026年12月2日に Kaggle の画面
// ("Reset in 67h:30m")で確認した。Kaggle の画面でリセットまでの時間を読み取れたときは、
// この初期値ではなく読み取った値を使う。
const DEFAULT_RESET_ANCHOR = Date.UTC(2026, 11, 5, 0, 0, 0);

// 保存している内容を読み込む。形は次のとおりで、数値と時刻だけを持つ(ユーザー名などは保存しない)。
//   { gpu: { remainingMin, limitMin, readAt }, tpu: { 同じ }, resetAnchor: リセット時刻のひとつ }
// storage.local は、このパソコンの Chrome の中だけにある保存場所。
async function loadState() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return data[STORAGE_KEY] || {};
}

async function saveState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

// ページから読み取った結果(extract.js の readQuotas の戻り値)を、保存済みの内容に取り込む。
// 新しい内容を返す。保存し直す必要がなければ null を返す(同じ値を何度も書き込まないため)。
function mergeReadings(state, found, now = Date.now()) {
  const next = { ...state };
  let changed = false;

  for (const kind of ['gpu', 'tpu']) {
    const reading = found[kind];
    if (!reading) continue;
    const old = state[kind];
    const same =
      old && old.remainingMin === reading.remainingMin && old.limitMin === reading.limitMin;
    // 値が同じでも、1分以上たっていれば「最後に読んだ時刻」を更新する。
    if (same && now - old.readAt < MINUTE) continue;
    next[kind] = { remainingMin: reading.remainingMin, limitMin: reading.limitMin, readAt: now };
    changed = true;
  }

  if (typeof found.resetInMin === 'number') {
    // 画面の表示は分単位なので、計算した時刻は最大1分ずれる。5分単位に丸めてずれを消す。
    const anchor = Math.round((now + found.resetInMin * MINUTE) / (5 * MINUTE)) * (5 * MINUTE);
    if (anchor !== state.resetAnchor) {
      next.resetAnchor = anchor;
      changed = true;
    }
  }

  return changed ? next : null;
}

// 次のリセット時刻。at が時刻、confirmed は「Kaggle の画面から読み取った時刻が元になっているか」。
// リセットは1週間ごとなので、基準の時刻に7日を必要な回数だけ足して求める。
function nextReset(state, now = Date.now()) {
  const confirmed = typeof state.resetAnchor === 'number';
  const anchor = confirmed ? state.resetAnchor : DEFAULT_RESET_ANCHOR;
  const weeks = Math.floor((now - anchor) / WEEK) + 1;
  return { at: anchor + weeks * WEEK, confirmed };
}

// 読み取った値がどれくらい信用できるか。
//   'fresh' = 新しい / 'aging' = 1日以上前(古いかもしれない) / 'reset' = 読んだ後にリセットがあった(確実に古い)
function freshnessOf(reading, state, now = Date.now()) {
  const lastReset = nextReset(state, now).at - WEEK;
  if (reading.readAt < lastReset) return 'reset';
  if (now - reading.readAt >= AGING_AFTER) return 'aging';
  return 'fresh';
}

// 残りの少なさ。バッジの色とポップアップの色を同じルールで決めるために1か所にまとめている。
//   上限の10%以下 = 'critical'(赤) / 3分の1以下 = 'low'(橙) / それ以外 = 'normal'(青)
function levelOf(reading) {
  const ratio = reading.remainingMin / reading.limitMin;
  if (ratio <= 0.1) return 'critical';
  if (ratio <= 1 / 3) return 'low';
  return 'normal';
}

// 分を { hours, minutes } に分ける。例: 1357 → { hours: 22, minutes: 37 }
function splitMinutes(totalMinutes) {
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}

const BADGE_COLORS = { critical: '#D93025', low: '#B06000', normal: '#1A73E8', stale: '#5F6368' };

// バッジに出す文字と色を決める(表示そのものは updateBadge が行う)。
function badgeFor(state, now = Date.now()) {
  const gpu = state.gpu;
  if (!gpu) return { text: '', color: BADGE_COLORS.stale };

  const freshness = freshnessOf(gpu, state, now);
  // リセット後は残り時間が変わっているはずなので、古い数字は出さずに「?」にする。
  if (freshness === 'reset') return { text: '?', color: BADGE_COLORS.stale };

  const { hours, minutes } = splitMinutes(gpu.remainingMin);
  return {
    text: hours === 0 && minutes > 0 ? `${minutes}m` : `${hours}h`, // 1時間未満は分で表示する
    color: freshness === 'aging' ? BADGE_COLORS.stale : BADGE_COLORS[levelOf(gpu)],
  };
}

// ツールバーのアイコンに GPU の残り時間(例: "22h" "45m")を表示する。
async function updateBadge() {
  const badge = badgeFor(await loadState());
  await chrome.action.setBadgeText({ text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ color: badge.color });
  await chrome.action.setBadgeTextColor({ color: '#FFFFFF' });
}

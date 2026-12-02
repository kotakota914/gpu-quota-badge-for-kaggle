// Kaggle のページに「いま表示されている」利用枠を読み取る部品。
// 通信は一切しない。画面にある文字を調べるだけなので、テストでは偽物のページを渡して動かせる。
//
// 読み取る場所は3つ(2026年12月時点の Kaggle の画面):
//   1. 設定ページの Quotas 欄         … "Kaggle GPU" の下に "07:23 / 30 hrs"(使用時間 / 上限)
//   2. アカウントメニュー(右上の顔写真) … "GPU" の横に "22h 37m available of 30h"(残り / 上限)
//   3. 2 の丸いグラフの補足表示         … "Used: 7h:23m, Reserved by running sessions: 0h:0m, Reset in 67h:30m"

// 時間と分の単位。ブラウザの翻訳機能で "30h" が "30時間" に変わっても読めるようにしている。
const HOUR_UNIT = '(?:h|hrs?|hours?|時間)';
const MINUTE_UNIT = '(?:m|mins?|minutes?|分)';
// "22h 37m" "30h" "45m" "0h:0m" "22時間37分" のような「長さ」を表す部分に一致する型。
// (?![a-z]) は「直後に英字が続かない」という条件で、"3 months" の m などを誤って拾わないためのもの。
const DURATION = new RegExp(
  `(\\d+)\\s*${HOUR_UNIT}(?![a-z])(?:\\s*:?\\s*(\\d+)\\s*${MINUTE_UNIT}(?![a-z]))?` +
    `|(\\d+)\\s*${MINUTE_UNIT}(?![a-z])`,
  'gi'
);

// 文章の中から「長さ」をすべて取り出し、分に直して並べる。例: "22h 37m available of 30h" → [1357, 1800]
function findDurations(text) {
  const minutes = [];
  for (const m of text.matchAll(DURATION)) {
    minutes.push(m[3] !== undefined ? +m[3] : +m[1] * 60 + +(m[2] || 0));
  }
  return minutes;
}

// 設定ページの形式 "07:23 / 30 hrs"(使用 時:分 / 上限 時間)。
// 末尾の単位は翻訳で変わるので見ない。"$0.00 / $10.00" や "3.69 GB / 214.75 GB" は形が違うので一致しない。
function parseUsedOfLimit(text) {
  const m = text.match(/^(\d{1,3})\s*[::]\s*(\d{2})\s*[//]\s*(\d{1,3})(?:\.(\d))?\s*[^\d$]{0,12}$/);
  if (!m || +m[2] > 59) return null;
  const usedMin = +m[1] * 60 + +m[2];
  const limitMin = Math.round((+m[3] + +(m[4] || 0) / 10) * 60);
  if (limitMin === 0) return null;
  return { remainingMin: Math.max(0, limitMin - usedMin), limitMin };
}

// アカウントメニューの形式 "22h 37m available of 30h"(残り / 上限)。
// 日本語に翻訳されると "30時間中22時間37分利用可能" のように語順が入れ替わるが、
// 残りが上限を超えることはないので、2つの長さのうち小さいほうを残り、大きいほうを上限とみなす。
// "30h available of 30h" は "30時間利用可能" と1つにまとめられることがあり、その場合は読まない。
function parseAvailableOf(text) {
  if (text.includes('$')) return null; // 金額の枠(AI Models)は対象外
  const durations = findDurations(text);
  if (durations.length !== 2) return null;
  const limitMin = Math.max(...durations);
  if (limitMin === 0) return null;
  return { remainingMin: Math.min(...durations), limitMin };
}

// 補足表示の形式 "Used: 7h:23m, Reserved by running sessions: 0h:0m, Reset in 67h:30m"。
// 長さがちょうど3つ並んでいるものだけを GPU の補足表示とみなす(金額の枠の補足表示は長さが1つしかない)。
function parseTooltip(text) {
  const durations = findDurations(text);
  if (durations.length !== 3) return null;
  return { usedMin: durations[0], reservedMin: durations[1], resetInMin: durations[2] };
}

// 数値のすぐ近くにある見出しを見て、GPU の枠か TPU の枠かを判定する。
// 見出しは、設定ページでは1つ前の要素、アカウントメニューでは親の1つ前の要素にある。
function acceleratorNear(element) {
  let current = element;
  for (let depth = 0; depth < 2 && current; depth++) {
    const label = current.previousElementSibling;
    if (label) {
      const m = label.textContent.trim().match(/^(?:Kaggle\s+)?(GPU|TPU)$/i);
      return m ? m[1].toLowerCase() : null;
    }
    current = current.parentElement;
  }
  return null;
}

// ページ全体を調べて、見つかった分だけ返す。
// 例: { gpu: { remainingMin: 1357, limitMin: 1800 }, tpu: { … }, resetInMin: 4050 }
// 形が少しでも違うものは読まない(間違った数字を表示するより、何も更新しないほうが安全なため)。
function readQuotas(doc) {
  const found = {};
  for (const p of doc.querySelectorAll('p')) {
    const text = p.textContent.replace(/\s+/g, ' ').trim();
    if (!text || text.length > 120) continue;

    if (p.closest('[role="tooltip"]')) {
      const tooltip = parseTooltip(text);
      if (tooltip) found.resetInMin = tooltip.resetInMin;
      continue;
    }

    const reading = parseUsedOfLimit(text) || parseAvailableOf(text);
    if (!reading) continue;
    const kind = acceleratorNear(p);
    if (kind) found[kind] = reading;
  }
  return found;
}

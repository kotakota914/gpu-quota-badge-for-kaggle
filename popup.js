// アイコンをクリックしたときに開く小窓(ポップアップ)の動き。
// ここでは保存済みの値を表示するだけで、Kaggle のページには触れない(読み取りは content.js の担当)。

// 表示する文言は _locales フォルダから、ブラウザの言語に合うものを取り出す。
const t = (key, values) => chrome.i18n.getMessage(key, values);
const language = chrome.i18n.getUILanguage();

const SETTINGS_URL = 'https://www.kaggle.com/settings';

const quotaList = document.getElementById('quotas');
const resetSection = document.getElementById('reset');
const resetLine = document.getElementById('reset-line');
const resetSource = document.getElementById('reset-source');
const emptyNote = document.getElementById('empty');
const openSettingsButton = document.getElementById('open-settings');

// 分の長さを "22h 37m" のような文字にする。
function durationLabel(totalMinutes) {
  const { hours, minutes } = splitMinutes(totalMinutes);
  if (minutes === 0) return t('durationH', [String(hours)]); // ちょうど0分のときも "0h" と表示する
  if (hours === 0) return t('durationM', [String(minutes)]);
  return t('durationHM', [String(hours), String(minutes)]);
}

// リセットまでの長さ。1日以上あるときは "2d 19h" のように日と時間で表す。
function countdownLabel(ms) {
  const totalMinutes = Math.max(1, Math.ceil(ms / MINUTE));
  if (totalMinutes < 24 * 60) return durationLabel(totalMinutes);
  const totalHours = Math.floor(totalMinutes / 60);
  return t('durationDH', [String(Math.floor(totalHours / 24)), String(totalHours % 24)]);
}

// "5 minutes ago"(5分前)のような言い方は、ブラウザに備わっている機能で各言語に合わせて作れる。
function agoLabel(ms) {
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  if (ms < MINUTE) return format.format(0, 'second'); // "now"(今)
  if (ms < HOUR) return format.format(-Math.floor(ms / MINUTE), 'minute');
  if (ms < DAY) return format.format(-Math.floor(ms / HOUR), 'hour');
  return format.format(-Math.floor(ms / DAY), 'day');
}

// 画面の部品を1つ作る小さな道具。文字は必ず textContent で入れる(HTML として解釈させない)。
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// 利用枠1つ分(GPU または TPU)の表示を作る。
function createQuota(name, reading, state, now) {
  const freshness = freshnessOf(reading, state, now);
  const known = freshness !== 'reset'; // リセット後は残り時間が分からないので、数字を出さない

  const section = element('section', `quota ${known ? levelOf(reading) : ''} ${freshness}`);

  const head = element('div', 'head');
  head.append(
    element('span', 'name', name),
    element('span', 'left', known ? t('left', [durationLabel(reading.remainingMin)]) : t('unknown'))
  );

  // 横棒は「残っている割合」を表す。
  const bar = element('div', 'bar');
  const fill = element('div', 'fill');
  fill.style.width = known ? `${Math.round((reading.remainingMin / reading.limitMin) * 100)}%` : '0%';
  bar.append(fill);

  const used = reading.limitMin - reading.remainingMin;
  const usage = element(
    'p',
    'usage',
    t('usedOf', [durationLabel(known ? used : 0), durationLabel(reading.limitMin)])
  );
  usage.hidden = !known;

  const readTime = new Date(reading.readAt).toLocaleString(language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const read = element('p', 'read', t('lastRead', [readTime, agoLabel(now - reading.readAt)]));

  section.append(head, bar, usage, read);
  if (freshness !== 'fresh') {
    const message = freshness === 'reset' ? t('staleReset') : t('staleAging');
    section.append(element('p', 'warning', message));
  }
  return section;
}

async function render() {
  const state = await loadState();
  const now = Date.now();

  const sections = [];
  if (state.gpu) sections.push(createQuota('GPU', state.gpu, state, now));
  if (state.tpu) sections.push(createQuota('TPU', state.tpu, state, now));
  quotaList.replaceChildren(...sections);

  const hasReading = sections.length > 0;
  emptyNote.hidden = hasReading;
  resetSection.hidden = !hasReading;
  if (!hasReading) return;

  const reset = nextReset(state, now);
  const resetTime = new Date(reset.at).toLocaleString(language, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  resetLine.textContent = t('resetIn', [countdownLabel(reset.at - now), resetTime]);
  resetSource.textContent = reset.confirmed ? t('resetConfirmed') : t('resetAssumed');
}

// 設定ページを新しいタブで開く。開いたページを content.js が読み取るので、これが「更新ボタン」になる。
openSettingsButton.addEventListener('click', async () => {
  await chrome.tabs.create({ url: SETTINGS_URL });
  window.close();
});

// HTML 側で data-i18n="キー" と書いた要素に、対応する文言を流し込む。
for (const node of document.querySelectorAll('[data-i18n]')) {
  node.textContent = t(node.dataset.i18n);
}

// ポップアップを開いている間に新しい値が保存されたら、表示も更新する。
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) render();
});

render();

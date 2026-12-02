// 自動テスト。実行方法: このフォルダの1つ上(リポジトリの一番上)で `node --test`
// Node.js に最初から入っている機能だけを使うので、追加のインストールは不要。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const readJson = (file) => JSON.parse(read(file));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

// ---------------------------------------------------------------------------
// 偽物のページ。本物のブラウザの代わりに、テストで必要な最小限の機能だけを持たせている。
// el('p', {}, '文字') や el('div', {}, [子, 子]) のように組み立てる。
// ---------------------------------------------------------------------------
function el(tag, attrs = {}, children = []) {
  const node = {
    tagName: tag.toUpperCase(),
    attrs,
    children: [],
    parentElement: null,
    text: typeof children === 'string' ? children : '',
    get textContent() {
      return this.text + this.children.map((child) => child.textContent).join('');
    },
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const siblings = this.parentElement.children;
      return siblings[siblings.indexOf(this) - 1] || null;
    },
    // closest('[role="tooltip"]') の形だけに対応している。
    closest(selector) {
      const role = selector.match(/\[role="(\w+)"\]/)[1];
      for (let node = this; node; node = node.parentElement) {
        if (node.attrs.role === role) return node;
      }
      return null;
    },
    // querySelectorAll('p') のように、タグ名での検索だけに対応している。
    querySelectorAll(tagName) {
      const found = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (child.tagName === tagName.toUpperCase()) found.push(child);
          visit(child);
        }
      };
      visit(this);
      return found;
    },
  };
  if (Array.isArray(children)) {
    for (const child of children) {
      child.parentElement = node;
      node.children.push(child);
    }
  }
  return node;
}

// Chrome の翻訳機能は、文字を <font><font>…</font></font> で包んで置き換える。それを再現する。
const translated = (text) => [el('font', {}, [el('font', {}, text)])];

// ---- ここから下は、2026年12月2日に実際の Kaggle の画面で確認した構造を写したもの ----
// (数値は見本。実際のアカウントの値ではない)

// 設定ページ(/settings)の Quotas 欄の1行。
function settingsRow(label, value, wrap = (text) => text) {
  return el('div', { id: 'quotas' }, [
    el('div', {}, [el('div', {}, wrap(label)), el('p', {}, wrap(value))]),
    el('div', {}, [el('span', { role: 'progressbar', 'aria-valuenow': '25' })]),
    el('div', {}, [el('span', {}, [el('a', {}, [el('span', {}, 'info')])])]),
  ]);
}

function settingsPage({ gpu = '07:23 / 30 hrs', tpu = '00:00 / 20 hrs', wrap } = {}) {
  return el('body', {}, [
    el('h2', {}, 'Quotas'),
    el('div', {}, [
      settingsRow('Private Datasets', '3.69 GB / 214.75 GB', wrap),
      settingsRow('Private Models', '0 B / 214.75 GB', wrap),
      settingsRow('Kaggle GPU', gpu, wrap),
      settingsRow('Kaggle TPU', tpu, wrap),
      settingsRow('Daily AI Models', '$0.00 / $10.00', wrap),
      settingsRow('Monthly AI Models', '$0.00 / $100.00', wrap),
    ]),
  ]);
}

// アカウントメニュー(右上の画像を押すと開く)の「Your Kaggle Quota」欄。
function accountMenu({ gpu = '22h 37m available of 30h', tooltip, wrap = (text) => text } = {}) {
  const ring = () => el('div', {}, [el('span', { tabindex: '0' }, [el('svg')])]);
  const nodes = [
    el('div', {}, [
      el('div', {}, [el('span', {}, 'memory'), el('div', {}, wrap('Your Kaggle Quota'))]),
      el('div', {}, [
        el('div', {}, [el('span', {}, 'GPU'), el('div', {}, [el('p', {}, wrap(gpu)), ring()])]),
      ]),
      el('div', {}, [
        el('div', {}, [
          el('span', {}, 'AI'),
          el('div', {}, [el('p', {}, wrap('Daily: $10.00 available of $10.00')), ring()]),
        ]),
        el('div', {}, [
          el('div', { role: 'presentation' }),
          el('div', {}, [el('p', {}, wrap('Monthly: $100.00 available of $100.00')), ring()]),
        ]),
        el('p', {}, [el('a', {}, 'Kaggle Benchmarks')]),
      ]),
    ]),
  ];
  // 丸いグラフにカーソルを合わせたときだけ、補足表示がページの末尾に追加される。
  if (tooltip) {
    nodes.push(el('div', { role: 'tooltip' }, [el('div', {}, [el('p', {}, wrap(tooltip))])]));
  }
  return el('body', {}, nodes);
}

const GPU_TOOLTIP = 'Used: 7h:23m, Reserved by running sessions: 0h:0m, Reset in 67h:30m';

// Chrome 158 のページ翻訳(英語 → 日本語)が、上の見本を実際にどう書き換えたかの記録(2026年12月2日)。
const TRANSLATED = {
  settingsGpu: '07:23 / 30時間', // 元: 07:23 / 30 hrs
  settingsTpu: '00:00 / 20時間', // 元: 00:00 / 20 hrs
  settingsMoney: '0.00ドル / 10.00ドル', // 元: $0.00 / $10.00
  menu: '30時間中22時間37分利用可能', // 元: 22h 37m available of 30h(語順が入れ替わる)
  menuMinutes: '30時間のうち45分利用可能', // 元: 45m available of 30h
  menuFull: '30時間利用可能', // 元: 30h available of 30h(2つの数字が1つにまとめられる)
  menuMoney: '毎日：10.00ドル利用可能', // 元: Daily: $10.00 available of $10.00
  tooltip: '使用時間: 7時間23分、実行中のセッションにより予約済み: 0時間0分、リセットまで67時間30分',
};

// ---------------------------------------------------------------------------
// 拡張のファイルを「箱」の中で読み込む道具。
// ---------------------------------------------------------------------------

// extract.js(ページを読む部品)を読み込む。
function loadExtract() {
  const box = vm.createContext({});
  vm.runInContext(
    read('extract.js') +
      '\n;globalThis.api = { findDurations, parseUsedOfLimit, parseAvailableOf, parseTooltip, readQuotas };',
    box
  );
  return box.api;
}

// 偽物の chrome。store が保存場所の代わり、badge がツールバーのバッジの代わりになる。
function fakeChrome(initialState) {
  const store = initialState ? { quota: initialState } : {};
  const badge = { text: null, color: null };
  const chrome = {
    storage: {
      local: {
        get: async (key) => ({ [key]: store[key] }),
        set: async (items) => Object.assign(store, items),
      },
    },
    action: {
      setBadgeText: async ({ text }) => (badge.text = text),
      setBadgeBackgroundColor: async ({ color }) => (badge.color = color),
      setBadgeTextColor: async () => {},
    },
  };
  return { chrome, store, badge };
}

// shared.js(共通部品)を読み込む。
function loadShared(initialState) {
  const fake = fakeChrome(initialState);
  const box = vm.createContext({ chrome: fake.chrome });
  vm.runInContext(
    read('shared.js') +
      '\n;globalThis.api = { mergeReadings, nextReset, freshnessOf, levelOf, splitMinutes, badgeFor, updateBadge, loadState, saveState, DEFAULT_RESET_ANCHOR };',
    box
  );
  return { ...box.api, badge: fake.badge, store: fake.store };
}

// vm の箱の中で作られた値は、そのままだと assert.deepEqual で比べられないので、作り直してから比べる。
const plain = (value) => JSON.parse(JSON.stringify(value));

// ---------------------------------------------------------------------------
// 文字列の解析
// ---------------------------------------------------------------------------

test('findDurations: 文中の「長さ」を分に直して取り出す', () => {
  const { findDurations } = loadExtract();
  assert.deepEqual(plain(findDurations('22h 37m available of 30h')), [1357, 1800]);
  assert.deepEqual(plain(findDurations('45m available of 30h')), [45, 1800]);
  assert.deepEqual(plain(findDurations('Reset in 67h:30m')), [4050]);
  assert.deepEqual(plain(findDurations(TRANSLATED.menu)), [1800, 1357]);
  assert.deepEqual(plain(findDurations(TRANSLATED.tooltip)), [443, 0, 4050]);
  assert.deepEqual(plain(findDurations('3 months ago, 5 hats')), []); // 単位に見えるだけの英単語は拾わない
});

test('parseUsedOfLimit: 設定ページの「使用 時:分 / 上限」を読む', () => {
  const { parseUsedOfLimit } = loadExtract();
  assert.deepEqual(plain(parseUsedOfLimit('07:23 / 30 hrs')), { remainingMin: 1357, limitMin: 1800 });
  assert.deepEqual(plain(parseUsedOfLimit('00:00 / 20 hrs')), { remainingMin: 1200, limitMin: 1200 });
  // 上限を超えて使っていても、残りはマイナスにしない
  assert.deepEqual(plain(parseUsedOfLimit('30:05 / 30 hrs')), { remainingMin: 0, limitMin: 1800 });
  // 単位が翻訳されていても読める
  assert.deepEqual(plain(parseUsedOfLimit(TRANSLATED.settingsGpu)), { remainingMin: 1357, limitMin: 1800 });
});

test('parseUsedOfLimit: 時間の枠ではないものは読まない', () => {
  const { parseUsedOfLimit } = loadExtract();
  assert.equal(parseUsedOfLimit('3.69 GB / 214.75 GB'), null);
  assert.equal(parseUsedOfLimit('$0.00 / $10.00'), null);
  assert.equal(parseUsedOfLimit(TRANSLATED.settingsMoney), null);
  assert.equal(parseUsedOfLimit('07:75 / 30 hrs'), null); // 75分はありえない
  assert.equal(parseUsedOfLimit('00:00 / 0 hrs'), null);
  assert.equal(parseUsedOfLimit('Posted at 07:23 / 30 comments so far'), null);
});

test('parseAvailableOf: アカウントメニューの「残り / 上限」を読む', () => {
  const { parseAvailableOf } = loadExtract();
  assert.deepEqual(plain(parseAvailableOf('22h 37m available of 30h')), { remainingMin: 1357, limitMin: 1800 });
  assert.deepEqual(plain(parseAvailableOf('30h available of 30h')), { remainingMin: 1800, limitMin: 1800 });
  assert.deepEqual(plain(parseAvailableOf('45m available of 30h')), { remainingMin: 45, limitMin: 1800 });
  assert.deepEqual(plain(parseAvailableOf('0h available of 30h')), { remainingMin: 0, limitMin: 1800 });
  // 翻訳で語順が入れ替わっても、小さいほうを残りとして読む
  assert.deepEqual(plain(parseAvailableOf(TRANSLATED.menu)), { remainingMin: 1357, limitMin: 1800 });
  assert.deepEqual(plain(parseAvailableOf(TRANSLATED.menuMinutes)), { remainingMin: 45, limitMin: 1800 });
  // 翻訳で数字が1つにまとめられたものは、残りか上限か区別できないので読まない
  assert.equal(parseAvailableOf(TRANSLATED.menuFull), null);
  assert.equal(parseAvailableOf('Daily: $10.00 available of $10.00'), null); // 金額の枠
  assert.equal(parseAvailableOf(TRANSLATED.menuMoney), null);
  assert.equal(parseAvailableOf('30h'), null);
});

test('parseTooltip: 補足表示から、使用・予約・リセットまでの時間を読む', () => {
  const { parseTooltip } = loadExtract();
  assert.deepEqual(plain(parseTooltip(GPU_TOOLTIP)), { usedMin: 443, reservedMin: 0, resetInMin: 4050 });
  assert.deepEqual(plain(parseTooltip(TRANSLATED.tooltip)), { usedMin: 443, reservedMin: 0, resetInMin: 4050 });
  assert.equal(parseTooltip('Used: $0.00'), null); // 金額の枠の補足表示
});

// ---------------------------------------------------------------------------
// ページ全体からの読み取り
// ---------------------------------------------------------------------------

test('readQuotas: 設定ページから GPU と TPU を読み、容量や金額の行は無視する', () => {
  const { readQuotas } = loadExtract();
  assert.deepEqual(plain(readQuotas(settingsPage())), {
    gpu: { remainingMin: 1357, limitMin: 1800 },
    tpu: { remainingMin: 1200, limitMin: 1200 },
  });
});

test('readQuotas: アカウントメニューから GPU を読む', () => {
  const { readQuotas } = loadExtract();
  assert.deepEqual(plain(readQuotas(accountMenu())), { gpu: { remainingMin: 1357, limitMin: 1800 } });
});

test('readQuotas: 補足表示が出ているときは、リセットまでの時間も読む', () => {
  const { readQuotas } = loadExtract();
  assert.deepEqual(plain(readQuotas(accountMenu({ tooltip: GPU_TOOLTIP }))), {
    gpu: { remainingMin: 1357, limitMin: 1800 },
    resetInMin: 4050,
  });
  // 金額の枠の補足表示では何も読まない
  assert.equal(readQuotas(accountMenu({ tooltip: 'Used: $0.00' })).resetInMin, undefined);
});

test('readQuotas: 翻訳機能で書き換えられたページでも読める', () => {
  const { readQuotas } = loadExtract();
  const settings = settingsPage({ gpu: TRANSLATED.settingsGpu, tpu: TRANSLATED.settingsTpu, wrap: translated });
  assert.deepEqual(plain(readQuotas(settings)), {
    gpu: { remainingMin: 1357, limitMin: 1800 },
    tpu: { remainingMin: 1200, limitMin: 1200 },
  });
  const menu = accountMenu({ gpu: TRANSLATED.menu, tooltip: TRANSLATED.tooltip, wrap: translated });
  assert.deepEqual(plain(readQuotas(menu)), { gpu: { remainingMin: 1357, limitMin: 1800 }, resetInMin: 4050 });
  // 数字が1つにまとめられた場合は GPU を読み飛ばす(間違った値は返さない)
  const full = accountMenu({ gpu: TRANSLATED.menuFull, wrap: translated });
  assert.deepEqual(plain(readQuotas(full)), {});
});

test('readQuotas: 利用枠と関係のない文章は読まない', () => {
  const { readQuotas } = loadExtract();
  const page = el('body', {}, [
    el('div', {}, [el('span', {}, 'Comment'), el('p', {}, 'I trained for 3h and then 5h')]),
    el('div', {}, [el('div', {}, 'Kaggle GPU'), el('p', {}, 'See the docs for details')]),
    el('p', {}, '07:23 / 30 hrs'), // 見出しがない
  ]);
  assert.deepEqual(plain(readQuotas(page)), {});
});

// ---------------------------------------------------------------------------
// 保存する内容
// ---------------------------------------------------------------------------

test('mergeReadings: 読み取った値に時刻を付けて取り込む。保存するのは数値だけ', () => {
  const { mergeReadings } = loadShared();
  const now = 1_800_000_000_000;
  const next = plain(mergeReadings({}, { gpu: { remainingMin: 1357, limitMin: 1800 } }, now));
  assert.deepEqual(next, { gpu: { remainingMin: 1357, limitMin: 1800, readAt: now } });

  // 余計な情報が紛れ込んでも保存しない(ユーザー名などを保存しないことの確認)
  const withExtra = mergeReadings({}, { gpu: { remainingMin: 1, limitMin: 2, user: 'someone' } }, now);
  assert.deepEqual(Object.keys(withExtra.gpu).sort(), ['limitMin', 'readAt', 'remainingMin']);
});

test('mergeReadings: 同じ値を続けて読んだときは保存し直さない', () => {
  const { mergeReadings } = loadShared();
  const now = 1_800_000_000_000;
  const state = { gpu: { remainingMin: 1357, limitMin: 1800, readAt: now } };
  const found = { gpu: { remainingMin: 1357, limitMin: 1800 } };
  assert.equal(mergeReadings(state, found, now + 30 * 1000), null);
  // 1分以上たてば、値が同じでも「最後に読んだ時刻」を更新する
  assert.equal(mergeReadings(state, found, now + 2 * MINUTE).gpu.readAt, now + 2 * MINUTE);
  // 値が変われば、すぐに保存する
  const changed = mergeReadings(state, { gpu: { remainingMin: 1300, limitMin: 1800 } }, now + 1000);
  assert.equal(changed.gpu.remainingMin, 1300);
});

test('mergeReadings: GPU だけを読んだときは、以前の TPU の値を残す', () => {
  const { mergeReadings } = loadShared();
  const now = 1_800_000_000_000;
  const state = { tpu: { remainingMin: 1200, limitMin: 1200, readAt: now - DAY } };
  const next = mergeReadings(state, { gpu: { remainingMin: 1357, limitMin: 1800 } }, now);
  assert.equal(next.tpu.readAt, now - DAY);
  assert.equal(next.gpu.readAt, now);
});

test('mergeReadings: リセットまでの時間を時刻に直し、5分単位に丸めて保存する', () => {
  const { mergeReadings } = loadShared();
  // 2026-12-02 04:31:20 UTC に "Reset in 67h:30m" と表示されていた(実際に確認した値)
  const now = Date.UTC(2026, 11, 2, 4, 31, 20);
  const next = mergeReadings({}, { resetInMin: 67 * 60 + 30 }, now);
  assert.equal(new Date(next.resetAnchor).toISOString(), '2026-12-05T00:00:00.000Z');
  // 1分後に "67h:29m" と表示されても同じ時刻になるので、保存し直さない
  assert.equal(mergeReadings(next, { resetInMin: 67 * 60 + 29 }, now + MINUTE), null);
});

// ---------------------------------------------------------------------------
// リセット時刻・鮮度・残りの少なさ
// ---------------------------------------------------------------------------

test('nextReset: 読み取っていないときは、土曜 0:00 UTC を次のリセットとする', () => {
  const { nextReset, DEFAULT_RESET_ANCHOR } = loadShared();
  assert.equal(new Date(DEFAULT_RESET_ANCHOR).getUTCDay(), 6); // 6 = 土曜
  const wednesday = Date.UTC(2026, 11, 2, 4, 30);
  const reset = nextReset({}, wednesday);
  assert.equal(new Date(reset.at).toISOString(), '2026-12-05T00:00:00.000Z');
  assert.equal(reset.confirmed, false);
  // 何週間たっても、次の土曜を返す
  const later = nextReset({}, Date.UTC(2027, 0, 20, 12, 0));
  assert.equal(new Date(later.at).toISOString(), '2027-01-23T00:00:00.000Z');
  // リセットの瞬間は、次の週のリセットを返す
  assert.equal(nextReset({}, DEFAULT_RESET_ANCHOR).at, DEFAULT_RESET_ANCHOR + WEEK);
});

test('nextReset: 画面から読み取った時刻があれば、それを1週間ごとに繰り返す', () => {
  const { nextReset } = loadShared();
  const anchor = Date.UTC(2026, 11, 6, 12, 0); // 仮に日曜 12:00 UTC だった場合
  const reset = nextReset({ resetAnchor: anchor }, anchor + 3 * DAY);
  assert.equal(reset.at, anchor + WEEK);
  assert.equal(reset.confirmed, true);
  assert.equal(nextReset({ resetAnchor: anchor }, anchor - HOUR).at, anchor);
});

test('freshnessOf: 1日たつと aging、読んだ後にリセットがあると reset', () => {
  const { freshnessOf } = loadShared();
  const reset = Date.UTC(2026, 11, 5, 0, 0);
  const reading = (readAt) => ({ remainingMin: 600, limitMin: 1800, readAt });
  const monday = reset + 2 * DAY;
  assert.equal(freshnessOf(reading(monday - HOUR), {}, monday), 'fresh');
  assert.equal(freshnessOf(reading(monday - DAY), {}, monday), 'aging');
  assert.equal(freshnessOf(reading(reset - HOUR), {}, monday), 'reset');
  assert.equal(freshnessOf(reading(reset - HOUR), {}, reset + MINUTE), 'reset');
  assert.equal(freshnessOf(reading(reset + MINUTE), {}, reset + 2 * MINUTE), 'fresh');
});

test('levelOf: 3分の1以下で low、10%以下で critical', () => {
  const { levelOf } = loadShared();
  const reading = (remainingMin) => ({ remainingMin, limitMin: 1800 });
  assert.equal(levelOf(reading(1800)), 'normal');
  assert.equal(levelOf(reading(601)), 'normal');
  assert.equal(levelOf(reading(600)), 'low'); // 30時間中の10時間
  assert.equal(levelOf(reading(181)), 'low');
  assert.equal(levelOf(reading(180)), 'critical'); // 30時間中の3時間
  assert.equal(levelOf(reading(0)), 'critical');
});

// ---------------------------------------------------------------------------
// バッジ
// ---------------------------------------------------------------------------

test('badgeFor: 残り時間を時間単位で、1時間未満は分単位で表示する', () => {
  const { badgeFor } = loadShared();
  const now = Date.UTC(2026, 11, 2, 12, 0);
  const state = (remainingMin) => ({ gpu: { remainingMin, limitMin: 1800, readAt: now - HOUR } });
  assert.deepEqual(plain(badgeFor(state(1357), now)), { text: '22h', color: '#1A73E8' });
  assert.deepEqual(plain(badgeFor(state(1800), now)), { text: '30h', color: '#1A73E8' });
  assert.deepEqual(plain(badgeFor(state(480), now)), { text: '8h', color: '#B06000' });
  assert.deepEqual(plain(badgeFor(state(60), now)), { text: '1h', color: '#D93025' });
  assert.deepEqual(plain(badgeFor(state(45), now)), { text: '45m', color: '#D93025' });
  assert.deepEqual(plain(badgeFor(state(0), now)), { text: '0h', color: '#D93025' });
});

test('badgeFor: 古い値は灰色にし、リセット後は数字の代わりに「?」を出す', () => {
  const { badgeFor } = loadShared();
  const now = Date.UTC(2026, 11, 4, 12, 0); // 金曜。次のリセットは翌日の土曜 0:00 UTC
  const gpu = { remainingMin: 480, limitMin: 1800, readAt: now - 2 * DAY };
  assert.deepEqual(plain(badgeFor({ gpu }, now)), { text: '8h', color: '#5F6368' });
  assert.deepEqual(plain(badgeFor({ gpu }, now + DAY)), { text: '?', color: '#5F6368' });
  assert.equal(badgeFor({}, now).text, ''); // 一度も読んでいなければ何も出さない
  assert.equal(badgeFor({ tpu: gpu }, now).text, ''); // バッジは GPU だけを表示する
});

test('updateBadge: 保存済みの値をツールバーのバッジに反映する', async () => {
  const shared = loadShared({ gpu: { remainingMin: 1357, limitMin: 1800, readAt: Date.now() } });
  await shared.updateBadge();
  assert.equal(shared.badge.text, '22h');
  assert.equal(shared.badge.color, '#1A73E8');

  const empty = loadShared();
  await empty.updateBadge();
  assert.equal(empty.badge.text, '');
});

// ---------------------------------------------------------------------------
// コンテンツスクリプト(Kaggle のページ内で動く部分)全体の流れ
// ---------------------------------------------------------------------------

// shared.js・extract.js・content.js を manifest と同じ順番で読み込み、偽物のページの上で動かす。
function runContentScript(page) {
  const fake = fakeChrome();
  const observers = [];
  const timers = [];
  const box = vm.createContext({
    chrome: fake.chrome,
    document: {
      documentElement: page,
      querySelectorAll: (selector) => page.querySelectorAll(selector),
    },
    // 画面の変化を見張る機能の代わり。notify() を呼ぶと「変化があった」ことにできる。
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        this.active = false;
        observers.push(this);
      }
      observe() {
        this.active = true;
      }
      disconnect() {
        this.active = false;
      }
    },
    setTimeout: (callback) => timers.push(callback),
  });
  const files = readJson('manifest.json').content_scripts[0].js;
  vm.runInContext(files.map(read).join('\n;\n'), box);
  const settle = () => new Promise((resolve) => setImmediate(resolve)); // 保存が終わるのを待つ
  return {
    store: fake.store,
    observer: observers[0],
    settle,
    // 画面が変化し、0.5秒たった、という状況を作る。
    async change() {
      observers[0].callback();
      observers[0].callback(); // 続けて変化しても、調べ直すのは1回だけ
      const pending = timers.splice(0);
      for (const callback of pending) callback();
      await settle();
      return pending.length;
    },
  };
}

test('content.js: ページを開いたときに読み取り、画面が変わったら読み直して保存する', async () => {
  const page = el('body', {}, [el('div', {}, [el('p', {}, 'Loading…')])]);
  const script = runContentScript(page);
  await script.settle();
  assert.equal(script.store.quota, undefined); // まだ利用枠が表示されていない

  // Kaggle が設定ページの中身を描画した
  const settings = settingsPage();
  settings.parentElement = page;
  page.children.push(settings);
  assert.equal(await script.change(), 1);
  assert.equal(script.store.quota.gpu.remainingMin, 1357);
  assert.equal(script.store.quota.tpu.remainingMin, 1200);
  assert.equal(typeof script.store.quota.gpu.readAt, 'number');
});

test('content.js: 保存場所に触れなくなったら(拡張の更新直後など)見張りをやめる', async () => {
  const script = runContentScript(settingsPage());
  await script.settle();
  assert.equal(script.observer.active, true);
  script.store.quota = undefined;
  Object.defineProperty(script.store, 'quota', {
    get() {
      throw new Error('Extension context invalidated.');
    },
  });
  await script.change();
  assert.equal(script.observer.active, false);
});

// ---------------------------------------------------------------------------
// 設定ファイル
// ---------------------------------------------------------------------------

test('文言: 英語と日本語でキーがそろい、コードが使うキーはすべて定義されている', () => {
  const en = readJson('_locales/en/messages.json');
  const ja = readJson('_locales/ja/messages.json');
  assert.deepEqual(Object.keys(ja).sort(), Object.keys(en).sort());

  const used = new Set();
  for (const file of ['popup.js', 'popup.html', 'manifest.json']) {
    for (const m of read(file).matchAll(/\bt\('(\w+)'|data-i18n="(\w+)"|__MSG_(\w+)__/g)) {
      used.add(m[1] || m[2] || m[3]);
    }
  }
  for (const key of used) assert.ok(en[key], `文言がありません: ${key}`);
  for (const key of Object.keys(en)) assert.ok(used.has(key), `使われていない文言です: ${key}`);

  // $1 のような差し込み位置の数も、2言語でそろっていること
  const slots = (message) => (message.match(/\$\d/g) || []).sort().join();
  for (const key of Object.keys(en)) {
    assert.equal(slots(ja[key].message), slots(en[key].message), `差し込み位置が違います: ${key}`);
  }
});

test('manifest: 参照しているファイルが存在し、説明文はストアの上限(132文字)以内', () => {
  const manifest = readJson('manifest.json');
  const files = [
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    manifest.action.default_popup,
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((script) => script.js),
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), `ありません: ${file}`);
  for (const locale of ['en', 'ja']) {
    const description = readJson(`_locales/${locale}/messages.json`).extDescription.message;
    assert.ok(description.length <= 132, `${locale} の説明文が長すぎます`);
  }
});

test('manifest: 権限は最小限で、ページを読むのは www.kaggle.com だけ', () => {
  const manifest = readJson('manifest.json');
  assert.deepEqual(manifest.permissions, ['storage', 'alarms']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://www.kaggle.com/*']);
});

test('通信しない: 拡張のコードに、外部と通信する命令が含まれていない', () => {
  for (const file of ['shared.js', 'extract.js', 'content.js', 'background.js', 'popup.js']) {
    assert.doesNotMatch(read(file), /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|\.cookie\b/, file);
  }
});

// 実際の Chrome に拡張を読み込み、一連の動作を自動で確かめるスクリプト。
//
// 使い方:  node tools/check_in_chrome.mjs
//
// - 使い捨てのプロフィール(設定の入れ物)で Chrome を画面なしで起動するので、普段の Chrome には影響しない。
// - 本物の Kaggle には接続しない。www.kaggle.com へのアクセスを横取りして、見本の数値を入れた偽ページを返す。
// - Chrome の場所が違うときは、環境変数 CHROME_PATH で指定する。
// - Node.js に最初から入っている機能だけを使う。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const extensionPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-quota-badge-check-'));

// Chrome を外から操作する仕組み(DevTools Protocol)を、パイプ接続で使う。
// --enable-unsafe-extension-debugging は、この仕組みから拡張を読み込むために必要な指定。
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] }
);

// ---------------------------------------------------------------------------
// Chrome とのやり取り。命令も返事も JSON で、1通ごとに \0(ヌル文字)で区切られている。
// ---------------------------------------------------------------------------
let nextId = 1;
const waiting = new Map(); // 返事を待っている命令
const listeners = []; // Chrome 側から届く通知を受け取る関数
let buffer = '';
chrome.stdio[4].on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  let end;
  while ((end = buffer.indexOf('\0')) !== -1) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    } else {
      for (const listener of listeners) listener(message);
    }
  }
});

function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, (message) =>
      message.error
        ? reject(new Error(`${method}: ${JSON.stringify(message.error)}`))
        : resolve(message.result)
    );
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ページや拡張の中で起きたエラーを集めておき、最後に「1件もないこと」を確かめる。
const problems = [];
listeners.push((message) => {
  if (message.method === 'Runtime.exceptionThrown') {
    const details = message.params.exceptionDetails;
    problems.push(details.exception?.description || details.text);
  }
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
    problems.push(message.params.entry.text);
  }
});

// 新しいタブを開き、そのタブを操作する道具を返す。
async function openTab(url) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Log.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  const tab = {
    sessionId,
    navigate: (to) => send('Page.navigate', { url: to }, sessionId),
    // タブの中で式を実行して、結果を受け取る。
    async evaluate(expression) {
      const reply = await send(
        'Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true },
        sessionId
      );
      if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails));
      return reply.result.value;
    },
  };
  if (url) await tab.navigate(url);
  return tab;
}

// そのタブから pattern に合う URL へのアクセスを横取りし、代わりに html を返す。
async function serveFake(tab, pattern, html) {
  await send('Fetch.enable', { patterns: [{ urlPattern: pattern }] }, tab.sessionId);
  listeners.push((message) => {
    if (message.method !== 'Fetch.requestPaused' || message.sessionId !== tab.sessionId) return;
    send(
      'Fetch.fulfillRequest',
      {
        requestId: message.params.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
        body: Buffer.from(html).toString('base64'),
      },
      tab.sessionId
    );
  });
}

// ---------------------------------------------------------------------------
// 偽物の Kaggle ページ。要素の並びは実際の画面(2026年12月)と同じで、数値は見本。
// ---------------------------------------------------------------------------

// 設定ページの Quotas 欄の1行。
const settingsRow = (label, value) =>
  `<div id="quotas"><div><div>${label}</div><p>${value}</p></div>` +
  `<div><span role="progressbar" aria-valuenow="25"></span></div>` +
  `<div><span><a><span>info</span></a></span></div></div>`;

const quotasSection =
  '<h2>Quotas</h2><div>' +
  settingsRow('Private Datasets', '3.69 GB / 214.75 GB') +
  settingsRow('Kaggle GPU', '07:23 / 30 hrs') +
  settingsRow('Kaggle TPU', '00:00 / 20 hrs') +
  settingsRow('Daily AI Models', '$0.00 / $10.00') +
  '</div>';

// 本物の Kaggle と同じく、ページを開いた少し後に中身を描画する。
const settingsPage = `<!doctype html><html lang="en"><head><title>Settings | Kaggle</title></head>
<body><div id="root"><p>Loading…</p></div>
<script>setTimeout(() => { document.getElementById('root').innerHTML = ${JSON.stringify(quotasSection)}; }, 300);</script>
</body></html>`;

// アカウントメニューを開き、丸いグラフにカーソルを合わせた状態を作る式(ページの読み込み直しはしない)。
const openAccountMenu = `(() => {
  document.getElementById('root').innerHTML = '<p>Home</p>';
  const menu = document.createElement('div');
  menu.innerHTML =
    '<div><span>memory</span><div>Your Kaggle Quota</div></div>' +
    '<div><div><span>GPU</span><div><p>2h 40m available of 30h</p><div><span tabindex="0"></span></div></div></div></div>' +
    '<div><div><span>AI</span><div><p>Daily: $10.00 available of $10.00</p></div></div></div>';
  const tooltip = document.createElement('div');
  tooltip.setAttribute('role', 'tooltip');
  tooltip.innerHTML = '<div><p>Used: 27h:20m, Reserved by running sessions: 0h:0m, Reset in 67h:30m</p></div>';
  document.body.append(menu, tooltip);
})()`;

// ---------------------------------------------------------------------------
// ここから確認の本体
// ---------------------------------------------------------------------------
const results = [];
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) console.log(`      actual:   ${JSON.stringify(actual)}\n      expected: ${JSON.stringify(expected)}`);
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const BLUE = [26, 115, 232, 255];
const AMBER = [176, 96, 0, 255];
const RED = [217, 48, 37, 255];
const GRAY = [95, 99, 104, 255];

try {
  // 1. 拡張を読み込む
  const { id } = await send('Extensions.loadUnpacked', { path: extensionPath });
  await sleep(1500);

  // 拡張自身のページ(ポップアップ)をタブとして開く。このタブからは chrome.* の機能を直接呼べる。
  const popup = await openTab(`chrome-extension://${id}/popup.html`);
  await sleep(800);
  const badge = async () => ({
    text: await popup.evaluate('chrome.action.getBadgeText({})'),
    color: await popup.evaluate('chrome.action.getBadgeBackgroundColor({})'),
  });
  const stored = () =>
    popup.evaluate(`chrome.storage.local.get('quota').then((data) => data.quota || null)`);
  const popupClasses = () =>
    popup.evaluate(`document.querySelector('.quota').className.trim().split(/\\s+/)`);

  check('読み込み直後: 何も保存されていない', await stored(), null);
  check('読み込み直後: バッジは空', (await badge()).text, '');
  check(
    '30分ごとのタイマーが登録されている',
    await popup.evaluate('chrome.alarms.getAll().then((all) => all.map((a) => [a.name, a.periodInMinutes]))'),
    [['refresh-badge', 30]]
  );
  check('ポップアップ: 未読み取りの案内が出ている', await popup.evaluate(`!document.getElementById('empty').hidden`), true);

  // 2. 偽物の設定ページを開く → コンテンツスクリプトが自動で読み取るはず
  const kaggle = await openTab();
  await serveFake(kaggle, 'https://www.kaggle.com/*', settingsPage);
  await kaggle.navigate('https://www.kaggle.com/settings');
  await sleep(2000);
  let state = await stored();
  check('設定ページ: GPU を読み取って保存', state && [state.gpu.remainingMin, state.gpu.limitMin], [1357, 1800]);
  check('設定ページ: TPU を読み取って保存', state && [state.tpu.remainingMin, state.tpu.limitMin], [1200, 1200]);
  check(
    '保存したのは数値と時刻だけ',
    state && [
      Object.keys(state).sort(),
      Object.keys(state.gpu).sort(),
      Object.values(state.gpu).every((value) => typeof value === 'number'),
    ],
    [['gpu', 'tpu'], ['limitMin', 'readAt', 'remainingMin'], true]
  );
  check('バッジ: 22h・青', await badge(), { text: '22h', color: BLUE });
  check(
    'ページは書き換えられていない',
    await kaggle.evaluate(`document.querySelectorAll('[id="quotas"]').length + '/' + document.querySelectorAll('script').length`),
    '4/1'
  );

  // 3. 同じページでアカウントメニューが開き、補足表示が出た
  await kaggle.evaluate(openAccountMenu);
  await sleep(1500);
  state = await stored();
  check('メニュー: GPU の新しい値を保存', state && [state.gpu.remainingMin, state.gpu.limitMin], [160, 1800]);
  check('メニュー: TPU は以前の値のまま', state && state.tpu.remainingMin, 1200);
  const expectedReset = Date.now() + (67 * 60 + 30) * MINUTE;
  check(
    '補足表示: リセット時刻を5分単位で保存',
    state && Math.abs(state.resetAnchor - expectedReset) <= 5 * MINUTE && state.resetAnchor % (5 * MINUTE) === 0,
    true
  );
  check('バッジ: 2h・赤', await badge(), { text: '2h', color: RED });

  // 4. Kaggle 以外のサイトでは、同じ内容のページでも動かない
  const other = await openTab();
  await serveFake(other, 'https://example.com/*', settingsPage);
  await other.navigate('https://example.com/settings');
  await sleep(1500);
  check('別サイト: 偽ページは表示されている', await other.evaluate(`document.querySelectorAll('[id="quotas"]').length`), 4);
  check('別サイト: 何も読み取らない', (await stored()).gpu.remainingMin, 160);

  // 5. ポップアップ(本物の chrome.i18n と保存データで描画される)
  await popup.navigate(`chrome-extension://${id}/popup.html`);
  await sleep(800);
  check('ポップアップ: GPU と TPU が並ぶ', await popup.evaluate(`[...document.querySelectorAll('.quota .name')].map((n) => n.textContent)`), ['GPU', 'TPU']);
  check('ポップアップ: 残りが少ないときの色分け', await popupClasses(), ['quota', 'critical', 'fresh']);
  check(
    'ポップアップ: 文言の抜けがない',
    await popup.evaluate(`[...document.querySelectorAll('[data-i18n]')].every((n) => n.textContent.length > 0) && !document.body.innerText.includes('undefined')`),
    true
  );
  check(
    'ポップアップ: リセット時刻は「画面から読み取った」と表示',
    await popup.evaluate(`document.getElementById('reset-source').textContent === chrome.i18n.getMessage('resetConfirmed')`),
    true
  );

  // 6. 古い値: 保存内容が変わると、サービスワーカーがバッジを切り替える
  const rewrite = (readAt, resetAnchor) =>
    popup.evaluate(`chrome.storage.local.get('quota').then((data) => chrome.storage.local.set({
      quota: { ...data.quota, gpu: { ...data.quota.gpu, readAt: ${readAt} }, resetAnchor: ${resetAnchor} },
    }))`);
  await rewrite(Date.now() - 2 * DAY, Date.now() + 3 * DAY);
  await sleep(800);
  check('2日前に読んだ値: バッジは灰色', await badge(), { text: '2h', color: GRAY });
  await rewrite(Date.now() - 2 * DAY, Date.now() - DAY);
  await sleep(800);
  check('読んだ後にリセットがあった: バッジは「?」', await badge(), { text: '?', color: GRAY });

  // 7. 画面の値が変わったら読み直し、開いたままのポップアップも更新される
  await kaggle.evaluate(`[...document.querySelectorAll('p')].find((p) => p.textContent.includes('available of 30h')).textContent = '9h 15m available of 30h'`);
  await sleep(1500);
  check('値の変化を読み直して保存', (await stored()).gpu.remainingMin, 555);
  check('ポップアップが自動で更新される', await popupClasses(), ['quota', 'low', 'fresh']);
  check('バッジ: 9h・橙', await badge(), { text: '9h', color: AMBER });

  check('エラーが1件も出ていない', problems, []);
  console.log(`\n${(await send('Browser.getVersion')).product}`);
} catch (error) {
  results.push(false);
  console.log('ERROR', error);
} finally {
  console.log(`${results.filter(Boolean).length} / ${results.length} passed`);
  await send('Browser.close').catch(() => {});
  chrome.kill();
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true }); // 使い捨てのプロフィールを片付ける
  process.exit(results.every(Boolean) ? 0 : 1);
}

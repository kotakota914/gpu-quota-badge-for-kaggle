// Kaggle のページの中で動く部分(コンテンツスクリプト)。
// manifest.json の指定により、www.kaggle.com のページを開くたびに Chrome が自動で読み込む。
// やることは「画面に利用枠が表示されたら読み取って保存する」だけで、ページの書き換えも通信もしない。

let waiting = false;

async function check() {
  waiting = false;
  try {
    const found = readQuotas(document); // extract.js
    // 利用枠が画面に出ていないとき(ほとんどの場合)は、ここで終わる。
    if (!found.gpu && !found.tpu && found.resetInMin === undefined) return;
    const next = mergeReadings(await loadState(), found); // shared.js
    if (next) await saveState(next); // 保存すると background.js に通知が届き、バッジが更新される
  } catch (error) {
    // 拡張を更新・削除した直後は、開いたままのページから保存場所に触れなくなる。
    // その場合は監視をやめる(ページを読み込み直せば新しい版が動き出す)。
    observer.disconnect();
  }
}

// Kaggle は画面の一部だけを書き換えて表示を切り替えるので、ページを開いた瞬間には
// 利用枠がまだ表示されていない。そこで、画面の変化を見張り、変化があったら調べ直す。
// 変化のたびに調べると重くなるため、0.5秒に1回までにまとめている。
const observer = new MutationObserver(() => {
  if (waiting) return;
  waiting = true;
  setTimeout(check, 500);
});
observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

check();

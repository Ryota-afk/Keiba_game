// レースの計算v2：速くする工夫の切り替え（`arch/race-sim-v2-tuning.md`§9・`devlog/wave27.md`§9）。
// ⭐速くする工夫は結果を1つも変えない。切っても入れても、全馬の位置は全部の歩で同じ（`tools/test-sim-v2-fast.mjs`が毎回確かめる）。
// ⚠️ゲームは触らない（いつも入れたまま）。切るのはテストと計測の道具だけ（`sim/index.js`の`setSimEngineForTools`と同じ扱い）。

/** 速くする工夫を使うか。 */
export let FAST = true;

/** ⚠️テストと計測の道具だけが呼ぶ：速くする工夫を切る（`false`）・戻す（`true`）。 */
export function setFastPathsForTools(on) {
  FAST = on !== false;
}

/**
 * ⚠️テストと計測の道具だけが使う：1歩の終わりごとに呼ぶ関数（歩の番号・状態）。ゲームは渡さない（いつも`null`）。
 * 結果には歩2つに1回の位置しか残らないので、全部の歩の位置を比べる時に使う。
 */
export let stepObserver = null;
export function setStepObserverForTools(fn) {
  stepObserver = fn ?? null;
}

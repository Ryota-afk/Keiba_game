// レースの計算v2：節目ごとの状態の写し（`arch/race-sim-v2.md`§6-2・`arch/race-sim-v2-tuning.md`§9の③）。
// ⭐速くする工夫（結果は変わらない）：判断カードの後の計算し直し（`resumeRaceSimV2`）を、頭からではなく、選んだ時刻より前の写しから始める。
// 写しを取るのは、先頭の馬が択の節目（道中の択・直線の択。`cards.js`の`midFrom`・`strFrom`）に着いた歩の頭（どの馬が択を選ぶより前）。
// 全部のレースで同じ所で取る（プレイヤーの馬だけの仕組みではない。1レースに2回・数KB）。
// ⚠️写しから始めてよいのは、その写しの時点までの状態が、択を足した入力で頭から計算した時と同じ場合だけ（`pickFork`の条件）。
// 当てはまらなければ頭から計算し直す。同じになることは`tools/test-sim-v2-fast.mjs`が毎回確かめる。

import { DT } from "./constants.js";
import { applyManualMoves } from "./cards.js";

/** ⚠️テストと計測の道具だけが読む：計算し直しを、写しから始めた回数・頭から始めた回数。 */
export const forkCounts = { fromFork: 0, fromStart: 0 };

/** 結果→{ rec, forks }。結果の項目を増やさないために、結果の外に持つ（結果が捨てられれば一緒に捨てられる）。 */
const STORE = new WeakMap();

/** 1段の写し：数値の配列は中身を写す。配列の中の入れ物（斜行の記録など）も1つずつ写す。 */
function cloneValue(v) {
  if (ArrayBuffer.isView(v)) return v.slice();
  if (Array.isArray(v)) return v.map((e) => (e && typeof e === "object" ? { ...e } : e));
  if (v instanceof Set) return new Set(v);
  if (v && typeof v === "object") throw new Error("状態の写し：写し方の分からない項目があります");
  return v;
}
function cloneFields(obj, skip) {
  const out = {};
  for (const key of Object.keys(obj)) if (key !== skip) out[key] = cloneValue(obj[key]);
  return out;
}
/** 写しを走っている状態へ戻す（写しは何度でも使えるように、ここでも中身を写す）。 */
function pasteFields(dst, src) {
  for (const key of Object.keys(src)) {
    if (ArrayBuffer.isView(src[key])) dst[key].set(src[key]);
    else dst[key] = cloneValue(src[key]);
  }
}

/**
 * 今の状態の写しを取る。`k`＝次に計算する歩の番号（その歩の「1 並べる・2 見る」は済んでいてもよい。やり直しても同じ値になる）。
 * @param {{ st:object, cards:object, stats:object, traits:object[], rec:object }} run
 */
export function takeFork(run, k, finished, nodeNext) {
  const { st, cards, stats, traits, rec } = run;
  return {
    k, finished, nodeNext,
    st: cloneFields(st),
    cards: cloneFields(cards),
    // `stats.cardChoices`は`cards.choices`と同じ配列（戻す時に同じ配列を指し直す）。
    stats: cloneFields(stats, "cardChoices"),
    vc: Float64Array.from(traits, (tr) => tr.vc), // 固定の値のうち、走っている間に変わるのは`vc`だけ（割って出た後の上乗せ）
    rec: { lastStep: rec.lastStep, polePtr: rec.polePtr, poles: rec.poleTimes.length, cornerPtr: rec.cornerPtr, corners: rec.cornerOrders.length },
  };
}

/**
 * 写しを、作ったばかりの状態（同じ入力に択を足したもの）へ戻す。記録は元のレースの記録の、写しの時点までを写す。
 * @param {object} fork - `takeFork`の戻り値 @param {object} baseRec - 元のレースの記録（`createRecorder`の入れ物）
 * @param {{ st:object, cards:object, stats:object, traits:object[], rec:object }} run
 */
export function restoreFork(fork, baseRec, run) {
  const { st, cards, stats, traits, rec } = run;
  pasteFields(st, fork.st);
  pasteFields(cards, fork.cards);
  pasteFields(stats, fork.stats);
  stats.cardChoices = cards.choices;
  for (let i = 0; i < traits.length; i += 1) traits[i].vc = fork.vc[i];
  const { n, recSteps } = rec;
  const len = fork.rec.lastStep + 1;
  for (const name of ["dist", "lateral", "speed"]) {
    for (let i = 0; i < n; i += 1) rec[name].set(baseRec[name].subarray(i * recSteps, i * recSteps + len), i * recSteps);
  }
  rec.lastStep = fork.rec.lastStep;
  rec.polePtr = fork.rec.polePtr;
  rec.poleTimes = baseRec.poleTimes.slice(0, fork.rec.poles).map((p) => ({ ...p }));
  rec.cornerPtr = fork.rec.cornerPtr;
  rec.cornerOrders = baseRec.cornerOrders.slice(0, fork.rec.corners).map((c) => ({ ...c, nums: [...c.nums] }));
}

/** 結果に、そのレースの記録と節目の写しを結び付ける。 */
export function keepForks(result, rec, forks) {
  STORE.set(result, { rec, forks });
}

/**
 * 計算し直しを始められる写しを選ぶ（無ければ`null`＝頭から計算し直す）。
 * 条件：①写しの時点（次に計算する歩の頭の時刻）が選んだ時刻`tFork`以前＝写しより前の歩では、足す択はまだ効いていない
 * （択の値は「時刻が`at`以後」の歩でしか読まれない）②その馬がその節目の択を、写しの時点でまだ選んでいない（規則でも手でも。
 * 選んでいれば、足す択に置き換わった後の状態と違う）。⚠️ほかの節目の択は、元の入力と足した入力で同じ（`resumeRaceSimV2`は同じ節目の択だけを替える）。
 * @param {object} base - 元の結果 @param {number} tFork @param {"mid"|"stretch"} phase @param {number} self - その馬の添字（いなければ−1）
 * @returns {{ fork:object, rec:object }|null}
 */
export function pickFork(base, tFork, phase, self) {
  const kept = STORE.get(base);
  const at = phase === "mid" ? "midAt" : "strAt";
  for (let f = (kept?.forks.length ?? 0) - 1; f >= 0; f -= 1) {
    const fork = kept.forks[f];
    if ((fork.k - 1) * DT > tFork) continue;
    if (self >= 0 && fork.cards[at][self] !== Infinity) continue;
    forkCounts.fromFork += 1;
    return { fork, rec: kept.rec };
  }
  forkCounts.fromStart += 1;
  return null;
}

/** 写しを戻した後：足した択を、その馬の状態へ入れる（頭から計算した時に`createCards`が入れるのと同じ値）。 */
export function applyForkChoice(cards, entries, plan, phase) {
  applyManualMoves(cards, entries, plan, phase);
}

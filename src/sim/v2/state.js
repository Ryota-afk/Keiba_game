// レースの計算v2：1頭ごとの固定の値と、走っている間の状態（`arch/race-sim-v2.md`§2-2・§3-3）。
// 純関数のみ。⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { streamRandom, RNG_STREAMS } from "../../core/rng.js";
import { normalizedAbilities } from "../stamina.js";
import { SIDE_COMFORT, VC_REF, VC_SPAN, DAY_FORM, LAT_SPEED_MIN, LAT_SPEED_SPAN } from "./constants.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 調子の倍率を3つの能力（スピード・瞬発力・勝負根性）に掛ける（今の計算と同じ扱い）。 */
function withFormFactor(ab, factor) {
  if (factor == null || factor === 1) return ab;
  return { ...ab, speed: ab.speed * factor, sharpness: ab.sharpness * factor, grit: ab.grit * factor };
}

/** 強さ（持続できる速さに効く分）。設計書§3-3。 */
function strengthOf(ab) {
  return 0.6 * ab.speed + 0.2 * ab.power + 0.2 * ab.grit;
}

/**
 * 発走の前に1回だけ決める固定の値。
 * ⭐乱数は用途ごと・馬ごとの別の列（設計書§2-5）。ここは`trait`の列だけを、決まった順に引く。
 * @returns {{num:number, isSelf:boolean, strategy:string, ab:object, vc:number, dash:number, latSpeed:number}[]}
 */
export function buildTraits({ seed, raceKey, surface, entries, plan, fieldFactor }) {
  const base = entries.map((e) => {
    const ab = withFormFactor(normalizedAbilities(e.horse), e.formFactor);
    return { ab, strength: strengthOf(ab) };
  });
  const meanStrength = base.reduce((sum, b) => sum + b.strength, 0) / Math.max(1, base.length);
  const vcRef = VC_REF[surface] ?? VC_REF.turf;
  return entries.map((e, i) => {
    const { ab, strength } = base[i];
    const rand01 = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "v2", "trait", e.num);
    const dash = clamp(0.5 * ab.speed + 0.3 * ab.power + 0.2 * ab.mentalStrength + (rand01() - 0.5) * 0.3, 0, 1);
    const dayForm = 1 + DAY_FORM * (2 * rand01() - 1);
    return {
      num: e.num,
      isSelf: !!e.isSelf,
      strategy: plan.strategies[e.num] ?? "senko",
      ab,
      // 持続できる速さ(m/s)。距離ごとの補正`DIST_TUNE`は段7で入れる（今は全距離1）。
      vc: vcRef * fieldFactor * (1 + VC_SPAN * (strength - meanStrength)) * dayForm,
      dash,
      latSpeed: LAT_SPEED_MIN + LAT_SPEED_SPAN * ab.wisdom,
    };
  });
}

/** 外へ出られる上限(m)＝幅員の狭いほう−1頭分（今の計算と同じ）。 */
export function xMaxOf(course) {
  return Math.max(SIDE_COMFORT, course.width.min - SIDE_COMFORT);
}

/**
 * 走っている間の状態（数値の配列）。ゲートの位置は馬番から（走らない馬の馬番は欠番のまま・今の計算と同じ）。
 */
export function createState(entries, xMax) {
  const n = entries.length;
  const maxNum = entries.reduce((m, e) => Math.max(m, e.num), 1);
  const gateSpacing = maxNum > 1 ? Math.min(SIDE_COMFORT, xMax / (maxNum - 1)) : SIDE_COMFORT;
  const st = {
    n,
    s: new Float64Array(n), // 内ラチ沿いに測った距離(m)
    x: new Float64Array(n), // 内ラチからの横の位置(m)
    v: new Float64Array(n), // 進む向きの速さ(m/s)
    vx: new Float64Array(n), // 横の速さ(m/s・外が正)
    W: new Float64Array(n).fill(1), // 脚の残り（段2から減る）
    vT: new Float64Array(n), // 騎手が狙う速さ（判断の層が書き、力の層が読む）
    xT: new Float64Array(n), // 騎手が狙う横の位置
    a: new Float64Array(n), // この歩の縦の加速度
    ax: new Float64Array(n), // この歩の横の加速度
    sOld: new Float64Array(n), // 1歩前の距離（棒・ゴールを通った時刻の補間に使う）
    kappa: new Float64Array(n), // 今いる所のコーナーの曲がり(1/m)
    cornerPtr: new Int32Array(n),
    extraMeters: new Float64Array(n),
    finishTime: new Array(n).fill(null),
    ord: Array.from({ length: n }, (_, i) => i), // sの大きい順
  };
  entries.forEach((e, i) => {
    st.x[i] = (e.num - 1) * gateSpacing;
    st.xT[i] = st.x[i];
  });
  return st;
}

/** `ord`を`s`の大きい順に並べ直す（ほぼ並んでいるので挿入で足りる。同じ`s`は前の並びのまま＝入力から決まる）。 */
export function sortOrder(st) {
  const { ord, s } = st;
  for (let p = 1; p < ord.length; p += 1) {
    const i = ord[p];
    let q = p - 1;
    while (q >= 0 && s[ord[q]] < s[i]) {
      ord[q + 1] = ord[q];
      q -= 1;
    }
    ord[q + 1] = i;
  }
}

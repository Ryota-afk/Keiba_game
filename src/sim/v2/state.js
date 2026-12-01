// レースの計算v2：1頭ごとの固定の値と、走っている間の状態（`arch/race-sim-v2.md`§2-2・§3-3）。
// 純関数のみ。⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { streamRandom, RNG_STREAMS } from "../../core/rng.js";
import { surfaceFactorFor } from "../../data/surfaceAptitude.js";
import { mudFactorFor } from "../../data/mudAptitude.js";
import { trendAdaptationOf } from "../pace.js";
import {
  normalizedAbilities, staminaAptitude, shortfallOf, staminaCapacity, weightFactor, REFERENCE_WEIGHT_KG,
} from "../stamina.js";
// ⚠️騎手の適性の倍率は今の計算と同じ関数を使う（段8で`raceSim.js`を退かすときに`sim/v2/`へ移す）。
import { jockeyAptitudeFactor } from "../raceSim.js";
import { RANK_LADDER, rankIndex } from "../../data/ranks.js";
import {
  SIDE_COMFORT, VC_REF, VC_SPAN, DAY_FORM, LAT_SPEED_MIN, LAT_SPEED_SPAN, TW_REF, TW_CAPACITY_REF, PEAK, PEAK_SPAN,
  SHORTFALL_PEAK, KNEE_MAX, KNEE_SPAN, TAU_A_MAX, TAU_A_SPAN, POWER_COEF_MAX, TARGET_GAP_BAND, BAND_MENTAL_WEIGHT,
} from "./constants.js";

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

/** 出せる一番の速さに効く分（設計書§3-3）。 */
function peakAbilityOf(ab) {
  return 0.5 * ab.sharpness + 0.3 * ab.speed + 0.2 * ab.grit;
}

/**
 * 発走の前に1回だけ決める固定の値（設計書§3-3の表）。
 * ⭐乱数は用途ごと・馬ごとの別の列（設計書§2-5）。ここは`trait`の列だけを、決まった順に引く。
 * @param {{ seed:string, raceKey:string, surface:string, distance:number, condition?:string, entries:object[], plan:object,
 *   fieldFactor:number, trend:object, aptitudeFactors:boolean }} ctx
 * @returns {{num:number, isSelf:boolean, strategy:string, ab:object, vc:number, Tw:number, peak:number, tauA:number,
 *   knee:number, slopeCoef:number, weight:number, dash:number, gap:number, latSpeed:number, handy:number, wisdom:number,
 *   railStance:"take"|"avoid"}[]}
 */
export function buildTraits({ seed, raceKey, surface, distance, condition, entries, plan, fieldFactor, trend, aptitudeFactors }) {
  const base = entries.map((e) => {
    const ab = withFormFactor(normalizedAbilities(e.horse), e.formFactor);
    return { ab, strength: strengthOf(ab), peakAbility: peakAbilityOf(ab) };
  });
  const count = Math.max(1, base.length);
  const meanStrength = base.reduce((sum, b) => sum + b.strength, 0) / count;
  const meanPeak = base.reduce((sum, b) => sum + b.peakAbility, 0) / count;
  const vcRef = VC_REF[surface] ?? VC_REF.turf;
  const weightRef = weightFactor(REFERENCE_WEIGHT_KG, distance);
  return entries.map((e, i) => {
    const { ab, strength, peakAbility } = base[i];
    const strategy = plan.strategies[e.num] ?? "senko";
    const rand01 = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "v2", "trait", e.num);
    const dash = clamp(0.5 * ab.speed + 0.3 * ab.power + 0.2 * ab.mentalStrength + (rand01() - 0.5) * 0.3, 0, 1);
    const dayForm = 1 + DAY_FORM * (2 * rand01() - 1);
    // 脚質の帯の中の狙いの位置（先頭から何m後ろ。今の計算の`baseGap`と同じ式）。⚠️乱数は上の2つの後に引く（前の値を動かさない）。
    const [gapLo, gapHi] = TARGET_GAP_BAND[strategy] ?? TARGET_GAP_BAND.sashi;
    const gap = gapLo + (gapHi - gapLo) * ((1 - BAND_MENTAL_WEIGHT) * rand01() + BAND_MENTAL_WEIGHT * (1 - ab.mentalStrength));
    // 余力の大きさ：今の`staminaCapacity`の式のまま（スタミナ×距離適性×芝ダ×道悪×騎手の適性×疲労×傾向への適応）。
    const surfaceFactor = aptitudeFactors ? surfaceFactorFor(e.horse.surfaceAptitude, surface) : 1;
    const mudFactor = aptitudeFactors ? mudFactorFor(e.horse.mudAptitude, condition) : 1;
    const jockeyFactor = aptitudeFactors
      ? jockeyAptitudeFactor(e.jockey, strategy, distance, surface) * (e.jockeyPenalty ?? 1)
      : 1;
    const capacity = staminaCapacity({
      staminaNorm: ab.stamina,
      distanceApt: staminaAptitude(e.horse, distance) * surfaceFactor * mudFactor * jockeyFactor,
      trendAdaptation: trendAdaptationOf(e.horse, trend),
    });
    return {
      num: e.num,
      isSelf: !!e.isSelf,
      strategy,
      ab,
      // 持続できる速さ(m/s)。距離ごとの補正`DIST_TUNE`は段7で入れる（今は全距離1）。
      vc: vcRef * fieldFactor * (1 + VC_SPAN * (strength - meanStrength)) * dayForm,
      // 余力の大きさ(秒)。
      Tw: (TW_REF * capacity) / TW_CAPACITY_REF,
      // 出せる一番の速さの倍率（持続できる速さ×(1+peak)）。適正距離より短いレースでは下がる。
      peak: Math.max(0.05, PEAK * (1 + PEAK_SPAN * (peakAbility - meanPeak)) - SHORTFALL_PEAK * shortfallOf(e.horse, distance)),
      tauA: TAU_A_MAX - TAU_A_SPAN * ab.sharpness,
      knee: KNEE_MAX - KNEE_SPAN * ab.grit,
      // 坂・道悪・荒れた芝の係数（パワーがあるほど小さい）。
      slopeCoef: POWER_COEF_MAX - ab.power,
      // 斤量の項。⚠️斤量の仕組みは未実装で全馬が基準の斤量（今の計算と同じ）。基準の斤量で1になる形で持つ
      // （要る力1.0＝基準の斤量で持続できる速さ、の意味を保つ）。
      weight: weightFactor(e.weightKg ?? REFERENCE_WEIGHT_KG, distance) / weightRef,
      dash,
      gap,
      latSpeed: LAT_SPEED_MIN + LAT_SPEED_SPAN * ab.wisdom,
      // コーナーの器用さ（外へふくれにくい・F6）。騎手が渡らなければランクの真ん中（0.5）。
      handy: 0.5 * ab.flexibility + 0.3 * ab.wisdom + 0.2 * jockeyRankNorm(e.jockey),
      wisdom: ab.wisdom,
      // 荒れた内の構え（設計書§5-5）。渡らなければ「避ける」（プレイヤーの既定と同じ。今の世界は全馬が避けている）。
      railStance: e.railStance === "take" ? "take" : "avoid",
    };
  });
}

/** 騎手のランクを0〜1に（新人0・トップ1）。騎手が渡らなければ0.5。 */
function jockeyRankNorm(jockey) {
  const k = jockey?.rank ? rankIndex(jockey.rank) : -1;
  return k < 0 ? 0.5 : k / (RANK_LADDER.length - 1);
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
    W: new Float64Array(n).fill(1), // 脚の残り（余力。発走で1・使い切ると0）
    vT: new Float64Array(n), // 騎手が狙う速さ（判断の層が書き、力の層が読む）
    xT: new Float64Array(n), // 騎手が狙う横の位置
    a: new Float64Array(n), // この歩の縦の加速度
    ax: new Float64Array(n), // この歩の横の加速度
    sOld: new Float64Array(n), // 1歩前の距離（棒・ゴールを通った時刻の補間に使う）
    kappa: new Float64Array(n), // 今いる所のコーナーの曲がり(1/m)
    cornerPtr: new Int32Array(n),
    grade: new Float64Array(n), // 今いる所の勾配（上りが正）
    gradePtr: new Int32Array(n),
    extraMeters: new Float64Array(n),
    finishTime: new Array(n).fill(null),
    ord: Array.from({ length: n }, (_, i) => i), // sの大きい順
    rank: Int32Array.from({ length: n }, (_, i) => i), // ordの中の位置（rank[ord[p]] = p）
    // ===== 段3（力の層と横の判断） =====
    aPrev: new Float64Array(n), // 1歩前の縦の加速度（F2の「前の馬が引いたのを見て引く」）
    vWant: new Float64Array(n), // 手綱を引く・下がる前の狙いの速さ（横の判断の「前がふさがる損」が読む）
    checkUntil: new Float64Array(n), // 手綱を引いている終わりの時刻(秒)
    checkV: new Float64Array(n), // 手綱を引いている間の狙いの速さ
    tuckRef: new Int32Array(n).fill(-1), // 入る先の前の馬の後ろへ下がっている間の、その馬の添字
    shelter: new Float64Array(n), // この歩の風よけ（0〜1）
    sLead: 0, // この歩の頭の先頭の距離（ゴール前の馬のうち）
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
  for (let p = 0; p < ord.length; p += 1) st.rank[ord[p]] = p;
}

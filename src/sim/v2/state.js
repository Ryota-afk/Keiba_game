// レースの計算v2：1頭ごとの固定の値と、走っている間の状態（`arch/race-sim-v2.md`§2-2・§3-3）。
// 純関数のみ。⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { streamRandom, RNG_STREAMS } from "../../core/rng.js";
import { surfaceFactorFor } from "../../data/surfaceAptitude.js";
import { mudFactorFor } from "../../data/mudAptitude.js";
import { trendAdaptationOf } from "../pace.js";
import {
  normalizedAbilities, distanceAptitude, optimalDistance, staminaCapacity, weightFactor, REFERENCE_WEIGHT_KG,
} from "../stamina.js";
// ⚠️騎手の適性の倍率は今の計算と同じ関数を使う（段8で`raceSim.js`を退かすときに`sim/v2/`へ移す）。
import { jockeyAptitudeFactor } from "../raceSim.js";
import { RANK_LADDER, rankIndex } from "../../data/ranks.js";
import {
  SIDE_COMFORT, VC_REF, DIST_TUNE, FIELD_VC_BACK, VC_SPAN, DAY_FORM, LAT_SPEED_MIN, LAT_SPEED_SPAN, TW_REF, TW_CAPACITY_REF, PEAK, PEAK_SPAN,
  STRENGTH_WEIGHTS, PEAK_WEIGHTS, FIT_FULL_APT, FIT_STAMINA, SHORT_VC, SHORT_LAG, HANDY_BASE, HANDY_WISDOM, HANDY_JOCKEY, TW_SPAN, KNEE_MAX, KNEE_SPAN, TAU_A_MAX, TAU_A_SPAN, POWER_COEF_MAX, TARGET_GAP_BAND, BAND_MENTAL_WEIGHT,
  KICK_SHARP_SPAN, KICK_STYLE, KICK_DIST_REF, KICK_DIST_EXP, GRIT_WIND, GRIT_WIND_FROM, GRIT_WIND_FULL, POSITION_GAIN_MIN, POSITION_GAIN_SPAN, MOVE_ZONE_FROM, MOVE_ZONE_TO, MOVE_SCALE, MAX_MOVES, PACK_ROW_METERS, PACK_ROW_HORSES,
} from "./constants.js";
import { mudPowerFactor } from "./physiology.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 調子の倍率を3つの能力（スピード・瞬発力・勝負根性）に掛ける（今の計算と同じ扱い）。 */
function withFormFactor(ab, factor) {
  if (factor == null || factor === 1) return ab;
  return { ...ab, speed: ab.speed * factor, sharpness: ab.sharpness * factor, grit: ab.grit * factor };
}

/** 強さ（持続できる速さに効く分）。設計書§3-3。重みは`STRENGTH_WEIGHTS`（段7の7-3でパワーを0に、7-5で勝負根性を0.1にした）。 */
function strengthOf(ab) {
  return STRENGTH_WEIGHTS.speed * ab.speed + STRENGTH_WEIGHTS.power * ab.power + STRENGTH_WEIGHTS.grit * ab.grit;
}

/** 出せる一番の速さに効く分（設計書§3-3）。 */
function peakAbilityOf(ab) {
  return PEAK_WEIGHTS.sharpness * ab.sharpness + PEAK_WEIGHTS.speed * ab.speed + PEAK_WEIGHTS.grit * ab.grit;
}

/**
 * 追い出した時に`vc`に掛ける倍率（段7の7-3b・7-5。`KICK_SHARP_SPAN`の説明の式）。全馬同じ式。
 * 瞬発力が出走馬の平均より高い馬ほど速く、そのうえで作戦ごとの項が付く：瞬発力のある馬は後ろで運ぶほど伸び、前で運ぶと伸びない。
 * @param {number} sharpness - 瞬発力(0〜1) @param {number} meanSharp - 出走馬の平均 @param {string} strategy @param {number} distance - レースの距離(m)
 */
function kickVcOf(sharpness, meanSharp, strategy, distance) {
  const style = KICK_STYLE[strategy] ?? KICK_STYLE.senko;
  // 作戦ごとの項の大きさは距離で変わる作戦がある（追込だけ。`distExp`が無い作戦は距離で変わらない）。
  const gain = style.gain * (style.distExp ? Math.pow(distance / style.distRef, style.distExp) : 1);
  return 1 + KICK_SHARP_SPAN * Math.pow(distance / KICK_DIST_REF, KICK_DIST_EXP) * (sharpness - meanSharp + gain * (sharpness - style.from));
}

/**
 * 距離の合い方（段7の7-4・ユーザー決定⑰）。適距離（スタミナが決める）と幅（柔軟性が決める）から出す今の距離適性`distanceAptitude`を、
 * 画面に出る適距離の帯の端（距離適性`FIT_FULL_APT`）で1になるように直した値。帯の内は長い側も短い側も1（損なし）。
 * @returns {{ long:number, shortLack:number }} `long`＝レースが適距離より長い時の合い方（0超〜1。余力の大きさに掛ける）／
 *   `shortLack`＝レースが適距離より短い時の足りなさ（0〜1未満。持続できる速さを下げる）。どちらかだけが1・0から動く。
 */
function distanceFitOf(horse, distance) {
  const fit = Math.min(1, distanceAptitude(horse, distance) / FIT_FULL_APT);
  return distance < optimalDistance(horse) ? { long: 1, shortLack: 1 - fit } : { long: fit, shortLack: 0 };
}

/**
 * 発走の前に1回だけ決める固定の値（設計書§3-3の表）。
 * ⭐乱数は用途ごと・馬ごとの別の列（設計書§2-5）。ここは`trait`の列だけを、決まった順に引く。
 * @param {{ seed:string, raceKey:string, surface:string, distance:number, condition?:string, entries:object[], plan:object,
 *   fieldFactor:number, trend:object, aptitudeFactors:boolean }} ctx
 * @returns {{num:number, isSelf:boolean, strategy:string, ab:object, vc:number, Tw:number, peak:number, tauA:number,
 *   knee:number, kickVc:number, gritWind:number, slopeCoef:number, roughCoef:number, mudPower:number, weight:number, dash:number, gap:number, shortLack:number, latSpeed:number, handy:number, wisdom:number,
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
  // 瞬発力とパワーの出走馬の平均（段7の7-3b。追い出した時の速さと道悪の項は、この平均との差で決める）。
  const meanSharp = base.reduce((sum, b) => sum + b.ab.sharpness, 0) / count;
  const meanPower = base.reduce((sum, b) => sum + b.ab.power, 0) / count;
  // 持続できる速さの基準(m/s)。`DIST_TUNE`は今は芝・ダートの2つの数（距離ごとの表にするのは段7の7-7）。
  // 出走馬の強さの倍率は、1から離れている分を`FIELD_VC_BACK`の割合だけ戻して掛ける（段7の7-2。余力の平均も倍率と一緒に動くので、そのままだと弱い馬のレースほど狙いより遅い）。
  const vcRef = (VC_REF[surface] ?? VC_REF.turf) * (DIST_TUNE[surface] ?? DIST_TUNE.turf) * fieldFactor * (1 + FIELD_VC_BACK * (1 - fieldFactor));
  const weightRef = weightFactor(REFERENCE_WEIGHT_KG, distance);
  const fits = entries.map((e) => distanceFitOf(e.horse, distance));
  // ⭐スタミナは適距離を決めるだけで、1頭ごとの余力の大きさには直に入れない（段7の7-4・決定⑰の2：適距離の内ではスタミナで着順が変わらない）。
  // 余力の大きさのもとは今の`staminaCapacity`の式（スタミナ×距離の合い方×芝ダ×道悪×騎手の適性×疲労×傾向への適応）を2通りのスタミナで使う：
  // ①出走馬の平均（レース全体の余力）＝スタミナを出走馬の平均に置く。⚠️平均は残す：出走馬のスタミナの平均が高いレース（長い距離）ほど全馬の余力が大きい、
  //   という7-3bまでの形（勝ちタイム・ラップの形・`FIELD_VC_BACK`を合わせた前提）を変えないため。
  // ②馬どうしの差＝スタミナを決まった値`FIT_STAMINA`に置く（合い方・適性の損の大きさが、その馬やレースのスタミナで変わらない）。
  const meanStamina = base.reduce((sum, b) => sum + clamp(b.ab.stamina, 0, 1), 0) / count;
  const capacityWith = (staminaNorm) => entries.map((e, i) => {
    const strategy = plan.strategies[e.num] ?? "senko";
    const surfaceFactor = aptitudeFactors ? surfaceFactorFor(e.horse.surfaceAptitude, surface) : 1;
    const mudFactor = aptitudeFactors ? mudFactorFor(e.horse.mudAptitude, condition) : 1;
    const jockeyFactor = aptitudeFactors
      ? jockeyAptitudeFactor(e.jockey, strategy, distance, surface) * (e.jockeyPenalty ?? 1)
      : 1;
    return staminaCapacity({
      staminaNorm,
      distanceApt: fits[i].long * surfaceFactor * mudFactor * jockeyFactor,
      trendAdaptation: trendAdaptationOf(e.horse, trend),
    });
  });
  const meanOf = (list) => list.reduce((sum, c) => sum + c, 0) / count;
  const meanCapacity = meanOf(capacityWith(meanStamina));
  const capacities = capacityWith(FIT_STAMINA);
  const meanSpread = meanOf(capacities);
  const traits = entries.map((e, i) => {
    const { ab, strength, peakAbility } = base[i];
    const strategy = plan.strategies[e.num] ?? "senko";
    const rand01 = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "v2", "trait", e.num);
    const dash = clamp(0.5 * ab.speed + 0.3 * ab.power + 0.2 * ab.mentalStrength + (rand01() - 0.5) * 0.3, 0, 1);
    const dayForm = 1 + DAY_FORM * (2 * rand01() - 1);
    // 脚質の帯の中の狙いの位置（先頭から何m後ろ。今の計算の`baseGap`と同じ式）。⚠️乱数は上の2つの後に引く（前の値を動かさない）。
    const [gapLo, gapHi] = TARGET_GAP_BAND[strategy] ?? TARGET_GAP_BAND.sashi;
    const gap = gapLo + (gapHi - gapLo) * ((1 - BAND_MENTAL_WEIGHT) * rand01() + BAND_MENTAL_WEIGHT * (1 - ab.mentalStrength));
    // 道中の仕掛け（今の計算の`moves`と同じ式。地点はレースの割合）。⚠️乱数はgapの後に引く（前の値を動かさない）。
    const moves = movesOf(rand01, strategy, ab, distance);
    return {
      num: e.num,
      isSelf: !!e.isSelf,
      strategy,
      ab,
      // 適距離の帯より短いレースの足りなさ（0〜1未満。帯の内と長い側は0）。
      shortLack: fits[i].shortLack,
      // 持続できる速さ(m/s)。適距離の帯より短いレースでは下がる（追走に余計に脚を使い、追い出した後の速さも下がる。段7の7-4）。
      vc: vcRef * (1 + VC_SPAN * (strength - meanStrength)) * dayForm * (1 - SHORT_VC * fits[i].shortLack),
      // 余力の大きさ(秒)。出走馬の平均はそのまま、馬どうしの差だけを`TW_SPAN`倍にする（段5。持続できる速さが出走馬の平均との差で決まるのと同じ形）。
      Tw: (TW_REF * (meanCapacity + TW_SPAN * (capacities[i] - meanSpread))) / TW_CAPACITY_REF,
      // 出せる一番の速さの倍率（持続できる速さ×(1+peak)）。
      peak: Math.max(0.05, PEAK * (1 + PEAK_SPAN * (peakAbility - meanPeak))),
      // 追い出した時に`vc`に掛ける倍率（`riderPace.js`が追い出した歩に1回だけ掛ける）。
      kickVc: kickVcOf(ab.sharpness, meanSharp, strategy, distance),
      // 道中に風を受けている間の減りを軽くする割合（勝負根性が`GRIT_WIND_FROM`より高い馬だけ。0〜`GRIT_WIND`。`forces.js`の`gritWindTerm`）。
      gritWind: GRIT_WIND * clamp((ab.grit - GRIT_WIND_FROM) / (GRIT_WIND_FULL - GRIT_WIND_FROM), 0, 1),
      tauA: TAU_A_MAX - TAU_A_SPAN * ab.sharpness,
      knee: KNEE_MAX - KNEE_SPAN * ab.grit,
      // 坂・道悪・荒れた芝の係数（パワーがあるほど小さい）。
      slopeCoef: POWER_COEF_MAX - ab.power,
      // 荒れた芝の係数（設計書§3-3。坂と同じ式＝パワーがあるほど傷みの損が小さい。0.5〜1.5）。
      roughCoef: POWER_COEF_MAX - ab.power,
      // 道悪の項（良とダートは1。芝の道悪では、パワーが出走馬の平均より低い馬ほど要る力が増える）。
      mudPower: mudPowerFactor(surface, condition, ab.power, meanPower),
      // 斤量の項。⚠️斤量の仕組みは未実装で全馬が基準の斤量（今の計算と同じ）。基準の斤量で1になる形で持つ
      // （要る力1.0＝基準の斤量で持続できる速さ、の意味を保つ）。
      weight: weightFactor(e.weightKg ?? REFERENCE_WEIGHT_KG, distance) / weightRef,
      dash,
      gap,
      moves,
      // 位置を守る強さ(/s・今の式)。
      gain: POSITION_GAIN_MIN + POSITION_GAIN_SPAN * ab.wisdom,
      // 判断カードで動かせる量の倍率（今の式：賢さ×騎手の度胸）。
      cardScale: (0.7 + 0.6 * ab.wisdom) * courageScale(e.jockey),
      // 騎手の度胸（0〜1）。騎手が渡らなければ0.5。
      courage: typeof e.jockey?.courage === "number" ? clamp(e.jockey.courage / 100, 0, 1) : 0.5,
      latSpeed: LAT_SPEED_MIN + LAT_SPEED_SPAN * ab.wisdom,
      // コーナーの器用さ（外へふくれにくい・F6）。騎手が渡らなければランクの真ん中（0.5）。⚠️柔軟性は入れない（段7の7-4・決定⑰）。
      handy: HANDY_BASE + HANDY_WISDOM * ab.wisdom + HANDY_JOCKEY * jockeyRankNorm(e.jockey),
      wisdom: ab.wisdom,
      // 荒れた内の構え（設計書§5-5）。渡らなければ「避ける」（プレイヤーの既定と同じ。今の世界は全馬が避けている）。
      railStance: e.railStance === "take" ? "take" : "avoid",
    };
  });
  // 狙いの位置：脚質の帯の中の1点で前を狙う順番を決め、自分より前を狙う馬の数×1列の長さ÷1列の頭数を先頭からの差にする（同じ点は馬番の小さい順）。
  const bandGap = traits.map((tr) => tr.gap);
  for (let i = 0; i < traits.length; i += 1) {
    let ahead = 0;
    for (let j = 0; j < traits.length; j += 1) {
      if (bandGap[j] < bandGap[i] || (bandGap[j] === bandGap[i] && traits[j].num < traits[i].num)) ahead += 1;
    }
    // ⭐適距離の帯より短いレースでは、狙いの位置が後ろへ伸びる（置かれる。段7の7-4の2回り目・決定⑲）。後ろで運ぶ馬ほど大きく、先頭を狙う馬（0m）は変わらない。
    // 前を狙う順番は変えない。仕掛け・道中の択・脚の予算で動かす量(m)にも掛けない（位置を上げる択は、置かれた分を取り返す手段として同じ大きさで効く）。
    traits[i].gap = ((ahead * PACK_ROW_METERS) / PACK_ROW_HORSES) * (1 + SHORT_LAG * traits[i].shortLack);
  }
  return traits;
}

/**
 * 道中の仕掛け（今の計算の`moves`と同じ式）：回数0/1/2、地点はレースの`MOVE_ZONE_FROM`〜`MOVE_ZONE_TO`の割合の間。
 * 前で運ぶ馬はまれに下げるだけ、後ろの馬は前へ上がる（負＝狙いの位置が先頭に近づく）。
 * @returns {{at:number, delta:number}[]} `at`＝地点(m)・`delta`＝狙いの位置を動かす量(m)
 */
function movesOf(rand01, strategy, ab, distance) {
  const r = rand01();
  const count = r < 0.3 ? 0 : r < 0.8 ? 1 : 2;
  const front = strategy === "nige" || strategy === "senko";
  const out = [];
  for (let k = 0; k < Math.min(count, MAX_MOVES); k += 1) {
    const at = distance * (MOVE_ZONE_FROM + (MOVE_ZONE_TO - MOVE_ZONE_FROM) * rand01());
    const size = 0.7 + 0.6 * ab.mentalStrength;
    const delta = front
      ? (rand01() < 0.2 ? (2 + 3 * rand01()) * size : -(1 + 2 * rand01()) * size)
      : -(3 + 6 * rand01()) * size;
    out.push({ at, delta: delta * MOVE_SCALE });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** 騎手の度胸から、判断カードで動かせる量の倍率（今の式。度胸50で1.0・騎手が渡らなければ1.0）。 */
function courageScale(jockey) {
  if (!jockey || typeof jockey.courage !== "number") return 1;
  return 0.7 + 0.6 * clamp(jockey.courage / 100, 0, 1);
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
    // ===== 段4（縦の判断） =====
    lead: -1, // この歩の頭の先頭の馬の添字
    sSecond: 0, // 2番手の距離（逃げ馬が先頭を争うときに見る）
    leadHist: new Float64Array(64), // 先頭の速さの直近の記録（`LEAD_SMOOTH`秒ぶん・輪）
    leadHistLen: 0,
    leadHistPos: 0,
    vLeadAvg: 0, // 先頭の速さの直近の平均
    gapNow: new Float64Array(n), // この歩の狙いの位置(先頭から何m後ろ。横の判断の「縦の位置の損」も読む)
    gapGive: new Float64Array(n), // 脚の予算で後ろへずらした狙いの位置(m)
    moveStart: new Float64Array(n * MAX_MOVES).fill(-1), // 仕掛けを始めた時刻（馬×回）
    pushAt: new Float64Array(n).fill(Infinity), // 追い出した時刻（まだならInfinity）
    blocked: new Uint8Array(n), // 1歩前に前の馬で縦の加速度を削られたか（F2。詰まった）
    // ===== 段5の4回り目（最後の直線の進路） =====
    xFan: new Float64Array(n).fill(-1), // 最後の直線に入った時に定めた進路(m・内ラチから。まだなら−1)
    pushEarly: new Uint8Array(n), // 直線のカードの早い択で、ふだんの地点より手前から追い出したか
    // ===== 段6（判断カード・斜行の記録） =====
    xOld: new Float64Array(n), // 1歩前の横の位置（割って出る1歩で後ろの馬の筋に新しく入ったかを見る）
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

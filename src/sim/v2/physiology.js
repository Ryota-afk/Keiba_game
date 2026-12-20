// レースの計算v2：体の層（`arch/race-sim-v2.md`§3-2）。その馬がその瞬間に出せる速さ・加速と、走った分の脚の減り。
// 純関数のみ・乱数を使わない。⚠️馬どうしの力（§4）と騎手の判断（§5）はここに置かない。

import { PACE_EXP, RECOVER, BEND_COST, SLOPE_COST, SLOPE_DOWN_GAIN, START_ACCEL, START_SECONDS, MUD_POWER_COST, MUD_LEVEL } from "./constants.js";

const G = 9.8;

/** 曲がりの項：コーナーでは脚が支える力が増える。`1 + BEND_COST × (v²κ/g)²`（物理）。 */
export function bendFactor(v, kappa) {
  if (kappa === 0) return 1;
  const lean = (v * v * kappa) / G;
  return 1 + BEND_COST * lean * lean;
}

/**
 * 坂の項。上りは`1 + SLOPE_COST × 勾配 × 坂の係数`（坂の係数＝1.5−パワー）。
 * 下りは得が半分で、坂の係数は掛けない（パワーの無い馬ほど下りで得をする形にしない・仮）。
 * ⭐起伏の負担はこの項1つだけ（加速度からは引かない。設計書§4 F9）。
 */
export function slopeFactor(grade, slopeCoef) {
  if (grade === 0) return 1;
  return grade > 0 ? 1 + SLOPE_COST * grade * slopeCoef : Math.max(0.5, 1 + SLOPE_COST * SLOPE_DOWN_GAIN * grade);
}

/**
 * 馬場の項（設計書§3-2）：通っている所の芝の傷み`wear`（0〜1）のぶん、要る力が増える。
 * @param {number} wear - 今いる所の傷み（`wearAtLane`） @param {number} cost - `WEAR_COST`×その日の当たり外れ
 * @param {number} roughCoef - その馬の荒れた芝の係数（1.5−パワー）
 * ⚠️道悪はここでは見ない（道悪適性は`mudFactorFor`を余力の大きさ`Tw`に掛け、パワーは下の`mudPowerFactor`）。
 */
export function groundFactor(wear, cost, roughCoef) {
  return wear > 0 ? 1 + cost * wear * roughCoef : 1;
}

/**
 * 道悪の項（段7の7-3b）：芝の道悪では、パワーが出走馬の平均より低い馬ほど要る力が増え、高い馬ほど減る。良は1（計算は変わらない）。
 * ⚠️ダートには当てない（段7の7-4・棚上げ#219）：ダートは良がいちばん時計が掛かってパワーが要り、稍重〜重は砂が締まって時計が速くなる
 * （Wikipedia日本語版「馬場状態」）。芝と同じ「湿るほどパワーが要る」を当てると向きが逆になる。
 * @param {string} surface - turf|dirt
 * @param {string|undefined} condition - good|yielding|soft|heavy（無ければ良） @param {number} power - その馬のパワー（0〜1）
 * @param {number} meanPower - 出走馬のパワーの平均
 */
export function mudPowerFactor(surface, condition, power, meanPower) {
  const level = surface === "dirt" ? 0 : MUD_LEVEL[condition] ?? 0;
  return level > 0 ? 1 + MUD_POWER_COST * level * (meanPower - power) : 1;
}

/**
 * 要る力（1.0＝持続できる速さで、平らな直線を、単独で、基準の斤量で走る）。
 * @param {number} r - 速さ÷持続できる速さ
 * @param {number} terms - 風×曲がり×馬場×斤量×坂×道悪 を掛けたもの
 */
export function demandOf(r, terms) {
  return (PACE_EXP === 3 ? r * r * r : Math.pow(r, PACE_EXP)) * terms;
}

/** 脚の残り`W`の1歩ぶんの動き。要る力が1より大きければ減り、小さければ少し戻る（1で頭打ち・0で止まる）。 */
export function nextW(W, demand, Tw, dt) {
  const rate = demand > 1 ? -(demand - 1) / Tw : ((1 - demand) * RECOVER) / Tw;
  const w = W + rate * dt;
  return w > 1 ? 1 : w < 0 ? 0 : w;
}

/** 出せる速さの上限(m/s)。余力が`knee`を切ると下がり、使い切ると持続できる速さになる。 */
export function vCapOf(trait, W) {
  const f = W >= trait.knee ? 1 : Math.sqrt(Math.max(0, W) / trait.knee);
  return trait.vc * (1 + trait.peak * f);
}

/** 発走の区間か（ゲートが開いてから`START_SECONDS`の間）。 */
export function inStart(t) {
  return t < START_SECONDS;
}

/** 発走の区間の加速(m/s²)。発走の良さ`dash`（0〜1）で0.6〜1.4倍。 */
export function startAccel(trait) {
  return START_ACCEL * (0.6 + 0.8 * trait.dash);
}

/** 発走の区間の後の、出せる加速の上限(m/s²)。出せる速さの上限に近いほど小さい（上限を超えていれば負＝落ちる）。 */
export function accelLimit(trait, v, vCap) {
  return (vCap - v) / trait.tauA;
}

// レースの計算v2：力の層（`arch/race-sim-v2.md`§4）。全馬同じ式・乱数を使わない。
// ⚠️段1はF1（狙いの速さへ）とF4（内ラチ・外ラチ）だけ。F2・F3・F5〜F8は段3で足す。

import { TAU_V, B_COMFORT, RAIL_MARGIN, K_RAIL, C_LAT, AX_MAX } from "./constants.js";

/**
 * F1：狙いの速さへ。上は`aMax`（体の層が決める）、下は楽に落とせる減速で切る。
 * @param {number} v @param {number} vT @param {number} aMax
 */
export function paceAccel(v, vT, aMax) {
  const a = (vT - v) / TAU_V;
  return a > aMax ? aMax : a < -B_COMFORT ? -B_COMFORT : a;
}

/**
 * F4：内ラチ・外ラチから離す横の加速度。横の速さを止める項（F5の`C_LAT`）も一緒に足す
 * （止める項が無いとラチのそばで揺れ続ける。狙いの位置へ引く項`K_LAT`は段3）。
 * @param {number} x @param {number} vx @param {number} xMax
 */
export function railAccel(x, vx, xMax) {
  let ax = -C_LAT * vx;
  if (x < RAIL_MARGIN) ax += K_RAIL * (RAIL_MARGIN - x);
  if (x > xMax - RAIL_MARGIN) ax -= K_RAIL * (x - (xMax - RAIL_MARGIN));
  return ax > AX_MAX ? AX_MAX : ax < -AX_MAX ? -AX_MAX : ax;
}

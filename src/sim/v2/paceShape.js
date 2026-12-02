// レースの計算v2：先頭の馬のペースの形（`arch/race-sim-v2-judgment.md`§5-1の3）。純関数のみ。
// 形＝実際のレースの距離ごとの平均の形（`data/lapShapes.js`）× そのレースの傾向の振れ。
// 傾向の振れ＝（今の傾向の形（`sim/pace.js`の`paceMultiplierAt`）÷「そのレースで各傾向が選ばれる割合で平均した形」）の`TREND_SWING`乗。
// ⇒同じ出走表を何回も走らせた平均は実際の形になり、1本ごとには傾向（瞬発戦なら中盤が遅い、ほか）の分だけ形が動く。
// ⚠️段4で決めた（設計書の初めの形は「今の傾向の形をそのまま掛ける」。`devlog/wave22.md`§6）。

import { LAP_SHAPES } from "../../data/lapShapes.js";
import { paceMultiplierAt, trendMixOf, DERBY_TREND_BASE } from "../pace.js";
import { POLE_METERS, START_LAP_LOSS, TREND_SWING } from "./constants.js";

/** 形の表の細かさ（レースの進み具合0〜1をこの数に分ける）。 */
const GRID = 400;

/** 芝ダが同じで距離が一番近い（比で）表。 */
function nearestShape(surface, distance) {
  const table = LAP_SHAPES[surface] ?? LAP_SHAPES.turf;
  let best = null;
  let bestDiff = Infinity;
  for (const [d, laps] of Object.entries(table)) {
    const diff = Math.abs(Math.log(distance / Number(d)));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = { distance: Number(d), laps };
    }
  }
  return best;
}

/**
 * 表の、レースの進み具合`u`での速さの倍率（平均の速さに対して。＝1÷ラップの比）。ラップの真ん中どうしを直線でつなぐ。
 * 1本目は発走の加速で遅くなる分（`START_LAP_LOSS`）を引いてから速さにする（加速はsimの体の層が出すので、二重に数えない）。
 */
function speedRatioAt(shape, u) {
  const { distance, laps } = shape;
  const n = laps.length;
  const first = distance - POLE_METERS * (n - 1);
  const s = u * distance;
  const mid = (k) => (k === 0 ? first / 2 : first + POLE_METERS * (k - 1) + POLE_METERS / 2);
  const ratio = (k) => 1 / (k === 0 ? laps[0] - START_LAP_LOSS : laps[k]);
  if (s <= mid(0)) return ratio(0);
  for (let k = 1; k < n; k += 1) {
    if (s <= mid(k)) {
      const f = (s - mid(k - 1)) / (mid(k) - mid(k - 1));
      return ratio(k - 1) + (ratio(k) - ratio(k - 1)) * f;
    }
  }
  return ratio(n - 1);
}

/**
 * そのレースの先頭の馬のペースの形の表（進み具合0〜1を`GRID`に分けた倍率）。レースの初めに1回だけ作る。
 * @param {{ surface:string, distance:number, trend:object, strategies:string[], trendBase?:object }} opts
 * @returns {Float64Array}
 */
export function leaderShapeTable({ surface, distance, trend, strategies, trendBase = DERBY_TREND_BASE }) {
  const shape = nearestShape(surface, distance);
  const mix = trendMixOf({ strategies, base: trendBase });
  const out = new Float64Array(GRID + 1);
  for (let g = 0; g <= GRID; g += 1) {
    const u = g / GRID;
    let mean = 0;
    for (const m of mix) mean += m.share * paceMultiplierAt(m, u);
    out[g] = speedRatioAt(shape, u) * Math.pow(paceMultiplierAt(trend, u) / mean, TREND_SWING);
  }
  return out;
}

/** 表を読む（線形の補間）。 */
export function shapeAt(table, u) {
  const x = (u <= 0 ? 0 : u >= 1 ? 1 : u) * GRID;
  const g = Math.min(GRID - 1, Math.floor(x));
  return table[g] + (table[g + 1] - table[g]) * (x - g);
}

/**
 * 表の、進み具合`u`からゴールまでの「速さの倍率の3乗」の平均（要る力は速さの3乗なので、この先の余力の減りの見込みに使う）。
 * @param {Float64Array} table - `leaderShapeTable`の戻り値
 * @returns {Float64Array} `GRID + 1`個。`out[g]`＝`g / GRID`からゴールまでの平均
 */
export function shapeCubeTail(table) {
  const out = new Float64Array(GRID + 1);
  let sum = 0;
  for (let g = GRID; g >= 0; g -= 1) {
    sum += table[g] * table[g] * table[g];
    out[g] = sum / (GRID - g + 1);
  }
  return out;
}

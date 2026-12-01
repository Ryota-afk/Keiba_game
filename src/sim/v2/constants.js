// レースの計算v2の定数（`arch/race-sim-v2.md`§2〜§4）。⚠️段1（骨組み）で使うものだけを置く。
// 根拠の種類（実データ／物理／決定／今の値／仮）は設計書の表のとおり。段が進むごとにここへ足す。

/** 計算の刻み(秒)。⚠️粗くしない（決定・設計書§11 Q2）。 */
export const DT = 0.1;
/** 位置の記録は何歩ごとか（0.2秒ごと）。 */
export const REC_EVERY = 2;
/** 記録の刻み(秒)。結果の`dt`。 */
export const REC_DT = DT * REC_EVERY;
/** 計算の打ち切り(秒・今の値)。 */
export const MAX_SIM_SECONDS = 300;
/** 配列の大きさ＝狙いのタイムのこの倍まで（今の値。全馬が大きく遅れても届く幅）。 */
export const STEP_MARGIN = 1.6;

/** 楽な横の間隔(m)＝1頭分（決定Q2）。`sim/index.js`が出す`LANE_WIDTH`と同じ値。 */
export const SIDE_COMFORT = 1.1;

/** 持続できる速さの基準(m/s)。芝＝実データ（`parTimes.js`の直線の傾き）・ダート＝今の値（芝×0.978）。 */
export const VC_REF = Object.freeze({ turf: 14.96, dirt: 14.63 });
/** 強さの差が持続できる速さに効く幅（仮）。 */
export const VC_SPAN = 0.04;
/** その日の出来の幅（±・仮）。 */
export const DAY_FORM = 0.003;

/** 発走の加速(m/s²・仮)と、その区間の長さ(秒・今の値)。 */
export const START_ACCEL = 6;
export const START_SECONDS = 3.6;

/** F1：狙いの速さへ寄る時間(秒・仮)と、楽に落とせる減速(m/s²・仮)。 */
export const TAU_V = 1.2;
export const B_COMFORT = 2.5;

/** F4：ラチから離す幅(m)と強さ(/s²)（仮）。 */
export const RAIL_MARGIN = 0.2;
export const K_RAIL = 8;
/** F5のうち横の速さを止める項(/s)と、横の加速の上限(m/s²)（仮）。段1では止める項だけ使う。 */
export const C_LAT = 4;
export const AX_MAX = 2.5;
/** 横に動く速さ＝`LAT_SPEED_MIN + LAT_SPEED_SPAN × 賢さ`（今の値）。 */
export const LAT_SPEED_MIN = 0.6;
export const LAT_SPEED_SPAN = 0.8;

/** ハロンの棒の間隔(m)。ゴールから手前へこの間隔で立つ。 */
export const POLE_METERS = 200;

// ===== 段1だけの仮の値（体の層・判断の層が入ったら消す） =====
/** 段1の仮：狙いの速さ＝距離÷（狙いのタイム−この秒数）。段2・段4で`vEven`（設計書§5-1）に置き換える。 */
export const STAGE1_START_LOSS = 1.0;
/** 段1の仮：手で選んだ択が狙いの速さを動かす量(m/s・積極性の振れ1.0あたり)。
 * 計算し直しの「選んだ時刻より前が変わらない」を確かめるためだけの効き。段6で設計書§5-1の4・5に置き換える。 */
export const STAGE1_CARD_DV = 1.0;

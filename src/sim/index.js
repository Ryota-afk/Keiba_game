// レースsimの窓口（`sim/`の外からはここだけをimportする）。
// ⚠️`sim/`はDOMもJSXも持たない純関数だけで構成する＝Node単体で計測できる状態を保つこと。

import { runRaceSim as runRaceSimV1, resumeRaceSim as resumeRaceSimV1 } from "./raceSim.js";
import { runRaceSimV2, resumeRaceSimV2 } from "./v2/index.js";

/**
 * ⭐レースの計算の切り替え口（`arch/race-sim-v2-tuning.md`§10-3）。"v1"＝今の計算（`raceSim.js`）／"v2"＝作り直し（`v2/`・作りかけ）。
 * ⚠️段8まで"v1"のまま。ゲーム（`domain/`）は`engine`を渡さない。計測の道具とテストだけが`input.engine: "v2"`を付けて呼ぶ。
 * ⚠️`engine`はセーブに入れない。
 */
export const SIM_ENGINE = "v1";

function engineOf(input) {
  const engine = input.engine ?? SIM_ENGINE;
  if (engine !== "v1" && engine !== "v2") throw new Error(`レースの計算の種類が分かりません：${engine}`);
  return engine;
}

/** レースを1本走らせる。同じ入力を今の計算とv2のどちらでも走らせられる（`input.engine`）。 */
export function runRaceSim(input) {
  return engineOf(input) === "v2" ? runRaceSimV2(input) : runRaceSimV1(input);
}

/** 判断カードの選択を反映して計算し直す。元の計算と同じ種類（`base.input.engine`）で走る。 */
export function resumeRaceSim(base, tFork, patch) {
  return engineOf(base.input) === "v2" ? resumeRaceSimV2(base, tFork, patch) : resumeRaceSimV1(base, tFork, patch);
}

export {
  buildPlan,
  midAggressionOf,
  stretchAggressionOf,
  SIM_DT,
  PAR_SECONDS_PER_2400,
  SAFETY_TIME_MIN_RATIO,
  SAFETY_TIME_MAX_RATIO,
  FIELD_LEVEL_REF,
  FIELD_SPEED_SPAN,
  FIELD_FACTOR_MIN,
  FIELD_FACTOR_MAX,
  fieldLevelOf,
  fieldSpeedFactor,
  NEUTRAL_MID_AGGRESSION,
  NEUTRAL_STRETCH_AGGRESSION,
  LANE_WIDTH,
  boxedAmong,
} from "./raceSim.js";
export { demotedOrder } from "./demotion.js";
export {
  TREND_KEYS,
  DERBY_TREND_BASE,
  decideRaceTrend,
  paceMultiplierAt,
  paceScoreOf,
  trendAdaptationOf,
} from "./pace.js";
export {
  distanceAptitude,
  aptitudeParamsOf,
  distanceAptitudeFrom,
  staminaAptitude,
  optimalDistance,
  aptitudeWidth,
  aptitudeBand,
  shortfallOf,
  staminaCapacity,
  drainPerSecond,
  normalizedAbilities,
  windFactor,
  draftShelter,
  WIND_FACTOR_MAX,
  WIND_FACTOR_MIN,
  weightFactor,
  REFERENCE_WEIGHT_KG,
  DRAIN_BASE,
} from "./stamina.js";

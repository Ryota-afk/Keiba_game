// レースの計算v2の窓口（`arch/race-sim-v2.md`・作る段は`arch/race-sim-v2-tuning.md`§10-2）。
// ⚠️まだ段1（骨組み）：力はF1とF4だけで、馬は1頭ずつ別々に走る。体の層（脚）・馬どうしの力・判断は入っていない。
// ⚠️ゲームは使わない（`sim/index.js`の既定は今の計算のまま。`engine: "v2"`を付けた計測の道具とテストだけが呼ぶ）。
// 純関数のみ（DOM・JSX・`domain/`を読まない＝Node単体で測れる）。同じ入力なら常に同じ結果。
//
// 1歩（0.1秒）の順番（設計書§2-4）：
//   1 並べる → 2 見る(段3) → 3 判断する → 4 力を足す → 5 体の限りで切る → 6 進める
//   → 7 重なりを解く(段3)・ラチの内へ戻す → 8 脚を減らす(段2) → 9 記録する

import { parSecondsFor } from "../../data/parTimes.js";
import { courseShapeFor, genericCourseShape } from "../../data/raceCourseShapes.js";
import { decideRaceTrend, DERBY_TREND_BASE } from "../pace.js";
// ⚠️出走馬の強さの倍率は今の関数と値のまま使う（決定・設計書§11 Q9。段8で`sim/v2/`へ移す）。
import { fieldSpeedFactor } from "../raceSim.js";
import {
  DT, REC_EVERY, REC_DT, MAX_SIM_SECONDS, STEP_MARGIN, VC_REF, START_ACCEL, START_SECONDS, STAGE1_START_LOSS,
} from "./constants.js";
import { buildTraits, createState, sortOrder, xMaxOf } from "./state.js";
import { paceAccel, railAccel } from "./forces.js";
import { readManualMoves, decideTargets } from "./rider.js";
import { createRecorder, recordSample, recordPassing, buildResult } from "./record.js";

/**
 * レースを1本走らせる（v2）。入力は今の計算（`sim/raceSim.js`の`runRaceSim`）と同じ項目を読む。
 * @param {object} input
 * @returns {object} 今の計算と同じ項目＋`poleTimes`・`cornerOrders`・`speedOf`・`contacts`・`rearContacts`
 */
export function runRaceSimV2(input) {
  const {
    seed, raceKey = "race", distance = 2400, surface = "turf", entries, plan, trendBase = DERBY_TREND_BASE,
  } = input;
  const n = entries.length;
  const fieldFactor = input.fieldFactor ?? fieldSpeedFactor(entries, surface, distance);
  const targetSeconds = parSecondsFor(surface, distance) / fieldFactor;
  const course =
    input.course ??
    (input.courseId ? courseShapeFor(input.courseId, surface, distance) : genericCourseShape(distance));
  const corners = course.corners;
  const cornerKappa = corners.map((c) => c.angle / Math.max(1e-9, c.to - c.from));
  const xMax = xMaxOf(course);

  const strategyList = entries.map((e) => plan.strategies[e.num] ?? "senko");
  const trend = decideRaceTrend({ seed, raceKey, strategies: strategyList, base: trendBase });
  const traits = buildTraits({ seed, raceKey, surface, entries, plan, fieldFactor });
  const manual = readManualMoves(entries, plan);
  // 段1の仮：全馬が「狙いのタイムで走り切る一定の速さ」を狙う（持続できる速さに対する倍率で持つ）。
  const cruiseRatio =
    distance / Math.max(targetSeconds - STAGE1_START_LOSS, 1) / ((VC_REF[surface] ?? VC_REF.turf) * fieldFactor);

  const st = createState(entries, xMax);
  const recSteps = Math.ceil(Math.min(MAX_SIM_SECONDS, targetSeconds * STEP_MARGIN) / REC_DT) + 1;
  const rec = createRecorder(n, recSteps, distance, corners);
  recordSample(rec, st, 0);
  // 段3・段6で数え始める記録（今は0のまま返す）。名前と形は今の結果と同じ。
  const stats = {
    blockedSeconds: new Float64Array(n),
    blockedStretchSeconds: new Float64Array(n),
    stretchChecks: new Uint16Array(n),
    windSum: new Float64Array(n),
    windTime: new Float64Array(n),
    windMidSum: new Float64Array(n),
    windMidTime: new Float64Array(n),
    energyAtStretch: new Float64Array(n).fill(1),
    cardChoices: [],
    contacts: 0,
    rearContacts: 0,
  };

  const maxSteps = (recSteps - 1) * REC_EVERY;
  let finished = 0;
  for (let k = 1; k <= maxSteps; k += 1) {
    const t = (k - 1) * DT; // この歩の頭の時刻
    // 1 並べる
    sortOrder(st);
    // 3 判断する
    decideTargets(st, traits, cruiseRatio, manual, t);
    for (let i = 0; i < n; i += 1) {
      // 今いる所のコーナーの曲がり
      let p = st.cornerPtr[i];
      while (p < corners.length && st.s[i] >= corners[p].to) p += 1;
      st.cornerPtr[i] = p;
      st.kappa[i] = p < corners.length && st.s[i] >= corners[p].from ? cornerKappa[p] : 0;
      // 4 力を足す・5 体の限りで切る（出せる加速の上限。発走の区間の後の上限は段2で`vCap`から決める）
      const aMax = t < START_SECONDS ? START_ACCEL * (0.6 + 0.8 * traits[i].dash) : Infinity;
      st.a[i] = paceAccel(st.v[i], st.vT[i], aMax);
      st.ax[i] = railAccel(st.x[i], st.vx[i], xMax);
    }
    // 6 進める（全馬がこの歩の頭の位置で力を出し終えてから、まとめて動かす）
    for (let i = 0; i < n; i += 1) {
      const lat = traits[i].latSpeed;
      st.v[i] = Math.max(0, st.v[i] + st.a[i] * DT);
      st.vx[i] = Math.max(-lat, Math.min(lat, st.vx[i] + st.ax[i] * DT));
      const bend = 1 + st.kappa[i] * st.x[i];
      st.sOld[i] = st.s[i];
      st.s[i] += (st.v[i] * DT) / bend;
      st.extraMeters[i] += (st.v[i] * DT * st.kappa[i] * st.x[i]) / bend;
      st.x[i] += st.vx[i] * DT;
      // 7 ラチの外へ出た分を戻す
      if (st.x[i] < 0) { st.x[i] = 0; if (st.vx[i] < 0) st.vx[i] = 0; }
      if (st.x[i] > xMax) { st.x[i] = xMax; if (st.vx[i] > 0) st.vx[i] = 0; }
      if (st.finishTime[i] == null && st.s[i] >= distance) {
        const step = st.s[i] - st.sOld[i];
        st.finishTime[i] = t + (step > 0 ? (distance - st.sOld[i]) / step : 0) * DT;
        finished += 1;
      }
    }
    // 9 記録する
    recordPassing(rec, st, entries, t);
    if (k % REC_EVERY === 0) {
      recordSample(rec, st, k / REC_EVERY);
      if (finished === n) break;
    }
  }
  return buildResult({ input, entries, distance, course, trend, st, rec, stats });
}

/**
 * 判断カードの選択を反映して計算し直す（今の計算の`resumeRaceSim`と同じ形）。
 * ⭐同じ入力・同じ乱数で頭から計算し直し、選んだ時刻`tFork`から後だけ択を効かせる＝`tFork`より前は変わらない。
 * @param {object} base - `runRaceSimV2`の戻り値
 * @param {number} tFork - 選択した時刻(秒)
 * @param {{phase:"mid"|"stretch"}} patch
 */
export function resumeRaceSimV2(base, tFork, patch) {
  const prev = base.input;
  const moves = [...(prev.plan.moves ?? []).filter((m) => m.phase !== patch.phase), { ...patch, at: tFork }];
  return runRaceSimV2({ ...prev, plan: { ...prev.plan, moves } });
}

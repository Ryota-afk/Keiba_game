// レースの計算v2の窓口（`arch/race-sim-v2.md`・作る段は`arch/race-sim-v2-tuning.md`§10-2）。
// ⚠️段6の前半まで：縦の判断（位置取り・先頭のペース・脚の予算・追い出し）・馬どうしの力（F2・F3・F5〜F8）・
// 横の判断（この先300mの損を比べる）・最後の直線で「避ける」馬が荒れた内を外す・判断カード（全馬が同じ節目で同じ択から選ぶ）・
// 構え・斜行の記録と降着・傷みの要る力の項（馬場の項。段6の後半）、は入っている。⚠️道悪は要る力に入れていない（余力の大きさ`Tw`に掛けるだけ）。
// ⚠️ゲームは使わない（`sim/index.js`の既定は今の計算のまま。`engine: "v2"`を付けた計測の道具・テストと、試しの版の夢のダービーだけが呼ぶ）。
// 純関数のみ（DOM・JSX・`domain/`を読まない＝Node単体で測れる）。同じ入力なら常に同じ結果。
//
// 1歩（0.1秒）の順番（設計書§2-4）：
//   1 並べる → 2 見る → 3 判断する → 4 力を足す → 5 体の限りで切る → 6 進める
//   → 7 重なりを解く・ラチの内へ戻す → 8 脚を減らす → 9 記録する

import { parSecondsFor } from "../../data/parTimes.js";
import { courseShapeFor, genericCourseShape } from "../../data/raceCourseShapes.js";
import { wearAtLane } from "../../data/turfRail.js";
import { streamRandom, RNG_STREAMS } from "../../core/rng.js";
import { gradeSegmentsFor } from "../../data/courseElevation.js";
import { decideRaceTrend, DERBY_TREND_BASE } from "../pace.js";
// ⚠️出走馬の強さの倍率は今の関数と値のまま使う（決定・設計書§11 Q9。段8で`sim/v2/`へ移す）。
import { fieldSpeedFactor } from "../raceSim.js";
import {
  DT, REC_EVERY, REC_DT, MAX_SIM_SECONDS, STEP_MARGIN, START_SECONDS, BLOCK_CUT, CHECK_SECONDS, CHECK_DROP, WEAR_COST, WEAR_DAY_MIN,
  WEAR_DAY_SPAN,
} from "./constants.js";
import { buildTraits, createState, sortOrder, xMaxOf } from "./state.js";
import { paceAccel, followAccel, lateralAccel, shelterOf, windTerm, gritWindTerm, resolveContacts } from "./forces.js";
import { bendFactor, slopeFactor, groundFactor, demandOf, nextW, vCapOf, inStart, startAccel, accelLimit } from "./physiology.js";
import { laneContext, thinkLanes } from "./rider.js";
import { decideTargets, paceContext, observeLeader } from "./riderPace.js";
import { createCards, decideCards, noteLaneEntries, noteCheck, selfIndexOf } from "./cards.js";
import { takeFork, restoreFork, keepForks, pickFork, applyForkChoice } from "./fork.js";
import { createRecorder, recordSample, recordPassing, buildResult } from "./record.js";
import { FAST, stepObserver } from "./fast.js";

/**
 * レースの入力から芝の傷みの帯を取り出す（今の計算と同じ読み方：`input.turfWearBands`があればそれ・
 * 無ければ`input.turfWear`を柵沿いの1本の帯にする）。芝だけ。
 */
function wearBandsOf(input, surface) {
  if (surface !== "turf") return [];
  if (Array.isArray(input.turfWearBands)) {
    return input.turfWearBands
      .filter((b) => b && Number.isFinite(b.from) && Number.isFinite(b.amount) && b.amount > 0)
      .map((b) => ({ from: b.from, amount: b.amount }));
  }
  const w = Math.max(0, Math.min(1, input.turfWear ?? 0));
  return w > 0 ? [{ from: 0, amount: w }] : [];
}

/**
 * レースを1本走らせる（v2）。入力は今の計算（`sim/raceSim.js`の`runRaceSim`）と同じ項目を読む。
 * @param {object} input
 * @returns {object} 今の計算と同じ項目＋`poleTimes`・`cornerOrders`・`speedOf`・`contacts`・`rearContacts`・`overlaps`
 */
export function runRaceSimV2(input) {
  return simulate(input, null);
}

/**
 * 1本を計算する。`from`を渡すと、節目の写し（`fork.js`）から続きを計算する（判断カードの後の計算し直し）。
 * @param {object} input @param {{ fork:object, rec:object, phase:"mid"|"stretch" }|null} from
 */
function simulate(input, from) {
  const {
    seed, raceKey = "race", distance = 2400, surface = "turf", condition, entries, plan, trendBase = DERBY_TREND_BASE,
    aptitudeFactors = true,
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
  // 起伏（勾配の区間）。`course`を直に渡すレースは`course.grades`（無ければ平ら）。一般形は平ら。
  const grades = input.course ? input.course.grades ?? [] : input.courseId ? gradeSegmentsFor(input.courseId, surface, distance) : [];
  const finalStraightFrom = distance - course.finalStraight;

  const strategyList = entries.map((e) => plan.strategies[e.num] ?? "senko");
  const trend = decideRaceTrend({ seed, raceKey, strategies: strategyList, base: trendBase });
  const traits = buildTraits({
    seed, raceKey, surface, distance, condition, entries, plan, fieldFactor, trend, aptitudeFactors,
  });
  const pace = paceContext({ distance, surface, corners, finalStraightFrom, trend, strategies: strategyList, trendBase });
  const wearBands = wearBandsOf(input, surface);
  const lanes = laneContext({ seed, raceKey, distance, corners, finalStraightFrom, wearBands, xMax, posEnd: pace.posEnd });
  // ⭐馬場の項の大きさ（全馬共通）：`WEAR_COST`×その日の当たり外れ（レースごとに1回・自分だけの乱数の列＝他の乱数の並びを動かさない）。
  // `input.wearCost`は計測用（`tools/measure-rail-stance.mjs`が0にして「外へ出すことの損B」を測る）。ゲームは渡さない。
  const wearDay = WEAR_DAY_MIN + WEAR_DAY_SPAN * streamRandom(seed, RNG_STREAMS.SIM, raceKey, "v2", "wearDay")();
  const wearCost = wearBands.length > 0 ? (input.wearCost ?? WEAR_COST) * wearDay : 0;

  const cards = createCards({
    seed, raceKey, distance, finalStraightFrom, entries, plan, railWear: wearAtLane(wearBands, 0),
    vcMean: traits.reduce((sum, tr) => sum + tr.vc, 0) / Math.max(1, n),
  });

  const st = createState(entries, xMax);
  const recSteps = Math.ceil(Math.min(MAX_SIM_SECONDS, targetSeconds * STEP_MARGIN) / REC_DT) + 1;
  const rec = createRecorder(n, recSteps, distance, corners);
  // 記録（名前と形は今の結果と同じ。`contacts`ほか・`overlap*`は計測用）。
  const stats = {
    blockedSeconds: new Float64Array(n),
    blockedStretchSeconds: new Float64Array(n),
    stretchChecks: new Uint16Array(n),
    stretchBlockStarts: new Uint16Array(n),
    windSum: new Float64Array(n),
    windTime: new Float64Array(n),
    windMidSum: new Float64Array(n),
    windMidTime: new Float64Array(n),
    energyAtStretch: new Float64Array(n).fill(1),
    cardChoices: cards.choices,
    contacts: 0,
    forceContacts: 0,
    rearContacts: 0,
    overlapPairSteps: 0,
    overlapBefore: 0,
    overlapAfter: 0,
  };
  const racing = new Array(n).fill(true);
  const foul = { cards, t: 0 };

  const maxSteps = (recSteps - 1) * REC_EVERY;
  let finished = 0;
  // 節目ごとの状態の写し（`fork.js`）：先頭の馬が択の節目に着いた歩の頭で取る。
  const run = { st, cards, stats, traits, rec };
  const nodes = [cards.midFrom, cards.strFrom];
  const forks = [];
  let nodeNext = 0;
  let kFirst = 1;
  if (from) {
    restoreFork(from.fork, from.rec, run);
    applyForkChoice(cards, entries, plan, from.phase);
    ({ k: kFirst, finished, nodeNext } = from.fork);
    forks.push(takeFork(run, kFirst, finished, nodeNext));
  } else recordSample(rec, st, 0);
  for (let k = kFirst; k <= maxSteps; k += 1) {
    const t = (k - 1) * DT; // この歩の頭の時刻
    for (let i = 0; i < n; i += 1) racing[i] = st.finishTime[i] == null;
    // 1 並べる
    sortOrder(st);
    // 2 見る：今いる所のコーナーの曲がりと勾配
    for (let i = 0; i < n; i += 1) {
      let p = st.cornerPtr[i];
      while (p < corners.length && st.s[i] >= corners[p].to) p += 1;
      st.cornerPtr[i] = p;
      st.kappa[i] = p < corners.length && st.s[i] >= corners[p].from ? cornerKappa[p] : 0;
      let g = st.gradePtr[i];
      while (g < grades.length && st.s[i] >= grades[g].to) g += 1;
      st.gradePtr[i] = g;
      st.grade[i] = g < grades.length ? grades[g].grade : 0;
    }
    st.sLead = 0;
    for (let i = 0; i < n; i += 1) if (racing[i] && st.s[i] > st.sLead) st.sLead = st.s[i];
    if (nodeNext < nodes.length && st.sLead >= nodes[nodeNext]) {
      while (nodeNext < nodes.length && st.sLead >= nodes[nodeNext]) nodeNext += 1;
      forks.push(takeFork(run, k, finished, nodeNext));
    }
    // 3 判断する（縦の狙いの速さは毎歩・横は0.5秒ごと）
    observeLeader(st, racing);
    // 節目を通った馬が択を選ぶ（全馬同じ規則。手で選ぶ馬は選び済み）。選んだ択はこの歩から効く。
    decideCards(st, traits, cards, entries, xMax, t, racing);
    decideTargets(st, traits, pace, cards, t);
    thinkLanes(st, traits, lanes, k, racing, cards, t);
    // 4 力を足す・5 体の限りで切る（全馬がこの歩の頭の位置を見る）
    const starting = inStart(t);
    for (let i = 0; i < n; i += 1) {
      const tr = traits[i];
      // 発走の区間は、狙いの速さに届くまで発走の加速をそのまま使う（F1の「寄る時間」を掛けない）。その後は出せる速さの上限から。
      const a1 = starting && st.v[i] < st.vT[i]
        ? Math.min(startAccel(tr), (st.vT[i] - st.v[i]) / DT)
        : paceAccel(st.v[i], st.vT[i], accelLimit(tr, st.v[i], vCapOf(tr, st.W[i])));
      // F2（前の馬）・F2'（止まり切れなければ手綱を引く）
      const f = followAccel(st, i, a1);
      st.a[i] = f.a;
      const inStretch = st.s[i] >= finalStraightFrom;
      const wasBlocked = st.blocked[i];
      st.blocked[i] = a1 - f.a >= BLOCK_CUT ? 1 : 0;
      // 計測用：最後の直線で詰まり始めた回数（今の計算の「手綱を引いた回数」は詰まり始めるたびに1回数える。それと比べる数）。
      if (racing[i] && inStretch && st.blocked[i] && !wasBlocked) stats.stretchBlockStarts[i] += 1;
      if (racing[i] && st.blocked[i]) {
        stats.blockedSeconds[i] += DT;
        if (inStretch) stats.blockedStretchSeconds[i] += DT;
      }
      if (f.checkBy >= 0 && t >= st.checkUntil[i]) {
        st.checkUntil[i] = t + CHECK_SECONDS;
        st.checkV[i] = Math.max(0, st.v[f.checkBy] - CHECK_DROP);
        if (racing[i] && inStretch) stats.stretchChecks[i] += 1;
        // 斜行の記録：筋に入られた（押しのけられた）馬が、その加害馬を前の馬として手綱を引いた。
        noteCheck(cards, i, f.checkBy, t);
      }
      // F3・F4・F5・F6（横）・F7（風よけ）
      st.ax[i] = lateralAccel(st, i, tr, xMax, cards.forcing[i] === 1);
      st.shelter[i] = shelterOf(st, i);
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
      st.xOld[i] = st.x[i];
      st.x[i] += st.vx[i] * DT;
      // ラチの外へ出た分を戻す
      if (st.x[i] < 0) { st.x[i] = 0; if (st.vx[i] < 0) st.vx[i] = 0; }
      if (st.x[i] > xMax) { st.x[i] = xMax; if (st.vx[i] > 0) st.vx[i] = 0; }
    }
    // 7 重なりを解く（F8。全部の組を進めた後の位置から同時に調べる）
    foul.t = t;
    resolveContacts(st, xMax, stats, racing, foul);
    // 斜行の記録：割って出る1歩で、後ろ2馬身未満の馬の筋に新しく入った。
    noteLaneEntries(st, cards, t, racing);
    // 8 脚を減らす（ゴールした後は動かさない＝`energyLeft`はゴールの時の余力）
    for (let i = 0; i < n; i += 1) {
      const tr = traits[i];
      st.aPrev[i] = st.a[i];
      if (st.finishTime[i] != null) continue;
      // 要る力の項：風×曲がり×馬場×斤量×坂×道悪（道悪＝パワーの項。良は1）。馬場＝通っている所の傷みのぶん（構えに関わらず全馬が払う。傷みの無い日は1）。
      // 風の項：追い出す前は、勝負根性のある馬ほど風を受けている分の減りが小さい（段7の7-5）。追い出した後は全馬同じ。
      const wind = st.pushAt[i] === Infinity ? gritWindTerm(st.shelter[i], tr.gritWind) : windTerm(st.shelter[i]);
      const ground = wearCost > 0 ? groundFactor(wearAtLane(wearBands, st.x[i]), wearCost, tr.roughCoef) : 1;
      const terms = wind * bendFactor(st.v[i], st.kappa[i]) * ground * tr.weight * slopeFactor(st.grade[i], tr.slopeCoef) * tr.mudPower;
      st.W[i] = nextW(st.W[i], demandOf(st.v[i] / tr.vc, terms), tr.Tw, DT);
      stats.windSum[i] += wind * DT;
      stats.windTime[i] += DT;
      if (t >= START_SECONDS && st.sOld[i] < finalStraightFrom) {
        stats.windMidSum[i] += wind * DT;
        stats.windMidTime[i] += DT;
      }
      if (st.sOld[i] < finalStraightFrom && st.s[i] >= finalStraightFrom) stats.energyAtStretch[i] = st.W[i];
      if (st.s[i] >= distance) {
        const step = st.s[i] - st.sOld[i];
        st.finishTime[i] = t + (step > 0 ? (distance - st.sOld[i]) / step : 0) * DT;
        finished += 1;
      }
    }
    // 9 記録する
    recordPassing(rec, st, entries, t);
    if (stepObserver) stepObserver(k, st);
    if (k % REC_EVERY === 0) {
      recordSample(rec, st, k / REC_EVERY);
      if (finished === n) break;
    }
  }
  const result = buildResult({ input, entries, distance, course, trend, st, rec, stats, cards });
  keepForks(result, rec, forks);
  return result;
}

/**
 * 判断カードの選択を反映して計算し直す（今の計算の`resumeRaceSim`と同じ形）。
 * ⭐同じ入力・同じ乱数で頭から計算し直し、選んだ時刻`tFork`から後だけ択を効かせる＝`tFork`より前は変わらない。
 * ⭐速くする工夫（結果は変わらない）：`tFork`より前の節目の写しが使える時は、そこから続きを計算する（`fork.js`。使えなければ頭から）。
 * @param {object} base - `runRaceSimV2`の戻り値
 * @param {number} tFork - 選択した時刻(秒)
 * @param {{phase:"mid"|"stretch"}} patch
 */
export function resumeRaceSimV2(base, tFork, patch) {
  const prev = base.input;
  const moves = [...(prev.plan.moves ?? []).filter((m) => m.phase !== patch.phase), { ...patch, at: tFork }];
  const input = { ...prev, plan: { ...prev.plan, moves } };
  const picked = FAST ? pickFork(base, tFork, patch.phase, selfIndexOf(input.entries, input.plan)) : null;
  return simulate(input, picked ? { ...picked, phase: patch.phase } : null);
}

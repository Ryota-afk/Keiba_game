// レースの計算v2：記録と結果の形（`arch/race-sim-v2.md`§6-1）。
// ⭐結果の項目は今の計算（`sim/raceSim.js`）と同じ名前・同じ単位で返す（絵・実況・`domain/`がそのまま読める）。
// 足すのは`poleTimes`・`cornerOrders`・`speedOf`・`contacts`・`rearContacts`・`overlaps`（計測用）だけ。

import { demotedOrder } from "../demotion.js";
import { DT, REC_DT, MAX_SIM_SECONDS, POLE_METERS } from "./constants.js";
import { foulsOf } from "./cards.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** ハロンの棒の位置(m・発走からの距離の小さい順)。ゴールから手前へ200mごと。最後はゴール。 */
export function polesOf(distance) {
  const out = [];
  for (let p = distance; p > 1e-6; p -= POLE_METERS) out.push(p);
  return out.reverse();
}

/**
 * 記録の入れ物。位置・横の位置・速さは記録の刻み（0.2秒）ごと。
 * @param {number} n - 頭数
 * @param {number} recSteps - 記録の数の上限
 * @param {number} distance
 * @param {{from:number,to:number,corner:number}[]} corners
 */
export function createRecorder(n, recSteps, distance, corners) {
  return {
    n,
    recSteps,
    dist: new Float32Array(n * recSteps),
    lateral: new Float32Array(n * recSteps),
    speed: new Float32Array(n * recSteps),
    lastStep: 0,
    poles: polesOf(distance),
    polePtr: 0,
    poleTimes: [], // {d, t}：先頭の馬がその棒を通った時刻
    cornerMids: corners.map((c) => ({ corner: c.corner, d: (c.from + c.to) / 2 })),
    cornerPtr: 0,
    cornerOrders: [], // {corner, d, t, nums}：先頭がコーナーの区間の真ん中を通った歩の終わりの並び（馬番・前から）
  };
}

/** 記録の刻みに当たる歩で、全馬の位置を書く。 */
export function recordSample(rec, st, r) {
  const { n, recSteps } = rec;
  for (let i = 0; i < n; i += 1) {
    rec.dist[i * recSteps + r] = st.s[i];
    rec.lateral[i * recSteps + r] = st.x[i];
    rec.speed[i * recSteps + r] = st.v[i];
  }
  rec.lastStep = r;
}

/**
 * この歩で先頭が通った棒・コーナーの真ん中を記録する。
 * @param {number} tStart - この歩の頭の時刻(秒)
 */
export function recordPassing(rec, st, entries, tStart) {
  const { n } = rec;
  while (rec.polePtr < rec.poles.length) {
    const p = rec.poles[rec.polePtr];
    let tMin = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (st.sOld[i] < p && st.s[i] >= p) {
        const tt = tStart + ((p - st.sOld[i]) / (st.s[i] - st.sOld[i])) * DT;
        if (tt < tMin) tMin = tt;
      }
    }
    if (tMin === Infinity) break;
    rec.poleTimes.push({ d: p, t: tMin });
    rec.polePtr += 1;
  }
  while (rec.cornerPtr < rec.cornerMids.length) {
    const c = rec.cornerMids[rec.cornerPtr];
    let lead = -Infinity;
    for (let i = 0; i < n; i += 1) if (st.s[i] > lead) lead = st.s[i];
    if (lead < c.d) break;
    const idx = entries.map((_, i) => i).sort((a, b) => st.s[b] - st.s[a] || a - b);
    rec.cornerOrders.push({ corner: c.corner, d: c.d, t: tStart + DT, nums: idx.map((i) => entries[i].num) });
    rec.cornerPtr += 1;
  }
}

/**
 * 結果を組み立てる。時間の掛け直しはしない（`timeScale`はいつも1）。
 * @param {{ input:object, entries:object[], distance:number, course:object, trend:object, st:object, rec:object,
 *   stats:object, cards:object }} ctx
 */
export function buildResult({ input, entries, distance, course, trend, st, rec, stats, cards }) {
  const n = entries.length;
  const { recSteps, lastStep } = rec;
  const finishTime = st.finishTime.map((x) => (x == null ? MAX_SIM_SECONDS : x));
  const order = entries.map((_, i) => i).sort((a, b) => finishTime[a] - finishTime[b] || a - b);
  const winnerIndex = order[0];
  const winnerTime = finishTime[winnerIndex];
  const winnerNum = entries[winnerIndex].num;
  const indexByNum = new Map(entries.map((e, i) => [e.num, i]));

  function seriesAt(series, i, t) {
    const xx = clamp(t / REC_DT, 0, lastStep);
    const s0 = Math.floor(xx);
    const s1 = Math.min(lastStep, s0 + 1);
    const f = xx - s0;
    return series[i * recSteps + s0] * (1 - f) + series[i * recSteps + s1] * f;
  }
  const at = (series) => (num, t) => {
    const i = indexByNum.get(num);
    return i == null ? 0 : seriesAt(series, i, t);
  };
  /** その馬がその距離を通過した時刻(秒)。届かなければnull。 */
  function timeAtDistanceOf(num, target) {
    const i = indexByNum.get(num);
    if (i == null) return null;
    for (let s = 1; s <= lastStep; s += 1) {
      const a = rec.dist[i * recSteps + s - 1];
      const b = rec.dist[i * recSteps + s];
      if (b >= target) {
        const f = b > a ? (target - a) / (b - a) : 0;
        return (s - 1 + f) * REC_DT;
      }
    }
    return null;
  }
  const tAt = (m) => timeAtDistanceOf(winnerNum, m);

  // 着差(m)＝すぐ前に入線した馬がゴールした瞬間の、その馬との距離差。1着は0（今の計算と同じ定義）。
  const marginMeters = new Array(n).fill(0);
  for (let k = 1; k < order.length; k += 1) {
    const i = order[k];
    marginMeters[i] = Math.max(0, distance - seriesAt(rec.dist, i, finishTime[order[k - 1]]));
  }
  // 斜行の記録と降着（段6。今の計算と同じ形）："demotion"の組を降着の裁決の対象として、確定の着順を作る（`sim/demotion.js`）。
  // `order`（到達順位）・`finishTime`・`marginMeters`・`winnerIndex`は走ったとおりのまま。
  const { byPair, pairs } = foulsOf(cards, entries, finishTime);
  const officialOrder = demotedOrder(order, pairs);
  const arrivalPos = new Array(n);
  const officialPos = new Array(n);
  order.forEach((idx, k) => (arrivalPos[idx] = k + 1));
  officialOrder.forEach((idx, k) => (officialPos[idx] = k + 1));
  for (const [key, f] of byPair) {
    const off = Math.floor(key / n);
    f.demoted = f.kind === "demotion";
    if (f.demoted) {
      f.arrivalPosition = arrivalPos[off];
      f.officialPosition = officialPos[off];
    }
  }
  const fouls = [...byPair.values()].sort((a, b) => a.t - b.t);

  return {
    dt: REC_DT,
    steps: recSteps,
    lastStep,
    fieldSize: n,
    trend,
    distanceOf: at(rec.dist),
    timeAtDistanceOf,
    finishTime,
    order,
    winnerIndex,
    winnerNum,
    winnerTime,
    marginMeters,
    last3F: winnerTime - (tAt(distance - 600) ?? winnerTime),
    last4F: winnerTime - (tAt(distance - 800) ?? winnerTime),
    split1000: tAt(1000) ?? 0,
    lateralOf: at(rec.lateral),
    blockedSeconds: Array.from(stats.blockedSeconds),
    blockedStretchSeconds: Array.from(stats.blockedStretchSeconds),
    extraMeters: Array.from(st.extraMeters),
    stretchChecks: Array.from(stats.stretchChecks),
    stretchBlockStarts: Array.from(stats.stretchBlockStarts),
    windAvg: Array.from(stats.windSum, (w, i) => (stats.windTime[i] > 0 ? w / stats.windTime[i] : 1)),
    windMidAvg: Array.from(stats.windMidSum, (w, i) => (stats.windMidTime[i] > 0 ? w / stats.windMidTime[i] : 1)),
    course,
    cardChoices: stats.cardChoices,
    fouls,
    officialOrder,
    energyLeft: Array.from(st.W),
    energyAtStretch: Array.from(stats.energyAtStretch),
    timeScale: 1,
    input: { ...input, timeScale: 1 },
    // ===== v2で足す項目（計測用） =====
    poleTimes: rec.poleTimes,
    cornerOrders: rec.cornerOrders,
    speedOf: at(rec.speed),
    contacts: stats.contacts,
    // 割って出る動きの押しのけ（`contacts`には入れない）。
    forceContacts: stats.forceContacts,
    rearContacts: stats.rearContacts,
    // 体の重なり（計測用・設計書§10-2 段3の終わりの条件①②）：`pairSteps`＝ゴール前の2頭の組×歩の数／
    // `before`＝F8が解く前に0.05m以上重なっていた組×歩／`after`＝F8の後に残った組×歩。
    overlaps: { pairSteps: stats.overlapPairSteps, before: stats.overlapBefore, after: stats.overlapAfter },
  };
}

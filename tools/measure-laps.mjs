// 1ハロンごとの形・前後半の差・最初と最後の600m・勝ちタイム（`arch/race-sim-v2-tuning.md`§7-2 T1〜T4・§8-2。段4）。
// 実データ（`data-src/jra-g1-laps/summary.txt`の良馬場の表）と同じ並びで出し、幅の内か外かを判定する。
//
// ⭐見本の出走表（設計書§7-1）：世界を1994年開始で走らせ、事前の104週（1992〜1993年）の中から14頭以上のレースの入力を
//   そのまま取る（能力の散らばり・脚質・騎手・調子は世界が作ったまま）。重賞だけでは距離ごとの数が足りない
//   （種1つで芝3200mの重賞2本・ダ1600mの重賞1本）ので、14頭以上の条件戦も入れる。
//   - 芝1200・1600・2000・2200・2400m：その距離のレース（コースもそのまま）。
//   - 芝3200m：芝2400m以上のレースの出走表を、京都の芝3200mで走らせる。
//   - ダ1600m：ダ1400〜1800mのレースの出走表を、東京のダ1600mで走らせる。
//   傷みは0・馬場は良に差し替える（実データが良馬場だけのため）。1つの表を`raceKey`だけ変えて何回か走らせる。
// ⚠️実データはG1だけ。見本は重賞と条件戦が混ざる（勝ちタイムは`fieldFactor`で狙いを出すので比べられるが、
//   ペースの形が格で違うかは確かめていない）。
//
// ラップは先頭の馬がハロンの棒を通った時刻の差（`poleTimes`・JRAのハロンタイムと同じ取り方）。
// 形は「各ラップ÷そのレースの平均1F」。T3＝後半半分−前半半分(秒)。600mの比＝最初（最後）の600m÷平均1F×3。
//
// 使い方： node tools/measure-laps.mjs [種の数=6] [1表あたりの回数=3] [engine=v2] [距離ごとの表の上限=120]
//   環境変数`SIM_INPUTS_CACHE`にファイルの場所を渡すと、集めた入力をそこに書き、次からはそれを読む（世界を走らせる約11秒×種を省く）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { runRaceSim } from "../src/sim/index.js";
import { parSecondsFor } from "../src/data/parTimes.js";
import { fieldSpeedFactor } from "../src/sim/raceSim.js";
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { setRaceObserver } from "../src/domain/raceRun.js";

const SEEDS = Number(process.argv[2] ?? 6);
const REPEAT = Number(process.argv[3] ?? 3);
const ENGINE = process.argv[4] ?? "v2";
const PER_KEY = Number(process.argv[5] ?? 120);
const MIN_FIELD = 14;

// 実データ（`summary.txt`・良馬場）。F＝1ハロンごとの形、diff＝T3の平均とばらつき、first/last＝600mの比、avg1F＝平均1F(秒)。
const REAL = {
  "turf-1200": { F: [1.052, 0.914, 0.966, 1.0, 1.013, 1.054], diff: [1.53, 0.90], first: 33.14, last: 34.67, avg1F: 11.30 },
  "turf-1600": { F: [1.057, 0.932, 0.973, 1.009, 1.013, 1.001, 0.988, 1.027], diff: [0.69, 1.44], first: 34.62, last: 35.25, avg1F: 11.69 },
  "turf-2000": { F: [1.052, 0.933, 0.995, 1.011, 1.012, 1.014, 1.006, 0.99, 0.982, 1.004], diff: [-0.07, 1.91], first: 35.45, last: 35.41, avg1F: 11.90 },
  "turf-2200": { F: [1.046, 0.92, 0.98, 1.027, 1.02, 1.02, 1.028, 0.999, 0.981, 0.974, 1.004], diff: [-0.11, 2.17], first: 35.51, last: 35.65, avg1F: 12.05 },
  "turf-2400": { F: [1.051, 0.918, 0.998, 1.015, 1.015, 1.022, 1.034, 1.02, 1.002, 0.978, 0.957, 0.99], diff: [-0.46, 2.32], first: 35.90, last: 35.39, avg1F: 12.10 },
  "turf-3200": { F: [1.06, 0.976, 0.971, 0.982, 1.001, 0.989, 0.981, 1.068, 1.045, 1.031, 1.029, 1.007, 0.967, 0.955, 0.951, 0.985], diff: [-0.72, 2.47], first: 36.90, last: 35.48, avg1F: 12.27 },
  "dirt-1600": { F: [1.036, 0.916, 0.963, 1.004, 1.03, 1.022, 0.997, 1.031], diff: [1.91, 1.46], first: 34.86, last: 36.47, avg1F: 11.95 },
};
const KEYS = Object.keys(REAL);
// T5と全馬の上がりのばらつき（記録だけ。段5で合わせる。`summary.txt`のC）。
const REAL_T5 = { "turf-1200": "−0.57±0.41", "turf-1600": "−0.71±0.51", "turf-2000": "−0.80±0.72", "turf-2200": "−0.87±0.83", "turf-2400": "−0.96±0.67", "turf-3200": "−0.38±0.34", "dirt-1600": "−0.48±0.45" };
const REAL_UPSD = { "turf-1200": 0.58, "turf-1600": 0.79, "turf-2000": 0.96, "turf-2200": 0.85, "turf-2400": 1.10, "turf-3200": 1.46, "dirt-1600": 0.99 };
// 1200mの2本目のばらつき（実データ53本：sd 0.25秒・点検役の計算）。
const REAL_1200_LAP2_SD = 0.25;

function selectFor(key, race, input) {
  const n = input.entries.length;
  if (n < MIN_FIELD) return null;
  const [surface, distStr] = key.split("-");
  const distance = Number(distStr);
  if (race.surface !== surface) return null;
  if (key === "turf-3200") return race.distance >= 2400 ? { distance, courseId: "kyoto" } : null;
  if (key === "dirt-1600") return race.distance >= 1400 && race.distance <= 1800 ? { distance, courseId: "tokyo" } : null;
  return race.distance === distance ? { distance, courseId: input.courseId } : null;
}

function collect() {
  const cache = process.env.SIM_INPUTS_CACHE;
  if (cache && existsSync(cache)) {
    const saved = JSON.parse(readFileSync(cache, "utf8"));
    if (saved.seeds >= SEEDS) return saved.tables;
  }
  const tables = Object.fromEntries(KEYS.map((k) => [k, []]));
  for (let s = 1; s <= SEEDS; s += 1) {
    setRaceObserver(({ race, sim }) => {
      const { timeScale: _t, ...input } = sim.input;
      for (const key of KEYS) {
        const sel = selectFor(key, race, input);
        if (!sel) continue;
        tables[key].push({
          grade: race.grade ?? null,
          input: { ...input, ...sel, condition: "good", turfWearBands: [], turfWear: 0, course: undefined },
        });
      }
    });
    bootstrapRoster(`s${s}`, 1994);
    setRaceObserver(null);
  }
  if (cache) writeFileSync(cache, JSON.stringify({ seeds: SEEDS, tables }));
  return tables;
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const sd = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
};
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const ok = (cond) => (cond ? "内" : "外");

function lapsOf(sim, distance) {
  const pts = sim.poleTimes;
  const want = Math.round(distance / 200);
  if (pts.length !== want) return null;
  const laps = pts.map((p, k) => p.t - (k > 0 ? pts[k - 1].t : 0));
  return laps;
}

const tables = collect();
console.log(`見本：種${SEEDS}個・14頭以上・1表${REPEAT}回・engine ${ENGINE}・傷み0・良`);
const summary = [];
for (const key of KEYS) {
  const real = REAL[key];
  const list = tables[key].slice(0, PER_KEY);
  const ratios = [];
  const diffs = [];
  const firsts = [];
  const lasts = [];
  const timeRatios = [];
  const lap2 = [];
  const avg1Fs = [];
  const t5 = [];
  const upSd = [];
  let ms = 0;
  for (const { input } of list) {
    for (let r = 0; r < REPEAT; r += 1) {
      const inp = { ...input, raceKey: `${input.raceKey}-lap${r}`, engine: ENGINE };
      const t0 = performance.now();
      const sim = runRaceSim(inp);
      ms += performance.now() - t0;
      const laps = lapsOf(sim, inp.distance);
      if (!laps) continue;
      const total = laps.reduce((s, v) => s + v, 0);
      const avg1F = total / laps.length;
      avg1Fs.push(avg1F);
      ratios.push(laps.map((l) => l / avg1F));
      const half = laps.length / 2;
      const firstHalf = laps.slice(0, Math.floor(half)).reduce((s, v) => s + v, 0) + (half % 1 ? laps[Math.floor(half)] / 2 : 0);
      diffs.push(total - 2 * firstHalf);
      firsts.push(laps.slice(0, 3).reduce((s, v) => s + v, 0) / (avg1F * 3));
      lasts.push(laps.slice(-3).reduce((s, v) => s + v, 0) / (avg1F * 3));
      lap2.push(laps[1]);
      // T5（記録だけ・段5）：勝ち馬の上がり3F−レースの上がり3F。全馬の上がりのばらつき（1レース内のsd）。
      const raceLast3 = laps.slice(-3).reduce((s, v) => s + v, 0);
      const up = inp.entries.map((e, idx) => {
        const t6 = sim.timeAtDistanceOf(e.num, inp.distance - 600);
        return t6 == null ? null : sim.finishTime[idx] - t6;
      }).filter((v) => v != null && v < 60);
      const winUp = sim.finishTime[sim.winnerIndex] - (sim.timeAtDistanceOf(sim.winnerNum, inp.distance - 600) ?? 0);
      t5.push(winUp - raceLast3);
      upSd.push(sd(up));
      const factor = inp.fieldFactor ?? fieldSpeedFactor(inp.entries, inp.surface, inp.distance);
      timeRatios.push(sim.winnerTime / (parSecondsFor(inp.surface, inp.distance) / factor));
    }
  }
  const nRuns = ratios.length;
  const F = real.F.map((_, k) => mean(ratios.map((r) => r[k])));
  const fDev = F.map((v, k) => v - real.F[k]);
  const worst = Math.max(...fDev.map(Math.abs));
  const realFirst = real.first / (real.avg1F * 3);
  const realLast = real.last / (real.avg1F * 3);
  const t1 = median(timeRatios);
  const dMean = mean(diffs);
  const dSd = sd(diffs);
  const fMean = mean(firsts);
  const lMean = mean(lasts);
  // 形の3つ：①2本目が一番速い（芝3200mを除く）②中盤が平均より遅い（芝2000m以上）③最後の200mが1つ前より遅い。
  const fastest2 = F.indexOf(Math.min(...F)) === 1;
  const midIdx = F.slice(2, -3);
  const midSlow = mean(midIdx) > 1;
  const lastSlower = F[F.length - 1] > F[F.length - 2];
  const dist = Number(key.split("-")[1]);
  const shape1 = key === "turf-3200" ? true : fastest2;
  const shape2 = key.startsWith("turf") && dist >= 2000 ? midSlow : true;
  console.log(`\n■ ${key}（表${list.length}・${nRuns}本・1本${(ms / Math.max(1, nRuns)).toFixed(1)}ms）`);
  console.log(`  T1 勝ちタイム÷狙い 中央値 ${t1.toFixed(4)}（幅±0.5%）→${ok(Math.abs(t1 - 1) <= 0.005)}`);
  console.log(`  T2 sim  ${F.map((v) => v.toFixed(3)).join(" ")}`);
  console.log(`     実際 ${real.F.map((v) => v.toFixed(3)).join(" ")}`);
  console.log(`     差   ${fDev.map((v) => (v >= 0 ? "+" : "") + v.toFixed(3)).join(" ")}  最大${worst.toFixed(3)}（各±0.02）→${ok(worst <= 0.02)}`);
  console.log(`     形：①2本目が一番速い ${shape1 ? "○" : "×"} ②中盤が平均より遅い ${shape2 ? "○" : "×"} ③最後の200mが1つ前より遅い ${lastSlower ? "○" : "×"}`);
  console.log(`  T3 後半−前半 ${dMean.toFixed(2)}±${dSd.toFixed(2)}秒（実際${real.diff[0].toFixed(2)}±${real.diff[1].toFixed(2)}。平均±0.5・ばらつき0.6〜1.4倍）→${ok(Math.abs(dMean - real.diff[0]) <= 0.5 && dSd >= 0.6 * real.diff[1] && dSd <= 1.4 * real.diff[1])}`);
  console.log(`  最初の600m÷平均3F ${fMean.toFixed(3)}（実際${realFirst.toFixed(3)}・±0.010）→${ok(Math.abs(fMean - realFirst) <= 0.01)}`);
  console.log(`  T4 最後の600m÷平均3F ${lMean.toFixed(3)}（実際${realLast.toFixed(3)}・±0.010）→${ok(Math.abs(lMean - realLast) <= 0.01)}`);
  console.log(`  （記録・段5）T5 勝ち馬の上がり−レースの上がり ${mean(t5).toFixed(2)}±${sd(t5).toFixed(2)}秒（実際${REAL_T5[key]}）・全馬の上がりのばらつき ${mean(upSd).toFixed(2)}秒（実際${REAL_UPSD[key]}）`);
  if (key === "turf-1200") {
    const ratioSd = sd(lap2) / mean(avg1Fs) / (REAL_1200_LAP2_SD / real.avg1F);
    console.log(`  2本目のばらつき（実際との比・平均1Fで割って比べる）${ratioSd.toFixed(2)}倍（0.6〜1.4倍）→${ok(ratioSd >= 0.6 && ratioSd <= 1.4)}`);
  }
  summary.push({ key, t1, worst, dMean, dSd, fMean, lMean, realFirst, realLast, real, shape: [shape1, shape2, lastSlower] });
}
console.log("\n■ まとめ（幅の内＝内）");
console.log("距離        T1        T2最大の差  形   T3平均  T3ばらつき比  最初600  T4最後600");
for (const s of summary) {
  console.log(
    `${s.key.padEnd(10)} ${s.t1.toFixed(4)}${ok(Math.abs(s.t1 - 1) <= 0.005)}  ${s.worst.toFixed(3)}${ok(s.worst <= 0.02)}     ` +
      `${s.shape.map((b) => (b ? "○" : "×")).join("")}  ${s.dMean.toFixed(2).padStart(6)}${ok(Math.abs(s.dMean - s.real.diff[0]) <= 0.5)}  ` +
      `${(s.dSd / s.real.diff[1]).toFixed(2)}${ok(s.dSd >= 0.6 * s.real.diff[1] && s.dSd <= 1.4 * s.real.diff[1])}        ` +
      `${s.fMean.toFixed(3)}${ok(Math.abs(s.fMean - s.realFirst) <= 0.01)}  ${s.lMean.toFixed(3)}${ok(Math.abs(s.lMean - s.realLast) <= 0.01)}`
  );
}

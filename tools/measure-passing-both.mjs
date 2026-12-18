// T1・T6・T7・T8・T9（4コーナー→ゴール）を、今の計算（v1）とv2の両方で、同じ見本・同じ数え方で出す（段7のA7⑤・`devlog/wave27.md`§1-1・§8）。
// ⭐`tools/measure-passing.mjs`はv2の`cornerOrders`を読むので、v1では数えられない。ここでは「v2の最後のコーナーの地点 d」を取り、
//   どちらの計算でも「先頭の馬が d に着いた時刻の並び」を同じ決まり（組の先頭との差が2.4m未満は同じ組・`measure-passing.mjs`と同じ）で順位にする。
// ⚠️v2の数は`measure-passing.mjs`と小数1桁目が少し違うことがある（道具は「歩の終わり」の時刻・こちらは0.05秒刻みで探した時刻）。v2の正本は`measure-passing.mjs`。
// 見本は`measure-passing.mjs`と同じ（`tools/sim-inputs.mjs`の`collectSampleTables`・種6個・14頭以上・傷み0・良）。
//
// 使い方： node tools/measure-passing-both.mjs [1表あたりの回数=3] [距離ごとの表の上限=120]
//   環境変数`SIM_INPUTS_CACHE`は`measure-laps.mjs`と同じ。`SIM_REDRAW`（好きな文字）でレースの乱数の引きを替える（誤差を測る用。出走表は同じ）。
import { runRaceSim, fieldSpeedFactor } from "../src/sim/index.js";
import { parSecondsFor } from "../src/data/parTimes.js";
import { collectSampleTables, SAMPLE_KEYS } from "./sim-inputs.mjs";
import { REDRAW } from "./sim-engine.mjs";

const REPEAT = Number(process.argv[2] ?? 3);
const PER_KEY = Number(process.argv[3] ?? 120);
const GROUP = 2.4;
// 実データの本数（「全部」の重み）と、1着と真ん中の着順の馬の差（秒）。`measure-passing.mjs`の`REAL`と同じ値。
const REAL = { "turf-1200": 68, "turf-1600": 252, "turf-2000": 102, "turf-2200": 103, "turf-2400": 168, "turf-3200": 82, "dirt-1600": 56 };
const REAL_MID = { "turf-1200": 0.73, "turf-1600": 0.94, "turf-2000": 1.0, "turf-2200": 1.0, "turf-2400": 1.14, "turf-3200": 1.43, "dirt-1600": 1.15 };
const E = ["v1", "v2"];
const bucketOf = (rank) => (rank <= 3 ? rank - 1 : rank <= 5 ? 3 : rank <= 9 ? 4 : 5);
const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** その時刻の並びから、馬番→順位（実データと同じ決まり）。 */
function ranksAt(sim, nums, t) {
  const pos = nums.map((num) => ({ num, s: sim.distanceOf(num, t) })).sort((a, b) => b.s - a.s || a.num - b.num);
  const out = new Map();
  let k = 0;
  while (k < pos.length) {
    let j = k + 1;
    while (j < pos.length && pos[k].s - pos[j].s < GROUP) j += 1;
    for (let q = k; q < j; q += 1) out.set(pos[q].num, k === 0 && q > 0 ? 2 : k + 1);
    k = j;
  }
  return out;
}
/** 先頭の馬が地点 d に着いた時刻（0.05秒刻み）。 */
function timeLeaderAt(sim, nums, d) {
  for (let t = 0; t < 400; t += 0.05) if (Math.max(...nums.map((n) => sim.distanceOf(n, t))) >= d) return t;
  return null;
}
function swaps(a, b, nums) {
  let inv = 0, pairs = 0;
  for (let i = 0; i < nums.length; i += 1) for (let j = i + 1; j < nums.length; j += 1) {
    const da = a.get(nums[i]) - a.get(nums[j]), db = b.get(nums[i]) - b.get(nums[j]);
    if (da === 0 || db === 0) continue;
    pairs += 1;
    if (da * db < 0) inv += 1;
  }
  return pairs ? inv / pairs : null;
}

const tables = collectSampleTables(6);
const acc = {};
for (const key of SAMPLE_KEYS) {
  acc[key] = Object.fromEntries(E.map((e) => [e, { runs: 0, heads: [0, 0, 0, 0, 0, 0], wins: [0, 0, 0, 0, 0, 0], top2: [], mid: [], fav: [0, 0, 0], favRuns: 0, swapB: [], t1: [] }]));
  for (const { input, popByNum } of tables[key].slice(0, PER_KEY)) for (let r = 0; r < REPEAT; r += 1) {
    const base = { ...input, raceKey: `${input.raceKey}-lap${r}${REDRAW}` };
    const nums = base.entries.map((e) => e.num), n = nums.length;
    const target = parSecondsFor(base.surface, base.distance) / fieldSpeedFactor(base.entries, base.surface, base.distance);
    const sims = Object.fromEntries(E.map((e) => [e, runRaceSim({ ...base, engine: e })]));
    const cos = sims.v2.cornerOrders ?? [];
    if (!cos.length) continue;
    const d = cos[cos.length - 1].d;
    for (const e of E) {
      const sim = sims[e], a = acc[key][e];
      const t = timeLeaderAt(sim, nums, d);
      if (t == null) continue;
      const last = ranksAt(sim, nums, t);
      const place = new Map(sim.order.map((idx, k) => [nums[idx], k + 1]));
      a.runs += 1;
      for (const num of nums) a.heads[bucketOf(last.get(num))] += 1;
      a.wins[bucketOf(last.get(sim.winnerNum))] += 1;
      const b = swaps(last, place, nums);
      if (b != null) a.swapB.push(b);
      const times = sim.order.map((idx) => sim.finishTime[idx]);
      a.top2.push(times[1] - times[0]);
      a.mid.push((n % 2 ? times[(n - 1) / 2] : (times[n / 2 - 1] + times[n / 2]) / 2) - times[0]);
      const pw = popByNum?.[sim.winnerNum];
      if (pw != null) {
        a.favRuns += 1;
        if (pw <= 3) a.fav[pw - 1] += 1;
      }
      a.t1.push(sim.winnerTime / target);
    }
  }
}
if (REDRAW) console.log(`# redraw=${process.env.SIM_REDRAW}`);
const wSum = Object.values(REAL).reduce((s, v) => s + v, 0);
for (const e of E) {
  console.log(`\n■ ${e}（見本：種6個・14頭以上・1表${REPEAT}回・上限${PER_KEY}・傷み0・良）`);
  console.log("区分        本数  T1(勝ちタイム÷狙い)  T6勝率 1番手/2番手/3番手/4〜5/6〜9/10〜      T7 1-2着  真ん中(実際)   T8 1/2/3番人気         T9 4C→ゴール");
  const heads = [0, 0, 0, 0, 0, 0], wins = [0, 0, 0, 0, 0, 0];
  let favW = 0;
  for (const key of SAMPLE_KEYS) {
    const a = acc[key][e];
    if (!a.runs) continue;
    const rate = a.wins.map((w, k) => (100 * w) / Math.max(1, a.heads[k]));
    const fav = a.fav.map((v) => (100 * v) / Math.max(1, a.favRuns));
    const w = REAL[key] / wSum / a.runs;
    for (let k = 0; k < 6; k += 1) {
      heads[k] += w * a.heads[k];
      wins[k] += w * a.wins[k];
    }
    favW += (REAL[key] / wSum) * fav[0];
    console.log(`${key.padEnd(10)}${String(a.runs).padStart(5)}  ${med(a.t1).toFixed(4)}   ${rate.map((v) => v.toFixed(1).padStart(5)).join(" ")}   ${mean(a.top2).toFixed(3)}  ${mean(a.mid).toFixed(2)}(${REAL_MID[key]})   ${fav.map((v) => v.toFixed(1)).join("/")}   ${(100 * mean(a.swapB)).toFixed(1)}`);
  }
  console.log(`全部（実データの本数で重み）  T6勝率 ${wins.map((w, k) => ((100 * w) / heads[k]).toFixed(1)).join(" / ")}（実際 10.9/9.4/9.1/8.7/7.0/2.7・各±3）／勝ち馬の分布 ${wins.map((w) => (100 * w).toFixed(1)).join(" / ")}（実際 11/14/10/19/27/18・各±6）／T8 1番人気 ${favW.toFixed(1)}%（実際34.6・28〜41）`);
}

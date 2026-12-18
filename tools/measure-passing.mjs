// 4コーナーの順位ごとの勝率・着差・1番人気の勝率・通過順の入れ替わり・勝ち馬の上がり（`arch/race-sim-v2-tuning.md`§7-2 T5〜T9・§8-2。段5）。
// 実データ（`data-src/jra-g1-laps/summary.txt`のC・D・Eと、`horses.csv.gz`から数えた着差・人気）と並べて、幅の内か外かを判定する。
//
// ⭐見本の出走表は`measure-laps.mjs`と同じ（`tools/sim-inputs.mjs`の`collectSampleTables`）。人気は世界が作ったもの（`domain/popularity.js`）。
// ⚠️実データはG1だけ（T6・T9は全馬場831本、T7・T8は良・10頭以上の702本、T5は良・2006年〜）。見本は重賞と条件戦が混ざる。
//
// 通過順の数え方（実データと同じ決まり＝`data-src/jra-g1-laps/parse.py`の`parse_corner`）：
//   - 先頭がそのコーナーの区間の真ん中を通った瞬間の並び（`cornerOrders`）。
//   - 並びの前から、組の先頭の馬との差が`GROUP`m未満の馬を同じ組にする（JRA「成績の見方」項目P：括弧＝1馬身未満の差で併走）。
//   - 順位＝その組より前にいる頭数＋1（組の中は同じ順位）。先頭の馬が組に入っていれば、先頭の馬だけ1番手、残りは2番手（`*`の決まり）。
//   ⚠️JRAがコーナーのどの地点で取るかは確かめていない。
// 入れ替わり＝「前の地点でAがBより前、後の地点でBがAより前」の2頭の組÷前の地点で順位が違う組（`analyze.py`と同じ）。
//
// 使い方： node tools/measure-passing.mjs [種の数=6] [1表あたりの回数=3] [engine=v2] [距離ごとの表の上限=120] [区分（カンマ区切り）=全部]
//   環境変数`SIM_INPUTS_CACHE`は`measure-laps.mjs`と同じ。`GROUP_METERS`で同じ組にする差(m・既定2.4)を変えられる。
// 環境変数`SIM_REDRAW`（好きな文字）でレースの乱数の引きを替える（出走表は同じ。際の項目を引き直す用・段7の7-3で足した）。渡さなければ今までと同じ引き。
import { runRaceSim } from "../src/sim/index.js";
import { collectSampleTables, SAMPLE_KEYS } from "./sim-inputs.mjs";

const SEEDS = Number(process.argv[2] ?? 6);
const REPEAT = Number(process.argv[3] ?? 3);
const ENGINE = process.argv[4] ?? "v2";
const PER_KEY = Number(process.argv[5] ?? 120);
const ONLY = process.argv[6] ? process.argv[6].split(",") : SAMPLE_KEYS;
const GROUP = Number(process.env.GROUP_METERS ?? 2.4);

const BUCKETS = ["1番手", "2番手", "3番手", "4〜5", "6〜9", "10番手以下"];
const bucketOf = (rank) => (rank <= 3 ? rank - 1 : rank <= 5 ? 3 : rank <= 9 ? 4 : 5);
// 実データ（`summary.txt`）。rate＝その順位の馬の勝率(%)、dist＝勝ち馬の4コーナーの順位の分布(%)、races＝本数（「全部」の重みに使う）、
// swapA＝最初のコーナー→4コーナーの入れ替わり(%)、swapB＝4コーナー→ゴール(%)、t5＝勝ち馬の上がり−レースの上がり(秒)、upSd＝全馬の上がりのばらつき(秒)、
// mid＝1着と真ん中の着順の馬の差(秒・良・10頭以上)。
const REAL = {
  "turf-1200": { cat: "芝1200", races: 68, rate: [16.2, 9.1, 11.8, 8.2, 5.9, 2.4], dist: [16, 15, 12, 18, 24, 16], swapA: 1.8, swapB: 41.4, t5: -0.57, upSd: 0.58, mid: 0.73 },
  "turf-1600": { cat: "芝1600", races: 252, rate: [7.5, 8.7, 8.3, 6.9, 6.6, 4.1], dist: [8, 13, 10, 15, 27, 28], swapA: 4.5, swapB: 44.9, t5: -0.71, upSd: 0.79, mid: 0.94 },
  "turf-2000": { cat: "芝1800-2200", races: 102, rate: [11.8, 10.5, 6.2, 9.8, 8.2, 1.8], dist: [12, 16, 7, 21, 32, 12], swapA: 10.2, swapB: 40.2, t5: -0.80, upSd: 0.96, mid: 1.00 },
  "turf-2200": { cat: "芝1800-2200", races: 103, rate: [11.8, 10.5, 6.2, 9.8, 8.2, 1.8], dist: [12, 16, 7, 21, 32, 12], swapA: 10.2, swapB: 40.2, t5: -0.87, upSd: 0.85, mid: 1.00 },
  "turf-2400": { cat: "芝2400-2500", races: 168, rate: [7.1, 8.1, 11.2, 8.7, 7.2, 3.0], dist: [7, 13, 12, 19, 28, 21], swapA: 11.3, swapB: 42.6, t5: -0.96, upSd: 1.10, mid: 1.14 },
  "turf-3200": { cat: "芝3000-3200", races: 82, rate: [18.5, 13.2, 10.0, 12.9, 5.3, 0.3], dist: [18, 21, 11, 27, 21, 2], swapA: 21.0, swapB: 34.4, t5: -0.38, upSd: 1.46, mid: 1.43 },
  "dirt-1600": { cat: "ダ全部", races: 56, rate: [16.1, 7.7, 13.4, 7.6, 7.0, 2.3], dist: [16, 11, 16, 16, 27, 14], swapA: 7.1, swapB: 42.7, t5: -0.48, upSd: 0.99, mid: 1.15 },
};
const REAL_ALL = { rate: [10.9, 9.4, 9.1, 8.7, 7.0, 2.7], dist: [11, 14, 10, 19, 27, 18], heads: [829 / 831, 1270 / 831, 960 / 831] };
const REAL_T7_TOP = [0.15, 0.21];
const REAL_T8 = [34.6, 17.1, 12.8];
const STRATS = ["nige", "senko", "sashi", "oikomi"];

const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const sd = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
};
const ok = (cond) => (cond ? "内" : "外");
const f1 = (v) => v.toFixed(1).padStart(5);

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

function swaps(a, b, nums) {
  let inv = 0;
  let pairs = 0;
  for (let i = 0; i < nums.length; i += 1) {
    for (let j = i + 1; j < nums.length; j += 1) {
      const da = a.get(nums[i]) - a.get(nums[j]);
      const db = b.get(nums[i]) - b.get(nums[j]);
      if (da === 0 || db === 0) continue;
      pairs += 1;
      if (da * db < 0) inv += 1;
    }
  }
  return pairs > 0 ? inv / pairs : null;
}

function newAcc() {
  return {
    runs: 0, heads: [0, 0, 0, 0, 0, 0], wins: [0, 0, 0, 0, 0, 0], t5: [], upSd: [], top2: [], mid: [], fav: [0, 0, 0], favRuns: 0,
    swapA: [], swapB: [], field: 0, stratN: [0, 0, 0, 0], stratW: [0, 0, 0, 0], wStretch: [[], [], [], [], [], []],
  };
}

const tables = collectSampleTables(SEEDS);
console.log(`見本：種${SEEDS}個・14頭以上・1表${REPEAT}回・engine ${ENGINE}・傷み0・良・同じ組にする差${GROUP}m`);
const accs = {};
for (const key of ONLY) {
  const acc = (accs[key] = newAcc());
  for (const { input, popByNum } of tables[key].slice(0, PER_KEY)) {
    for (let r = 0; r < REPEAT; r += 1) {
      const inp = { ...input, raceKey: `${input.raceKey}-lap${r}${process.env.SIM_REDRAW ?? ""}`, engine: ENGINE };
      const sim = runRaceSim(inp);
      const nums = inp.entries.map((e) => e.num);
      const n = nums.length;
      const cos = sim.cornerOrders ?? [];
      if (cos.length === 0) continue;
      acc.runs += 1;
      acc.field += n;
      const place = new Map(sim.order.map((idx, k) => [nums[idx], k + 1]));
      const first = ranksAt(sim, nums, cos[0].t);
      const last = ranksAt(sim, nums, cos[cos.length - 1].t);
      // T6
      for (const num of nums) acc.heads[bucketOf(last.get(num))] += 1;
      acc.wins[bucketOf(last.get(sim.winnerNum))] += 1;
      // T9
      if (cos.length >= 2) {
        const a = swaps(first, last, nums);
        if (a != null) acc.swapA.push(a);
      }
      const b = swaps(last, place, nums);
      if (b != null) acc.swapB.push(b);
      // T7
      const times = sim.order.map((idx) => sim.finishTime[idx]);
      acc.top2.push(times[1] - times[0]);
      acc.mid.push((n % 2 ? times[(n - 1) / 2] : (times[n / 2 - 1] + times[n / 2]) / 2) - times[0]);
      // T8
      const popWin = popByNum?.[sim.winnerNum];
      if (popWin != null) {
        acc.favRuns += 1;
        if (popWin <= 3) acc.fav[popWin - 1] += 1;
      }
      // T5
      const poles = sim.poleTimes;
      const raceUp = poles[poles.length - 1].t - poles[poles.length - 4].t;
      const ups = [];
      nums.forEach((num, idx) => {
        const t6 = sim.timeAtDistanceOf(num, inp.distance - 600);
        if (t6 != null && sim.finishTime[idx] - t6 < 60) ups.push(sim.finishTime[idx] - t6);
      });
      acc.t5.push(sim.winnerTime - (sim.timeAtDistanceOf(sim.winnerNum, inp.distance - 600) ?? 0) - raceUp);
      acc.upSd.push(sd(ups));
      // 記録：脚質ごとの勝率÷期待・4コーナーの順位ごとの直線の入口の余力
      nums.forEach((num, idx) => {
        const k = STRATS.indexOf(inp.plan.strategies[num] ?? "senko");
        acc.stratN[k] += 1 / n;
        if (num === sim.winnerNum) acc.stratW[k] += 1;
        acc.wStretch[bucketOf(last.get(num))].push(sim.energyAtStretch[idx]);
      });
    }
  }
}

function report(label, real, rate, dist, extra) {
  console.log(`\n■ ${label}`);
  console.log(`  T6 4コーナーの順位    ${BUCKETS.map((b) => b.padStart(6)).join(" ")}`);
  console.log(`     その順位の勝率 sim ${rate.map(f1).join("  ")}`);
  console.log(`                  実際 ${real.rate.map(f1).join("  ")}   （各±3）→${ok(rate.every((v, k) => Math.abs(v - real.rate[k]) <= 3))}`);
  console.log(`     勝ち馬の分布   sim ${dist.map(f1).join("  ")}`);
  console.log(`                  実際 ${real.dist.map(f1).join("  ")}   （各±6）→${ok(dist.every((v, k) => Math.abs(v - real.dist[k]) <= 6))}`);
  if (extra) extra();
}

const rows = [];
for (const key of ONLY) {
  const acc = accs[key];
  const real = REAL[key];
  if (acc.runs === 0) continue;
  const rate = acc.wins.map((w, k) => (100 * w) / Math.max(1, acc.heads[k]));
  const dist = acc.wins.map((w) => (100 * w) / acc.runs);
  const t5 = mean(acc.t5);
  const upSd = mean(acc.upSd);
  const top2 = mean(acc.top2);
  const mid = mean(acc.mid);
  const swapA = 100 * mean(acc.swapA);
  const swapB = 100 * mean(acc.swapB);
  const fav = acc.fav.map((v) => (100 * v) / Math.max(1, acc.favRuns));
  const judge = {
    t5: Math.abs(t5 - real.t5) <= 0.25,
    upSd: upSd >= 0.7 * real.upSd && upSd <= 1.3 * real.upSd,
    t6: rate.every((v, k) => Math.abs(v - real.rate[k]) <= 3),
    t6d: dist.every((v, k) => Math.abs(v - real.dist[k]) <= 6),
    top2: top2 >= 0.7 * REAL_T7_TOP[0] && top2 <= 1.3 * REAL_T7_TOP[1],
    mid: mid >= 0.7 * real.mid && mid <= 1.3 * real.mid,
    t8: fav[0] >= 28 && fav[0] <= 41,
    swapA: acc.swapA.length === 0 || (swapA >= 0.6 * real.swapA && swapA <= 1.5 * real.swapA),
    swapB: Math.abs(swapB - real.swapB) <= 8,
  };
  report(`${key}（${acc.runs}本・平均${(acc.field / acc.runs).toFixed(1)}頭・実際の区分＝${real.cat}）`, real, rate, dist, () => {
    console.log(`     （記録）1本あたりの頭数 2番手${(acc.heads[1] / acc.runs).toFixed(2)}・3番手${(acc.heads[2] / acc.runs).toFixed(2)}（実際・全部 ${REAL_ALL.heads[1].toFixed(2)}・${REAL_ALL.heads[2].toFixed(2)}）`);
    console.log(`  T5 勝ち馬の上がり−レースの上がり ${t5.toFixed(2)}±${sd(acc.t5).toFixed(2)}秒（実際${real.t5.toFixed(2)}・±0.25）→${ok(judge.t5)}／全馬の上がりのばらつき ${upSd.toFixed(2)}秒（実際${real.upSd}・0.7〜1.3倍）→${ok(judge.upSd)}`);
    console.log(`  T7 1着と2着の差 ${top2.toFixed(3)}秒（実際0.15〜0.21・0.7〜1.3倍）→${ok(judge.top2)}／1着と真ん中の馬の差 ${mid.toFixed(2)}秒（実際${real.mid}・0.7〜1.3倍）→${ok(judge.mid)}`);
    console.log(`  T8 1番人気の勝率 ${fav[0].toFixed(1)}%（実際34.6・28〜41）→${ok(judge.t8)}／2番人気 ${fav[1].toFixed(1)}%（${REAL_T8[1]}）・3番人気 ${fav[2].toFixed(1)}%（${REAL_T8[2]}）`);
    console.log(`  T9 最初のコーナー→4コーナー ${swapA.toFixed(1)}%（実際${real.swapA}・0.6〜1.5倍）→${ok(judge.swapA)}／4コーナー→ゴール ${swapB.toFixed(1)}%（実際${real.swapB}・±8）→${ok(judge.swapB)}`);
    console.log(`  （記録）勝率÷期待 ${STRATS.map((s, k) => `${s} ${(acc.stratW[k] / Math.max(1e-9, acc.stratN[k])).toFixed(2)}`).join("・")}／直線の入口の余力（4コーナーの順位ごと） ${acc.wStretch.map((a) => mean(a).toFixed(2)).join(" ")}`);
  });
  rows.push({ key, real, rate, dist, t5, upSd, top2, mid, fav, swapA, swapB, judge, acc });
}

// 「全部」＝区分ごとの値を、実データの区分の本数で重みを付けて足す（見本の距離の割合は実際のG1と違うため）。
if (rows.length === SAMPLE_KEYS.length) {
  const wSum = rows.reduce((s, r) => s + r.real.races, 0);
  const heads = [0, 0, 0, 0, 0, 0];
  const wins = [0, 0, 0, 0, 0, 0];
  let favW = 0;
  for (const r of rows) {
    const w = r.real.races / wSum / r.acc.runs;
    for (let k = 0; k < 6; k += 1) {
      heads[k] += w * r.acc.heads[k];
      wins[k] += w * r.acc.wins[k];
    }
    favW += (r.real.races / wSum) * r.fav[0];
  }
  const rate = wins.map((w, k) => (100 * w) / heads[k]);
  const dist = wins.map((w) => 100 * w);
  report("全部（実データの区分の本数で重みを付けた）", REAL_ALL, rate, dist, () => {
    console.log(`  T8 1番人気の勝率 ${favW.toFixed(1)}%（実際34.6・28〜41）→${ok(favW >= 28 && favW <= 41)}`);
    const order = rows.filter((r) => r.key.startsWith("turf")).map((r) => r.swapA);
    console.log(`  T9 向き：距離が長いほど最初のコーナー→4コーナーが多い（芝1200→3200m） ${order.map((v) => v.toFixed(1)).join(" → ")}`);
    console.log(`  T6 向き：10番手以下が一番低い→${ok(rate[5] === Math.min(...rate))}`);
  });
}

console.log("\n■ まとめ（内＝幅の内）");
console.log("区分        T5平均   上がりsd  T6勝率  T6分布  T7 1-2着  T7真ん中  T8      T9最初→4C  T9 4C→ゴール");
for (const r of rows) {
  const j = r.judge;
  console.log(
    `${r.key.padEnd(10)} ${r.t5.toFixed(2)}${ok(j.t5)}  ${r.upSd.toFixed(2)}${ok(j.upSd)}   ${ok(j.t6)}      ${ok(j.t6d)}      ` +
      `${r.top2.toFixed(3)}${ok(j.top2)}   ${r.mid.toFixed(2)}${ok(j.mid)}   ${r.fav[0].toFixed(1)}${ok(j.t8)}  ${r.swapA.toFixed(1)}${ok(j.swapA)}     ${r.swapB.toFixed(1)}${ok(j.swapB)}`
  );
}

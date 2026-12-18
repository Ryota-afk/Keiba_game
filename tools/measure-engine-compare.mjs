// 同じ入力を今の計算（v1）とv2で走らせ、結果を並べる（`arch/race-sim-v2-tuning.md`§8-2・§8-4。段1から毎段）。
// 入力は世界のレース（`setRaceObserver`で集めたそのまま。傷み・構え・騎手・調子も世界のまま）。
// 出すもの：①勝ちタイムの中央値と狙い（距離ごと）②同じレースの着順の相関 ③脚質ごと・馬番ごとの勝率÷期待
//           ④外を回った距離・詰まった秒数・直線で手綱を引いた回数（1頭あたり）⑤1本の時間。
// ⚠️v2は作りかけ。どの段まで入っているかで読み方が変わる（段1は力がF1とF4だけ＝着順は能力と当日の出来だけで決まる）。
// 使い方： node tools/measure-engine-compare.mjs [事前の104週の後に進める週数=8] [種の数=1] [pre]
import { runRaceSim, fieldSpeedFactor } from "../src/sim/index.js";
import { parSecondsFor } from "../src/data/parTimes.js";
import { collectWorldInputs, median } from "./sim-inputs.mjs";

const WEEKS = Number(process.argv[2] ?? 8);
const SEEDS = Number(process.argv[3] ?? 1);
// 3つ目に`pre`を付けると、事前の104週（ゲーム開始の前の世界）のレースも入れる（本数が約2,400本増える）。
const USE_PRE = process.argv[4] === "pre";
const ENGINES = ["v1", "v2"];
const STRATS = ["nige", "senko", "sashi", "oikomi"];
const NUM_GROUPS = [["1〜6番", 1, 6], ["7〜12番", 7, 12], ["13番〜", 13, 99]];

const blank = () => ({ runs: 0, wins: 0, exp: 0 });
const acc = Object.fromEntries(ENGINES.map((engine) => [engine, {
  ms: 0, times: {}, strat: Object.fromEntries(STRATS.map((s) => [s, blank()])), group: NUM_GROUPS.map(blank),
  extra: 0, blocked: 0, checks: 0, starts: 0, unfinished: 0,
}]));
const targets = {};
const rho = [];
let sameWinner = 0;
let races = 0;

/** 着順の相関（スピアマン）。`order`は入線順の添字の並び。 */
function spearman(orderA, orderB) {
  const n = orderA.length;
  if (n < 2) return NaN;
  const posB = new Array(n);
  orderB.forEach((idx, k) => (posB[idx] = k));
  let d2 = 0;
  orderA.forEach((idx, k) => (d2 += (k - posB[idx]) ** 2));
  return 1 - (6 * d2) / (n * (n * n - 1));
}

for (let k = 1; k <= SEEDS; k += 1) {
  const { pre, played } = collectWorldInputs({ seed: `s${k}`, weeks: WEEKS });
  for (const input of [...(USE_PRE ? pre.inputs : []), ...played.inputs]) {
    races += 1;
    const key = `${input.surface === "dirt" ? "ダ" : "芝"}${input.distance}`;
    const n = input.entries.length;
    const factor = input.fieldFactor ?? fieldSpeedFactor(input.entries, input.surface, input.distance);
    (targets[key] ??= []).push(parSecondsFor(input.surface, input.distance) / factor);
    const sims = {};
    for (const engine of ENGINES) {
      const a = acc[engine];
      const t0 = performance.now();
      const sim = (sims[engine] = runRaceSim({ ...input, engine }));
      a.ms += performance.now() - t0;
      (a.times[key] ??= []).push(sim.winnerTime);
      const winner = input.entries[sim.officialOrder[0]];
      input.entries.forEach((e, i) => {
        const s = a.strat[input.plan.strategies[e.num]];
        const g = a.group[NUM_GROUPS.findIndex(([, lo, hi]) => e.num >= lo && e.num <= hi)];
        for (const b of [s, g]) {
          if (!b) continue;
          b.runs += 1; b.exp += 1 / n;
          if (e === winner) b.wins += 1;
        }
        a.extra += sim.extraMeters[i]; a.blocked += sim.blockedSeconds[i]; a.checks += sim.stretchChecks[i];
        if (sim.finishTime[i] >= 300) a.unfinished += 1;
      });
      a.starts += n;
    }
    rho.push(spearman(sims.v1.order, sims.v2.order));
    if (sims.v1.order[0] === sims.v2.order[0]) sameWinner += 1;
  }
}

console.log(`1994年開始・s1〜s${SEEDS}・${USE_PRE ? "事前の104週＋" : ""}遊んでいる${WEEKS}週：${races}本・延べ${acc.v1.starts}走`);
console.log("\n①勝ちタイムの中央値（秒）と、狙い（基準タイム÷出走馬の強さの倍率）の中央値");
console.log("距離      本数    狙い      v1      v2   v1÷狙い  v2÷狙い");
for (const key of Object.keys(targets).sort()) {
  const tg = median(targets[key]);
  const [a, b] = ENGINES.map((engine) => median(acc[engine].times[key]));
  console.log(`${key.padEnd(8)}${String(targets[key].length).padStart(5)}${tg.toFixed(1).padStart(9)}${a.toFixed(1).padStart(8)}${b.toFixed(1).padStart(8)}${(a / tg).toFixed(4).padStart(9)}${(b / tg).toFixed(4).padStart(9)}`);
}
const okRho = rho.filter((x) => Number.isFinite(x));
console.log(`\n②同じレースの着順の相関（スピアマン・${okRho.length}本）：平均${(okRho.reduce((s, x) => s + x, 0) / okRho.length).toFixed(3)}・中央値${median(okRho).toFixed(3)}／1着が同じ馬 ${sameWinner}本（${((sameWinner / races) * 100).toFixed(1)}%）`);
console.log("\n③勝率÷期待（期待＝1/頭数の平均）");
console.log("区分        出走    v1      v2");
const ratio = (b) => (b.exp > 0 ? (b.wins / b.exp).toFixed(2) : "-");
for (const s of STRATS) console.log(`${s.padEnd(10)}${String(acc.v1.strat[s].runs).padStart(6)}${ratio(acc.v1.strat[s]).padStart(8)}${ratio(acc.v2.strat[s]).padStart(8)}`);
NUM_GROUPS.forEach(([label], g) => console.log(`${label.padEnd(8)}${String(acc.v1.group[g].runs).padStart(6)}${ratio(acc.v1.group[g]).padStart(8)}${ratio(acc.v2.group[g]).padStart(8)}`));
console.log("\n④1頭あたり            v1        v2");
for (const [label, key] of [["外を回った距離(m)", "extra"], ["詰まった秒数", "blocked"], ["直線で引いた回数", "checks"]]) {
  console.log(`${label.padEnd(12)}${(acc.v1[key] / acc.v1.starts).toFixed(3).padStart(10)}${(acc.v2[key] / acc.v2.starts).toFixed(3).padStart(10)}`);
}
console.log(`ゴールしなかった馬   ${String(acc.v1.unfinished).padStart(6)}${String(acc.v2.unfinished).padStart(10)}`);
console.log(`\n⑤1本の時間（ms）：v1 ${(acc.v1.ms / races).toFixed(2)}・v2 ${(acc.v2.ms / races).toFixed(2)}・v2÷v1 ${(acc.v2.ms / acc.v1.ms).toFixed(2)}`);

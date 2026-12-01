// レースの計算の重さを測る（`arch/race-sim-v2-tuning.md`§8-2・§9）。今の計算（v1）とv2を同じ入力で並べる。
// ①作り物のレース：頭数×距離ごとの1本の時間 ②世界のレース：事前の104週と遊んでいる週を分けて、集めた入力を両方へ通した1本の平均と、週あたりの合計。
// ⚠️②の「レースの計算の合計」は計算だけの時間。世界を進めるそのほかの時間（番組・依頼・成績）は`世界を進めた時間`から引いて出す。
// ⚠️v2は作りかけ（どの段まで入っているかは`src/sim/v2/index.js`の頭）。段が進むたびにこの道具で測り直す。
// 使い方： node tools/bench-sim.mjs [事前の104週の後に進める週数=8] [作り物のくり返し=30] [種=s1]
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { generateHorse } from "../src/domain/horse.js";
import { collectWorldInputs } from "./sim-inputs.mjs";

const WEEKS = Number(process.argv[2] ?? 8);
const REPS = Number(process.argv[3] ?? 30);
const SEED = process.argv[4] ?? "s1";
const ENGINES = ["v1", "v2"];
const STRATEGIES = ["nige", "senko", "sashi", "oikomi"];

function timeAll(inputs, engine) {
  const t0 = performance.now();
  for (const input of inputs) runRaceSim({ ...input, engine });
  return performance.now() - t0;
}

function syntheticInputs(size, distance, reps) {
  const out = [];
  for (let r = 0; r < reps; r += 1) {
    const seed = `bench-${size}-${distance}-${r}`;
    const entries = Array.from({ length: size }, (_, i) => ({ num: i + 1, horse: generateHorse(seed, `h${i}`) }));
    out.push({
      seed, raceKey: seed, distance, surface: "turf", courseId: "tokyo", entries,
      plan: buildPlan(entries, (e) => STRATEGIES[e.num % 4], null),
    });
  }
  return out;
}

// 暖機（最初の数本は遅い）。
for (const engine of ENGINES) timeAll(syntheticInputs(12, 1600, 150), engine);

console.log(`①作り物のレース（東京芝・架空馬・${REPS}本・3回測って一番小さい回の1本あたりms）`);
console.log("頭数  距離      v1      v2   v2÷v1");
for (const size of [8, 12, 18]) {
  for (const distance of [1400, 2400]) {
    const inputs = syntheticInputs(size, distance, REPS);
    // 3回測って一番小さいもの（ほかの仕事の割り込みを除く）。
    const ms = ENGINES.map((engine) => Math.min(timeAll(inputs, engine), timeAll(inputs, engine), timeAll(inputs, engine)) / REPS);
    console.log(`${String(size).padStart(4)}${String(distance).padStart(6)}${ms[0].toFixed(2).padStart(8)}${ms[1].toFixed(2).padStart(8)}${(ms[1] / ms[0]).toFixed(2).padStart(8)}`);
  }
}

const { pre, played } = collectWorldInputs({ seed: SEED, weeks: WEEKS });

/** 世界の1区間：集めた入力を両方の計算へ通し、「そのほか＋レースの計算」で全部の時間を出す。 */
function report(label, part, units, unitName) {
  const list = part.inputs;
  const horses = list.reduce((sum, x) => sum + x.entries.length, 0);
  const meters = list.reduce((sum, x) => sum + x.distance, 0);
  console.log(`\n${label}（${list.length}本＝1${unitName}${(list.length / units).toFixed(1)}本・平均${(horses / list.length).toFixed(1)}頭・${(meters / list.length).toFixed(0)}m）`);
  console.log(`世界を進めた時間の実測（今の計算のレースを含む全部）：${(part.ms / 1000).toFixed(2)}秒＝1${unitName}${(part.ms / units).toFixed(0)}ms`);
  const total = {};
  for (const engine of ENGINES) {
    // 2回測って小さいほう（ほかの仕事の割り込みを除く）。
    total[engine] = Math.min(timeAll(list, engine), timeAll(list, engine));
    console.log(`${engine}：レースの計算だけ 合計${(total[engine] / 1000).toFixed(2)}秒＝1本${(total[engine] / list.length).toFixed(2)}ms・1${unitName}${(total[engine] / units).toFixed(0)}ms`);
  }
  // ⚠️「そのほか」は、世界を進めた実測から、後で測り直したv1のレースの計算を引いたもの（測った回が別なので目安）。
  const rest = part.ms - total.v1;
  console.log(`そのほか（番組・依頼・成績など）：${(rest / 1000).toFixed(2)}秒＝1${unitName}${(rest / units).toFixed(0)}ms`);
  console.log(`v2に替えたときの見込み（そのほか＋v2のレースの計算）：${((rest + total.v2) / 1000).toFixed(2)}秒＝1${unitName}${((rest + total.v2) / units).toFixed(0)}ms`);
}

console.log(`\n②世界のレース（1994年開始・種${SEED}）`);
report("事前の104週（ゲーム開始の前。`bootstrapRoster`）", pre, 104, "週");
if (WEEKS > 0) report(`遊んでいる週（事前の104週の後の${WEEKS}週）`, played, WEEKS, "週");

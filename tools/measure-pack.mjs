// 群れの形と横の位置（`arch/race-sim-v2-tuning.md`§7-2 T10・§8-2。段3〜段6）。同じ出走表を、傷み0と「柵沿い1.0」で並べて走らせる。
// 今の計算（v1）とv2の両方に同じ入力を通す。
// 出すもの：
//   ①区間（コーナーの中・向正面・最後の直線）ごとの横の位置の割合（内ラチ沿い＝0.55m未満／2頭目／3頭目／4頭目より外＝2.75m以上）。
//     記録の刻み（0.2秒）ごと・ゴール前の馬ごとに数える。
//   ②道中（最初のコーナー〜最後の直線の入口）で、前4m以内・横1.1m未満に馬がいる馬の割合（その時の先頭を除く）。
//   ③残り300mの横の位置（4頭目より外の割合）と、傷み1.0の日の「柵から3.1mより外」の割合（構えごと）。
//   ④体の重なり（F8が解く前に0.05m以上・解いた後）・接触（`contacts`）・前後の歯止め（`rearContacts`）・最後の直線で手綱を引いた回数。
// ⭐荒れた内の構え（`railStance`）：世界の入力は世界が渡した構えをそのまま使う（V4の前半・`domain/stance.js`・`devlog/wave26.md`§4）。
//   夢のダービーの入力は世界を通らないので、同じ決め方（乱数＜`RAIL_TAKE_K`×度胸/100なら「突く」。騎手が渡らないので度胸50）を
//   道具の中で当てる。プレイヤーの馬は「避ける」。
// 使い方： node tools/measure-pack.mjs [夢のダービーの種の数=40] [世界の遊んでいる週=8] [世界の種の数=1]
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { streamRandom } from "../src/core/rng.js";
import { generateDreamHorse, generateDreamRivals, assignPostPositions } from "../src/domain/dreamDerby.js";
import { RAIL_TAKE_K } from "../src/domain/stance.js";
import { collectWorldInputs } from "./sim-inputs.mjs";

const DREAM_SEEDS = Number(process.argv[2] ?? 40);
const WEEKS = Number(process.argv[3] ?? 8);
const WORLD_SEEDS = Number(process.argv[4] ?? 1);
const WEAR_ONE = [{ from: 0, amount: 1 }];
const LANE_EDGES = [0.55, 1.65, 2.75];
const CLEAR_X = 3.1; // 傷み1.0の日に「傷みが0.3を下回る」所（柵から3.1m）
const ENGINES = ["v1", "v2"];
const WEARS = [["傷み0", []], ["傷み1.0", WEAR_ONE]];

function laneBin(x) {
  return x < LANE_EDGES[0] ? 0 : x < LANE_EDGES[1] ? 1 : x < LANE_EDGES[2] ? 2 : 3;
}

/** 夢のダービーと同じ入力（史実馬18頭・東京芝2400m）。 */
function dreamInput(seed) {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const plan = buildPlan(entries, (e) => e.horse.legStyle ?? "sashi", selfNum);
  plan.manualSelf = true;
  return { seed, raceKey: "dream-derby", distance: 2400, surface: "turf", courseId: "tokyo", entries, plan, aptitudeFactors: false, fieldFactor: 1 };
}

/** 荒れた内の構え：世界が渡した構えはそのまま。持っていない馬（夢のダービー）には設計書§5-5のNPCの決め方を道具の中で当てる。 */
function withRailStance(input) {
  return {
    ...input,
    entries: input.entries.map((e) => {
      if (e.railStance === "take" || e.railStance === "avoid") return e;
      if (e.isSelf) return { ...e, railStance: "avoid" };
      const courage = typeof e.jockey?.courage === "number" ? e.jockey.courage : 50;
      const u = streamRandom(input.seed, "pack-stance", input.raceKey, e.num)();
      return { ...e, railStance: u < (RAIL_TAKE_K * courage) / 100 ? "take" : "avoid" };
    }),
  };
}

const blankAcc = () => ({
  corner: [0, 0, 0, 0], c12: [0, 0, 0, 0], c34: [0, 0, 0, 0], back: [0, 0, 0, 0], stretch: [0, 0, 0, 0], at300: [0, 0, 0, 0],
  draftYes: 0, draftAll: 0, clear: { take: [0, 0], avoid: [0, 0] },
  races: 0, starts: 0, contacts: 0, rear: 0, pairSteps: 0, before: 0, after: 0, checks: 0, ms: 0,
});

function measure(sim, input, acc) {
  const { course } = sim;
  const corners = course.corners;
  const fsFrom = input.distance - course.finalStraight;
  const firstCorner = corners.length ? corners[0].from : fsFrom;
  const nums = input.entries.map((e) => e.num);
  const fin = sim.finishTime;
  const regionOf = (s) => {
    if (s >= fsFrom) return "stretch";
    for (let p = 0; p < corners.length; p += 1) {
      const c = corners[p];
      if (s >= c.from && s < c.to) return c.corner <= 2 ? "c12" : "c34";
      const next = corners[p + 1];
      if (next && s >= c.to && s < next.from) return "back";
    }
    return null; // 最初のコーナーの前（発走からの位置取り）・最後のコーナーと直線の間
  };
  for (let r = 0; r <= sim.lastStep; r += 1) {
    const t = r * sim.dt;
    const ds = nums.map((num) => sim.distanceOf(num, t));
    const xs = nums.map((num) => sim.lateralOf(num, t));
    const lead = Math.max(...ds);
    for (let i = 0; i < nums.length; i += 1) {
      if (t > fin[i]) continue;
      const reg = regionOf(ds[i]);
      if (reg) acc[reg][laneBin(xs[i])] += 1;
      if (reg === "c12" || reg === "c34") acc.corner[laneBin(xs[i])] += 1;
      if (ds[i] >= firstCorner && ds[i] < fsFrom && ds[i] < lead - 1e-6) {
        acc.draftAll += 1;
        for (let k = 0; k < nums.length; k += 1) {
          const dd = ds[k] - ds[i];
          if (k !== i && dd > 0 && dd <= 4 && Math.abs(xs[k] - xs[i]) < 1.1) { acc.draftYes += 1; break; }
        }
      }
    }
  }
  input.entries.forEach((e, i) => {
    const t300 = sim.timeAtDistanceOf(e.num, input.distance - 300);
    if (t300 == null) return;
    const x = sim.lateralOf(e.num, t300);
    acc.at300[laneBin(x)] += 1;
    const c = acc.clear[e.railStance === "take" ? "take" : "avoid"];
    c[0] += 1;
    if (x > CLEAR_X) c[1] += 1;
  });
  acc.races += 1;
  acc.starts += nums.length;
  acc.contacts += sim.contacts ?? 0;
  acc.rear += sim.rearContacts ?? 0;
  if (sim.overlaps) {
    acc.pairSteps += sim.overlaps.pairSteps;
    acc.before += sim.overlaps.before;
    acc.after += sim.overlaps.after;
  }
  acc.checks += sim.stretchChecks.reduce((a, b) => a + b, 0);
}

function runSet(label, inputs) {
  const accs = {};
  for (const engine of ENGINES) for (const [w] of WEARS) accs[`${engine}|${w}`] = blankAcc();
  for (const raw of inputs) {
    const input = withRailStance(raw);
    for (const engine of ENGINES) {
      for (const [w, bands] of WEARS) {
        const acc = accs[`${engine}|${w}`];
        const t0 = performance.now();
        const sim = runRaceSim({ ...input, turfWearBands: bands, engine });
        acc.ms += performance.now() - t0;
        measure(sim, input, acc);
      }
    }
  }
  const pct = (a, b) => (b > 0 ? ((a / b) * 100).toFixed(1) : "-");
  const row = (bins) => {
    const tot = bins.reduce((a, b) => a + b, 0);
    return bins.map((b) => (tot > 0 ? ((b / tot) * 100).toFixed(2) : "-").padStart(6)).join(" ／");
  };
  console.log(`\n===== ${label}：${inputs.length}本 =====`);
  console.log("横の位置の割合（%）：内ラチ沿い／2頭目／3頭目／4頭目より外");
  const parts = [["コーナーの中（全部）", "corner"], ["うち1〜2コーナー", "c12"], ["うち3〜4コーナー", "c34"], ["向正面", "back"],
    ["最後の直線", "stretch"], ["残り300m", "at300"]];
  for (const [name, part] of parts) {
    console.log(`  ${name}`);
    for (const key of Object.keys(accs)) console.log(`    ${key.padEnd(10)}  ${row(accs[key][part])}`);
  }
  console.log("\n道中に前4m以内・横1.1m未満に馬がいる割合（先頭を除く）／残り300mで柵から3.1mより外：突く・避ける（頭数）");
  for (const key of Object.keys(accs)) {
    const a = accs[key];
    console.log(`${key.padEnd(10)}  ${pct(a.draftYes, a.draftAll).padStart(5)}%   突く ${pct(a.clear.take[1], a.clear.take[0])}%（${a.clear.take[0]}）・避ける ${pct(a.clear.avoid[1], a.clear.avoid[0])}%（${a.clear.avoid[0]}）`);
  }
  console.log("\n重なり・接触（v2だけが数える）と、最後の直線で手綱を引いた回数（1頭あたり）・1本の時間");
  for (const key of Object.keys(accs)) {
    const a = accs[key];
    const ov = a.pairSteps > 0
      ? `重なり（解く前）${((a.before / a.pairSteps) * 100).toFixed(4)}%（${a.before}／${a.pairSteps}組×歩）・解いた後 ${a.after}・接触 ${(a.contacts / a.races).toFixed(3)}回/本・前後の歯止め ${(a.rear / a.races).toFixed(3)}回/本`
      : "—";
    console.log(`${key.padEnd(10)}  引いた回数 ${(a.checks / a.starts).toFixed(3)}  ${(a.ms / a.races).toFixed(1)}ms/本  ${ov}`);
  }
}

const dream = Array.from({ length: DREAM_SEEDS }, (_, k) => dreamInput(`pack${k + 1}`));
runSet(`夢のダービー（東京芝2400m・18頭・種pack1〜pack${DREAM_SEEDS}）`, dream);

const world = [];
for (let k = 1; k <= WORLD_SEEDS; k += 1) {
  const { played } = collectWorldInputs({ seed: `s${k}`, weeks: WEEKS });
  for (const input of played.inputs) if (input.surface === "turf") world.push(input);
}
runSet(`世界の芝のレース（1994年開始・s1〜s${WORLD_SEEDS}・遊んでいる${WEEKS}週）`, world);

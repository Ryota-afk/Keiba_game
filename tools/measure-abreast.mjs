// 横に並ぶ馬の数を、実際のレース（JRA公式のコーナー通過順位）と計算（v1・v2）で同じ数え方で比べる。
// 実際：JRA「成績の見方」（https://www.jra.go.jp/JRADB/mikata/result.html）の項目P
//   「（）は1馬身未満の差で併走している馬群を示し、（）内は内側の馬から記します。」
//   → 括弧の中の何番目か（1＝その並びの一番内）を馬ごとに数える。括弧に入らない馬は1。
//   データは`data-src/jra-g1-laps/races.csv.gz`の`corners`（平地G1・芝・1986〜2026年）。8頭以上残る場面だけ。
// 計算：記録の刻みごと・ゴール前の馬ごとに、「縦の差が1馬身（BODY m）未満」で「BESIDE m以上内にいる」馬の数＋1を数える。
//   コーナーの中だけ（1〜2コーナー・3〜4コーナー）。
// ⚠️実際の順位はコーナーを通るときの1回、計算はコーナーの中の全ての刻み。⚠️「1番目」はラチ沿いとは限らない（並びの一番内なだけ）。
// ⭐隊列の長さ（2026-12-01のユーザー決定・`arch/race-sim-v2-tuning.md`§7-2 T10）：夢のダービー（東京芝2400m）で、先頭が3コーナーの
//   区間の真ん中を初めて越えた記録の刻みの、先頭から最後方まで(m)。中央値を、実際のG1 119本の見積もり10〜36m（中央値）と比べる。
// 使い方： node tools/measure-abreast.mjs [世界の遊んでいる週=8] [世界の種の数=2] [夢のダービーの種の数=100]
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { generateDreamHorse, generateDreamRivals, assignPostPositions } from "../src/domain/dreamDerby.js";
import { collectWorldInputs } from "./sim-inputs.mjs";

const WEEKS = Number(process.argv[2] ?? 8);
const WORLD_SEEDS = Number(process.argv[3] ?? 2);
const DREAM_SEEDS = Number(process.argv[4] ?? 100);
const BODY = 2.4; // 1馬身（m）
const BESIDE = 0.8; // これ以上内にいれば「横に並ぶ」と数える（馬の体の幅の目安）

const pct = (a) => {
  const n = a.reduce((s, v) => s + v, 0);
  return a.map((v) => ((100 * v) / n).toFixed(1).padStart(5)).join(" ／") + `  （${n}）`;
};

/** CSVの1行を読む（引用符の中のカンマに対応）。 */
function splitCsv(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === "," && !q) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function realCounts() {
  const text = gunzipSync(readFileSync(new URL("../data-src/jra-g1-laps/races.csv.gz", import.meta.url))).toString("utf8");
  const [head, ...lines] = text.trim().split("\n");
  const cols = splitCsv(head);
  const iSurf = cols.indexOf("surface");
  const iCorners = cols.indexOf("corners");
  const acc = { c12: [0, 0, 0, 0], c34: [0, 0, 0, 0] };
  for (const line of lines) {
    const f = splitCsv(line);
    if (f[iSurf] !== "芝" || !f[iCorners]) continue;
    for (const part of f[iCorners].split(" | ")) {
      const [label, str] = part.split(":");
      if (!str) continue;
      const groups = (str.replace(/\*/g, "").match(/\([^)]*\)|\d+/g) ?? []).map((t) => (t.startsWith("(") ? t.match(/\d+/g).length : 1));
      if (groups.reduce((s, v) => s + v, 0) < 8) continue;
      const a = "12".includes(label[0]) ? acc.c12 : acc.c34;
      for (const k of groups) for (let j = 1; j <= k; j += 1) a[Math.min(j, 4) - 1] += 1;
    }
  }
  return acc;
}

function dreamInput(seed) {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const plan = buildPlan(entries, (e) => e.horse.legStyle ?? "sashi", selfNum);
  plan.manualSelf = true;
  return { seed, raceKey: "dream-derby", distance: 2400, surface: "turf", courseId: "tokyo", entries, plan, aptitudeFactors: false, fieldFactor: 1 };
}

function simCounts(inputs, engine) {
  const acc = { c12: [0, 0, 0, 0], c34: [0, 0, 0, 0], lengths: [] };
  for (const input of inputs) {
    const sim = runRaceSim({ ...input, turfWearBands: [], engine });
    const corners = sim.course.corners;
    const nums = input.entries.map((e) => e.num);
    // 隊列の長さ：先頭が3コーナーの区間の真ん中を初めて越えた刻みの、先頭から最後方まで。
    const c3 = corners.find((c) => c.corner === 3);
    if (c3) {
      const mid = (c3.from + c3.to) / 2;
      for (let r = 0; r <= sim.lastStep; r += 1) {
        const ds = nums.map((num) => sim.distanceOf(num, r * sim.dt));
        const lead = Math.max(...ds);
        if (lead >= mid) {
          acc.lengths.push(lead - Math.min(...ds));
          break;
        }
      }
    }
    for (let r = 0; r <= sim.lastStep; r += 1) {
      const t = r * sim.dt;
      const ds = nums.map((num) => sim.distanceOf(num, t));
      const xs = nums.map((num) => sim.lateralOf(num, t));
      for (let i = 0; i < nums.length; i += 1) {
        if (sim.finishTime[nums[i]] != null && t >= sim.finishTime[nums[i]]) continue;
        const c = corners.find((k) => ds[i] >= k.from && ds[i] < k.to);
        if (!c) continue;
        let inside = 0;
        for (let j = 0; j < nums.length; j += 1) {
          if (j !== i && Math.abs(ds[j] - ds[i]) < BODY && xs[j] <= xs[i] - BESIDE) inside += 1;
        }
        acc[c.corner <= 2 ? "c12" : "c34"][Math.min(inside + 1, 4) - 1] += 1;
      }
    }
  }
  return acc;
}

const world = [];
for (let k = 1; k <= WORLD_SEEDS; k += 1) {
  const { played } = collectWorldInputs({ seed: `s${k}`, weeks: WEEKS });
  for (const input of played.inputs) if (input.surface === "turf") world.push(input);
}
const dream = Array.from({ length: DREAM_SEEDS }, (_, k) => dreamInput(`pack${k + 1}`));

console.log("並びの中で何番目か（%）：1番目（一番内）／2番目／3番目／4番目より外  （数えた数）");
const real = realCounts();
console.log("実際（JRA G1・芝）");
console.log(`  1〜2コーナー  ${pct(real.c12)}`);
console.log(`  3〜4コーナー  ${pct(real.c34)}`);
// 実際はG1（平均16.5頭）なので、世界の芝のうち14頭以上のレースだけも並べる（世界は少頭数の条件戦が多い）。
const world14 = world.filter((input) => input.entries.length >= 14);
for (const [label, inputs] of [[`世界の芝${world.length}本`, world], [`世界の芝・14頭以上${world14.length}本`, world14], [`夢のダービー${dream.length}本`, dream]]) {
  for (const engine of ["v1", "v2"]) {
    const a = simCounts(inputs, engine);
    console.log(`${label} ${engine}`);
    console.log(`  1〜2コーナー  ${pct(a.c12)}`);
    console.log(`  3〜4コーナー  ${pct(a.c34)}`);
    const all = a.c12.map((v, k) => v + a.c34[k]);
    console.log(`  コーナー全部  ${pct(all)}  （並びの一番内の線：55〜65%）`);
    if (inputs === dream && a.lengths.length > 0) {
      const ls = [...a.lengths].sort((x, y) => x - y);
      const q = (f) => ls[Math.min(ls.length - 1, Math.floor(f * ls.length))].toFixed(1);
      console.log(`  隊列の長さ（3コーナーの中ほど・m）中央値 ${q(0.5)}（4分の1 ${q(0.25)}・4分の3 ${q(0.75)}）  （線：10〜36m）`);
    }
  }
}

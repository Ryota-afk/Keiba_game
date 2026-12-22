// 段7の表の誤差を測る：レースの乱数を引き直して、同じ項目の数がどれだけぶれるか（`devlog/wave27.md`§8）。
// 出す項目：14頭以上のG1の馬番・1番人気・脚質／見本の出走表のT1・T6・T7・T8／9軸（芝1800m良・800本）／芝ダ適性の平均着順。
//
// 使い方：
//   node tools/measure-stage7-noise.mjs run <出力の置き場> <基準の置き場> [引き直しの回数=8] [--cache <見本の出走表の写し.json>] [--jobs 4]
//     `基準の置き場`＝`measure-stage7.mjs run`の出力（元の引きの数と、世界の`world-s*.jsonl`を読む）。終わりに`sum`も走る。
//   node tools/measure-stage7-noise.mjs sum <出力の置き場> <基準の置き場>
//     `noise.txt`（表）と`noise.json`（`measure-stage7.mjs compare --noise`に渡す）を書く。
// 引き直しの中身：
//   - 見本の出走表（`measure-passing-both`）：出走表は同じ・レースの乱数だけ替える（`SIM_REDRAW`）。
//   - 9軸・適性（`measure-ability-axes`・`measure-aptitude-vs-speed`）：出走馬の選び方（枠順）とレースの乱数の両方を替える。
//   - 14頭以上のG1（`measure-world-both g1`）：出走表・馬番・人気は同じ・レースの乱数だけ替える（10回ずつの組を[回数]個）。
// ⚠️誤差＝標準偏差（元の引き1つ＋引き直し[回数]個）。回数8なら、この標準偏差そのものに±25%くらいの幅がある（見込み）。
// ⚠️9軸のほかの4条件（400本）は測らない。芝1800m良（800本）の約1.4倍（本数の平方根からの見込み）を`noise.json`に「見込み」として入れる。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readItems, runJobs, ensureCache, tool, AXES_CONDS } from "./stage7-lib.mjs";

const [MODE, ...REST] = process.argv.slice(2);
const flag = (name, dflt = null) => {
  const i = REST.indexOf(name);
  return i < 0 ? dflt : REST[i + 1];
};
const positional = REST.filter((a, i) => !a.startsWith("--") && !(i > 0 && ["--cache", "--jobs"].includes(REST[i - 1])));
const OUT = resolve(positional[0] ?? "");
const BASE = resolve(positional[1] ?? "");
if (!positional[0] || !positional[1] || !["run", "sum"].includes(MODE)) {
  console.error("使い方： node tools/measure-stage7-noise.mjs run|sum <出力の置き場> <基準の置き場> [回数=8]");
  process.exit(1);
}
const G1_REPS = 10; // `measure-world-both collect`の「G1の回数」と同じ
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const weeksOf = (k) => (k <= 3 ? 52 : 0);
const sdOf = (xs) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, xs.length - 1));
};

async function run() {
  const K = Number(positional[2] ?? 8);
  const PAR = Number(flag("--jobs", 4));
  const cache = resolve(flag("--cache", join(BASE, "cache", "inputs.json")));
  const t0 = Date.now();
  await ensureCache(cache, OUT);
  const jobs = [];
  for (const s of SEEDS) jobs.push({ out: join(OUT, "g1", `g1-s${s}.log`), args: [tool("measure-world-both.mjs"), "g1", `s${s}`, String(weeksOf(s)), join(OUT, "g1", `g1-s${s}.jsonl`), String(G1_REPS * K), String(G1_REPS)] });
  for (let k = 1; k <= K; k += 1) {
    const d = join(OUT, `redraw-${k}`);
    jobs.push({ out: join(d, "axes-v2-t1800-good.txt"), args: [tool("measure-ability-axes.mjs"), "800", "1800", "turf", "good"], env: { SIM_ENGINE: "v2", SIM_REDRAW: String(k) } });
    jobs.push({ out: join(d, "passing-both.txt"), args: [tool("measure-passing-both.mjs"), "3", "120"], env: { SIM_INPUTS_CACHE: cache, SIM_REDRAW: String(k) } });
    jobs.push({ out: join(d, "axes-v1-t1800-good.txt"), args: [tool("measure-ability-axes.mjs"), "800", "1800", "turf", "good"], env: { SIM_ENGINE: "v1", SIM_REDRAW: String(k) } });
    for (const e of ["v1", "v2"]) jobs.push({ out: join(d, `aptspeed-${e}.txt`), args: [tool("measure-aptitude-vs-speed.mjs"), "600", "only1"], env: { SIM_ENGINE: e, SIM_REDRAW: String(k) } });
  }
  console.log(`引き直し${K}回・道具を${jobs.length}本・${PAR}本ずつ並べて走らせる（置き場 ${OUT}）`);
  const results = await runJobs(jobs, PAR);
  const failed = results.filter((r) => r.code !== 0);
  await sum();
  console.log(`\n全部で${((Date.now() - t0) / 60000).toFixed(1)}分。${failed.length ? `⚠️失敗した道具 ${failed.map((r) => r.out).join("・")}` : "失敗した道具なし"}`);
  if (failed.length) process.exitCode = 1;
}

async function sum() {
  const out = [];
  const sd = {};
  // ① 見本の出走表・9軸・適性：元の引き（基準の置き場）と引き直しの置き場から、同じ項目を読んで標準偏差を取る。
  const dirs = [];
  for (let k = 1; existsSync(join(OUT, `redraw-${k}`)); k += 1) dirs.push(join(OUT, `redraw-${k}`));
  const base = readItems(BASE).items;
  const redraws = dirs.map((d) => new Map(readItems(d).items.map((it) => [it.id, it])));
  out.push(`# 段7の表の誤差（引き直し${dirs.length}回＋元の引き1回の標準偏差。基準 ${BASE}）`);
  out.push("項目 | v1 元の値 | v1 誤差(±) | v1 最小〜最大 | v2 元の値 | v2 誤差(±) | v2 最小〜最大 | 線");
  let sec = null;
  for (const it of base) {
    if (it.time || !redraws.some((m) => m.has(it.id))) continue;
    const cell = {};
    for (const e of ["v1", "v2"]) {
      const xs = [it[e], ...redraws.map((m) => m.get(it.id)?.[e])].filter((v) => v != null && !Number.isNaN(v));
      cell[e] = xs.length >= 3 && it[e] != null ? { sd: sdOf(xs), lo: Math.min(...xs), hi: Math.max(...xs), n: xs.length } : null;
    }
    if (!cell.v1 && !cell.v2) continue;
    sd[it.id] = { v1: cell.v1?.sd ?? null, v2: cell.v2?.sd ?? null, n: (cell.v2 ?? cell.v1).n, how: "引き直して測った" };
    if (it.sec !== sec) out.push(`\n## ${(sec = it.sec)}`);
    const f = (v) => (v == null ? "—" : v.toFixed(it.dec));
    const c = (e) => (cell[e] ? `${f(it[e])} | ±${cell[e].sd.toFixed(it.dec + 1)} | ${f(cell[e].lo)}〜${f(cell[e].hi)}` : "— | — | —");
    out.push(`${it.label} | ${c("v1")} | ${c("v2")} | ${it.lo == null ? "" : `${f(it.lo)}〜${f(it.hi)}`}`);
  }
  // 9軸のほかの4条件（400本）＝芝1800m良（800本）の√2倍（見込み）
  for (const [cond] of AXES_CONDS.slice(1)) for (const [id, v] of Object.entries(sd)) {
    if (!id.startsWith("ax.t1800-good.")) continue;
    sd[id.replace("ax.t1800-good.", `ax.${cond}.`)] = { v1: v.v1 == null ? null : v.v1 * Math.SQRT2, v2: v.v2 == null ? null : v.v2 * Math.SQRT2, n: 0, how: "見込み（芝1800m良・800本の誤差×√2）" };
  }
  // ② 14頭以上のG1：世界の行（基準の置き場）と、引き直しの行
  const worlds = SEEDS.map((k) => join(BASE, `world-s${k}.jsonl`)).filter((p) => existsSync(p));
  const g1s = SEEDS.map((k) => join(OUT, "g1", `g1-s${k}.jsonl`)).filter((p) => existsSync(p));
  if (worlds.length && g1s.length) {
    await runJobs([{ out: join(OUT, "g1-noise.txt"), args: [tool("measure-world-both.mjs"), "noise", ...worlds, "--", ...g1s] }], 1);
    const text = readFileSync(join(OUT, "g1-noise.txt"), "utf8");
    const j = text.split("\n").find((l) => l.startsWith("#json "));
    if (j) for (const [id, v] of Object.entries(JSON.parse(j.slice(6)))) sd[id] = { ...v, how: "引き直して測った（10回ずつの組）。v1Tables・v2Tables＝表の選び直しも入れた見積もり" };
    out.push("\n# 14頭以上のG1（`measure-world-both noise`の出力）", text.split("\n").filter((l) => !l.startsWith("#json ")).join("\n"));
  } else out.push("\n⚠️14頭以上のG1の行が無い（基準の置き場の`world-s*.jsonl`か、`g1/g1-s*.jsonl`）");
  writeFileSync(join(OUT, "noise.txt"), out.join("\n") + "\n");
  writeFileSync(join(OUT, "noise.json"), JSON.stringify({ base: BASE, redraws: dirs.length, sd }, null, 1));
  console.log(out.join("\n"));
}

if (MODE === "run") await run();
else await sum();

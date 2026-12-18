// 段7（世界を実際の数に合わせる段）の全部の表を1回で取り直し、前の置き場と項目ごとに比べる入口（`devlog/wave27.md`§8）。
// 各小段（7-1〜7-7）の終わりに毎回走らせる。レースの計算は変えない。中で呼ぶのは`tools/measure-*.mjs`だけ。
//
// 使い方：
//   node tools/measure-stage7.mjs run <出力の置き場> [--cache-dir <写しの置き場>] [--cache <見本の出走表の写し.json>] [--jobs 4] [--bench]
//     全部の道具を並べて走らせ（出力は置き場の中のファイル）、最後に項目の表`table.txt`と`items.json`を書く。
//     ⭐段4〜段6の道具一式（前の`scratchpad/v4a/r.sh`の中身）もここで走らせる（7-1で足した・`devlog/wave27.md`§9）。
//     `--cache-dir`＝入力の写しの置き場（`inputs.json`＝見本の出走表・`world-s-26x2.json`＝`measure-fouls`の世界の入力・`fs/`＝`measure-force-stance`のプレイヤーの鞍）。
//       無ければ`<出力の置き場>/cache`。中に無い写しは道具が作る（世界は今の計算で進むので、レースの計算v2を変えても写しは変わらない＝前の置き場の`cache`を渡してよい）。
//     `--cache`＝見本の出走表の写しだけ別のファイルにする時（`SIM_INPUTS_CACHE`。構えつきで作ること＝今の世界から作れば構えつき）。
//     `--bench`＝最後に`bench-sim 8 30 s1`を1本だけで走らせる（待ち時間。ほかの計算を止めている時だけ意味がある）。
//   node tools/measure-stage7.mjs table <置き場>
//     その置き場の項目の表を出す（走らせ直さない）。
//   node tools/measure-stage7.mjs compare <前の置き場> <今の置き場> [--noise <誤差のnoise.json>]
//     項目ごとに 前→今 を並べ、線の内外が入れ替わった項目を出す。誤差を渡すと、内外が入れ替わっても動きが誤差2つ分以下なら「際」と書く。
//     道具の出力のファイルどうしも比べる（時間の欄を除いて同じか）。
// ⚠️結果は走らせる順で変わらない：1つの道具＝1つのプロセス＝1つのファイル。乱数の種は道具の引数で決まっている。
// ⚠️時間（`bench-s1.txt`・`compare.txt`の⑤・`laps-v2.txt`の「1本…ms」）は比べない。
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { readItems, judge, stripVolatile, runJobs, ensureCache, tool, AXES_HILL } from "./stage7-lib.mjs";

const [MODE, ...REST] = process.argv.slice(2);
const flag = (name, dflt = null) => {
  const i = REST.indexOf(name);
  return i < 0 ? dflt : REST[i + 1] ?? true;
};
const positional = REST.filter((a, i) => !a.startsWith("--") && !(i > 0 && ["--cache", "--cache-dir", "--jobs", "--noise"].includes(REST[i - 1])));

async function run() {
  const OUT = resolve(positional[0] ?? "");
  if (!positional[0]) throw new Error("使い方： run <出力の置き場>");
  const PAR = Number(flag("--jobs", 4));
  const cacheDir = resolve(flag("--cache-dir", join(OUT, "cache")));
  const cache = resolve(flag("--cache", join(cacheDir, "inputs.json")));
  mkdirSync(OUT, { recursive: true });
  mkdirSync(join(cacheDir, "fs"), { recursive: true });
  const t0 = Date.now();
  await ensureCache(cache, OUT);
  const jobs = [];
  // 世界の同じ入力を両方へ（種s1〜s3は52週・s4〜s8は事前の104週だけ）。重い物を先に並べる。
  for (const k of [1, 2, 3]) jobs.push({ out: join(OUT, `world-s${k}.log`), args: [tool("measure-world-both.mjs"), "collect", `s${k}`, "52", join(OUT, `world-s${k}.jsonl`)] });
  for (const e of ["v2", "v1"]) {
    const env = { SIM_ENGINE: e };
    jobs.push({ out: join(OUT, `lane-${e}.txt`), args: [tool("measure-lane-baseline.mjs"), "26", "3"], env });
    jobs.push({ out: join(OUT, `aptspeed-${e}.txt`), args: [tool("measure-aptitude-vs-speed.mjs"), "600"], env });
    jobs.push({ out: join(OUT, `axes-${e}-t1800-good.txt`), args: [tool("measure-ability-axes.mjs"), "800", "1800", "turf", "good"], env });
    jobs.push({ out: join(OUT, `axes-${e}-t1800-heavy.txt`), args: [tool("measure-ability-axes.mjs"), "400", "1800", "turf", "heavy"], env });
    jobs.push({ out: join(OUT, `axes-${e}-t1200-good.txt`), args: [tool("measure-ability-axes.mjs"), "400", "1200", "turf", "good"], env });
    jobs.push({ out: join(OUT, `axes-${e}-t2400-good.txt`), args: [tool("measure-ability-axes.mjs"), "400", "2400", "turf", "good"], env });
    jobs.push({ out: join(OUT, `axes-${e}-d1800-good.txt`), args: [tool("measure-ability-axes.mjs"), "400", "1800", "dirt", "good"], env });
    // 坂のあるコースでのパワー（記録だけ。中山の芝1800m・7-3で足した）。
    jobs.push({ out: join(OUT, `axes-${e}-${AXES_HILL[0]}.txt`), args: [tool("measure-ability-axes.mjs"), "400", "1800", "turf", "good", "nakayama"], env });
    jobs.push({ out: join(OUT, `apteffect-${e}.txt`), args: [tool("measure-aptitude-effect.mjs"), "2000"], env });
    jobs.push({ out: join(OUT, `surfapt-${e}.txt`), args: [tool("measure-surface-aptitude.mjs"), "3000", "dirt"], env });
    jobs.push({ out: join(OUT, `simtimes-${e}.txt`), args: [tool("measure-sim-times.mjs"), "60", "courses"], env });
  }
  for (const k of [4, 5, 6, 7, 8]) jobs.push({ out: join(OUT, `world-s${k}.log`), args: [tool("measure-world-both.mjs"), "collect", `s${k}`, "0", join(OUT, `world-s${k}.jsonl`)] });
  const cenv = { SIM_INPUTS_CACHE: cache };
  jobs.push({ out: join(OUT, "passing-both.txt"), args: [tool("measure-passing-both.mjs"), "3", "120"], env: cenv });
  jobs.push({ out: join(OUT, "passing-v2.txt"), args: [tool("measure-passing.mjs"), "6", "3", "v2", "120"], env: cenv });
  jobs.push({ out: join(OUT, "laps-v2.txt"), args: [tool("measure-laps.mjs"), "6", "3", "v2", "120"], env: cenv });
  jobs.push({ out: join(OUT, "compare.txt"), args: [tool("measure-engine-compare.mjs"), "8", "2"] });
  jobs.push(...stage456Jobs(OUT, cacheDir));
  console.log(`道具を${jobs.length}本・${PAR}本ずつ並べて走らせる（置き場 ${OUT}）`);
  const results = await runJobs(jobs, PAR);
  const worlds = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => join(OUT, `world-s${k}.jsonl`));
  results.push(...(await runJobs([{ out: join(OUT, "world-sum.txt"), args: [tool("measure-world-both.mjs"), "sum", ...worlds] }], 1)));
  results.push(...(await runJobs([{ out: join(OUT, "fs-sum.txt"), args: [tool("measure-force-stance.mjs"), "sum", ...FS_FROM.map((a) => join(OUT, `fs-${a}.jsonl`))] }], 1)));
  // 目安③（荒れた内。7-3で足した・棚上げ#209）。⚠️上の道具が作った写し（世界の入力・プレイヤーの鞍）を読むので、後から走らせる。
  results.push(...(await runJobs(railJobs(OUT, cacheDir), PAR)));
  if (REST.includes("--bench")) results.push(...(await runJobs([{ out: join(OUT, "bench-s1.txt"), args: [tool("bench-sim.mjs"), "8", "30", "s1"] }], 1)));
  const failed = results.filter((r) => r.code !== 0);
  const text = tableText(OUT);
  writeFileSync(join(OUT, "table.txt"), text);
  writeFileSync(join(OUT, "items.json"), JSON.stringify(readItems(OUT).items, null, 1));
  console.log(text);
  console.log(`\n全部で${((Date.now() - t0) / 60000).toFixed(1)}分。${failed.length ? `⚠️失敗した道具 ${failed.map((r) => r.out).join("・")}` : "失敗した道具なし"}`);
  if (failed.length) process.exitCode = 1;
}

/** 「際」とみなす動きの大きさ（誤差＝標準偏差の何倍まで）。 */
const EDGE_SD = 2;
/** 目安②（`measure-force-stance`）の種の始まり（m1〜m10・m11〜m20・m21〜m30）。 */
const FS_FROM = [1, 11, 21];

/**
 * 段4〜段6の道具一式（前の`scratchpad/v4a/r.sh`・`run-s5.sh`・`run-set.sh`と同じ道具・同じ引数。計算はv2だけ）。
 * ⚠️`r.sh`の`passing.txt`・`laps.txt`は、上の`passing-v2.txt`・`laps-v2.txt`と同じ引数なので足さない（写しの種が6個でも8個でも、使う先頭120表は同じ）。
 * ⚠️`measure-engine-compare 8 1`（`r.sh`の`compare.txt`）は`compare-8x1.txt`に出す（上の`compare.txt`は`8 2`）。
 */
function stage456Jobs(OUT, cacheDir) {
  const v2 = { SIM_ENGINE: "v2" };
  const jobs = [];
  for (const a of FS_FROM) jobs.push({ out: join(OUT, `fs-${a}.jsonl`), err: join(OUT, `fs-${a}.err`), args: [tool("measure-force-stance.mjs"), "run", String(a), "10", "52", "1994", "v2"], env: { FS_CACHE_DIR: join(cacheDir, "fs") } });
  jobs.push({ out: join(OUT, "oracle-v2.txt"), args: [tool("measure-card-oracle.mjs"), "200"], env: v2 });
  jobs.push({ out: join(OUT, "disc-v2-hold.txt"), args: [tool("measure-discipline.mjs"), "1994", "52", "3", "on", "hold"], env: v2 });
  jobs.push({ out: join(OUT, "disc-v2-all.txt"), args: [tool("measure-discipline.mjs"), "1994", "52", "3", "on", "all"], env: v2 });
  jobs.push({ out: join(OUT, "win-v2-w0.txt"), args: [tool("measure-card-winrate.mjs"), "200", "w", "0"], env: v2 });
  jobs.push({ out: join(OUT, "win-v2-w200.txt"), args: [tool("measure-card-winrate.mjs"), "200", "w", "200"], env: v2 });
  jobs.push({ out: join(OUT, "win-v2-x0.txt"), args: [tool("measure-card-winrate.mjs"), "200", "x", "0"], env: v2 });
  jobs.push({ out: join(OUT, "boxed-v2.txt"), args: [tool("measure-boxed.mjs"), "600"], env: v2 });
  jobs.push({ out: join(OUT, "fouls.txt"), args: [tool("measure-fouls.mjs"), "26", "2", "v2"], env: { SIM_INPUTS_CACHE: join(cacheDir, "world-s-26x2.json") } });
  jobs.push({ out: join(OUT, "abreast.txt"), args: [tool("measure-abreast.mjs"), "8", "2", "240"] });
  jobs.push({ out: join(OUT, "pack.txt"), args: [tool("measure-pack.mjs"), "80", "8", "1"] });
  jobs.push({ out: join(OUT, "compare-8x1.txt"), args: [tool("measure-engine-compare.mjs"), "8", "1"] });
  jobs.push({ out: join(OUT, "solo.txt"), args: [tool("measure-solo.mjs")] });
  return jobs;
}

/**
 * 目安③の3組（`measure-rail-stance`。`devlog/wave28.md`§3の走らせ方と同じ引数。馬場の項の大きさは既定だけ＝0の段は走らせない）。
 * ①世界の芝・柵沿いの傷み0.5以上（1レース6頭）②プレイヤーの鞍の同じ条件（種m1〜m30）③世界の芝を「柵沿い1.0」に差し替え（1レース4頭）。
 */
function railJobs(OUT, cacheDir) {
  const env = { SIM_INPUTS_CACHE: join(cacheDir, "world-s-26x2.json"), FS_CACHE_DIR: join(cacheDir, "fs") };
  return [["1", "6"], ["2", "6"], ["3", "4"]].map(([set, per]) => ({ out: join(OUT, `rail-set${set}.txt`), args: [tool("measure-rail-stance.mjs"), "default", per, "26", "2", "1", "30", set], env }));
}

const fmt = (v, dec) => (v == null || Number.isNaN(v) ? "—" : v.toFixed(dec));
const lineText = (it) => (it.line ? it.line : it.own ? "道具の判定" : it.lo == null ? "" : it.hi >= 99 ? (it.lo <= 0.001 ? "正" : `${fmt(it.lo, it.dec)}以上`) : it.lo <= -99 ? "負" : `${fmt(it.lo, it.dec)}〜${fmt(it.hi, it.dec)}`);

/** 1つの置き場の項目の表（文字）。 */
function tableText(dir) {
  const { items, missing } = readItems(dir);
  const out = [`# 段7の表（置き場 ${dir}・項目${items.length}個）`, "項目 | v1（今の計算） | v2 | 線 | v1の内外 | v2の内外"];
  let sec = null;
  for (const it of items) {
    if (it.sec !== sec) out.push(`\n## ${(sec = it.sec)}`);
    out.push(`${it.label} | ${fmt(it.v1, it.dec)} | ${fmt(it.v2, it.dec)} | ${lineText(it)} | ${judge(it, it.v1, "v1") ?? ""} | ${judge(it, it.v2) ?? ""}`);
  }
  if (missing.length) out.push(`\n⚠️読めなかった項目（${missing.length}個）：${missing.join("／")}`);
  const lined = items.filter((it) => it.lo != null || it.own);
  out.push(`\n線のある項目 ${lined.length}個：v1 内${lined.filter((it) => judge(it, it.v1, "v1") === "内").length}・外${lined.filter((it) => judge(it, it.v1, "v1") === "外").length}／v2 内${lined.filter((it) => judge(it, it.v2) === "内").length}・外${lined.filter((it) => judge(it, it.v2) === "外").length}`);
  return out.join("\n");
}

function compare() {
  const [prevDir, nowDir] = positional.map((p) => resolve(p));
  if (!prevDir || !nowDir) throw new Error("使い方： compare <前の置き場> <今の置き場> [--noise <noise.json>]");
  const noiseFile = flag("--noise");
  const noise = noiseFile ? JSON.parse(readFileSync(resolve(noiseFile), "utf8")).sd : {};
  const a = readItems(prevDir), b = readItems(nowDir);
  const prev = new Map(a.items.map((it) => [it.id, it]));
  console.log(`# 段7の表：前（${prevDir}）→今（${nowDir}）`);
  console.log("項目 | v1 前→今 | v2 前→今 | v2の動き | 誤差(v2) | 線 | v2の内外 前→今");
  let sec = null;
  const flips = [], edges = [], moved = [], v1moved = [], onlyNow = [];
  for (const it of b.items) {
    const p = prev.get(it.id);
    if (it.sec !== sec) console.log(`\n## ${(sec = it.sec)}`);
    if (!p) {
      onlyNow.push(it.label);
      console.log(`${it.label} | —→${fmt(it.v1, it.dec)} | —→${fmt(it.v2, it.dec)} | | | ${lineText(it)} | —→${judge(it, it.v2) ?? ""}`);
      continue;
    }
    const same = (x, y) => fmt(x, it.dec) === fmt(y, it.dec);
    const d2 = it.v2 != null && p.v2 != null ? it.v2 - p.v2 : null;
    const sd = noise[it.id]?.v2 ?? null;
    const j0 = judge(p, p.v2), j1 = judge(it, it.v2);
    let mark = "";
    if (!it.time) {
      if (!same(p.v1, it.v1)) v1moved.push(`${it.sec}／${it.label}（${fmt(p.v1, it.dec)}→${fmt(it.v1, it.dec)}）`);
      if (!same(p.v2, it.v2)) moved.push(it.id);
      if (j0 && j1 && j0 !== j1) {
        // ⭐「際」＝内外が入れ替わり、動きが誤差（標準偏差）2つ分以下（2つの引きの差のぶれは誤差の約1.4倍。`devlog/wave27.md`§8-8②）。
        const small = sd != null && Math.abs(d2) <= EDGE_SD * sd;
        mark = small ? `　←際（動きが誤差${EDGE_SD}つ分以下）` : j1 === "外" ? "　←⚠️内→外" : "　←外→内";
        (small ? edges : flips).push(`${it.sec}／${it.label}：${fmt(p.v2, it.dec)}→${fmt(it.v2, it.dec)}（線${lineText(it)}・${j0}→${j1}）`);
      }
    }
    const col = (x, y) => (same(x, y) ? fmt(y, it.dec) : `${fmt(x, it.dec)}→${fmt(y, it.dec)}`);
    console.log(`${it.label} | ${col(p.v1, it.v1)} | ${col(p.v2, it.v2)} | ${d2 == null || same(p.v2, it.v2) ? "" : (d2 > 0 ? "+" : "") + d2.toFixed(it.dec)} | ${sd == null ? "" : `±${sd.toFixed(it.dec + 1)}`} | ${lineText(it)} | ${j0 == null ? "" : j0 === j1 ? j1 : `${j0}→${j1}`}${mark}`);
  }
  const gone = a.items.filter((it) => !b.items.some((x) => x.id === it.id)).map((it) => it.label);
  console.log(`\n# まとめ`);
  console.log(`項目 前${a.items.length}個・今${b.items.length}個／v2の数が動いた項目 ${moved.length}個／v1の数が動いた項目 ${v1moved.length}個${v1moved.length ? "（⚠️v1は動かないはず）" : ""}`);
  if (v1moved.length) for (const s of v1moved) console.log(`  ⚠️v1：${s}`);
  console.log(`v2の内外が入れ替わった項目 ${flips.length}個${flips.length ? "" : "（なし）"}`);
  for (const s of flips) console.log(`  ${s}`);
  if (edges.length) {
    console.log(`際（内外は入れ替わったが、動きが誤差${EDGE_SD}つ分以下） ${edges.length}個`);
    for (const s of edges) console.log(`  ${s}`);
  }
  const some = (list) => (list.length > 8 ? `${list.slice(0, 8).join("・")}…（ほか${list.length - 8}個。上の表の「—→」の行）` : list.join("・"));
  if (onlyNow.length) console.log(`今だけにある項目 ${onlyNow.length}個：${some(onlyNow)}`);
  if (gone.length) console.log(`前だけにある項目 ${gone.length}個：${some(gone)}`);
  for (const [name, m] of [["前", a.missing], ["今", b.missing]]) if (m.length) console.log(`⚠️${name}の置き場で読めなかった項目：${m.join("／")}`);

  // 道具の出力のファイルどうし（時間の欄と前置きを除く）
  console.log("\n# 道具の出力のファイルどうし（時間の欄を除いて同じか）");
  const ALIAS = { "passing-both.txt": ["t678-both.txt"], "world-sum.txt": ["world-sum.txt", "diag.txt", "classgap-check.txt"] };
  const files = readdirSync(nowDir).filter((f) => (f.endsWith(".txt") || f.endsWith(".jsonl")) && !["table.txt", "bench-s1.txt"].includes(f)).sort();
  const sameF = [], diffF = [], noPrev = [];
  for (const f of files) {
    const names = existsSync(join(prevDir, f)) && !ALIAS[f]?.includes(f) ? [f] : (ALIAS[f] ?? [f]).filter((n) => existsSync(join(prevDir, n)));
    if (!names.length) {
      noPrev.push(f);
      continue;
    }
    const p = names.map((n) => readFileSync(join(prevDir, n), "utf8")).join("");
    const n = readFileSync(join(nowDir, f), "utf8");
    const eq = f.endsWith(".jsonl") ? p === n : stripVolatile(p) === stripVolatile(n);
    (eq ? sameF : diffF).push(f);
  }
  console.log(`同じ ${sameF.length}個／違う ${diffF.length}個${diffF.length ? `：${diffF.join("・")}` : ""}${noPrev.length ? `／前に無い ${noPrev.length}個：${noPrev.join("・")}` : ""}`);
}

if (MODE === "run") await run();
else if (MODE === "table") console.log(tableText(resolve(positional[0])));
else if (MODE === "compare") compare();
else {
  console.error("使い方： node tools/measure-stage7.mjs run|table|compare …（ファイルの頭を参照）");
  process.exit(1);
}

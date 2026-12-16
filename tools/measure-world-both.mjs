// 世界の同じ入力を、今の計算（v1）とv2の両方へ通して数える（段7のA7・`arch/race-sim-v2-tuning.md`§7-1のA7・`devlog/wave27.md`§1・§8）。
// 世界はv1で進める（ゲームと同じ）。世界が`runRaceSim`に渡した入力（傷み・構え・騎手・調子もそのまま）を、`engine`だけ替えて2回走らせる。
//
// 使い方：
//   node tools/measure-world-both.mjs collect <種> <事前の104週の後の週数> <出力.jsonl> [G1の回数=10]
//     事前の104週（phase=pre）とその後の週（phase=played）の全レースを1レース1行で書く。
//     14頭以上のG1は`raceKey`だけ替えて[G1の回数]回走らせる（rep=0が世界の引き、rep=1〜が引き直し）。
//   node tools/measure-world-both.mjs g1 <種> <週数> <出力.jsonl> <回数> <repの始まり>
//     14頭以上のG1だけを、rep=[始まり]〜[始まり+回数−1]で走らせる（馬番の誤差を測る用。`collect`と同じ表・別の引き）。
//   node tools/measure-world-both.mjs sum <jsonl...>
//     ①勝ちタイム÷狙い（距離・馬場状態・頭数・クラスごと）②芝2000mの重賞と新馬・未勝利の差 ③馬番・脚質・人気
//     ④強さの倍率の帯×頭数 ⑤14頭以上のG1で一番よく勝った馬（T8の切り分け）⑥芝2000mのクラスごとの強さの倍率
//   node tools/measure-world-both.mjs noise <collectのjsonl...> -- <g1のjsonl...>
//     14頭以上のG1の馬番・1番人気・脚質の数が、レースの引き直しと表の選び直しでどれだけぶれるか。
// ⚠️狙い＝基準タイム（`data/parTimes.js`）÷出走馬の強さの倍率（`fieldSpeedFactor`）。
// ⚠️人気は世界が作ったもの（`domain/popularity.js`）。`pop`は出走表の並びの順。
import { readFileSync, writeFileSync } from "node:fs";
import { parSecondsFor } from "../src/data/parTimes.js";

const MODE = process.argv[2];
const E = ["v1", "v2"];
const med = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sdOf = (xs) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, xs.length - 1));
};
const readRows = (files) => files.flatMap((f) => readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)));
const isG1Big = (r) => r.grade === "g1" && r.n >= 14;
/** 同じ出走表（世界の1レース）の行をまとめる鍵。 */
const tableKey = (r) => `${r.seed}|${r.phase}|${r.course}|${r.distance}|${r.nums.length}|${r.target.toFixed(6)}`;

// ===== collect・g1 =====
async function collect(g1Only) {
  const { bootstrapRoster } = await import("../src/domain/bootstrap.js");
  const { createPlayer } = await import("../src/domain/player.js");
  const { advanceWeek } = await import("../src/domain/weekLoop.js");
  const { setRaceObserver } = await import("../src/domain/raceRun.js");
  const { runRaceSim, fieldSpeedFactor } = await import("../src/sim/index.js");
  const [seed, weeksStr, out, repsStr, fromStr] = process.argv.slice(3);
  const WEEKS = Number(weeksStr);
  const G1_REPS = Number(repsStr ?? 10);
  const FROM = g1Only ? Number(fromStr ?? 10) : 0;
  if (!seed || !out || !Number.isFinite(WEEKS)) throw new Error("使い方： collect <種> <週数> <出力.jsonl> [G1の回数]");
  let phase = "pre";
  const items = [];
  setRaceObserver(({ race, sim, entries, popularityByHorseId, condition }) => {
    // `sim.input`は渡した入力に`timeScale`（今の計算が決めた時間の倍率）が足されたもの。外して元の入力に戻す。
    const { timeScale: _t, ...input } = sim.input;
    if (g1Only && !(race.grade === "g1" && input.entries.length >= 14)) return;
    items.push({
      phase, race, input, condition,
      pop: Object.fromEntries(entries.map((e) => [e.num, popularityByHorseId.get(e.horse.id) ?? null])),
      self: entries.find((e) => e.isSelf)?.num ?? null,
    });
  });
  let { roster } = bootstrapRoster(seed, 1994);
  let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: 1994 });
  phase = "played";
  for (let w = 0; w < WEEKS; w += 1) {
    const r = advanceWeek(seed, roster, player);
    roster = r.roster;
    player = r.player;
  }
  setRaceObserver(null);
  const lines = [];
  function row(it, rep) {
    const input = rep ? { ...it.input, raceKey: `${it.input.raceKey}-rep${rep}` } : it.input;
    const n = input.entries.length;
    const target = parSecondsFor(input.surface, input.distance) / fieldSpeedFactor(input.entries, input.surface, input.distance);
    const o = {
      seed, phase: it.phase, rep, cls: it.race.classId ?? null, grade: it.race.grade ?? null, surface: input.surface, distance: input.distance,
      course: input.courseId, cond: it.condition, n, target,
      wearMax: Math.max(0, ...(input.turfWearBands ?? []).map((b) => b.wear ?? b.value ?? 0)),
      nums: input.entries.map((e) => e.num), strat: input.entries.map((e) => input.plan.strategies[e.num]),
      pop: input.entries.map((e) => it.pop[e.num]), self: it.self,
    };
    for (const engine of E) {
      const sim = runRaceSim({ ...input, engine });
      const order = sim.officialOrder ?? sim.order; // 確定の着順（降着を反映）
      o[engine] = { wt: sim.winnerTime, order, ft: order.map((i) => +(sim.finishTime[i] ?? NaN).toFixed(3)) };
    }
    lines.push(JSON.stringify(o));
  }
  for (const it of items) {
    if (g1Only) {
      for (let r = FROM; r < FROM + G1_REPS; r += 1) row(it, r);
    } else {
      row(it, 0);
      if (it.race.grade === "g1" && it.input.entries.length >= 14) for (let r = 1; r < G1_REPS; r += 1) row(it, r);
    }
  }
  writeFileSync(out, lines.join("\n") + "\n");
  console.log("done", seed, items.length, lines.length);
}

// ===== sum =====
/** 馬番の帯（1〜6／7〜12／13〜18）・脚質・人気・着差を1つの計算について数える。 */
function winCounts(list, e) {
  const band = [0, 0, 0].map(() => ({ w: 0, x: 0 }));
  const st = {};
  const pop = [0, 0, 0], popN = [0, 0, 0];
  const gap12 = [], gapMid = [];
  for (const r of list) {
    const w = r[e].order[0];
    r.nums.forEach((num, i) => {
      band[num <= 6 ? 0 : num <= 12 ? 1 : 2].x += 1 / r.n;
      (st[r.strat[i]] ??= { w: 0, x: 0 }).x += 1 / r.n;
    });
    band[r.nums[w] <= 6 ? 0 : r.nums[w] <= 12 ? 1 : 2].w += 1;
    st[r.strat[w]].w += 1;
    for (let p = 1; p <= 3; p += 1) {
      const i = r.pop.indexOf(p);
      if (i >= 0) {
        popN[p - 1] += 1;
        if (i === w) pop[p - 1] += 1;
      }
    }
    if (r.n >= 10) {
      gap12.push(r[e].ft[1] - r[e].ft[0]);
      gapMid.push(r[e].ft[Math.floor(r.n / 2)] - r[e].ft[0]);
    }
  }
  return { band, st, pop, popN, gap12, gapMid };
}

function sum() {
  const rows = readRows(process.argv.slice(3));
  const base = rows.filter((r) => r.rep === 0);
  const seedsFull = new Set(base.filter((r) => r.phase === "played").map((r) => r.seed));
  console.log(`行 ${rows.length}・レース（rep0）${base.length}・遊んでいる週がある種 ${[...seedsFull].join(",")}`);

  // ① 勝ちタイム÷狙い：距離ごとの中央値
  function timesTable(title, list) {
    console.log(`\n## 勝ちタイム÷狙い（中央値）：${title}・${list.length}本`);
    console.log("馬場 距離  本数   v1      v2      v2の線(0.995〜1.005)");
    const keys = [...new Set(list.map((r) => `${r.surface}-${r.distance}`))].sort((a, b) => a.split("-")[0].localeCompare(b.split("-")[0]) * -1 || a.split("-")[1] - b.split("-")[1]);
    let inN = 0, tot = 0;
    const all = { v1: [], v2: [] };
    for (const k of keys) {
      const l = list.filter((r) => `${r.surface}-${r.distance}` === k);
      const m = E.map((e) => med(l.map((r) => r[e].wt / r.target)));
      for (const r of l) for (const e of E) all[e].push(r[e].wt / r.target);
      const ok = m[1] >= 0.995 && m[1] <= 1.005;
      tot += 1;
      inN += ok ? 1 : 0;
      const v1ok = m[0] >= 0.995 && m[0] <= 1.005;
      console.log(`${k.padEnd(11)}${String(l.length).padStart(5)}  ${m[0].toFixed(4)}${v1ok ? " " : "*"}  ${m[1].toFixed(4)}  ${ok ? "内" : "外"}`);
    }
    console.log(`全部の中央値 v1 ${med(all.v1).toFixed(4)}・v2 ${med(all.v2).toFixed(4)}／v2が線の内の距離 ${inN}/${tot}（*＝v1が線の外）`);
  }
  timesTable("遊んでいる52週・傷みは世界のまま", base.filter((r) => r.phase === "played"));
  timesTable("同・良馬場だけ", base.filter((r) => r.phase === "played" && r.cond === "good"));
  timesTable("事前の104週", base.filter((r) => r.phase === "pre"));
  console.log("\n## 勝ちタイム÷狙い：馬場状態ごと（遊んでいる52週）");
  for (const s of ["turf", "dirt"]) for (const c of ["good", "yielding", "soft", "heavy"]) {
    const l = base.filter((r) => r.phase === "played" && r.surface === s && r.cond === c);
    if (l.length) console.log(`${s} ${c.padEnd(9)}${String(l.length).padStart(5)}  v1 ${med(l.map((r) => r.v1.wt / r.target)).toFixed(4)}  v2 ${med(l.map((r) => r.v2.wt / r.target)).toFixed(4)}`);
  }
  console.log("\n## 勝ちタイム÷狙い：頭数ごと（遊んでいる52週・良）");
  for (const [lo, hi] of [[2, 7], [8, 11], [12, 14], [15, 18]]) {
    const l = base.filter((r) => r.phase === "played" && r.cond === "good" && r.n >= lo && r.n <= hi);
    if (l.length) console.log(`${lo}〜${hi}頭 ${String(l.length).padStart(5)}  v1 ${med(l.map((r) => r.v1.wt / r.target)).toFixed(4)}  v2 ${med(l.map((r) => r.v2.wt / r.target)).toFixed(4)}`);
  }
  console.log("\n## 勝ちタイム÷狙い：クラスごと（全部の行・rep0）");
  const clsOf = (r) => (r.grade ? "重賞" : r.cls);
  for (const c of [...new Set(base.map(clsOf))]) {
    const l = base.filter((r) => clsOf(r) === c);
    console.log(`${String(c).padEnd(8)}${String(l.length).padStart(6)}  v1 ${med(l.map((r) => r.v1.wt / r.target)).toFixed(4)}  v2 ${med(l.map((r) => r.v2.wt / r.target)).toFixed(4)}  頭数の平均 ${mean(l.map((r) => r.n)).toFixed(1)}`);
  }

  // ② 芝2000mの重賞と新馬・未勝利の勝ちタイムの差（`devlog/wave08.md`§6-5と同じ取り方）
  function classGap(title, list) {
    const t2000 = list.filter((r) => r.surface === "turf" && r.distance === 2000);
    const g = t2000.filter((r) => r.grade), m = t2000.filter((r) => !r.grade && (r.cls === "maiden" || r.cls === "shinba"));
    console.log(`\n## 芝2000mの重賞と新馬・未勝利の差：${title}（重賞${g.length}本・新馬未勝利${m.length}本）`);
    for (const e of E) console.log(`${e}：中央値の差 ${(med(m.map((r) => r[e].wt)) - med(g.map((r) => r[e].wt))).toFixed(2)}秒・平均の差 ${(mean(m.map((r) => r[e].wt)) - mean(g.map((r) => r[e].wt))).toFixed(2)}秒（重賞 ${med(g.map((r) => r[e].wt)).toFixed(2)}・新馬未勝利 ${med(m.map((r) => r[e].wt)).toFixed(2)}）`);
    console.log(`狙いのタイムの差 中央値 ${(med(m.map((r) => r.target)) - med(g.map((r) => r.target))).toFixed(2)}秒`);
    const gg = g.filter((r) => r.cond === "good"), mm = m.filter((r) => r.cond === "good");
    for (const e of E) console.log(`${e}（良だけ・重賞${gg.length}・新馬未勝利${mm.length}）：中央値の差 ${(med(mm.map((r) => r[e].wt)) - med(gg.map((r) => r[e].wt))).toFixed(2)}秒`);
  }
  classGap("事前の104週・全部の種", base.filter((r) => r.phase === "pre"));
  classGap("事前の104週・s1〜s6", base.filter((r) => r.phase === "pre" && ["s1", "s2", "s3", "s4", "s5", "s6"].includes(r.seed)));
  classGap("遊んでいる52週・3種", base.filter((r) => r.phase === "played"));
  classGap("全部", base);

  // ③ 馬番・脚質・人気
  function winStats(title, list) {
    console.log(`\n## ${title}（${list.length}本）`);
    for (const e of E) {
      const { band, st, pop, popN, gap12, gapMid } = winCounts(list, e);
      const se = (b) => (b.x ? Math.sqrt(b.w) / b.x : NaN); // ⚠️勝ち数の平方根からの見込み（測った誤差は`noise`）
      console.log(`${e}：馬番1〜6 ${(band[0].w / band[0].x).toFixed(2)}±${se(band[0]).toFixed(2)}・7〜12 ${(band[1].w / band[1].x).toFixed(2)}±${se(band[1]).toFixed(2)}・13〜18 ${(band[2].w / band[2].x).toFixed(2)}±${se(band[2]).toFixed(2)}` +
        `／脚質 ${["nige", "senko", "sashi", "oikomi"].map((s) => `${s} ${st[s] ? (st[s].w / st[s].x).toFixed(2) : "-"}`).join("・")}` +
        `／1〜3番人気の勝率 ${pop.map((p, i) => ((p / popN[i]) * 100).toFixed(1)).join("・")}%／10頭以上：1着と2着 ${mean(gap12).toFixed(2)}秒・1着と真ん中 ${mean(gapMid).toFixed(2)}秒（${gap12.length}本）`);
    }
  }
  const g1 = rows.filter(isG1Big);
  winStats("14頭以上のG1（事前の104週8種＋遊んでいる52週3種。1表を10回・傷みは世界のまま・全馬場）", g1);
  winStats("同・1表1回だけ（rep0）", g1.filter((r) => r.rep === 0));
  winStats("同・芝だけ", g1.filter((r) => r.surface === "turf"));
  winStats("同・良馬場だけ", g1.filter((r) => r.cond === "good"));
  const played = base.filter((r) => r.phase === "played");
  winStats("世界の全レース（遊んでいる52週・3種）", played);
  winStats("同・芝", played.filter((r) => r.surface === "turf"));
  winStats("同・ダート", played.filter((r) => r.surface === "dirt"));
  winStats("同・14頭以上", played.filter((r) => r.n >= 14));
  winStats("同・重賞", played.filter((r) => r.grade));
  winStats("事前の104週・8種", base.filter((r) => r.phase === "pre"));
  console.log(`\n14頭以上のG1の表の数 ${g1.filter((r) => r.rep === 0).length}（芝 ${g1.filter((r) => r.rep === 0 && r.surface === "turf").length}）`);
  const rho = played.filter((r) => r.n >= 5).map((r) => {
    const n = r.n, a = new Array(n), b = new Array(n);
    r.v1.order.forEach((i, p) => (a[i] = p));
    r.v2.order.forEach((i, p) => (b[i] = p));
    let d = 0;
    for (let i = 0; i < n; i += 1) d += (a[i] - b[i]) ** 2;
    return 1 - (6 * d) / (n * (n * n - 1));
  });
  console.log(`v1とv2の着順の相関（スピアマン・平均） ${mean(rho).toFixed(3)}・1着が同じ馬 ${(mean(played.map((r) => (r.v1.order[0] === r.v2.order[0] ? 1 : 0))) * 100).toFixed(1)}%`);
  for (const e of E) {
    const l = played.filter((r) => r.self != null);
    const w = l.filter((r) => r.nums[r[e].order[0]] === r.self).length;
    console.log(`プレイヤーの鞍 ${l.length}・${e}の1着 ${w}（${((w / l.length) * 100).toFixed(1)}%・期待 ${(mean(l.map((r) => 1 / r.n)) * 100).toFixed(1)}%）`);
  }

  // ④ 切り分け：強さの倍率（基準÷狙い）の帯 × 頭数
  const good = base.filter((r) => r.cond === "good");
  const fOf = (r) => parSecondsFor(r.surface, r.distance) / r.target;
  console.log("## 勝ちタイム÷狙い（良・rep0・全部の種）：強さの倍率（基準÷狙い）の帯 × 頭数");
  for (const [lo, hi] of [[0.93, 0.955], [0.955, 0.965], [0.965, 0.975], [0.975, 0.99], [0.99, 1.005], [1.005, 1.02], [1.02, 1.05]]) {
    const cells = [[2, 8], [9, 12], [13, 15], [16, 18]].map(([a, b]) => {
      const l = good.filter((r) => fOf(r) >= lo && fOf(r) < hi && r.n >= a && r.n <= b);
      return l.length >= 20 ? `${a}〜${b}頭 v1 ${med(l.map((r) => r.v1.wt / r.target)).toFixed(4)} v2 ${med(l.map((r) => r.v2.wt / r.target)).toFixed(4)}(${l.length})` : `${a}〜${b}頭 —(${l.length})`;
    });
    console.log(`倍率${lo}〜${hi}： ${cells.join("  ")}`);
  }
  // ⑤ T8の切り分け：14頭以上のG1で、10回のうち一番よく勝った馬
  console.log("\n## 14頭以上のG1（1表10回）：一番よく勝った馬");
  const byTable = new Map();
  for (const r of rows.filter(isG1Big)) (byTable.get(tableKey(r)) ?? byTable.set(tableKey(r), []).get(tableKey(r))).push(r);
  for (const e of E) {
    const share = [], popTop = [], favShare = [];
    for (const l of byTable.values()) {
      if (l.length !== 10) continue;
      const w = {};
      for (const r of l) w[r[e].order[0]] = (w[r[e].order[0]] ?? 0) + 1;
      const [top, c] = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
      share.push(c / 10);
      popTop.push(l[0].pop[Number(top)]);
      const fav = l[0].pop.indexOf(1);
      favShare.push((w[fav] ?? 0) / 10);
    }
    const hist = [1, 2, 3].map((p) => ((popTop.filter((x) => x === p).length / popTop.length) * 100).toFixed(0));
    console.log(`${e}：表${share.length}個・一番よく勝った馬の勝ちの割合 平均${(mean(share) * 100).toFixed(1)}%（10回から選ぶので高めに出る）・その馬が1/2/3番人気だった表 ${hist.join("/")}%・その馬の人気の中央値 ${med(popTop)}番人気・1番人気の勝ちの割合 ${(mean(favShare) * 100).toFixed(1)}%`);
  }
  // ⑥ 芝2000mのクラスごとの強さの倍率と勝ちタイム
  const t2000 = base.filter((r) => r.surface === "turf" && r.distance === 2000);
  const par = parSecondsFor("turf", 2000);
  console.log("基準タイム（芝2000m）", par);
  for (const ph of ["pre", "played"]) for (const c of ["shinba", "maiden", "win1", "win2", "win3", "open", "g3", "g2", "g1"]) {
    const l = t2000.filter((r) => r.phase === ph && (r.grade ?? r.cls) === c);
    if (!l.length) continue;
    const f = l.map((r) => par / r.target);
    console.log(`${ph.padEnd(7)}${c.padEnd(7)}${String(l.length).padStart(5)}本  強さの倍率 中央値${med(f).toFixed(4)}（下限0.93に当たる${l.filter((r, i) => f[i] < 0.9301).length}本・上限1.05に当たる${l.filter((r, i) => f[i] > 1.0499).length}本）  勝ちタイムの中央値 v1 ${med(l.map((r) => r.v1.wt)).toFixed(2)}・v2 ${med(l.map((r) => r.v2.wt)).toFixed(2)}・狙い ${med(l.map((r) => r.target)).toFixed(2)}  頭数${med(l.map((r) => r.n))}`);
  }
}

// ===== noise =====
/** 決まった種の乱数（ブートストラップ用。結果が実行のたびに変わらないように）。 */
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise() {
  const args = process.argv.slice(3);
  const cut = args.indexOf("--");
  const baseRows = readRows(cut < 0 ? args : args.slice(0, cut)).filter(isG1Big);
  const extraRows = cut < 0 ? [] : readRows(args.slice(cut + 1)).filter(isG1Big);
  const all = [...baseRows, ...extraRows];
  const reps = [...new Set(all.map((r) => r.rep))].sort((a, b) => a - b);
  const tables = new Map();
  for (const r of all) (tables.get(tableKey(r)) ?? tables.set(tableKey(r), []).get(tableKey(r))).push(r);
  const baseReps = [...new Set(baseRows.map((r) => r.rep))].length;
  const groups = [];
  for (let g = 0; (g + 1) * baseReps <= reps.length; g += 1) groups.push(new Set(reps.slice(g * baseReps, (g + 1) * baseReps)));
  console.log(`14頭以上のG1：表${tables.size}個・rep ${reps.length}個（${reps[0]}〜${reps[reps.length - 1]}）・${baseReps}回ずつの組 ${groups.length}個（1組目＝世界の引きを含む元の${baseReps}回）`);
  /** 行の集まり→数の並び（馬番3帯・1番人気の勝率%・脚質4つ）。 */
  const LABELS = ["馬番1〜6番", "馬番7〜12番", "馬番13〜18番", "1番人気の勝率(%)", "逃げ", "先行", "差し", "追込"];
  const statsOf = (list, e) => {
    const c = winCounts(list, e);
    return [...c.band.map((b) => b.w / b.x), (100 * c.pop[0]) / c.popN[0], ...["nige", "senko", "sashi", "oikomi"].map((s) => (c.st[s] ? c.st[s].w / c.st[s].x : NaN))];
  };
  const B = 2000;
  const tableList = [...tables.values()];
  const IDS = ["g1.band.0", "g1.band.1", "g1.band.2", "g1.pop.1", "g1.strat.0", "g1.strat.1", "g1.strat.2", "g1.strat.3"]; // `tools/stage7-lib.mjs`の項目の名前
  const json = {};
  for (const e of E) {
    const base = statsOf(baseRows, e);
    const perGroup = groups.map((g) => statsOf(all.filter((r) => g.has(r.rep)), e));
    const perRep = reps.map((rep) => statsOf(all.filter((r) => r.rep === rep), e));
    // 表の選び直し（ブートストラップ）：表を元の数だけ、重ねて選び直す。使うのは元の[baseReps]回。
    const rnd = mulberry32(20261216);
    const baseByTable = tableList.map((l) => l.filter((r) => groups[0].has(r.rep)));
    const boot = [];
    for (let b = 0; b < B; b += 1) {
      const pick = [];
      for (let k = 0; k < baseByTable.length; k += 1) pick.push(...baseByTable[Math.floor(rnd() * baseByTable.length)]);
      boot.push(statsOf(pick, e));
    }
    // 種ごとに1つ抜く（ジャックナイフ）：同じ世界の表は同じ馬が何度も出るので、表を1つずつ選び直す見積もりより大きく出ることがある。
    const seeds = [...new Set(baseRows.map((r) => r.seed))];
    const base0 = baseRows.filter((r) => groups[0].has(r.rep));
    const loo = seeds.map((sd) => statsOf(base0.filter((r) => r.seed !== sd), e));
    const jack = (k) => {
      const xs = loo.map((s) => s[k]), m = mean(xs);
      return Math.sqrt(((xs.length - 1) / xs.length) * xs.reduce((a, v) => a + (v - m) ** 2, 0));
    };
    const pooled = statsOf(all, e);
    console.log(`\n## ${e}（勝率÷期待。1番人気だけ%）`);
    console.log(`項目              元の${baseReps}回   組ごとの値（引き直し）                       引き直しの誤差（${baseReps}回の合計・組${groups.length}個の標準偏差）  1回だけ（${tables.size}本・rep${reps.length}個の標準偏差）  表の選び直しも入れた誤差（${B}回・元の${baseReps}回）  種を1つ抜く見積もり（${seeds.length}種・元の${baseReps}回）  全部のrepの合計（${reps.length}回）`);
    LABELS.forEach((label, k) => {
      const dec = k === 3 ? 1 : 2;
      const gs = perGroup.map((s) => s[k]);
      json[IDS[k]] = { ...json[IDS[k]], [e]: groups.length > 1 ? sdOf(gs) : null, [`${e}Once`]: sdOf(perRep.map((s) => s[k])), [`${e}Tables`]: sdOf(boot.map((s) => s[k])), [`${e}Seeds`]: jack(k), [`${e}Pooled`]: pooled[k] };
      console.log(`${label.padEnd(14)}  ${base[k].toFixed(dec).padStart(6)}   ${gs.map((v) => v.toFixed(dec)).join(" ")}   ±${(groups.length > 1 ? sdOf(gs) : NaN).toFixed(dec + 1)}（${Math.min(...gs).toFixed(dec)}〜${Math.max(...gs).toFixed(dec)}）   ±${sdOf(perRep.map((s) => s[k])).toFixed(dec + 1)}   ±${sdOf(boot.map((s) => s[k])).toFixed(dec + 1)}   ±${jack(k).toFixed(dec + 1)}   ${pooled[k].toFixed(dec)}`);
    });
  }
  console.log("\n⚠️「引き直しの誤差」＝同じ表（どの馬がどの馬番か・人気は同じ）で、レースの乱数だけを引き直した時のぶれ。");
  console.log("⚠️「表の選び直しも入れた誤差」＝別の世界から同じ数の表を取り直した時のぶれの見積もり（表を重ねて選び直す計算。レースは走らせ直していない）。");
  console.log("⚠️「種を1つ抜く見積もり」＝世界の種を1つずつ抜いて数え直した時のぶれからの見積もり（同じ世界の表は同じ馬が何度も出る分を入れる。種が少ないので粗い）。");
  console.log(`#json ${JSON.stringify(json)}`);
}

if (MODE === "collect") await collect(false);
else if (MODE === "g1") await collect(true);
else if (MODE === "sum") sum();
else if (MODE === "noise") noise();
else {
  console.error("使い方： node tools/measure-world-both.mjs collect|g1|sum|noise …（ファイルの頭を参照）");
  process.exit(1);
}

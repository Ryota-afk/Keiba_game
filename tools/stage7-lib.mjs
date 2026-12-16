// 段7の表の共通部品（`tools/measure-stage7.mjs`と`measure-stage7-noise.mjs`が使う・`devlog/wave27.md`§8）：
// ①道具を並べて走らせる ②道具の出力（文字）から表の項目を読み出す。
// 項目の並びは`devlog/wave27.md`§1の表と同じ（1-1 A7の5項目→1-2 T1・T6・T7・T8→1-3 9軸・適性→1-5 記録）。
// ⚠️道具の出力の形を変えたら、ここも直す。読めなかった項目は`missing`に入れて返す（黙って飛ばさない）。
// ⚠️線（lo・hi）は`arch/race-sim-v2-tuning.md`§7-1のA7と§7-2のT6〜T8の値。線そのものの扱いはユーザーが小段ごとに決める（`devlog/wave27.md`§3）。
import { spawn } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, openSync, closeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readItems456 } from "./stage7-items456.mjs";

const TOOLS = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(TOOLS, "..");

const SAMPLE_KEYS = ["turf-1200", "turf-1600", "turf-2000", "turf-2200", "turf-2400", "turf-3200", "dirt-1600"];
const JP = (k) => `${k.startsWith("turf") ? "芝" : "ダ"}${k.split("-")[1]}m`;
const BUCKETS = ["1番手", "2番手", "3番手", "4〜5番手", "6〜9番手", "10番手以下"];
const T6_RATE = [10.9, 9.4, 9.1, 8.7, 7.0, 2.7];
const T6_DIST = [11, 14, 10, 19, 27, 18];
const REAL_MID = { "turf-1200": 0.73, "turf-1600": 0.94, "turf-2000": 1.0, "turf-2200": 1.0, "turf-2400": 1.14, "turf-3200": 1.43, "dirt-1600": 1.15 };
const STRATS = [["nige", "逃げ"], ["senko", "先行"], ["sashi", "差し"], ["oikomi", "追込"]];
export const AXES_CONDS = [["t1800-good", "芝1800m良"], ["t1200-good", "芝1200m良"], ["t2400-good", "芝2400m良"], ["t1800-heavy", "芝1800m不良"], ["d1800-good", "ダ1800m良"]];
const AXES = ["スピード", "スタミナ", "瞬発力", "勝負根性", "柔軟性", "賢さ", "健康", "パワー", "精神力"];
const CLASSES = [["maiden", "未勝利"], ["shinba", "新馬"], ["win1", "1勝"], ["win2", "2勝"], ["win3", "3勝"], ["open", "オープン"], ["重賞", "重賞"]];

/** 道具の出力から、実行のたびに変わる所（時間）と道具の前置きを除く。ファイルどうしを比べる時に使う。 */
export function stripVolatile(text) {
  return text
    .split("\n")
    .filter((l) => !l.startsWith("# ") && !l.includes("1本の時間"))
    .map((l) => l.replace(/・1本[\d.]+ms/g, "").replace(/（1本[\d.]+ms）/g, "").replace(/[\d.]+ms\/本/g, "").replace(/"(weekMs|bootstrapMs|weekMsAvg|bootstrapMsAvg)":[\d.]+,?/g, ""))
    .join("\n")
    .trim();
}

/**
 * 置き場の中の道具の出力から、段7の表の項目を読む。
 * @param {string} dir
 * @returns {{ items: {id:string, sec:string, label:string, v1:number|null, v2:number|null, lo?:number, hi?:number, dec:number, note?:string}[], missing: string[] }}
 */
export function readItems(dir) {
  const read = (...names) => names.map((n) => join(dir, n)).filter((p) => existsSync(p)).map((p) => readFileSync(p, "utf8")).join("\n");
  const items = [];
  const missing = [];
  const num = (s) => (s == null ? null : Number(s));
  const put = (id, sec, label, v1, v2, extra = {}) => {
    if ((v1 == null || Number.isNaN(v1)) && (v2 == null || Number.isNaN(v2))) {
      missing.push(`${id}（${label}）`);
      return;
    }
    items.push({ id, sec, label, v1: v1 ?? null, v2: v2 ?? null, dec: 2, ...extra });
  };
  /** 見出し（`## …`か`■ …`）から次の見出しまでの行。 */
  const section = (text, head) => {
    const lines = text.split("\n");
    const from = lines.findIndex((l) => l.startsWith(head));
    if (from < 0) return [];
    let to = lines.findIndex((l, i) => i > from && (l.startsWith("## ") || l.startsWith("■ ")));
    if (to < 0) to = lines.length;
    return lines.slice(from + 1, to);
  };

  // ===== 世界の同じ入力（measure-world-both sum。前の置き場は3つのファイルに分かれている） =====
  const world = read("world-sum.txt", "diag.txt", "classgap-check.txt");
  if (world) {
    const S1 = "1-1 A7①勝ちタイム÷狙い";
    const t = section(world, "## 勝ちタイム÷狙い（中央値）：遊んでいる52週・傷みは世界のまま");
    let n100 = 0, in1 = 0, in2 = 0, all = 0;
    for (const l of t) {
      const m = l.match(/^(turf|dirt)-(\d+)\s+(\d+)\s+([\d.]+)(\*?)\s+([\d.]+)\s+(内|外)/);
      if (!m) continue;
      all += 1;
      if (!m[5]) in1 += 1;
      if (m[7] === "内") in2 += 1;
      if (Number(m[3]) < 100) continue;
      n100 += 1;
      put(`w.time.${m[1]}-${m[2]}`, S1, `世界の52週 ${JP(`${m[1]}-${m[2]}`)}（${m[3]}本）`, num(m[4]), num(m[6]), { lo: 0.995, hi: 1.005, dec: 4 });
    }
    const tot = t.join("\n").match(/全部の中央値 v1 ([\d.]+)・v2 ([\d.]+)/);
    put("w.time.all", S1, `世界の52週 全部の中央値（${all}距離）`, num(tot?.[1]), num(tot?.[2]), { lo: 0.995, hi: 1.005, dec: 4 });
    put("w.time.inline", S1, `世界の52週 線の内の距離の数（${all}距離のうち）`, all ? in1 : null, all ? in2 : null, { dec: 0 });
    if (n100 === 0) missing.push("w.time（100本以上の距離が1つも読めない）");
    const c = section(world, "## 勝ちタイム÷狙い：クラスごと");
    const cls = {};
    for (const [key, name] of CLASSES) {
      const m = c.map((l) => l.match(new RegExp(`^${key}\\s+(\\d+)\\s+v1 ([\\d.]+)\\s+v2 ([\\d.]+)`))).find(Boolean);
      cls[key] = m ? [num(m[2]), num(m[3])] : [null, null];
      put(`cls.${key}`, S1, `クラスごと ${name}（${m?.[1] ?? "?"}本）`, cls[key][0], cls[key][1], { dec: 4 });
    }
    if (cls.maiden[0] != null && cls["重賞"][0] != null) {
      put("cls.spread", S1, "クラスの開き 未勝利−重賞（ポイント）", (cls.maiden[0] - cls["重賞"][0]) * 100, (cls.maiden[1] - cls["重賞"][1]) * 100, { dec: 2 });
    }
    const S2 = "1-1 A7②芝2000mの重賞と新馬・未勝利の差（秒）";
    for (const [id, head, label] of [["gap.pre6", "## 芝2000mの重賞と新馬・未勝利の差：事前の104週・s1〜s6", "事前の104週・種s1〜s6"], ["gap.played", "## 芝2000mの重賞と新馬・未勝利の差：遊んでいる52週・3種", "世界の52週・3種"]]) {
      const s = section(world, head).join("\n");
      put(id, S2, `${label}・中央値の差`, num(s.match(/v1：中央値の差 ([\d.-]+)秒/)?.[1]), num(s.match(/v2：中央値の差 ([\d.-]+)秒/)?.[1]), { lo: 3.5, hi: 4.5, dec: 2 });
    }
    const winLine = (head) => {
      const s = section(world, head);
      const out = {};
      for (const e of ["v1", "v2"]) {
        const l = s.find((x) => x.startsWith(`${e}：馬番`)) ?? "";
        const b = l.match(/馬番1〜6 ([\d.]+)±[\d.]+・7〜12 ([\d.]+)±[\d.]+・13〜18 ([\d.]+)/);
        const st = l.match(/nige ([\d.-]+)・senko ([\d.-]+)・sashi ([\d.-]+)・oikomi ([\d.-]+)/);
        const p = l.match(/1〜3番人気の勝率 ([\d.]+)・([\d.]+)・([\d.]+)%/);
        out[e] = { band: b ? b.slice(1, 4).map(Number) : [], strat: st ? st.slice(1, 5).map(Number) : [], pop: p ? p.slice(1, 4).map(Number) : [] };
      }
      return out;
    };
    const S4 = "1-1 A7④馬番の勝率÷期待";
    const g1 = winLine("## 14頭以上のG1（事前の104週8種");
    [["1〜6番", 1.11], ["7〜12番", 0.93], ["13〜18番", 0.95]].forEach(([name, ref], k) => {
      put(`g1.band.${k}`, S4, `14頭以上のG1 ${name}`, g1.v1.band[k], g1.v2.band[k], { lo: +(ref - 0.1).toFixed(2), hi: +(ref + 0.1).toFixed(2) });
    });
    const w = winLine("## 世界の全レース（遊んでいる52週・3種）");
    ["1〜6番", "7〜12番", "13〜18番"].forEach((name, k) => put(`w.band.${k}`, S4, `世界の52週 ${name}`, w.v1.band[k], w.v2.band[k]));
    if (w.v1.band.length === 3) {
      put("w.band.dir", S4, "世界の52週 向き：1〜6番−13〜18番（正が線）", w.v1.band[0] - w.v1.band[2], w.v2.band[0] - w.v2.band[2], { lo: 0.0001, hi: 99 });
    }
    const S8 = "1-2 T8 1番人気の勝率（%）";
    put("w.pop.1", S8, "世界の52週 1番人気", w.v1.pop[0], w.v2.pop[0], { lo: 28, hi: 41, dec: 1 });
    put("w.pop.2", S8, "世界の52週 2番人気", w.v1.pop[1], w.v2.pop[1], { dec: 1 });
    put("w.pop.3", S8, "世界の52週 3番人気", w.v1.pop[2], w.v2.pop[2], { dec: 1 });
    put("g1.pop.1", S8, "14頭以上のG1 1番人気", g1.v1.pop[0], g1.v2.pop[0], { lo: 28, hi: 41, dec: 1 });
    const d = section(world, "## 14頭以上のG1（1表10回）：一番よく勝った馬");
    const dg = (e) => d.find((l) => l.startsWith(`${e}：表`))?.match(/平均([\d.]+)%.*だった表 (\d+)\/(\d+)\/(\d+)%・その馬の人気の中央値 (\d+)番人気/);
    put("diag.topshare", S8, "切り分け：G1で一番よく勝った馬の勝ちの割合（%）", num(dg("v1")?.[1]), num(dg("v2")?.[1]), { dec: 1 });
    put("diag.topfav", S8, "切り分け：その馬が1番人気だった表（%）", num(dg("v1")?.[2]), num(dg("v2")?.[2]), { dec: 0 });
    put("diag.toppop", S8, "切り分け：その馬の人気の中央値（番人気）", num(dg("v1")?.[5]), num(dg("v2")?.[5]), { dec: 0 });
    const S5 = "1-5 記録：脚質の勝率÷期待";
    const w14 = winLine("## 同・14頭以上");
    STRATS.forEach(([, name], k) => put(`w.strat.${k}`, S5, `世界の52週 ${name}`, w.v1.strat[k], w.v2.strat[k]));
    STRATS.forEach(([, name], k) => put(`w14.strat.${k}`, S5, `世界の52週の14頭以上 ${name}`, w14.v1.strat[k], w14.v2.strat[k]));
    STRATS.forEach(([, name], k) => put(`g1.strat.${k}`, S5, `14頭以上のG1 ${name}`, g1.v1.strat[k], g1.v2.strat[k]));
    const S6 = "1-5 記録：世界の52週のプレイヤーの鞍・v1とv2の重なり";
    const self = (e) => world.match(new RegExp(`プレイヤーの鞍 (\\d+)・${e}の1着 \\d+（([\\d.]+)%`));
    put("w.self", S6, `プレイヤーの1着（%・${self("v1")?.[1] ?? "?"}鞍）`, num(self("v1")?.[2]), num(self("v2")?.[2]), { dec: 1 });
    const rho = world.match(/着順の相関（スピアマン・平均） ([\d.]+)・1着が同じ馬 ([\d.]+)%/);
    put("w.rho", S6, "v1とv2の着順の相関（欄はv2に書く）", null, num(rho?.[1]), { dec: 3 });
    put("w.samewin", S6, "v1とv2で1着が同じ馬（%・欄はv2に書く）", null, num(rho?.[2]), { dec: 1 });
  } else missing.push("world-sum.txt（世界の同じ入力）");

  // ===== 作り物の12頭（measure-sim-times 60 courses） =====
  {
    const S1 = "1-1 A7①勝ちタイム÷狙い";
    const st = { v1: read("simtimes-v1.txt"), v2: read("simtimes-v2.txt") };
    const rows = {};
    for (const e of ["v1", "v2"]) for (const l of st[e].split("\n")) {
      const m = l.match(/^(turf|dirt)\s+(\d+)\s+[\d.]+\s+[\d.]+\s+[\d.-]+\s+([\d.]+)\s+\d+\/\d+/);
      if (m) (rows[`${m[1]}-${m[2]}`] ??= {})[e] = num(m[3]);
    }
    if (!Object.keys(rows).length) missing.push("simtimes-v1.txt・simtimes-v2.txt");
    for (const [k, r] of Object.entries(rows)) put(`st.${k}`, S1, `作り物の12頭 ${JP(k)}`, r.v1, r.v2, { lo: 0.995, hi: 1.005, dec: 4 });
  }

  // ===== 見本の出走表④（measure-passing-both＝両方・measure-passing＝v2の正本） =====
  {
    const both = read("passing-both.txt", "t678-both.txt");
    const pv2 = read("passing-v2.txt");
    const blk = { v1: section(both, "■ v1"), v2: section(both, "■ v2") };
    const row = (e, key) => blk[e].find((l) => l.startsWith(key))?.trim().split(/\s+/) ?? null;
    const allLine = (e) => blk[e].find((l) => l.startsWith("全部")) ?? "";
    const nums = (s) => (s ? s.split("/").map((x) => Number(x.trim())) : []);
    const rateOf = (e) => nums(allLine(e).match(/T6勝率 ([\d. /]+)（/)?.[1]);
    const distOf = (e) => nums(allLine(e).match(/勝ち馬の分布 ([\d. /]+)（/)?.[1]);
    const pAll = section(pv2, "■ 全部");
    const pNums = (head) => pAll.find((l) => l.includes(head))?.replace(head, "").trim().split(/\s+/).slice(0, 6).map(Number) ?? [];
    const pRate = pNums("その順位の勝率 sim"), pDist = pNums("勝ち馬の分布   sim");
    if (!both) missing.push("passing-both.txt（見本の出走表・両方の計算）");
    if (!pv2) missing.push("passing-v2.txt（見本の出走表・v2の正本。無い時、T6のv2は両方の道具の数え方で代える）");
    const S1 = "1-1 A7①勝ちタイム÷狙い";
    for (const key of SAMPLE_KEYS) put(`t1.${key}`, S1, `見本の出走表（T1） ${JP(key)}`, num(row("v1", key)?.[2]), num(row("v2", key)?.[2]), { lo: 0.995, hi: 1.005, dec: 4 });
    const S5 = "1-1 A7⑤・1-2 T6 4コーナーの順位ごとの勝率（%・全部）";
    BUCKETS.forEach((b, k) => put(`t6.rate.${k}`, S5, b, rateOf("v1")[k], pRate[k] ?? rateOf("v2")[k] ?? null, { lo: +(T6_RATE[k] - 3).toFixed(1), hi: +(T6_RATE[k] + 3).toFixed(1), dec: 1, note: "v1＝両方の道具・v2＝measure-passing" }));
    BUCKETS.forEach((b, k) => put(`t6b.rate.${k}`, S5, `${b}（v2も両方の道具の数え方）`, null, rateOf("v2")[k], { dec: 1 }));
    const S6 = "1-2 T6 勝ち馬の4コーナーの位置（%・全部）";
    BUCKETS.forEach((b, k) => put(`t6.dist.${k}`, S6, b, distOf("v1")[k], pDist[k] ?? distOf("v2")[k] ?? null, { lo: T6_DIST[k] - 6, hi: T6_DIST[k] + 6, dec: 1 }));
    const S7 = "1-2 T7 着差（秒）";
    for (const key of SAMPLE_KEYS) put(`t7.top2.${key}`, S7, `1着と2着 ${JP(key)}`, num(row("v1", key)?.[9]), num(row("v2", key)?.[9]), { lo: 0.105, hi: 0.273, dec: 3 });
    for (const key of SAMPLE_KEYS) {
      const f = (e) => num(row(e, key)?.[10]?.split("(")[0]);
      put(`t7.mid.${key}`, S7, `1着と真ん中 ${JP(key)}`, f("v1"), f("v2"), { lo: +(REAL_MID[key] * 0.7).toFixed(3), hi: +(REAL_MID[key] * 1.3).toFixed(3) });
    }
    const fav = (e) => num(allLine(e).match(/T8 1番人気 ([\d.]+)%/)?.[1]);
    put("t8.sample", "1-2 T8 1番人気の勝率（%）", "見本の出走表（重みつき）", fav("v1"), fav("v2"), { lo: 28, hi: 41, dec: 1 });
  }

  // ===== 適性（measure-aptitude-vs-speed・-effect・surface-aptitude） =====
  {
    const S3 = "1-1 A7③芝ダ適性の平均着順";
    const ap = { v1: read("aptspeed-v1.txt"), v2: read("aptspeed-v2.txt") };
    if (!ap.v1 && !ap.v2) missing.push("aptspeed-v1.txt・aptspeed-v2.txt");
    for (const [lv, ref] of [["◎", 3.6], ["○", 6.0], ["△", 11.1], ["×", 13.3]]) {
      const f = (e) => num(ap[e].match(new RegExp(`^\\s+${lv}\\s+([\\d.]+)着\\s+[\\d.]+着`, "m"))?.[1]);
      put(`apt.${lv}`, S3, `${lv}`, f("v1"), f("v2"), { lo: +(ref - 0.5).toFixed(1), hi: +(ref + 0.5).toFixed(1) });
    }
    const S = "1-3 適性のほかの数";
    const ae = { v1: read("apteffect-v1.txt"), v2: read("apteffect-v2.txt") };
    const aeOf = (e, head, lv) => {
      const lines = ae[e].split("\n");
      const i = lines.findIndex((l) => l.startsWith(head));
      if (i < 0) return null;
      for (let k = i + 2; k < lines.length && lines[k].trim(); k += 1) {
        const m = lines[k].match(/^\s+(\S+)\s+\d+\s+[\d.]+%\s+([\d.]+)/);
        if (m && m[1] === lv) return num(m[2]);
      }
      return null;
    };
    for (const lv of ["◎", "○", "△"]) put(`ae.turf.${lv}`, S, `芝適性${lv}の相対順位（0＝1着）`, aeOf("v1", "【芝・良】馬の芝適性ごと", lv), aeOf("v2", "【芝・良】馬の芝適性ごと", lv), { dec: 3 });
    for (const lv of ["◎", "×"]) put(`ae.mud.${lv}`, S, `不良馬場・道悪適性${lv}の相対順位`, aeOf("v1", "【芝・不良】馬の道悪適性ごと", lv), aeOf("v2", "【芝・不良】馬の道悪適性ごと", lv), { dec: 3 });
    const sa = { v1: read("surfapt-v1.txt"), v2: read("surfapt-v2.txt") };
    put("sa.diff", S, "ダ1800m 強さ上位20%の◎と△の差（着）", num(sa.v1.match(/ダート◎と△の差 ＝ ([\d.-]+)着/)?.[1]), num(sa.v2.match(/ダート◎と△の差 ＝ ([\d.-]+)着/)?.[1]));
    put("sa.behind", S, "ダ1800m 上位20%の△が中位の◎より後ろにいる量（着）", num(sa.v1.match(/得意な馬より([\d.-]+)着後ろ/)?.[1]), num(sa.v2.match(/得意な馬より([\d.-]+)着後ろ/)?.[1]));
  }

  // ===== 9軸（measure-ability-axes） =====
  for (const [cond, name] of AXES_CONDS) {
    const ax = { v1: read(`axes-v1-${cond}.txt`), v2: read(`axes-v2-${cond}.txt`) };
    if (!ax.v1 && !ax.v2) {
      missing.push(`axes-v1-${cond}.txt・axes-v2-${cond}.txt`);
      continue;
    }
    for (const a of AXES) {
      const f = (e) => num(ax[e].match(new RegExp(`^\\s+${a}\\s+(-?[\\d.]+)着`, "m"))?.[1]);
      put(`ax.${cond}.${a}`, `1-3 9軸が着順を何着動かすか：${name}`, a, f("v1"), f("v2"));
    }
  }

  // ===== 世界ごとその計算で進めた時（measure-lane-baseline 26 3） =====
  {
    const S = "1-5 記録：世界ごとその計算で進めた時（1974年開始・26週・3種）";
    const ln = { v1: read("lane-v1.txt"), v2: read("lane-v2.txt") };
    if (!ln.v1 && !ln.v2) missing.push("lane-v1.txt・lane-v2.txt");
    STRATS.forEach(([key, name]) => {
      const f = (e) => num(ln[e].match(new RegExp(`^${key}\\s+\\d+\\s+\\d+\\s+[\\d.]+%\\s+[\\d.]+%\\s+([\\d.]+)`, "m"))?.[1]);
      put(`lane.strat.${key}`, S, `脚質 ${name}`, f("v1"), f("v2"));
    });
    for (const n of [1, 13, 18]) {
      const f = (e) => num(ln[e].match(new RegExp(`^\\s*${n}\\s+\\d+\\s+\\d+\\s+[\\d.]+%\\s+[\\d.]+%\\s+([\\d.]+)`, "m"))?.[1]);
      put(`lane.num.${n}`, S, `馬番${n}番`, f("v1"), f("v2"));
    }
    const f = (e) => num(ln[e].match(/プレイヤー\s+出走\d+\s+勝ち\d+\s+勝率([\d.]+)%/)?.[1]);
    put("lane.self", S, "プレイヤーの勝率（%）", f("v1"), f("v2"), { dec: 1 });
  }

  // ===== 待ち時間（bench-sim。機械と混み具合で変わるので比べない） =====
  {
    const b = read("bench-s1.txt");
    if (b) {
      const S = "1-4 待ち時間（比べない。ほかの計算を止めて測った時だけ意味がある）";
      const one = (e) => num(b.match(new RegExp(`事前の104週[\\s\\S]*?${e}：レースの計算だけ 合計[\\d.]+秒＝1本([\\d.]+)ms`))?.[1]);
      put("bench.one", S, "1本（事前の104週の平均・ms）", one("v1"), one("v2"), { time: true });
      const big = b.match(/^\s+18\s+2400\s+([\d.]+)\s+([\d.]+)/m);
      put("bench.big", S, "1本（18頭・2400m・ms）", num(big?.[1]), num(big?.[2]), { time: true });
      const pre = b.match(/事前の104週[\s\S]*?世界を進めた時間の実測[^：]*：([\d.]+)秒[\s\S]*?v2に替えたときの見込み[^：]*：([\d.]+)秒/);
      put("bench.pre", S, "事前の104週（秒。v2は見込み）", num(pre?.[1]), num(pre?.[2]), { time: true });
    }
  }
  // ===== 段4〜段6の道具一式（7-1で足した。読み方は`stage7-items456.mjs`） =====
  readItems456(dir, put, missing);
  // `devlog/wave27.md`§1の表の順に並べる（1-1→1-2→1-3→1-4→1-5。同じ節の中は読んだ順）。
  const secs = [...new Set(items.map((it) => it.sec))].sort((x, y) => x.localeCompare(y, "ja"));
  items.sort((x, y) => secs.indexOf(x.sec) - secs.indexOf(y.sec));
  return { items, missing };
}

/**
 * 線の内か外か（線の無い項目は`null`）。
 * ⭐道具が自分で内外を書いている項目（`own`＝{ v1, v2 }。段4〜段6の道具の「→内」「→外」）は、それをそのまま返す（線の値を2か所に持たない）。
 * @param {object} item @param {number|null} v @param {"v1"|"v2"} [which] - `own`のある項目でどちらの欄か（無ければv2）
 */
export function judge(item, v, which = "v2") {
  if (item.own) return v == null ? null : item.own[which] ?? null;
  if (item.lo == null || v == null) return null;
  return v >= item.lo && v <= item.hi ? "内" : "外";
}

// ===== 道具を並べて走らせる =====
export const tool = (name) => join(TOOLS, name);

/**
 * 道具を並べて走らせる。`jobs`＝{ out, args, env }の並び。出力（標準出力と標準エラー）は`out`のファイルへ。
 * ⚠️`SIM_ENGINE`・`SIM_REDRAW`・`SIM_INPUTS_CACHE`・`FS_CACHE_DIR`は、呼んだ側の環境変数を引き継がない（`env`に書いた物だけが効く）。
 * @returns {Promise<{out:string, code:number, sec:number}[]>}
 */
export function runJobs(jobs, parallel) {
  return new Promise((done) => {
    const results = [];
    let next = 0, running = 0;
    const kick = () => {
      if (next >= jobs.length && running === 0) return done(results);
      while (running < parallel && next < jobs.length) {
        const job = jobs[next++];
        running += 1;
        const t0 = Date.now();
        mkdirSync(dirname(job.out), { recursive: true });
        const fd = openSync(job.out, "w");
        // `job.err`があれば標準エラーは別のファイルへ（出力が1行1件のjsonlの道具）。
        const fdErr = job.err ? openSync(job.err, "w") : fd;
        const child = spawn(process.execPath, job.args, { cwd: REPO, env: { ...process.env, SIM_ENGINE: "", SIM_REDRAW: "", SIM_INPUTS_CACHE: "", FS_CACHE_DIR: "", ...job.env }, stdio: ["ignore", fd, fdErr] });
        child.on("close", (code) => {
          closeSync(fd);
          if (job.err) closeSync(fdErr);
          running -= 1;
          results.push({ out: job.out, code, sec: (Date.now() - t0) / 1000 });
          console.log(`  ${code === 0 ? "済" : `⚠️失敗(${code})`} ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}秒  ${job.out}`);
          kick();
        });
      }
    };
    kick();
  });
}

/** 見本の出走表の写しが無ければ、先に1回だけ作る（並べて走る道具が同じファイルを同時に書かないように）。 */
export async function ensureCache(cache, logDir) {
  if (existsSync(cache)) return;
  console.log(`見本の出走表の写しを作る：${cache}`);
  mkdirSync(dirname(cache), { recursive: true });
  // `measure-passing`を1区分・1表だけで走らせると、写しだけが作られる（種6個）。
  await runJobs([{ out: join(logDir, "make-cache.log"), args: [tool("measure-passing.mjs"), "6", "1", "v2", "1", "turf-1200"], env: { SIM_INPUTS_CACHE: cache } }], 1);
}

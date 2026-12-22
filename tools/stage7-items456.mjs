// 段7の表のうち、段4〜段6の道具一式の出力（文字）から項目を読む所（`tools/stage7-lib.mjs`の`readItems`が呼ぶ・`devlog/wave27.md`§9）。
// 道具：`measure-laps`・`measure-passing`（まとめの表）・`measure-abreast`・`measure-pack`・`measure-solo`・`measure-card-winrate`・
// `measure-boxed`・`measure-card-oracle`・`measure-discipline`・`measure-fouls`・`measure-force-stance sum`。
// ⚠️道具の出力の形を変えたら、ここも直す。読めなかった物は`missing`に入れる（黙って飛ばさない）。
// ⚠️線：道具が自分で「内」「外」を書いている項目は、それをそのまま使う（`own`）。ここで線を足したのは、設計書に値がある物だけ
// （`arch/race-sim-v2-tuning.md`§10-2の段3の①②・段4のT10の2つ・§8-3の目安①②）。ほかは記録だけ（線なし。動いたかどうかは`compare`が見る）。
// ⚠️計算はv2だけを走らせている道具（`SIM_ENGINE=v2`）の項目は、v1の欄が空。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SAMPLE_KEYS = ["turf-1200", "turf-1600", "turf-2000", "turf-2200", "turf-2400", "turf-3200", "dirt-1600"];
const JP = (k) => `${k.startsWith("turf") ? "芝" : "ダ"}${k.split("-")[1]}m`;
const num = (s) => (s == null ? null : Number(String(s).replace("−", "-")));
const decOf = (s) => (String(s).split(".")[1] ?? "").length;
const VERDICT = { 内: "内", 外: "外" };

/**
 * @param {string} dir - 置き場
 * @param {(id:string, sec:string, label:string, v1:number|null, v2:number|null, extra?:object) => void} put
 * @param {string[]} missing
 */
export function readItems456(dir, put, missing) {
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "");
  /** 見出し（`■ まとめ`）から後ろの行。 */
  const after = (text, head) => {
    const lines = text.split("\n");
    const from = lines.findIndex((l) => l.startsWith(head));
    return from < 0 ? [] : lines.slice(from + 1);
  };
  /** まとめの表の1ます（`1.0224外`・`外`・`○○○`）を項目にする。数の無いますは、内＝1・外＝0。 */
  const cell = (id, sec, label, text) => {
    const m = String(text ?? "").match(/^(-?[\d.]+)?(内|外)$/);
    if (!m) return missing.push(`${id}（${label}）`);
    if (m[1] == null) put(id, sec, `${label}（道具の判定だけ。1＝内）`, null, m[2] === "内" ? 1 : 0, { own: { v2: m[2] }, dec: 0 });
    else put(id, sec, label, null, num(m[1]), { own: { v2: VERDICT[m[2]] }, dec: decOf(m[1]) });
  };

  // ===== measure-laps（T1〜T4。距離ごと・まとめの表） =====
  {
    const S = "2-1 段4 ラップ：T1〜T4（見本の出走表・距離ごと。内外は道具の判定）";
    const rows = after(read("laps-v2.txt"), "■ まとめ");
    if (!rows.length) missing.push("laps-v2.txt（まとめの表）");
    const cols = [["t1", "T1 勝ちタイム÷狙い"], ["t2", "T2 ラップの形の最大の差"], null, ["t3", "T3 後半−前半の平均（秒）"], ["t3sd", "T3 ばらつきの比"], ["first", "最初の600m÷平均3F"], ["t4", "T4 最後の600m÷平均3F"]];
    for (const key of SAMPLE_KEYS) {
      const c = rows.find((l) => l.startsWith(key))?.trim().split(/\s+/);
      if (!c) continue;
      cols.forEach((col, k) => col && cell(`laps.${col[0]}.${key}`, S, `${col[1]} ${JP(key)}`, c[k + 1]));
      const shape = c[3] ?? "";
      put(`laps.shape.${key}`, S, `ラップの形の3つの決まり ${JP(key)}（○の数）`, null, (shape.match(/○/g) ?? []).length, { lo: 3, hi: 3, dec: 0 });
    }
  }

  // ===== measure-passing（T5・T7・T9。距離ごと・まとめの表。T6・T7・T8の「全部」は`stage7-lib.mjs`の側） =====
  {
    const S = "2-2 段5 通過順位：T5〜T9（見本の出走表・距離ごと。内外は道具の判定）";
    const rows = after(read("passing-v2.txt"), "■ まとめ");
    if (!rows.length) missing.push("passing-v2.txt（まとめの表）");
    const cols = [["t5", "T5 勝ち馬の上がり−レースの上がり（秒）"], ["t5sd", "全馬の上がりのばらつき（秒）"], ["t6rate", "T6 勝率"], ["t6dist", "T6 勝ち馬の分布"], ["t7top2", "T7 1着と2着（秒）"], ["t7mid", "T7 1着と真ん中（秒）"], ["t8", "T8 1番人気（%）"], ["t9first", "T9 最初のコーナー→4コーナー（%）"], ["t9last", "T9 4コーナー→ゴール（%）"]];
    for (const key of SAMPLE_KEYS) {
      const c = rows.find((l) => l.startsWith(key))?.trim().split(/\s+/);
      if (!c) continue;
      cols.forEach((col, k) => cell(`pass.${col[0]}.${key}`, S, `${col[1]} ${JP(key)}`, c[k + 1]));
    }
  }

  // ===== measure-abreast（T10：並びの一番内・隊列の長さ） =====
  {
    const S = "2-3 段4 T10 並びの中で何番目か・隊列の長さ（measure-abreast）";
    const lines = read("abreast.txt").split("\n");
    if (lines.length < 3) missing.push("abreast.txt");
    const groups = {};
    let cur = null;
    for (const l of lines) {
      const h = l.match(/^(世界の芝・14頭以上|世界の芝|夢のダービー)(\d+)本 (v1|v2)$/);
      if (h) {
        cur = (groups[h[1]] ??= { n: h[2] })[h[3]] = {};
        continue;
      }
      if (!cur) continue;
      const a = l.match(/^\s+コーナー全部\s+([\d.]+) ／\s+[\d.]+ ／\s+[\d.]+ ／\s+([\d.]+)/);
      if (a) [cur.inner, cur.out4] = [num(a[1]), num(a[2])];
      const b = l.match(/隊列の長さ.*中央値 ([\d.]+)/);
      if (b) cur.len = num(b[1]);
    }
    for (const [name, g] of Object.entries(groups)) {
      put(`ab.${name}.inner`, S, `${name}（${g.n}本） コーナー全部の一番内（%）`, g.v1?.inner, g.v2?.inner, { lo: 55, hi: 65, dec: 1 });
      put(`ab.${name}.out4`, S, `${name} コーナー全部の4番目より外（%）`, g.v1?.out4, g.v2?.out4, { dec: 1 });
      if (g.v1?.len != null || g.v2?.len != null) put(`ab.${name}.len`, S, `${name} 隊列の長さ（3コーナーの中ほど・中央値・m）`, g.v1?.len, g.v2?.len, { lo: 10, hi: 36, dec: 1 });
    }
  }

  // ===== measure-pack（T10：地点ごとの横の位置・重なりと接触） =====
  {
    const S = "2-4 段3 T10 地点ごとの横の位置・重なりと接触（measure-pack）";
    const lines = read("pack.txt").split("\n");
    if (lines.length < 3) missing.push("pack.txt");
    let sect = null;
    let place = null;
    const PLACES = ["コーナーの中（全部）", "向正面", "最後の直線", "残り300m"];
    const rows = {};
    const slot = (id, label, extra) => (rows[id] ??= { label, extra, v1: null, v2: null });
    for (const l of lines) {
      const h = l.match(/^===== (夢のダービー|世界の芝のレース)/);
      if (h) {
        sect = h[1] === "夢のダービー" ? "夢" : "世界の芝";
        place = null;
        continue;
      }
      if (!sect) continue;
      const p = PLACES.find((x) => l.trim() === x);
      if (/^ {2}\S/.test(l)) place = p ?? null;
      const r = l.match(/^\s*(v1|v2)\|傷み([\d.]+)\s+(.*)$/);
      if (!r) continue;
      const [, e, wear, rest] = r;
      const lat = rest.match(/^([\d.]+) ／\s+[\d.]+ ／\s+[\d.]+ ／\s+([\d.]+)\s*$/);
      if (lat && place) {
        slot(`pack.${sect}.${place}.${wear}.rail`, `${sect}・傷み${wear} ${place} 内ラチ沿い（%）`, { dec: 2 })[e] = num(lat[1]);
        slot(`pack.${sect}.${place}.${wear}.out4`, `${sect}・傷み${wear} ${place} 4頭目より外（%）`, { dec: 2 })[e] = num(lat[2]);
        continue;
      }
      const near = rest.match(/^([\d.]+)%\s+突く ([\d.]+)%（\d+）・避ける ([\d.]+)%/);
      if (near) {
        slot(`pack.${sect}.${wear}.near`, `${sect}・傷み${wear} 道中に前4m以内・横1.1m未満に馬がいる割合（%）`, { dec: 1 })[e] = num(near[1]);
        slot(`pack.${sect}.${wear}.takeOut`, `${sect}・傷み${wear} 残り300mで柵から3.1mより外：突く（%）`, { dec: 1 })[e] = num(near[2]);
        slot(`pack.${sect}.${wear}.avoidOut`, `${sect}・傷み${wear} 残り300mで柵から3.1mより外：避ける（%）`, { dec: 1 })[e] = num(near[3]);
        continue;
      }
      const chk = rest.match(/^引いた回数 ([\d.]+)/);
      if (chk) {
        slot(`pack.${sect}.${wear}.checks`, `${sect}・傷み${wear} 最後の直線で手綱を引いた回数（1頭あたり）`, { dec: 3 })[e] = num(chk[1]);
        const ov = rest.match(/重なり（解く前）([\d.]+)%.*解いた後 (\d+)・接触 ([\d.]+)回\/本・前後の歯止め ([\d.]+)回\/本/);
        if (ov) {
          slot(`pack.${sect}.${wear}.overlap`, `${sect}・傷み${wear} 重なり（解く前・%）`, { lo: 0, hi: 0.1, dec: 4 })[e] = num(ov[1]);
          slot(`pack.${sect}.${wear}.after`, `${sect}・傷み${wear} 重なり（解いた後・組×歩）`, { lo: 0, hi: 0, dec: 0 })[e] = num(ov[2]);
          slot(`pack.${sect}.${wear}.contacts`, `${sect}・傷み${wear} 接触（回/本）`, { lo: 0, hi: 0.5, dec: 3 })[e] = num(ov[3]);
          slot(`pack.${sect}.${wear}.rear`, `${sect}・傷み${wear} 前後の歯止め（回/本）`, { lo: 0, hi: 0.1, dec: 3 })[e] = num(ov[4]);
        }
      }
    }
    for (const [id, r] of Object.entries(rows)) put(id, S, r.label, r.v1, r.v2, r.extra);
  }

  // ===== measure-solo（A1・A2。1頭だけ） =====
  {
    const S = "2-5 段2 1頭だけ（measure-solo。内外は道具の判定）";
    const text = read("solo.txt");
    if (!text) missing.push("solo.txt");
    const own = (s) => (s.includes("幅の外") ? { own: { v2: "外" } } : s.includes("幅の内") ? { own: { v2: "内" } } : {});
    for (const l of text.split("\n")) {
      const a = l.match(/^(turf|dirt)\s+(\d+)\s+[\d.]+\s+[\d.]+\s+([+-][\d.]+)%\s+([\d.]+)\s+([\d.]+)\s+[\d.]+\s+[\d.]+\s+(.*)$/);
      if (a) {
        put(`solo.a1.${a[1]}-${a[2]}.diff`, S, `A1 直線だけ ${JP(`${a[1]}-${a[2]}`)} タイム−基準（%）`, null, num(a[3]), own(a[6]));
        put(`solo.a1.${a[1]}-${a[2]}.first`, S, `A1 直線だけ ${JP(`${a[1]}-${a[2]}`)} 最初の200m÷平均1F`, null, num(a[4]), { dec: 3 });
        continue;
      }
      const b = l.match(/^(\w+:\w+:\d+)\s+\d+°\s+[\d.]+m\s+[\d.]+m\s+[\d.]+\s+[\d.]+\s+([+-][\d.]+)%\s+[\d.]+\s+([+-][\d.]+)%\s+[\d.-]+\s+(.*)$/);
      if (b) {
        put(`solo.a2.${b[1]}.flat`, S, `A2 ${b[1]} 平らなコース−直線（%）`, null, num(b[2]), own(b[4]));
        put(`solo.a2.${b[1]}.grade`, S, `A2 ${b[1]} 起伏あり−平ら（%）`, null, num(b[3]));
      }
    }
  }

  // ===== measure-card-winrate（目安①）・measure-boxed・measure-card-oracle =====
  {
    const S = "2-6 段6 目安①夢のダービーの1着率（measure-card-winrate・%）";
    for (const f of ["w0", "w200", "x0"]) {
      const text = read(`win-v2-${f}.txt`);
      const m = text.match(/後から見た最善 ([\d.]+)%\s+／\s+一番良い選び方 ([\d.]+)%\s+／\s+適当に選ぶ ([\d.]+)%\s+／\s+一番悪い選び方 ([\d.]+)%\s+／\s+NPCの規則 ([\d.]+)%/);
      if (!m) {
        missing.push(`win-v2-${f}.txt`);
        continue;
      }
      put(`win.${f}.best`, S, `${f} 後から見た最善`, null, num(m[1]), { lo: 40, hi: 60, dec: 1 });
      put(`win.${f}.gap`, S, `${f} 最善−決まった選び方の一番（ポイント）`, null, num(m[1]) - num(m[2]), { lo: 10, hi: 99, dec: 1 });
      put(`win.${f}.fixed`, S, `${f} 決まった選び方の一番`, null, num(m[2]), { dec: 1 });
      put(`win.${f}.random`, S, `${f} 適当に選ぶ`, null, num(m[3]), { dec: 1 });
      put(`win.${f}.worst`, S, `${f} 一番悪い選び方`, null, num(m[4]), { dec: 1 });
      put(`win.${f}.npc`, S, `${f} NPCの規則`, null, num(m[5]), { dec: 1 });
      put(`win.${f}.boxed`, S, `${f} 直線のカードの地点で包まれた（%）`, null, num(text.match(/道中の択のあと \d+\/\d+（([\d.]+)%）/)?.[1]), { dec: 1 });
    }
    const SB = "2-7 段6 包まれた3択（measure-boxed）";
    const bx = read("boxed-v2.txt");
    if (!bx) missing.push("boxed-v2.txt");
    else put("boxed.share", SB, "包まれた鞍（%）", null, num(bx.match(/包まれた鞍 \d+\/\d+（([\d.]+)%）/)?.[1]), { dec: 1 });
    for (const name of bx ? ["じっと待つ", "強引に割って出る", "一度下げて外へ回す"] : []) {
      const m = bx.match(new RegExp(`^\\s+${name}\\s+平均着順([\\d.]+) 1着([\\d.]+)% 最善([\\d.]+)% ／ 押しのけた([\\d.]+)%（組\\d+） 手綱を引かせた（降着相当を含む）([\\d.]+)% 降着相当([\\d.]+)%`, "m"));
      put(`boxed.${name}.pos`, SB, `${name} 平均着順`, null, num(m?.[1]));
      put(`boxed.${name}.win`, SB, `${name} 1着（%）`, null, num(m?.[2]), { dec: 1 });
      put(`boxed.${name}.best`, SB, `${name} 最善（%）`, null, num(m?.[3]), { dec: 1 });
      if (name === "強引に割って出る") {
        put("boxed.force.bump", SB, `${name} 押しのけた（%）`, null, num(m?.[4]), { dec: 1 });
        put("boxed.force.check", SB, `${name} 手綱を引かせた（%）`, null, num(m?.[5]), { dec: 1 });
        put("boxed.force.demote", SB, `${name} 降着相当（%）`, null, num(m?.[6]), { dec: 1 });
      }
    }
    const SO = "2-8 段6 最善になった割合（measure-card-oracle・%）";
    const orc = read("oracle-v2.txt");
    if (!orc) missing.push("oracle-v2.txt");
    let sit = null;
    for (const l of orc.split("\n")) {
      const h = l.match(/^ {2}(\S+)\s+出た(\d+)鞍/);
      if (h) {
        sit = h[1];
        put(`oracle.${sit}.n`, SO, `${sit} 出た鞍`, null, num(h[2]), { dec: 0 });
        continue;
      }
      const c = l.match(/^ {4}(\S+)\s+最善になった割合\s+([\d.]+)%\s+平均着順([\d.]+)\s+1着([\d.]+)%/);
      if (c && sit) put(`oracle.${sit}.${c[1]}`, SO, `${sit} ${c[1]}`, null, num(c[2]), { dec: 1 });
    }
  }

  // ===== measure-discipline（制裁）・measure-fouls（世界の同じ入力・斜行の記録） =====
  {
    const S = "2-9 段6 制裁・斜行の記録（measure-discipline・measure-fouls。計算v2）";
    for (const stance of ["hold", "all"]) {
      const text = read(`disc-v2-${stance}.txt`).trim().split("\n").filter((l) => l.startsWith("{")).pop();
      let d = null;
      try {
        d = text ? JSON.parse(text) : null;
      } catch {
        d = null;
      }
      if (!d) {
        missing.push(`disc-v2-${stance}.txt`);
        continue;
      }
      const who = stance === "hold" ? "プレイヤーは攻めない" : "プレイヤーは全部攻める";
      for (const [key, label, dec] of [["npcSuspensionsPerYear", "NPCの停止（件/年）", 1], ["npcFines", "NPCの過怠金（件・3年）", 0], ["playerSuspensionsPerYear", "プレイヤーの停止（件/年）", 2], ["playerSuspendedWeeks", "プレイヤーの停止の週（3年）", 0], ["playerFinesPerYear", "プレイヤーの過怠金（件/年）", 2], ["lostRidesPerYear", "停止で失った鞍（/年）", 1], ["ridesPerYear", "鞍（/年）", 0], ["winsPerYear", "勝ち（/年）", 1]]) {
        put(`disc.${stance}.${key}`, S, `制裁・${who} ${label}`, null, typeof d[key] === "number" ? d[key] : null, { dec });
      }
    }
    const fl = read("fouls.txt");
    if (!fl) missing.push("fouls.txt");
    else {
      const g = (re, k = 1) => num(fl.match(re)?.[k]);
      put("fouls.checks", S, "世界 最後の直線で手綱を引いた回数（1頭あたり）", null, g(/手綱を引いた回数 1頭あたり ([\d.]+)/), { dec: 3 });
      put("fouls.blockStarts", S, "世界 直線で詰まり始めた回数（1頭あたり）", null, g(/直線で詰まり始めた回数 ([\d.]+)/), { dec: 3 });
      put("fouls.blocked", S, "世界 詰まった秒数（1頭あたり）", null, g(/詰まった秒数 1頭あたり ([\d.]+)秒/));
      put("fouls.blockedStretch", S, "世界 詰まった秒数のうち直線", null, g(/うち直線 ([\d.]+)秒/));
      put("fouls.bumped", S, "世界 斜行の記録：押しのけただけ（年あたり）", null, g(/押しのけただけ ([\d.]+)/), { dec: 1 });
      put("fouls.checked", S, "世界 斜行の記録：手綱を引かせた（年あたり）", null, g(/手綱を引かせた ([\d.]+)・降着/), { dec: 1 });
      put("fouls.demotion", S, "世界 斜行の記録：降着に当たる（年あたり）", null, g(/降着に当たる ([\d.]+)/), { dec: 1 });
      put("fouls.boxed", S, "世界 直線のカードの地点で包まれた馬（%）", null, g(/包まれた馬 ([\d.]+)%/), { dec: 1 });
      const st = fl.match(/脚質の勝率÷期待：nige ([\d.]+)／senko ([\d.]+)／sashi ([\d.]+)／oikomi ([\d.]+)/);
      ["逃げ", "先行", "差し", "追込"].forEach((name, k) => put(`fouls.strat.${k}`, S, `世界 脚質の勝率÷期待 ${name}`, null, num(st?.[k + 1])));
      put("fouls.forceShare", S, "世界 構えが強引の鞍（%）", null, g(/構えが"force"の鞍 ([\d.]+)%/), { dec: 1 });
      put("fouls.forceWin", S, "世界 1着率：強引の構え（%）", null, g(/1着率 force ([\d.]+)%/), { dec: 1 });
      put("fouls.holdWin", S, "世界 1着率：強引でない構え（%）", null, g(/／hold ([\d.]+)%/), { dec: 1 });
    }
  }

  // ===== measure-force-stance sum（目安②） =====
  {
    const S = "2-a 段6 目安②攻めたときの得と損（measure-force-stance・プレイヤーの鞍・30種。勝ちの差/年）";
    const text = read("fs-sum.txt");
    if (!text) missing.push("fs-sum.txt（目安②のまとめ）");
    const LINES = { 全部: { lo: -99, hi: -0.0001 }, "差し・追込だけ": { lo: 0.0001, hi: 99 }, "逃げ・先行だけ": { lo: -99, hi: -0.0001 } };
    for (const l of text.split("\n")) {
      const m = l.match(/^([^|]+) \| (\d+) \| ([+-][\d.]+)±([\d.]+) \| [^|]+ \| [^|]+ \| ([+-][\d.]+) \| ([\d.]+) \| ([\d.]+) \| ([\d.]+) \| (\d+)$/);
      if (!m) continue;
      const name = m[1].trim();
      put(`fs.${name}.win`, S, `${name}（${m[2]}鞍/年）`, null, num(m[3]), LINES[name] ?? {});
      put(`fs.${name}.se`, S, `${name} 標準誤差`, null, num(m[4]));
      put(`fs.${name}.top3`, S, `${name} 3着内の差/年`, null, num(m[5]));
      put(`fs.${name}.stops`, S, `${name} 停止/年`, null, num(m[6]), name === "全部" ? { lo: 0.5, hi: 2 } : {});
    }
  }
}

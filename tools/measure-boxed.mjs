// 夢のダービー：直線のカードの地点で包まれた鞍の3択（じっと待つ／強引に割って出る／一度下げて外へ回す）の
// 1着率・最善の割合と、斜行の記録（`sim/raceSim.js`の`fouls`）の割合を測る（6-1・`devlog/wave18.md`§1・CLAUDE.md §10）。
// 1鞍ごとに、プレイヤーの馬が直線のカードの地点で包まれていれば、3択を全部フォークして比べる。
// ⚠️「強引に割って出る」は早い択（積極性0.69）、ほかの2つは待つ択（0.2）なので、1着の差には追い出しの早さの差も入っている。
// 使い方： node tools/measure-boxed.mjs [鞍の数=600] [種の頭文字=w] [開始番号=0]
import * as dd from "../src/domain/dreamDerby.js";
import { D_STRETCH_CARD } from "../src/data/dreamDerbyCourse.js";
// 環境変数`SIM_ENGINE`（v1｜v2）でレースの計算を選ぶ（無ければ既定）。
const ENGINE = process.env.SIM_ENGINE || null;
const root = `本体${ENGINE ? "・" + ENGINE : ""}`;
const N = Number(process.argv[2] ?? 600), PREFIX = process.argv[3] ?? "w", OFF = Number(process.argv[4] ?? 0);
const R = {}; let boxedN = 0; const npc = { races: 0, fouls: {}, boxedPick: {} };
for (let i = 0; i < N; i++) {
  const seed = `${PREFIX}${OFF + i}`;
  const entries = dd.assignPostPositions(seed, dd.generateDreamHorse(seed), dd.generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num, selfIdx = entries.findIndex((e) => e.isSelf);
  const base = dd.startDreamDerbySim(seed, entries, ENGINE ? { engine: ENGINE } : {});
  const t = base.timeAtDistanceOf(selfNum, D_STRETCH_CARD);
  npc.races++;
  for (const f of base.fouls ?? []) if (f.num !== selfNum) npc.fouls[f.kind] = (npc.fouls[f.kind] ?? 0) + 1;
  for (const c of base.cardChoices ?? []) if (c.situation === "boxed") npc.boxedPick[c.id] = (npc.boxedPick[c.id] ?? 0) + 1;
  if (dd.dreamStretchSituationAt(base, entries, t, "mid") !== "boxed") continue;
  boxedN++;
  const res = [];
  for (const id of ["wait", "forceOut", "pullBack"]) {
    const f = dd.forkDreamDerbySim(base, t, "stretch", "boxed", id);
    const pos = (f.officialOrder ?? f.order).indexOf(selfIdx) + 1; // 確定の着順（降着を反映）
    const mine = f.fouls.filter((c) => c.num === selfNum);
    const victimFoul = f.fouls.filter((c) => c.victimNum === selfNum);
    const o = (R[id] ??= { n: 0, pos: 0, win: 0, best: 0, bump: 0, bumpPairs: 0, chk: 0, dem: 0, anyFoul: 0, jockeyCause: 0 });
    o.n++; o.pos += pos; if (pos === 1) o.win++;
    if (mine.some((c) => c.bump)) o.bump++;
    o.bumpPairs += mine.filter((c) => c.bump).length;
    if (mine.some((c) => c.kind === "checked" || c.kind === "demotion")) o.chk++;
    if (mine.some((c) => c.kind === "demotion")) o.dem++;
    if (mine.length) o.anyFoul++;
    o.jockeyCause += mine.filter((c) => c.cause !== "force").length;
    res.push({ id, pos });
  }
  const best = Math.min(...res.map((r) => r.pos));
  const w = res.filter((r) => r.pos === best);
  for (const r of w) R[r.id].best += 1 / w.length;
}
const L = { wait: "じっと待つ", forceOut: "強引に割って出る", pullBack: "一度下げて外へ回す" };
const p = (x, n) => ((100 * x) / n).toFixed(1) + "%";
console.log(`${root} ${PREFIX}${OFF}〜 包まれた鞍 ${boxedN}/${N}（${p(boxedN, N)}）`);
for (const [id, o] of Object.entries(R))
  console.log(`  ${L[id].padEnd(9)} 平均着順${(o.pos / o.n).toFixed(2)} 1着${p(o.win, o.n)} 最善${p(o.best, o.n)} ／ 押しのけた${p(o.bump, o.n)}（組${o.bumpPairs}） 手綱を引かせた（降着相当を含む）${p(o.chk, o.n)} 降着相当${p(o.dem, o.n)} 記録あり${p(o.anyFoul, o.n)} 割って出る以外の記録${o.jockeyCause}`);
console.log(`  基のsim（プレイヤーは選んでいない）でNPCの記録：${JSON.stringify(npc.fouls)}（${npc.races}レース） NPCの包まれた3択：${JSON.stringify(npc.boxedPick)}`);
console.log("JSON " + JSON.stringify({ boxedN, N, R, npc }));

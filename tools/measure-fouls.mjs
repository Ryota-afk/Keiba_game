// 世界のレースの同じ入力を今の計算（v1）とv2に通し、判断の結果を並べる（段6・`arch/race-sim-v2-tuning.md`§10-2の段6の行）：
// 最後の直線で手綱を引いた回数（1頭あたり）・詰まった秒数・斜行の記録3種と降着の件数・直線のカードの地点で包まれた馬の割合と3択・
// 道中と直線の択の割合・脚質ごとの勝率÷期待・構えが"force"の鞍の割合。
// 見本は`collectWorldInputs`の遊んでいる週（事前の104週の後。世界は既定の計算で進める）。
// 使い方： node tools/measure-fouls.mjs [週=26] [種の数=2] [engines=v1,v2] [種の頭=s]
//   環境変数`SIM_INPUTS_CACHE`：集めた入力を置くファイル（次からはそれを読む）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { runRaceSim } from "../src/sim/index.js";
import { collectWorldInputs } from "./sim-inputs.mjs";

const WEEKS = Number(process.argv[2] ?? 26);
const SEEDS = Number(process.argv[3] ?? 2);
const ENGINES = (process.argv[4] ?? "v1,v2").split(",");
const PREFIX = process.argv[5] ?? "s";
const STRATS = ["nige", "senko", "sashi", "oikomi"];

let inputs = [];
const cache = process.env.SIM_INPUTS_CACHE;
if (cache && existsSync(cache)) inputs = JSON.parse(readFileSync(cache, "utf8"));
else {
  for (let k = 1; k <= SEEDS; k += 1) inputs.push(...collectWorldInputs({ seed: `${PREFIX}${k}`, weeks: WEEKS }).played.inputs);
  if (cache) writeFileSync(cache, JSON.stringify(inputs));
}
const years = (WEEKS * SEEDS) / 52;
console.log(`見本：世界のレース${inputs.length}本（種${SEEDS}個×${WEEKS}週＝${years.toFixed(2)}年ぶん）`);
for (const engine of ENGINES) {
  const a = {
    races: 0, horses: 0, checks: 0, blockStarts: 0, blocked: 0, blockedStretch: 0, fouls: { bumped: 0, checked: 0, demotion: 0 }, demotedRaces: 0,
    boxed: 0, strCards: 0, boxedPick: {}, mid: {}, str: {}, force: 0, byChoice: {},
    win: Object.fromEntries(STRATS.map((s) => [s, 0])), exp: Object.fromEntries(STRATS.map((s) => [s, 0])),
    stanceWin: { force: 0, hold: 0 }, stanceN: { force: 0, hold: 0 },
  };
  const t0 = performance.now();
  for (const input of inputs) {
    const sim = runRaceSim({ ...input, engine });
    const n = input.entries.length;
    a.races += 1;
    a.horses += n;
    for (let i = 0; i < n; i += 1) {
      a.checks += sim.stretchChecks[i];
      a.blockStarts += sim.stretchBlockStarts?.[i] ?? 0;
      a.blocked += sim.blockedSeconds[i];
      a.blockedStretch += sim.blockedStretchSeconds[i];
    }
    for (const f of sim.fouls ?? []) a.fouls[f.kind] += 1;
    if ((sim.fouls ?? []).some((f) => f.demoted)) a.demotedRaces += 1;
    for (const c of sim.cardChoices ?? []) {
      if (c.phase === "stretch") {
        a.strCards += 1;
        if (c.situation === "boxed") { a.boxed += 1; a.boxedPick[c.id] = (a.boxedPick[c.id] ?? 0) + 1; }
        else a.str[c.id] = (a.str[c.id] ?? 0) + 1;
      } else a.mid[c.id] = (a.mid[c.id] ?? 0) + 1;
    }
    // 択ごとの着順（状況ごと）：選んだ馬の数・1着・3着内・平均着順。
    const official = sim.officialOrder ?? sim.order;
    const posByNum = new Map(official.map((idx, k) => [input.entries[idx].num, k + 1]));
    for (const c of sim.cardChoices ?? []) {
      const o = ((a.byChoice[c.situation] ??= {})[c.id] ??= { n: 0, win: 0, top3: 0, pos: 0, field: 0 });
      const pos = posByNum.get(c.num);
      o.n += 1; o.pos += pos; o.field += n;
      if (pos === 1) o.win += 1;
      if (pos <= 3) o.top3 += 1;
    }
    const winner = input.entries[(sim.officialOrder ?? sim.order)[0]];
    for (const e of input.entries) {
      const s = input.plan.strategies[e.num] ?? "senko";
      a.exp[s] += 1 / n;
      const st = e.stance === "force" ? "force" : "hold";
      a.stanceN[st] += 1;
      if (e === winner) { a.win[s] += 1; a.stanceWin[st] += 1; }
      if (e.stance === "force") a.force += 1;
    }
  }
  const ms = performance.now() - t0;
  const pct = (x, y) => (y ? ((100 * x) / y).toFixed(1) + "%" : "—");
  const top = (o) => Object.entries(o).sort((p, q) => q[1] - p[1]).map(([k, v]) => `${k} ${v}`).join("・");
  console.log(`\n== ${engine} ==（1本${(ms / inputs.length).toFixed(1)}ms）`);
  console.log(`最後の直線で手綱を引いた回数 1頭あたり ${(a.checks / a.horses).toFixed(3)}（直線で詰まり始めた回数 ${a.blockStarts ? (a.blockStarts / a.horses).toFixed(3) : "今の計算は左と同じ"}）／詰まった秒数 1頭あたり ${(a.blocked / a.horses).toFixed(2)}秒（うち直線 ${(a.blockedStretch / a.horses).toFixed(2)}秒）`);
  console.log(`斜行の記録（年あたり）：押しのけただけ ${(a.fouls.bumped / years).toFixed(1)}・手綱を引かせた ${(a.fouls.checked / years).toFixed(1)}・降着に当たる ${(a.fouls.demotion / years).toFixed(1)}／降着のあったレース ${(a.demotedRaces / years).toFixed(1)}（1000本あたり 押${((1000 * a.fouls.bumped) / a.races).toFixed(1)}・引${((1000 * a.fouls.checked) / a.races).toFixed(1)}・降${((1000 * a.fouls.demotion) / a.races).toFixed(1)}）`);
  console.log(`直線のカードの地点で包まれた馬 ${pct(a.boxed, a.strCards)}（${a.boxed}/${a.strCards}）・3択：${top(a.boxedPick)}`);
  console.log(`道中の択：${top(a.mid)}`);
  console.log(`直線の択（包まれていない）：${top(a.str)}`);
  if (process.env.FOULS_BY_CHOICE) {
    console.log("択ごと（状況：択 選んだ数・1着%・3着内%・平均着順÷頭数）");
    for (const sit of Object.keys(a.byChoice).sort()) {
      console.log(`  ${sit}： ` + Object.entries(a.byChoice[sit]).sort((p, q) => q[1].n - p[1].n).map(([id, o]) => `${id} ${o.n}・${pct(o.win, o.n)}・${pct(o.top3, o.n)}・${(o.pos / o.field * (o.n ? 1 : 0)).toFixed(2)}`).join(" ／ "));
    }
  }
  console.log(`脚質の勝率÷期待：${STRATS.map((s) => `${s} ${(a.win[s] / a.exp[s]).toFixed(2)}`).join("／")}`);
  console.log(`構えが"force"の鞍 ${pct(a.force, a.horses)}・1着率 force ${pct(a.stanceWin.force, a.stanceN.force)}／hold ${pct(a.stanceWin.hold, a.stanceN.hold)}`);
}

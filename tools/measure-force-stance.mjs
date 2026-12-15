// 攻める構えの得と損（目安②。`arch/race-sim-v2-tuning.md`§8-3・「直接」の物差し＝`devlog/wave19.md`§7-2）。
// 世界を1年進めて、プレイヤーの鞍のレースの入力（`runRaceSim`に渡したそのまま）を集め、その馬の構えだけ"hold"／"force"に替えて
// 同じレースを走らせ直す。今の計算（v1）とv2の両方に同じ入力を通す（世界そのものは既定の計算で進める）。
// 攻め方ごとの年の勝ちの差＝攻めた鞍の「1着の差」の和 − 停止の週×（1週の鞍の数）×（攻めないときの1鞍の勝率）。
// ⚠️停止の週は、攻めた鞍に付いた斜行の記録から数える見込み（"checked"1週・"demotion"2週。くり返しで重くなる分・その週の依頼の中身は入れていない）。
// 使い方： node tools/measure-force-stance.mjs run <種の始まり=1> <種の数=10> [週=52] [年=1994] [engines=v1,v2]   → 1種1行のJSON
//         node tools/measure-force-stance.mjs sum <runの出力のファイル...>                                    → 攻め方ごとの表
//   環境変数`FS_CACHE_DIR`：集めた入力を種ごとに置く（次からはそれを読む）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer } from "../src/domain/player.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { setRaceObserver } from "../src/domain/raceRun.js";
import { runRaceSim } from "../src/sim/index.js";

const MODE = process.argv[2] ?? "run";
const STRATS = ["nige", "senko", "sashi", "oikomi"];
const popBand = (p) => (p == null ? 2 : p <= 3 ? 0 : p <= 6 ? 1 : 2);

function collect(seed, year, weeks) {
  const cacheDir = process.env.FS_CACHE_DIR;
  const file = cacheDir ? `${cacheDir}/fs-${seed}-${year}-${weeks}.json` : null;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  let on = false;
  const rides = [];
  setRaceObserver(({ sim, entries, popularityByHorseId }) => {
    if (!on) return;
    const self = entries.find((e) => e.isSelf);
    if (!self) return;
    const { timeScale: _t, ...input } = sim.input;
    rides.push({ input, pop: popularityByHorseId.get(self.horse.id) ?? null });
  });
  let { roster } = bootstrapRoster(seed, year);
  let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: year });
  on = true;
  for (let w = 0; w < weeks; w += 1) {
    const res = advanceWeek(seed, roster, player);
    roster = res.roster;
    player = res.player;
  }
  setRaceObserver(null);
  if (file) writeFileSync(file, JSON.stringify(rides));
  return rides;
}

function runOne(input, engine, stance) {
  const entries = input.entries.map((e) => (e.isSelf ? { ...e, stance } : e));
  const sim = runRaceSim({ ...input, entries, engine });
  const selfIdx = entries.findIndex((e) => e.isSelf);
  const selfNum = entries[selfIdx].num;
  const pos = (sim.officialOrder ?? sim.order).indexOf(selfIdx) + 1;
  const mine = (sim.fouls ?? []).filter((f) => f.num === selfNum);
  const card = (sim.cardChoices ?? []).find((c) => c.num === selfNum && c.phase === "stretch");
  return {
    pos,
    boxed: card?.situation === "boxed",
    dem: mine.some((f) => f.kind === "demotion"),
    chk: mine.some((f) => f.kind === "checked"),
    bump: mine.some((f) => f.kind === "bumped"),
  };
}

if (MODE === "run") {
  const FROM = Number(process.argv[3] ?? 1);
  const COUNT = Number(process.argv[4] ?? 10);
  const WEEKS = Number(process.argv[5] ?? 52);
  const YEAR = Number(process.argv[6] ?? 1994);
  const ENGINES = (process.argv[7] ?? "v1,v2").split(",");
  for (let k = FROM; k < FROM + COUNT; k += 1) {
    const seed = `m${k}`;
    const rides = collect(seed, YEAR, WEEKS);
    const out = { seed, weeks: WEEKS, rides: rides.length, engines: {} };
    for (const engine of ENGINES) {
      // cell[脚質][人気の区分]＝{ n, winH, winF, top3H, top3F, boxedH, stopWeeks, stops, fines, changed }
      const cells = {};
      for (const { input, pop } of rides) {
        const self = input.entries.find((e) => e.isSelf);
        const strat = input.plan.strategies[self.num] ?? "senko";
        const c = (cells[`${strat}-${popBand(pop)}`] ??= { n: 0, winH: 0, winF: 0, top3H: 0, top3F: 0, boxedH: 0, stopWeeks: 0, stops: 0, fines: 0, changed: 0 });
        const h = runOne(input, engine, "hold");
        const f = runOne(input, engine, "force");
        c.n += 1;
        if (h.pos === 1) c.winH += 1;
        if (f.pos === 1) c.winF += 1;
        if (h.pos <= 3) c.top3H += 1;
        if (f.pos <= 3) c.top3F += 1;
        if (h.boxed) c.boxedH += 1;
        if (h.pos !== f.pos) c.changed += 1;
        if (f.dem) { c.stops += 1; c.stopWeeks += 2; } else if (f.chk) { c.stops += 1; c.stopWeeks += 1; } else if (f.bump) c.fines += 1;
      }
      out.engines[engine] = cells;
    }
    console.log(JSON.stringify(out));
  }
} else {
  const lines = process.argv.slice(3).flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)));
  const POLICIES = {
    "全部": () => true,
    "差し・追込だけ": (s) => s === "sashi" || s === "oikomi",
    "逃げ・先行だけ": (s) => s === "nige" || s === "senko",
    "逃げだけ": (s) => s === "nige",
    "先行だけ": (s) => s === "senko",
    "1〜3番人気だけ": (s, b) => b === 0,
    "差し・追込の1〜3番人気だけ": (s, b) => (s === "sashi" || s === "oikomi") && b === 0,
    "差し・追込の4番人気〜だけ": (s, b) => (s === "sashi" || s === "oikomi") && b > 0,
  };
  const engines = Object.keys(lines[0].engines);
  console.log(`種${lines.length}個（${lines.map((l) => l.seed).join(" ").slice(0, 60)}…）・1種${lines[0].weeks}週・鞍の数の平均 ${(lines.reduce((a, l) => a + l.rides, 0) / lines.length).toFixed(0)}/年`);
  for (const engine of engines) {
    console.log(`\n== ${engine} ==`);
    console.log("攻め方 | 攻めた鞍/年 | 勝ちの差/年（±標準誤差） | うち1着の差の和 | 停止で失う勝ち | 3着内の差/年 | 停止/年 | 停止の週/年 | 過怠金/年 | 着順が変わった鞍/年");
    for (const [name, pick] of Object.entries(POLICIES)) {
      const per = lines.map((l) => {
        let n = 0, dWin = 0, dTop3 = 0, stops = 0, stopWeeks = 0, fines = 0, changed = 0, all = 0, winH = 0;
        for (const [key, c] of Object.entries(l.engines[engine])) {
          const [s, b] = key.split("-");
          all += c.n; winH += c.winH;
          if (!pick(s, Number(b))) continue;
          n += c.n; dWin += c.winF - c.winH; dTop3 += c.top3F - c.top3H; stops += c.stops; stopWeeks += c.stopWeeks; fines += c.fines; changed += c.changed;
        }
        const yr = 52 / l.weeks;
        const lost = stopWeeks * (all / l.weeks) * (all ? winH / all : 0);
        return { n: n * yr, net: (dWin - lost) * yr, dWin: dWin * yr, lost: lost * yr, dTop3: dTop3 * yr, stops: stops * yr, stopWeeks: stopWeeks * yr, fines: fines * yr, changed: changed * yr };
      });
      const mean = (k) => per.reduce((a, p) => a + p[k], 0) / per.length;
      const m = mean("net");
      const se = Math.sqrt(per.reduce((a, p) => a + (p.net - m) ** 2, 0) / Math.max(1, per.length - 1) / per.length);
      const f = (x, d = 2) => (x >= 0 ? "+" : "") + x.toFixed(d);
      console.log(`${name} | ${mean("n").toFixed(0)} | ${f(m)}±${se.toFixed(2)} | ${f(mean("dWin"))} | −${mean("lost").toFixed(2)} | ${f(mean("dTop3"))} | ${mean("stops").toFixed(2)} | ${mean("stopWeeks").toFixed(2)} | ${mean("fines").toFixed(2)} | ${mean("changed").toFixed(0)}`);
    }
    // 脚質×人気ごとの、攻めないときの勝率と、攻めたときの1着の差（ポイント）。
    console.log("脚質×人気（1〜3／4〜6／7〜）：鞍・攻めない1着%・攻めた差(ポイント)・包まれた%");
    for (const s of STRATS) {
      const parts = [0, 1, 2].map((b) => {
        let n = 0, wH = 0, wF = 0, bx = 0;
        for (const l of lines) { const c = l.engines[engine][`${s}-${b}`]; if (c) { n += c.n; wH += c.winH; wF += c.winF; bx += c.boxedH; } }
        return n ? `${n}鞍 ${(100 * wH / n).toFixed(1)}% ${((100 * (wF - wH)) / n >= 0 ? "+" : "")}${((100 * (wF - wH)) / n).toFixed(1)} 包${(100 * bx / n).toFixed(0)}%` : "—";
      });
      console.log(`  ${s}: ${parts.join(" ／ ")}`);
    }
  }
}

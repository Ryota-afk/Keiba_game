// 馬ごとに合う作戦があるかを測る（段7の7-5・ユーザー決定㉑㉒。`arch/race-sim-v2-measure.md`§8-2）。
// 能力の型（瞬発力と勝負根性のランクだけを決まった値に置いた馬）を1頭入れ、その馬の作戦だけを4つに替えて同じレースを走らせ、作戦ごとの平均の着順を出す。
// 出走馬・馬番・ほかの馬の作戦は`measure-distance-fit.mjs`と同じ作り（芝・良・12頭立て・スタミナ50・柔軟性G・コーナーの無いコース）。
// 使い方： SIM_ENGINE=v2 node tools/measure-strategy-fit.mjs [レース数=400] [距離=1200,2000] [外れ=0,500] [型=kire,konjo,mid,own]
//   外れ＝その馬の適距離をレースの距離より何m長くするか（0＝ちょうど・500＝レースが500m短い）。
//   型＝tN（逃げ型）・tS（先行型）・tA（差し型）・tO（追込型）・kire・konjo・mid・hi・own（元の能力のまま。元の作戦ごとにも分ける）。
//   7-5で見た数：`400 1200,1600,2000,2400 0,500 tN,tS,tA,tO,own`の「外れ0m」で、型に合う作戦の着順が4つのうち一番良い組の数（4つの型×4距離＝16）。
// ⚠️引き直しは環境変数`SIM_REDRAW`（`tools/sim-engine.mjs`）。
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { createInitialRoster } from "../src/domain/career.js";
import { deriveFavoredStrategy } from "../src/domain/strategy.js";
import { streamRandom, RNG_STREAMS } from "../src/core/rng.js";
import { canRaceOnSurface } from "../src/data/surfaceAptitude.js";
import { useSimEngineFromEnv, REDRAW } from "./sim-engine.mjs";
useSimEngineFromEnv();
const RACES = Number(process.argv[2] ?? 400);
const DISTANCES = (process.argv[3] ?? "1200,2000").split(",").map(Number);
const OFFS = (process.argv[4] ?? "0,500").split(",").map(Number);
const ARCH_ALL = {
  kire: { name: "瞬発力A・勝負根性E", ab: { sharpness: "A", grit: "E" } },
  konjo: { name: "瞬発力E・勝負根性A", ab: { sharpness: "E", grit: "A" } },
  mid: { name: "瞬発力C・勝負根性C", ab: { sharpness: "C", grit: "C" } },
  hi: { name: "瞬発力A・勝負根性A", ab: { sharpness: "A", grit: "A" } },
  tN: { name: "逃げ型（瞬発力E・勝負根性A）", ab: { sharpness: "E", grit: "A" } },
  tS: { name: "先行型（瞬発力D・勝負根性C+）", ab: { sharpness: "D", grit: "C+" } },
  tA: { name: "差し型（瞬発力C+・勝負根性D）", ab: { sharpness: "C+", grit: "D" } },
  tO: { name: "追込型（瞬発力A・勝負根性E）", ab: { sharpness: "A", grit: "E" } },
  own: { name: "元の能力のまま", ab: {} },
};
const ARCHS = (process.argv[5] ?? "kire,konjo,mid,own").split(",");
const SURFACE = "turf";
const FIELD_SIZE = 12;
const STRATS = [["nige", "逃げ"], ["senko", "先行"], ["sashi", "差し"], ["oikomi", "追込"]];
const roster = createInitialRoster("axes");
const pool = roster.horses.filter((h) => canRaceOnSurface(h.surfaceAptitude, SURFACE)).slice(0, 600);
const jockeys = roster.npcJockeys;
function fieldOf(D, r) {
  const rand01 = streamRandom("fit", RNG_STREAMS.SIM, `pick${REDRAW}`, D, SURFACE, r);
  const field = [];
  let guard = 0;
  while (field.length < FIELD_SIZE && guard++ < 400) {
    const h = pool[Math.floor(rand01() * pool.length)];
    if (!field.some((x) => x.id === h.id)) field.push(h);
  }
  const entries = field.map((h, i) => ({ num: i + 1, horse: h, jockey: jockeys[Math.floor(rand01() * jockeys.length)] }));
  const plan = buildPlan(entries, (e) => deriveFavoredStrategy(e.horse), null);
  const target = Math.floor(rand01() * FIELD_SIZE);
  return { entries, plan, target };
}
const acc = () => ({ n: 0, s: 0, q: 0 });
const add = (a, v) => { a.n += 1; a.s += v; a.q += v * v; };
const mean = (a) => a.s / Math.max(1, a.n);
const se = (a) => Math.sqrt(Math.max(0, a.q / a.n - mean(a) ** 2) / Math.max(1, a.n - 1));
const pm = (a) => `${mean(a) >= 0 ? "+" : ""}${mean(a).toFixed(2)}±${se(a).toFixed(2)}`;
for (const D of DISTANCES) {
  const cell = new Map();
  const get = (k) => { if (!cell.has(k)) cell.set(k, acc()); return cell.get(k); };
  const best = new Map();
  for (let r = 0; r < RACES; r += 1) {
    const f = fieldOf(D, r);
    const num = f.entries[f.target].num;
    const fav = deriveFavoredStrategy(f.entries[f.target].horse);
    for (const a of ARCHS) {
      for (const o of OFFS) {
        const ab = { ...f.entries[f.target].horse.abilities, ...ARCH_ALL[a].ab, stamina: 50, flexibility: "G", optOverride: D + o };
        const patched = f.entries.map((e, i) => (i === f.target ? { ...e, horse: { ...e.horse, abilities: ab } } : e));
        const res = {};
        for (const [k] of STRATS) {
          const plan = { ...f.plan, strategies: { ...f.plan.strategies, [num]: k } };
          const sim = runRaceSim({ seed: "fit", raceKey: `fit-${D}-r${r}${REDRAW}`, distance: D, surface: SURFACE, condition: "good", entries: patched, plan });
          res[k] = sim.order.indexOf(f.target) + 1;
        }
        const groups = a === "own" ? [`${a}`, `${a}:${fav}`] : [a];
        for (const g of groups) {
          for (const [k] of STRATS) { add(get(`${g}|${o}|${k}`), res[k]); add(get(`${g}|${o}|win:${k}`), res[k] === 1 ? 1 : 0); add(get(`${g}|${o}|top3:${k}`), res[k] <= 3 ? 1 : 0); }
          add(get(`${g}|${o}|sashi-senko`), res.sashi - res.senko);
          add(get(`${g}|${o}|oikomi-senko`), res.oikomi - res.senko);
          add(get(`${g}|${o}|nige-senko`), res.nige - res.senko);
          add(get(`${g}|${o}|back-front`), (res.sashi + res.oikomi) / 2 - (res.nige + res.senko) / 2);
          const top = Math.min(...STRATS.map(([k]) => res[k]));
          const tied = STRATS.filter(([k]) => res[k] === top);
          for (const [k] of tied) add(get(`${g}|${o}|best:${k}`), 0), (best.set(`${g}|${o}|${k}`, (best.get(`${g}|${o}|${k}`) ?? 0) + 1 / tied.length));
        }
      }
    }
  }
  console.log(`芝${D}m・良・12頭立て・${RACES}レース・スタミナ50・柔軟性G${REDRAW}`);
  const groups = ARCHS.flatMap((a) => (a === "own" ? ["own", ...STRATS.map(([k]) => `own:${k}`)] : [a]));
  for (const g of groups) {
    const [a, fav] = g.split(":");
    const label = fav ? `  元の作戦が${STRATS.find(([k]) => k === fav)[1]}の馬` : ARCH_ALL[a].name;
    for (const o of OFFS) {
      const n = get(`${g}|${o}|senko`).n;
      if (n === 0) continue;
      const pos = STRATS.map(([k, nm]) => `${nm}${mean(get(`${g}|${o}|${k}`)).toFixed(2)}`).join("・");
      const bs = STRATS.map(([k, nm]) => `${nm}${(((best.get(`${g}|${o}|${k}`) ?? 0) / n) * 100).toFixed(0)}%`).join("・");
      const wt = STRATS.map(([k, nm]) => `${nm}${(mean(get(`${g}|${o}|win:${k}`)) * 100).toFixed(1)}%/${(mean(get(`${g}|${o}|top3:${k}`)) * 100).toFixed(1)}%`).join("・");
      console.log(`${label}（${n}本）・外れ${o}m：${pos}｜勝率/3着内 ${wt}｜一番良かった本 ${bs}｜差し−先行${pm(get(`${g}|${o}|sashi-senko`))}・追込−先行${pm(get(`${g}|${o}|oikomi-senko`))}・逃げ−先行${pm(get(`${g}|${o}|nige-senko`))}・後ろ−前${pm(get(`${g}|${o}|back-front`))}`);
    }
  }
}

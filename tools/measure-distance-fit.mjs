// 適距離から外れた時の損を測る（段7の7-4・ユーザー決定⑰・`devlog/wave29.md`§5）。
// 12頭立てで、1頭のスタミナだけを変えて適距離（`optimalDistance`）をレースの距離からずらし、
// 適距離ちょうどの時と比べて着順が平均何着落ちるかを数える。同じレースの乱数で比べる（対にした差）。
//
// ずれ＝適距離−レースの距離。負＝レースが適距離より長い（長い側）。正＝レースが適距離より短い（短い側）。
// ⚠️スタミナは消耗の分母（`staminaCapacity`）にも直接入るので、この数は「適距離が違う馬を、そのレースに出した時の差」
// （プレイヤーが騎乗依頼を受けるかどうかで見る差）であって、適距離の合い方だけの差ではない。
// ⚠️コースを指定しないので、コーナーの無いコースで走る（棚上げ#220）。
//
// 使い方： node tools/measure-distance-fit.mjs [レース数=300] [距離（カンマ区切り）=1200,1600,2000,2400] [柔軟性=G|S+|own] [馬場=turf]
//   環境変数`SIM_ENGINE`（v1｜v2）・`SIM_REDRAW`は`measure-ability-axes.mjs`と同じ。
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { createInitialRoster } from "../src/domain/career.js";
import { deriveFavoredStrategy } from "../src/domain/strategy.js";
import { streamRandom, RNG_STREAMS } from "../src/core/rng.js";
import { canRaceOnSurface } from "../src/data/surfaceAptitude.js";
import { optimalDistance } from "../src/sim/stamina.js";
import { useSimEngineFromEnv, REDRAW } from "./sim-engine.mjs";

useSimEngineFromEnv();

const RACES = Number(process.argv[2] ?? 300);
const DISTANCES = (process.argv[3] ?? "1200,1600,2000,2400").split(",").map(Number);
const FLEX = process.argv[4] ?? "G";
const SURFACE = process.argv[5] ?? "turf";
const OFFSETS = [-1000, -500, 0, 500, 1000];
const FIELD_SIZE = 12;

const roster = createInitialRoster("axes");
const pool = roster.horses.filter((h) => canRaceOnSurface(h.surfaceAptitude, SURFACE)).slice(0, 600);
const jockeys = roster.npcJockeys;

/** 適距離がちょうど`opt`mになるスタミナ（1〜100）。取れない時はnull。 */
function staminaFor(opt) {
  const s = (opt - 1100) / 20;
  if (s < 0 || s > 100) return null;
  const v = Math.max(1, Math.round(s));
  return optimalDistance({ abilities: { stamina: v } }) === opt ? v : null;
}

for (const D of DISTANCES) {
  const valid = OFFSETS.filter((o) => staminaFor(D + o) != null);
  if (!valid.includes(0)) {
    console.log(`芝${D}m：適距離${D}mの馬を作れないので飛ばす`);
    continue;
  }
  const acc = new Map(valid.map((o) => [o, { n: 0, sum: 0, sq: 0, pos: 0 }]));
  for (let r = 0; r < RACES; r += 1) {
    const rand01 = streamRandom("fit", RNG_STREAMS.SIM, `pick${REDRAW}`, D, SURFACE, r);
    const field = [];
    let guard = 0;
    while (field.length < FIELD_SIZE && guard++ < 400) {
      const h = pool[Math.floor(rand01() * pool.length)];
      if (!field.some((x) => x.id === h.id)) field.push(h);
    }
    if (field.length < FIELD_SIZE) continue;
    const entries = field.map((h, i) => ({ num: i + 1, horse: h, jockey: jockeys[Math.floor(rand01() * jockeys.length)] }));
    const plan = buildPlan(entries, (e) => deriveFavoredStrategy(e.horse), null);
    const target = Math.floor(rand01() * FIELD_SIZE);
    const posAt = (o) => {
      const ab = { ...entries[target].horse.abilities, stamina: staminaFor(D + o) };
      if (FLEX !== "own") ab.flexibility = FLEX;
      const patched = entries.map((e, i) => (i === target ? { ...e, horse: { ...e.horse, abilities: ab } } : e));
      const sim = runRaceSim({ seed: "fit", raceKey: `fit-${D}-r${r}${REDRAW}`, distance: D, surface: SURFACE, condition: "good", entries: patched, plan });
      return sim.order.indexOf(target) + 1;
    };
    const base = posAt(0);
    for (const o of valid) {
      const p = o === 0 ? base : posAt(o);
      const a = acc.get(o);
      const d = p - base; // 正＝適距離ちょうどの時より着順が悪い
      a.n += 1;
      a.sum += d;
      a.sq += d * d;
      a.pos += p;
    }
  }
  console.log(`${SURFACE === "dirt" ? "ダ" : "芝"}${D}m・良・${FIELD_SIZE}頭立て・${RACES}レース・柔軟性${FLEX}${REDRAW ? `・引き${REDRAW}` : ""}`);
  for (const o of valid) {
    const a = acc.get(o);
    const mean = a.sum / a.n;
    const se = Math.sqrt(Math.max(0, a.sq / a.n - mean * mean) / Math.max(1, a.n - 1));
    const side = o < 0 ? "レースが長い" : o > 0 ? "レースが短い" : "ちょうど";
    console.log(`  適距離${D + o}m（${side}${o === 0 ? "" : ` ${Math.abs(o)}m`}）：平均${(a.pos / a.n).toFixed(2)}着・ちょうどより${mean >= 0 ? "+" : ""}${mean.toFixed(2)}着 ±${se.toFixed(2)}`);
  }
}

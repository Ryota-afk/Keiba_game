// 適距離から外れた時の損を測る（段7の7-4・ユーザー決定⑰⑱・`devlog/wave29.md`§5〜§7）。
// 12頭立てで、1頭の適距離（`optimalDistance`）をレースの距離からずらし、適距離ちょうどの時と比べて着順が平均何着落ちるかを数える。
// 同じレースの乱数で比べる（対にした差）。作戦`plan`は元の馬で1回だけ作るので、全部の組で同じ作戦になる。
//
// ずれ＝適距離−レースの距離。負＝レースが適距離より長い（長い側）。正＝レースが適距離より短い（短い側）。
// ⚠️コースを指定しないと、コーナーの無いコースで走る（棚上げ#220）。7つ目の引数に競馬場のidを渡すとそのコース。
//
// 使い方： node tools/measure-distance-fit.mjs [レース数=300] [距離（カンマ区切り）=1200,1600,2000,2400] [柔軟性=G|S+|own] [馬場=turf] [測り方=stamina] [スタミナ=50] [競馬場のid]
//   測り方：
//     stamina＝1頭のスタミナを動かして適距離をずらす（初めの形。スタミナが余力に直接入る分が混ざる）。
//     opt    ＝スタミナは6つ目の引数（既定50）に固定し、適距離だけを動かす（`abilities.optOverride`＝`sim/stamina.js`の計測用の口）。⭐決定⑱の数はこれ。
//              脚質ごと（逃げ・先行／差し・追込）の落ち方と、残り600mの地点の順位・上がり3ハロンの動きも出す。
//     inband ＝適距離をレースの距離ちょうどに固定したまま、スタミナを1→100、柔軟性をG→S+に変えた時の着順の動き（決定⑰の2。目安はほぼ0）。
//     edge   ＝柔軟性ごと（G・C・S+）に、適距離の帯（画面に出る帯＝距離適性0.9）の端ちょうどまで外した時の落ち方（帯の内の一番悪い所）。
//     plan   ＝短い側に外れた1頭の作戦（`plan.strategies`）を逃げ・先行・差し・追込に固定して走らせる（段7の7-4の2回り目・決定⑲）。
//              作戦ごとに、適距離ちょうどの時の着順・外れた時の着順・落ち方・残り600mの地点の順位・上がり3ハロンを出す。
//              「前に付けると落ち方は小さいが、別の損がある」になっているか（＝作戦がプレイヤーの判断になるか）を見る。スタミナは`opt`と同じく固定。
//   環境変数`SIM_ENGINE`（v1｜v2）・`SIM_REDRAW`は`measure-ability-axes.mjs`と同じ。
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { createInitialRoster } from "../src/domain/career.js";
import { deriveFavoredStrategy } from "../src/domain/strategy.js";
import { streamRandom, RNG_STREAMS } from "../src/core/rng.js";
import { canRaceOnSurface } from "../src/data/surfaceAptitude.js";
import { optimalDistance, aptitudeWidth } from "../src/sim/stamina.js";
import { useSimEngineFromEnv, REDRAW } from "./sim-engine.mjs";

useSimEngineFromEnv();

const RACES = Number(process.argv[2] ?? 300);
const DISTANCES = (process.argv[3] ?? "1200,1600,2000,2400").split(",").map(Number);
const FLEX = process.argv[4] ?? "G";
const SURFACE = process.argv[5] ?? "turf";
const MODE = process.argv[6] ?? "stamina";
const STAMINA = Number(process.argv[7] ?? 50);
const COURSE_ID = process.argv[8] || undefined;
const OFFSETS = [-1000, -500, 0, 500, 1000];
const FIELD_SIZE = 12;
// 帯の端＝距離適性0.9になる外れ幅÷幅（`sim/stamina.js`の`APT_X90`と同じ式）と、短い側の幅の倍率（`APT_UNDER_SCALE`）。
const X90 = Math.sqrt((1 / 0.9 - 1) / 0.5);
const UNDER_SCALE = 1.2;

const roster = createInitialRoster("axes");
const pool = roster.horses.filter((h) => canRaceOnSurface(h.surfaceAptitude, SURFACE)).slice(0, 600);
const jockeys = roster.npcJockeys;
const surfaceName = SURFACE === "dirt" ? "ダ" : "芝";

/** 適距離がちょうど`opt`mになるスタミナ（1〜100）。取れない時はnull。 */
function staminaFor(opt) {
  const s = (opt - 1100) / 20;
  if (s < 0 || s > 100) return null;
  const v = Math.max(1, Math.round(s));
  return optimalDistance({ abilities: { stamina: v } }) === opt ? v : null;
}

function newAcc() {
  return { n: 0, sum: 0, sq: 0, pos: 0, at600: 0, last3: 0 };
}
function add(a, d, p, extra) {
  a.n += 1;
  a.sum += d;
  a.sq += d * d;
  a.pos += p;
  if (extra) {
    a.at600 += extra.at600;
    a.last3 += extra.last3;
  }
}
function line(a) {
  if (a.n === 0) return "0本";
  const mean = a.sum / a.n;
  const se = Math.sqrt(Math.max(0, a.sq / a.n - mean * mean) / Math.max(1, a.n - 1));
  return `${mean >= 0 ? "+" : ""}${mean.toFixed(2)}着 ±${se.toFixed(2)}`;
}

/** 1頭の能力を差し替えて走らせ、その馬の着順・残り600mの地点の順位・上がり3ハロン(秒)を返す。 */
function runWith(entries, plan, target, ab, D, r) {
  const patched = entries.map((e, i) => (i === target ? { ...e, horse: { ...e.horse, abilities: ab } } : e));
  const sim = runRaceSim({ seed: "fit", raceKey: `fit-${D}-r${r}${REDRAW}`, courseId: COURSE_ID, distance: D, surface: SURFACE, condition: "good", entries: patched, plan });
  const pos = sim.order.indexOf(target) + 1;
  const num = entries[target].num;
  const t600 = sim.timeAtDistanceOf(num, D - 600);
  let at600 = 1;
  if (t600 != null) for (const e of entries) if (e.num !== num && sim.distanceOf(e.num, t600) > D - 600) at600 += 1;
  return { pos, at600, last3: t600 == null ? 0 : sim.finishTime[target] - t600 };
}

function fieldOf(D, r) {
  const rand01 = streamRandom("fit", RNG_STREAMS.SIM, `pick${REDRAW}`, D, SURFACE, r);
  const field = [];
  let guard = 0;
  while (field.length < FIELD_SIZE && guard++ < 400) {
    const h = pool[Math.floor(rand01() * pool.length)];
    if (!field.some((x) => x.id === h.id)) field.push(h);
  }
  if (field.length < FIELD_SIZE) return null;
  const entries = field.map((h, i) => ({ num: i + 1, horse: h, jockey: jockeys[Math.floor(rand01() * jockeys.length)] }));
  const plan = buildPlan(entries, (e) => deriveFavoredStrategy(e.horse), null);
  const target = Math.floor(rand01() * FIELD_SIZE);
  return { entries, plan, target };
}

const head = (D) => `${surfaceName}${D}m・良・${FIELD_SIZE}頭立て・${RACES}レース${COURSE_ID ? `・${COURSE_ID}` : ""}${REDRAW ? `・引き${REDRAW}` : ""}`;

for (const D of DISTANCES) {
  if (MODE === "inband") {
    // 適距離はレースの距離ちょうどに固定。スタミナ1→100（柔軟性は引数）と、柔軟性G→S+（スタミナは引数）。正＝上げると着順が良くなる。
    const sta = newAcc();
    const flex = newAcc();
    for (let r = 0; r < RACES; r += 1) {
      const f = fieldOf(D, r);
      if (!f) continue;
      const base = { ...f.entries[f.target].horse.abilities, optOverride: D };
      const fl = FLEX === "own" ? base.flexibility : FLEX;
      const lo = runWith(f.entries, f.plan, f.target, { ...base, flexibility: fl, stamina: 1 }, D, r).pos;
      const hi = runWith(f.entries, f.plan, f.target, { ...base, flexibility: fl, stamina: 100 }, D, r).pos;
      add(sta, lo - hi, hi);
      const g = runWith(f.entries, f.plan, f.target, { ...base, stamina: STAMINA, flexibility: "G" }, D, r).pos;
      const s = runWith(f.entries, f.plan, f.target, { ...base, stamina: STAMINA, flexibility: "S+" }, D, r).pos;
      add(flex, g - s, s);
    }
    console.log(`${head(D)}・適距離は${D}mに固定`);
    console.log(`  スタミナ1→100（柔軟性${FLEX}）：着順が${line(sta)}上がる`);
    console.log(`  柔軟性G→S+（スタミナ${STAMINA}）：着順が${line(flex)}上がる`);
    continue;
  }
  if (MODE === "edge") {
    // 柔軟性ごとに、帯の端ちょうど（距離適性0.9）まで外した時の落ち方。
    const flexes = ["G", "C", "S+"];
    const acc = new Map(flexes.flatMap((fl) => [[`${fl}:long`, newAcc()], [`${fl}:short`, newAcc()]]));
    for (let r = 0; r < RACES; r += 1) {
      const f = fieldOf(D, r);
      if (!f) continue;
      for (const fl of flexes) {
        const ab0 = { ...f.entries[f.target].horse.abilities, stamina: STAMINA, flexibility: fl };
        const width = aptitudeWidth({ abilities: ab0 });
        const base = runWith(f.entries, f.plan, f.target, { ...ab0, optOverride: D }, D, r).pos;
        const long = runWith(f.entries, f.plan, f.target, { ...ab0, optOverride: D - X90 * width }, D, r).pos;
        const short = runWith(f.entries, f.plan, f.target, { ...ab0, optOverride: D + X90 * UNDER_SCALE * width }, D, r).pos;
        add(acc.get(`${fl}:long`), long - base, long);
        add(acc.get(`${fl}:short`), short - base, short);
      }
    }
    console.log(`${head(D)}・スタミナ${STAMINA}・適距離の帯の端ちょうどまで外した時（ちょうどの時より）`);
    for (const fl of flexes) {
      const width = aptitudeWidth({ abilities: { flexibility: fl, stamina: STAMINA, speed: 50, sharpness: "G", grit: "G", wisdom: "G", health: "G", power: "G", mentalStrength: "G" } });
      console.log(`  柔軟性${fl}：長い側の端（${Math.round(X90 * width)}m外れ）${line(acc.get(`${fl}:long`))}・短い側の端（${Math.round(X90 * UNDER_SCALE * width)}m外れ）${line(acc.get(`${fl}:short`))}`);
    }
    continue;
  }
  if (MODE === "plan") {
    // 1頭の作戦を4つに固定して、ずれ0・短い側500m・1000mで走らせる。同じレースの乱数・同じ相手（作戦を変えるとレースの傾向は変わる）。
    const STRATS = [["nige", "逃げ"], ["senko", "先行"], ["sashi", "差し"], ["oikomi", "追込"]];
    const OFFS = [0, 500, 1000];
    const cell = new Map(STRATS.flatMap(([k]) => OFFS.map((o) => [`${k}:${o}`, { n: 0, pos: 0, at600: 0, last3: 0, d: 0, dsq: 0, win: 0, top3: 0 }])));
    // 作戦どうしの対の差（差し・追込の平均−逃げ・先行の平均。正＝前に付けたほうが着順が良い）。
    const pair = new Map(OFFS.map((o) => [o, newAcc()]));
    // 同じ差を、その馬の元の作戦（馬の能力から決まる作戦。`deriveFavoredStrategy`）が前（逃げ・先行）か後ろ（差し・追込）かで分けたもの。
    const pairOwn = new Map(OFFS.flatMap((o) => [[`${o}:front`, newAcc()], [`${o}:back`, newAcc()]]));
    // 落ち方の対の差（差し・追込の落ち方の平均−逃げ・先行の落ち方の平均）。
    const dropPair = new Map(OFFS.filter((o) => o > 0).map((o) => [o, newAcc()]));
    // その本で一番着順が良かった作戦の数（同じ着順は割って数える）。
    const best = new Map(OFFS.map((o) => [o, Object.fromEntries(STRATS.map(([k]) => [k, 0]))]));
    let races = 0;
    for (let r = 0; r < RACES; r += 1) {
      const f = fieldOf(D, r);
      if (!f) continue;
      races += 1;
      const num = f.entries[f.target].num;
      const own = f.plan.strategies[num] === "nige" || f.plan.strategies[num] === "senko" ? "front" : "back";
      const res = {};
      for (const [k] of STRATS) {
        const plan = { ...f.plan, strategies: { ...f.plan.strategies, [num]: k } };
        for (const o of OFFS) {
          const ab = { ...f.entries[f.target].horse.abilities, stamina: STAMINA, optOverride: D + o };
          if (FLEX !== "own") ab.flexibility = FLEX;
          res[`${k}:${o}`] = runWith(f.entries, plan, f.target, ab, D, r);
        }
      }
      for (const [k] of STRATS) {
        for (const o of OFFS) {
          const c = cell.get(`${k}:${o}`);
          const x = res[`${k}:${o}`];
          const d = x.pos - res[`${k}:0`].pos;
          c.n += 1;
          c.pos += x.pos;
          c.at600 += x.at600;
          c.last3 += x.last3;
          c.d += d;
          c.dsq += d * d;
          if (x.pos === 1) c.win += 1;
          if (x.pos <= 3) c.top3 += 1;
        }
      }
      for (const o of OFFS) {
        const front = (res[`nige:${o}`].pos + res[`senko:${o}`].pos) / 2;
        const back = (res[`sashi:${o}`].pos + res[`oikomi:${o}`].pos) / 2;
        add(pair.get(o), back - front, 0);
        add(pairOwn.get(`${o}:${own}`), back - front, 0);
        if (o > 0) {
          const front0 = (res["nige:0"].pos + res["senko:0"].pos) / 2;
          const back0 = (res["sashi:0"].pos + res["oikomi:0"].pos) / 2;
          add(dropPair.get(o), back - back0 - (front - front0), 0);
        }
        const top = Math.min(...STRATS.map(([k]) => res[`${k}:${o}`].pos));
        const tied = STRATS.filter(([k]) => res[`${k}:${o}`].pos === top);
        for (const [k] of tied) best.get(o)[k] += 1 / tied.length;
      }
    }
    console.log(`${head(D)}・柔軟性${FLEX}・スタミナ${STAMINA}固定・1頭の作戦を固定（同じレース・同じ相手）`);
    for (const o of OFFS) {
      console.log(`  適距離${D + o}m（${o === 0 ? "ちょうど" : `レースが短い ${o}m`}）`);
      for (const [k, name] of STRATS) {
        const c = cell.get(`${k}:${o}`);
        const mean = c.d / c.n;
        const se = Math.sqrt(Math.max(0, c.dsq / c.n - mean * mean) / Math.max(1, c.n - 1));
        const drop = o === 0 ? "" : `・ちょうどより${mean >= 0 ? "+" : ""}${mean.toFixed(2)}着 ±${se.toFixed(2)}`;
        console.log(`    ${name}：平均${(c.pos / c.n).toFixed(2)}着${drop}・勝率${((c.win / c.n) * 100).toFixed(1)}%・3着内${((c.top3 / c.n) * 100).toFixed(1)}%・残り600mの順位${(c.at600 / c.n).toFixed(2)}・上がり3ハロン${(c.last3 / c.n).toFixed(2)}秒・4つの作戦で一番良かった本${((best.get(o)[k] / races) * 100).toFixed(0)}%`);
      }
      console.log(`    差し・追込の平均−逃げ・先行の平均（正＝前に付けたほうが着順が良い）：${line(pair.get(o))}${o > 0 ? `／落ち方の差（差し・追込−逃げ・先行）：${line(dropPair.get(o))}` : ""}`);
      const pf = pairOwn.get(`${o}:front`);
      const pb = pairOwn.get(`${o}:back`);
      console.log(`      同じ差を元の作戦で分ける：元が逃げ・先行の馬（${pf.n}本）${line(pf)}・元が差し・追込の馬（${pb.n}本）${line(pb)}`);
    }
    continue;
  }
  const byOpt = MODE === "opt";
  const valid = OFFSETS.filter((o) => (byOpt ? D + o >= 600 : staminaFor(D + o) != null));
  if (!valid.includes(0)) {
    console.log(`${surfaceName}${D}m：適距離${D}mの馬を作れないので飛ばす`);
    continue;
  }
  const GROUPS = ["all", "front", "back"];
  const acc = new Map(valid.flatMap((o) => GROUPS.map((g) => [`${o}:${g}`, newAcc()])));
  for (let r = 0; r < RACES; r += 1) {
    const f = fieldOf(D, r);
    if (!f) continue;
    const strategy = f.plan.strategies[f.entries[f.target].num];
    const group = strategy === "nige" || strategy === "senko" ? "front" : "back";
    const resAt = (o) => {
      const ab = byOpt
        ? { ...f.entries[f.target].horse.abilities, stamina: STAMINA, optOverride: D + o }
        : { ...f.entries[f.target].horse.abilities, stamina: staminaFor(D + o) };
      if (FLEX !== "own") ab.flexibility = FLEX;
      return runWith(f.entries, f.plan, f.target, ab, D, r);
    };
    const base = resAt(0);
    for (const o of valid) {
      const res = o === 0 ? base : resAt(o);
      const d = res.pos - base.pos; // 正＝適距離ちょうどの時より着順が悪い
      const extra = { at600: res.at600 - base.at600, last3: res.last3 - base.last3 };
      add(acc.get(`${o}:all`), d, res.pos, extra);
      add(acc.get(`${o}:${group}`), d, res.pos, extra);
    }
  }
  console.log(`${head(D)}・柔軟性${FLEX}${byOpt ? `・スタミナ${STAMINA}固定で適距離だけ動かす` : ""}`);
  for (const o of valid) {
    const a = acc.get(`${o}:all`);
    const side = o < 0 ? "レースが長い" : o > 0 ? "レースが短い" : "ちょうど";
    let text = `  適距離${D + o}m（${side}${o === 0 ? "" : ` ${Math.abs(o)}m`}）：平均${(a.pos / a.n).toFixed(2)}着・ちょうどより${line(a)}`;
    if (byOpt && o !== 0) {
      const fr = acc.get(`${o}:front`);
      const bk = acc.get(`${o}:back`);
      text += `｜逃げ・先行（${fr.n}本）${line(fr)}・差し・追込（${bk.n}本）${line(bk)}｜残り600mの順位${a.at600 / a.n >= 0 ? "+" : ""}${(a.at600 / a.n).toFixed(2)}・上がり3ハロン${a.last3 / a.n >= 0 ? "+" : ""}${(a.last3 / a.n).toFixed(2)}秒`;
    }
    console.log(text);
  }
}

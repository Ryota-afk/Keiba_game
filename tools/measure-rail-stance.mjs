// 荒れた内を「突く／避ける」の得と損（目安③。`arch/race-sim-v2-tuning.md`§8-2・§8-3③・`arch/race-sim-v2-judgment.md`§5-5）。v2だけ。
// 同じレースの同じ馬の、荒れた内の構え（`railStance`）だけを"take"（突く）／"avoid"（避ける）に替えて走らせ直す。ほかの馬の構えは替えない。
// ⭐構えは世界が渡す（V4の前半・`domain/stance.js`の`npcRailStanceFor`・`devlog/wave26.md`§4）。入力の馬が`railStance`を持っていればそのまま使う。
//   持っていない入力（世界が渡す前に作った写し）は、同じ決め方（乱数＜`RAIL_TAKE_K`×度胸/100なら「突く」。騎手が渡らなければ度胸50）を
//   道具の中で当てる（`measure-pack.mjs`と同じ乱数の鍵）。どちらを使ったかは出力の頭に出す。
//   環境変数`RAIL_STANCE=tool`：持っていても道具の中で当て直す（世界が渡す前の数を出し直す時）。`RAIL_TAKE_K`：道具の中で当てる時の係数。
//   `RAIL_STANCE_KEY`：道具の中で当てる時の乱数の鍵（どの馬が突くかの引きを替えて、数の揺れを見る時）。
// 見本は3つ：
//   ①世界の芝のレースのうち、柵沿いの傷みが0.5以上の日（傷みは世界のまま）。1レースにつき`馬の数`頭を替える
//   ②プレイヤーの鞍のうち同じ条件のもの（替えるのはプレイヤーの馬だけ）
//   ③世界の芝のレース全部を、傷みの帯だけ「柵沿い1.0」に差し替えたもの（傷み1.0の日）
// 馬場の項の大きさ（`WEAR_COST`）ごとに同じ見本を走らせる。0＝「外へ出すことの損B」を測る（避けた側のゴールでの遅れ）。
// 出すもの（見本×大きさごと）：
//   替えた馬の1着率・3着内率（突く／避ける／差。差の±は対の差の標準誤差）・着順の平均とばらつき（標準偏差）と、ばらつきの差（±はレースを引き直した誤差）・
//   ゴールでの差(m)＝（避けた時のタイム−突いた時のタイム）×その馬の平均の速さ（正＝突くほうが得）・
//   そのうち直線の入口からゴールまでに付いた差(m)・直線の長さ／傷み／パワーごとの差・最後の直線で手綱を引いた回数と詰まり始めた回数・
//   NPCの構えの割合・残り300mと残り100mで柵から3.1mより外にいた割合（構えごと。「避ける」は内の択を選ばなかった馬だけの数も）・
//   構えごとの勝率÷期待・傷み0の日との勝ちタイムの差。
// 使い方： node tools/measure-rail-stance.mjs [大きさ=0,default] [馬の数=4] [世界の週=26] [世界の種の数=2] [プレイヤーの種の始まり=1] [種の数=10] [見本=123]
//   環境変数`SIM_INPUTS_CACHE`（世界の入力。`measure-fouls.mjs`と同じファイル）・`FS_CACHE_DIR`（プレイヤーの鞍。`measure-force-stance.mjs`と同じ）。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { runRaceSim } from "../src/sim/index.js";
import { streamRandom } from "../src/core/rng.js";
import { wearAtLane } from "../src/data/turfRail.js";
import { gradeNorm } from "../src/sim/stamina.js";
import { WEAR_COST } from "../src/sim/v2/constants.js";
import { SITUATION_CHOICES } from "../src/data/judgmentSituations.js";
import { RAIL_TAKE_K as WORLD_RAIL_TAKE_K } from "../src/domain/stance.js";
import { collectWorldInputs, collectPlayerRides } from "./sim-inputs.mjs";

const COSTS = (process.argv[2] ?? "0,default").split(",").map((c) => (c === "default" ? undefined : Number(c)));
const PER_RACE = Number(process.argv[3] ?? 4);
const WEEKS = Number(process.argv[4] ?? 26);
const SEEDS = Number(process.argv[5] ?? 2);
const P_FROM = Number(process.argv[6] ?? 1);
const P_COUNT = Number(process.argv[7] ?? 10);
const SETS = process.argv[8] ?? "123";
const RAIL_TAKE_K = Number(process.env.RAIL_TAKE_K ?? WORLD_RAIL_TAKE_K); // 道具の中で当てる時の係数（既定は世界と同じ値）
const FROM_WORLD = process.env.RAIL_STANCE !== "tool";
const given = { world: 0, tool: 0 };
const TOOL_KEY = process.env.RAIL_STANCE_KEY ?? "pack-stance"; // 道具の中で当てる時の乱数の鍵（替えると、どの馬が突くかの引きだけが替わる）
const WEAR_MIN = 0.5;
const WEAR_ONE = [{ from: 0, amount: 1 }];
const CLEAR_X = 3.1; // 傷み1.0の日に傷みが0.3を下回る所
const CLEAR_NEAR_X = 3.0;
/** 内の択（`rail`・`inside`）：状況ごとの択のid。直線のカードで選んだ馬は「突く」と同じ扱いになる（設計書§5-5）。 */
const isInnerPick = (card) => !!card && (SITUATION_CHOICES[card.situation] ?? []).some((c) => c.id === card.id && (c.lane === "rail" || c.lane === "inside"));

/** 荒れた内の構え：世界が渡した構えをそのまま使う。持っていない馬には道具の中で当てる（設計書§5-5のNPCの決め方）。 */
function withRailStance(input) {
  return {
    ...input,
    engine: "v2",
    entries: input.entries.map((e) => {
      if (FROM_WORLD && (e.railStance === "take" || e.railStance === "avoid")) { given.world += 1; return e; }
      given.tool += 1;
      const courage = typeof e.jockey?.courage === "number" ? e.jockey.courage : 50;
      const u = streamRandom(input.seed, TOOL_KEY, input.raceKey, e.num)();
      return { ...e, railStance: u < (RAIL_TAKE_K * courage) / 100 ? "take" : "avoid" };
    }),
  };
}

const railWearOf = (input) => wearAtLane(input.turfWearBands ?? (input.turfWear ? [{ from: 0, amount: input.turfWear }] : []), 0);

/** 替える馬（1レース`count`頭・種で決まる並び）。 */
function targetsOf(input, count) {
  const idx = input.entries.map((_, i) => i);
  const rnd = streamRandom(input.seed, "rail-target", input.raceKey);
  for (let i = idx.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, count);
}

function rideOf(input, i, railStance, wearCost) {
  const entries = input.entries.map((e, k) => (k === i ? { ...e, railStance } : e));
  const sim = runRaceSim({ ...input, entries, wearCost });
  const num = entries[i].num;
  const fsFrom = input.distance - sim.course.finalStraight;
  const tEntry = sim.timeAtDistanceOf(num, fsFrom);
  const card = (sim.cardChoices ?? []).find((c) => c.num === num && c.phase === "stretch");
  return {
    pos: (sim.officialOrder ?? sim.order).indexOf(i) + 1,
    time: sim.finishTime[i],
    inStretch: sim.finishTime[i] - tEntry,
    checks: sim.stretchChecks[i],
    blockStarts: sim.stretchBlockStarts?.[i] ?? 0,
    straight: sim.course.finalStraight,
    inner: isInnerPick(card),
    cardId: card?.id ?? null,
  };
}

const blank = () => ({ n: 0, winT: 0, winA: 0, top3T: 0, top3A: 0, dWin: [], dTop3: [], posT: [], posA: [], gap: [], gapStr: [], checksT: 0, checksA: 0, blkT: 0, blkA: 0, changed: 0, race: [] });
function add(acc, t, a, v, race) {
  acc.n += 1;
  acc.race.push(race);
  acc.winT += t.pos === 1; acc.winA += a.pos === 1; acc.top3T += t.pos <= 3; acc.top3A += a.pos <= 3;
  acc.dWin.push((t.pos === 1) - (a.pos === 1));
  acc.dTop3.push((t.pos <= 3) - (a.pos <= 3));
  acc.posT.push(t.pos); acc.posA.push(a.pos);
  acc.gap.push((a.time - t.time) * v);
  acc.gapStr.push((a.inStretch - t.inStretch) * v);
  acc.checksT += t.checks; acc.checksA += a.checks; acc.blkT += t.blockStarts; acc.blkA += a.blockStarts;
  if (t.pos !== a.pos) acc.changed += 1;
}
const mean = (xs) => (xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : NaN);
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((p, q) => p + (q - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
const se = (xs) => sd(xs) / Math.sqrt(Math.max(1, xs.length));
/**
 * 着順のばらつきの差（突く−避ける）と、その誤差。誤差はレースごとにまとめて引き直した標準偏差（同じレースの鞍は一緒に動くので、鞍ではなくレースを引き直す。300回）。
 */
function sdDiff(acc) {
  const byRace = new Map();
  acc.race.forEach((r, k) => { if (!byRace.has(r)) byRace.set(r, []); byRace.get(r).push(k); });
  const groups = [...byRace.values()];
  const rnd = streamRandom("rail-stance", "boot", String(acc.n));
  const ds = [];
  for (let b = 0; b < 300; b += 1) {
    const pt = [];
    const pa = [];
    for (let g = 0; g < groups.length; g += 1) {
      for (const k of groups[Math.floor(rnd() * groups.length)]) { pt.push(acc.posT[k]); pa.push(acc.posA[k]); }
    }
    ds.push(sd(pt) - sd(pa));
  }
  return { diff: sd(acc.posT) - sd(acc.posA), err: sd(ds) };
}
const sg = (x, d = 2) => (Number.isNaN(x) ? "—" : (x >= 0 ? "+" : "") + x.toFixed(d));
const pct = (a, b) => (b > 0 ? ((100 * a) / b).toFixed(1) : "—");

function line(name, acc) {
  if (acc.n === 0) return `  ${name}：0鞍`;
  return `  ${name}：${acc.n}鞍｜1着 突く${pct(acc.winT, acc.n)}%・避ける${pct(acc.winA, acc.n)}%・差${sg(100 * mean(acc.dWin))}±${(100 * se(acc.dWin)).toFixed(2)}`
    + `｜3着内 突く${pct(acc.top3T, acc.n)}%・避ける${pct(acc.top3A, acc.n)}%・差${sg(100 * mean(acc.dTop3))}±${(100 * se(acc.dTop3)).toFixed(2)}`
    + `｜着順 突く${mean(acc.posT).toFixed(2)}（ばらつき${sd(acc.posT).toFixed(3)}）・避ける${mean(acc.posA).toFixed(2)}（ばらつき${sd(acc.posA).toFixed(3)}）・ばらつきの差${sg(sdDiff(acc).diff, 3)}±${sdDiff(acc).err.toFixed(3)}`
    + `｜ゴールでの差 ${sg(mean(acc.gap))}±${se(acc.gap).toFixed(2)}m（ばらつき${sd(acc.gap).toFixed(2)}）・うち直線の中 ${sg(mean(acc.gapStr))}±${se(acc.gapStr).toFixed(2)}m`
    + `｜直線で手綱を引いた回数 突く${(acc.checksT / acc.n).toFixed(3)}・避ける${(acc.checksA / acc.n).toFixed(3)}／詰まり始めた回数 突く${(acc.blkT / acc.n).toFixed(2)}・避ける${(acc.blkA / acc.n).toFixed(2)}｜着順が変わった${pct(acc.changed, acc.n)}%`;
}

/** 見本1つ×大きさ1つ。`races`＝[{input, targets:number[]}]（`input`は構えを当てた後）。 */
function runSet(label, races, wearCost) {
  const all = blank();
  const by = { straight: {}, wear: {}, power: {}, stance: {}, strategy: {} };
  const bucket = (group, key) => (by[group][key] ??= blank());
  // NPCの様子（替える前の走り）
  const npc = { n: 0, take: 0, out300: { take: [0, 0], avoid: [0, 0], avoidFree: [0, 0], avoidFreeNear: [0, 0] }, out100: { take: [0, 0], avoid: [0, 0], avoidFree: [0, 0], avoidFreeNear: [0, 0] },
    in300: 0, in300All: 0, out300ByStraight: {}, win: { take: 0, avoid: 0 }, exp: { take: 0, avoid: 0 }, slow: [], innerPick: { take: [0, 0], avoid: [0, 0] } };
  const t0 = performance.now();
  let raceNo = 0;
  for (const { input, targets } of races) {
    const base = runRaceSim({ ...input, wearCost });
    const clean = runRaceSim({ ...input, turfWearBands: [], turfWear: 0, wearCost });
    npc.slow.push(Math.min(...base.finishTime) / Math.min(...clean.finishTime) - 1);
    const winner = (base.officialOrder ?? base.order)[0];
    const nEntries = input.entries.length;
    input.entries.forEach((e, i) => {
      const st = e.railStance;
      npc.n += 1;
      if (st === "take") npc.take += 1;
      npc.exp[st] += 1 / nEntries;
      if (i === winner) npc.win[st] += 1;
      const card = (base.cardChoices ?? []).find((c) => c.num === e.num && c.phase === "stretch");
      const inner = isInnerPick(card);
      npc.innerPick[st][0] += 1;
      if (inner) npc.innerPick[st][1] += 1;
      for (const [rest, o] of [[300, npc.out300], [100, npc.out100]]) {
        if (base.course.finalStraight < rest) continue;
        const tt = base.timeAtDistanceOf(e.num, input.distance - rest);
        if (tt == null) continue;
        const out = base.lateralOf(e.num, tt) > CLEAR_X;
        o[st][0] += 1; if (out) o[st][1] += 1;
        if (st === "avoid" && !inner) {
          o.avoidFree[0] += 1; if (out) o.avoidFree[1] += 1;
          // 持ち出す先（傷みが0.3を下回る一番内＝柵から約3.08m）に寄り切らず3.0〜3.1mを走る馬がいるので、3.0mでも数える。
          o.avoidFreeNear[0] += 1; if (base.lateralOf(e.num, tt) > CLEAR_NEAR_X) o.avoidFreeNear[1] += 1;
          if (rest === 300) {
            const fs = base.course.finalStraight;
            const b = (npc.out300ByStraight[fs < 330 ? "300〜330m" : fs < 420 ? "330〜420m" : "420m以上"] ??= [0, 0]);
            b[0] += 1; if (out) b[1] += 1;
          }
        }
        if (rest === 300) { npc.in300All += 1; if (!out) npc.in300 += 1; }
      }
    });
    const wear = railWearOf(input);
    raceNo += 1;
    for (const i of targets) {
      const t = rideOf(input, i, "take", wearCost);
      const a = rideOf(input, i, "avoid", wearCost);
      const v = input.distance / t.time;
      add(all, t, a, v, raceNo);
      add(bucket("straight", t.straight < 330 ? "330m未満" : t.straight < 420 ? "330〜420m" : "420m以上"), t, a, v, raceNo);
      add(bucket("wear", wear < 0.75 ? "傷み0.5〜0.75" : "傷み0.75〜1.0"), t, a, v, raceNo);
      const power = gradeNorm(input.entries[i].horse.abilities.power);
      add(bucket("power", power < 0.4 ? "パワー低（0.4未満）" : power < 0.6 ? "パワー中" : "パワー高（0.6以上）"), t, a, v, raceNo);
      add(bucket("stance", a.inner ? "避ける構えで内の択を選んだ鞍" : "避ける構えで内の択を選ばなかった鞍"), t, a, v, raceNo);
      add(bucket("strategy", input.plan.strategies[input.entries[i].num] ?? "senko"), t, a, v, raceNo);
    }
  }
  const costLabel = wearCost == null ? `既定（${WEAR_COST}）` : String(wearCost);
  console.log(`\n===== ${label}｜馬場の項の大きさ ${costLabel}｜${races.length}本（${((performance.now() - t0) / 1000).toFixed(0)}秒） =====`);
  console.log(line("全部", all));
  for (const group of ["straight", "wear", "power", "stance", "strategy"]) {
    for (const key of Object.keys(by[group]).sort()) console.log(line(key, by[group][key]));
  }
  const o = (x) => `${pct(x[1], x[0])}%（${x[0]}頭）`;
  console.log(`  NPCの構え：突く ${pct(npc.take, npc.n)}%（${npc.n}頭）｜直線のカードで内の択を選んだ割合 突く${o(npc.innerPick.take)}・避ける${o(npc.innerPick.avoid)}`);
  console.log(`  残り300mで柵から${CLEAR_X}mより外（直線が300m以上のコースだけ）：突く${o(npc.out300.take)}・避ける${o(npc.out300.avoid)}・避けるのうち内の択を選ばなかった馬${o(npc.out300.avoidFree)}（柵から${CLEAR_NEAR_X}mより外で数えると${pct(npc.out300.avoidFreeNear[1], npc.out300.avoidFreeNear[0])}%）｜柵から${CLEAR_X}mより内にいる馬 ${pct(npc.in300, npc.in300All)}%`);
  console.log(`  残り300mで外（避ける構えで内の択を選ばなかった馬・直線の長さごと）：${Object.keys(npc.out300ByStraight).sort().map((k) => `${k} ${o(npc.out300ByStraight[k])}`).join("・")}`);
  console.log(`  残り100mで同じ：突く${o(npc.out100.take)}・避ける${o(npc.out100.avoid)}・避けるのうち内の択を選ばなかった馬${o(npc.out100.avoidFree)}（柵から${CLEAR_NEAR_X}mより外で数えると${pct(npc.out100.avoidFreeNear[1], npc.out100.avoidFreeNear[0])}%）`);
  console.log(`  構えごとの勝率÷期待：突く ${(npc.win.take / Math.max(1e-9, npc.exp.take)).toFixed(2)}（${npc.win.take}勝）・避ける ${(npc.win.avoid / Math.max(1e-9, npc.exp.avoid)).toFixed(2)}（${npc.win.avoid}勝）`);
  console.log(`  勝ちタイムの遅れ（同じレースの傷み0との差）：平均${sg(100 * mean(npc.slow), 3)}%・一番小さい${sg(100 * Math.min(...npc.slow), 3)}%・一番大きい${sg(100 * Math.max(...npc.slow), 3)}%`);
  return all;
}

// ===== 見本を集める =====
let world = [];
const cache = process.env.SIM_INPUTS_CACHE;
if (cache && existsSync(cache)) world = JSON.parse(readFileSync(cache, "utf8"));
else {
  for (let k = 1; k <= SEEDS; k += 1) world.push(...collectWorldInputs({ seed: `s${k}`, weeks: WEEKS }).played.inputs);
  if (cache) writeFileSync(cache, JSON.stringify(world));
}
const worldTurf = world.filter((input) => input.surface === "turf");
const set1 = worldTurf.filter((input) => railWearOf(input) >= WEAR_MIN).map((raw) => {
  const input = withRailStance(raw);
  return { input, targets: targetsOf(input, PER_RACE) };
});
const set3 = worldTurf.map((raw) => {
  const input = withRailStance({ ...raw, turfWearBands: WEAR_ONE });
  return { input, targets: targetsOf(input, PER_RACE) };
});
const set2 = [];
if (SETS.includes("2")) {
  for (let k = P_FROM; k < P_FROM + P_COUNT; k += 1) {
    for (const { input: raw } of collectPlayerRides(`m${k}`, 1994, 52)) {
      if (raw.surface !== "turf" || railWearOf(raw) < WEAR_MIN) continue;
      const input = withRailStance(raw);
      set2.push({ input, targets: [input.entries.findIndex((e) => e.isSelf)] });
    }
  }
}
const wears = worldTurf.map(railWearOf);
console.log(`世界のレース${world.length}本・うち芝${worldTurf.length}本（柵沿いの傷み 0.3未満 ${wears.filter((w) => w < 0.3).length}本・0.3〜0.5 ${wears.filter((w) => w >= 0.3 && w < 0.5).length}本・0.5〜0.75 ${wears.filter((w) => w >= 0.5 && w < 0.75).length}本・0.75以上 ${wears.filter((w) => w >= 0.75).length}本）`);
console.log(`構えの出どころ：世界が渡した構え ${given.world}頭・道具の中で当てた構え ${given.tool}頭（乱数＜${RAIL_TAKE_K}×度胸/100）｜世界の係数 ${WORLD_RAIL_TAKE_K}｜1レースで替える馬 ${PER_RACE}頭`);
for (const cost of COSTS) {
  if (SETS.includes("1")) runSet("①世界の芝・柵沿いの傷み0.5以上（傷みは世界のまま）", set1, cost);
  if (SETS.includes("2")) runSet(`②プレイヤーの鞍・芝・柵沿いの傷み0.5以上（種m${P_FROM}〜m${P_FROM + P_COUNT - 1}）`, set2, cost);
  if (SETS.includes("3")) runSet("③世界の芝の全部を「柵沿い1.0」に差し替え", set3, cost);
}

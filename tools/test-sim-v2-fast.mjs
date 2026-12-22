// レースの計算v2の「速くする工夫」のテスト（`arch/race-sim-v2-tuning.md`§9・`devlog/wave27.md`§9）。
// 速くする工夫は結果を1つも変えない：①工夫を切っても入れても、全馬の状態が全部の歩（0.1秒ごと）で同じ・結果の全項目も同じ
// ②判断カードの後の計算し直しを節目の写しから始めても、頭から計算し直した結果と同じ ③乱数のキーを2段に分けても同じ生成器。
// 使い方： node --test tools/test-sim-v2-fast.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { runRaceSim, resumeRaceSim, buildPlan } from "../src/sim/index.js";
import { setFastPathsForTools, setStepObserverForTools } from "../src/sim/v2/fast.js";
import { forkCounts } from "../src/sim/v2/fork.js";
import { streamRandom, streamPrefix, streamRandomFrom, RNG_STREAMS } from "../src/core/rng.js";
import { generateHorse } from "../src/domain/horse.js";
import { generateDreamHorse, generateDreamRivals, assignPostPositions } from "../src/domain/dreamDerby.js";

const STRATEGIES = ["nige", "senko", "sashi", "oikomi"];
/** 全部の歩で比べる状態（縦の位置・横の位置・速さ・横の速さ・脚の残り）。 */
const STEP_FIELDS = ["s", "x", "v", "vx", "W"];

/** 世界のレースと同じ形の入力（架空馬・JRAのコースの形）。構え・荒れた内の構え・騎手の度胸・傷みを混ぜる。 */
function inputOf(seed, { size, distance, surface = "turf", courseId, condition = "good", turfWear = 0, selfNum = null, force = false }) {
  const entries = Array.from({ length: size }, (_, i) => ({
    num: i + 1,
    horse: generateHorse(seed, `fast-${i}`),
    isSelf: i + 1 === selfNum,
    railStance: i % 3 === 0 ? "take" : "avoid",
    stance: force && i % 2 === 0 ? "force" : "hold",
    jockey: { courage: (i * 37) % 101 },
  }));
  const plan = buildPlan(entries, (e) => STRATEGIES[e.num % 4], selfNum);
  return { seed, raceKey: `${seed}-race`, distance, surface, courseId, condition, turfWear, entries, plan, engine: "v2" };
}

/** 夢のダービーと同じ形の入力（史実馬18頭・東京芝2400m・プレイヤーの馬は手で選ぶ）。 */
function dreamInput(seed) {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const plan = buildPlan(entries, (e) => e.horse.legStyle ?? "sashi", selfNum);
  plan.manualSelf = true;
  return { seed, raceKey: "dream", distance: 2400, courseId: "tokyo", entries, plan, aptitudeFactors: false, fieldFactor: 1, engine: "v2" };
}

/** 結果の全項目を比べられる形にする（関数の項目は、記録の全部の刻みの全馬の値に直す）。 */
function flat(res) {
  const { distanceOf, lateralOf, speedOf, timeAtDistanceOf, input, course, ...rest } = res;
  const series = [];
  for (const e of input.entries) {
    for (let r = 0; r <= res.lastStep; r += 1) series.push(distanceOf(e.num, r * res.dt), lateralOf(e.num, r * res.dt), speedOf(e.num, r * res.dt));
    series.push(timeAtDistanceOf(e.num, input.distance - 600));
  }
  return { rest, series };
}

/** 1本走らせて、全部の歩の全馬の状態（数のまま・丸めない）と結果を返す。 */
function runWithSteps(input, fast) {
  const steps = [];
  setFastPathsForTools(fast);
  setStepObserverForTools((k, st) => {
    for (const f of STEP_FIELDS) steps.push(...st[f]);
  });
  try {
    return { res: runRaceSim(input), steps: Float64Array.from(steps) };
  } finally {
    setStepObserverForTools(null);
    setFastPathsForTools(true);
  }
}

/** 2つの結果が同じか。⚠️`assert.deepEqual`は使わない：違った時に、何十万個の数を持つ2つの結果を報告の文字にしようとして記憶が足りなくなる（実測）。 */
function sameResult(a, b, message) {
  if (!isDeepStrictEqual(a, b)) assert.fail(message);
}

/** 2つの数の並びが、ビットまで同じか（NaNも同じ場所なら同じ）。違えば最初に違った場所を返す。 */
function firstDiff(a, b) {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i += 1) if (!Object.is(a[i], b[i])) return i;
  return -1;
}

const CASES = [
  ["中山芝2000m・14頭", { size: 14, distance: 2000, courseId: "nakayama" }],
  ["東京芝2400m・18頭・傷み1.0・強引な構えを混ぜる", { size: 18, distance: 2400, courseId: "tokyo", turfWear: 1, force: true }],
  ["東京芝1600m・18頭・強引な構えを混ぜる", { size: 18, distance: 1600, courseId: "tokyo", force: true }],
  ["中山ダ1800m・16頭・不良", { size: 16, distance: 1800, surface: "dirt", courseId: "nakayama", condition: "heavy" }],
  ["京都芝3200m・12頭・傷み0.6", { size: 12, distance: 3200, courseId: "kyoto", turfWear: 0.6 }],
  ["中山芝1200m・16頭・強引な構えを混ぜる", { size: 16, distance: 1200, courseId: "nakayama", force: true }],
  ["新潟芝1000m（直線だけ）・18頭", { size: 18, distance: 1000, courseId: "niigata" }],
  ["小倉芝1200m・5頭", { size: 5, distance: 1200, courseId: "kokura" }],
];

test("速くする工夫を切っても入れても、全馬の状態が全部の歩で同じ・結果の全項目も同じ", () => {
  let forceContacts = 0;
  let overlaps = 0;
  let choices = 0;
  const inputs = [];
  for (const [name, opts] of CASES) for (const r of [1, 2, 3]) inputs.push([`${name}・種${r}`, inputOf(`fast-${opts.courseId}-${opts.distance}-${r}`, opts)]);
  for (const seed of ["fast-d1", "fast-d2"]) inputs.push([`夢のダービー・${seed}`, dreamInput(seed)]);
  for (const [name, input] of inputs) {
    const on = runWithSteps(input, true);
    const off = runWithSteps(input, false);
    const n = input.entries.length;
    const at = firstDiff(on.steps, off.steps);
    const perStep = STEP_FIELDS.length * n;
    assert.equal(at, -1, `${name}：歩${Math.floor(at / perStep) + 1}の${STEP_FIELDS[Math.floor((at % perStep) / n)]}が違う`);
    assert.ok(on.steps.length > 500 * perStep, `${name}：全部の歩を見ている`);
    sameResult(flat(on.res), flat(off.res), `${name}：結果が違う`);
    forceContacts += on.res.forceContacts;
    overlaps += on.res.overlaps.before;
    choices += on.res.cardChoices.length;
  }
  // 工夫の効く所・効かない所の両方を通っていること（体が重なった歩＝総当たりの側・割って出る動き・NPCの択）。
  assert.ok(overlaps > 0, "体が重なった歩を通っている");
  assert.ok(forceContacts > 0, "割って出る動きの押しのけを通っている");
  assert.ok(choices > 100, "NPCの択を通っている");
});

test("計算し直し：節目の写しから始めても、頭から計算し直した結果と全く同じ", () => {
  const before = { ...forkCounts };
  const cases = [];
  for (const seed of ["fork-a", "fork-b", "fork-c", "fork-d"]) cases.push(dreamInput(seed));
  // 手で選ばない馬（規則が選ぶ）・プレイヤーのいないレースでも、計算し直しは頭からと同じ結果になる。
  cases.push(inputOf("fork-world", { size: 16, distance: 2000, courseId: "nakayama", selfNum: 7, force: true, turfWear: 1 }));
  cases.push(inputOf("fork-none", { size: 12, distance: 1600, courseId: "tokyo" }));
  for (const [c, input] of cases.entries()) {
    const base = runRaceSim(input);
    // 道中の択は距離の半分を過ぎてから・直線の択は最後の直線の手前で出る。早すぎる時刻（写しより前）も1つ混ぜる。
    const tMid = base.winnerTime * (c === 1 ? 0.3 : 0.56);
    const tStr = base.winnerTime * 0.84;
    const midPatch = { phase: "mid", aggression: 0.9, lane: "out" };
    const strPatch = { phase: "stretch", early: c % 2 === 0, effect: 2, lane: c % 2 ? "inside" : "force" };
    const mid = resumeRaceSim(base, tMid, midPatch);
    const str = resumeRaceSim(mid, tStr, strPatch);
    // 頭から：工夫を切った計算し直しと、択を足した入力をそのまま走らせたもの。
    // 写しが使えない2つの形：①道中の択を、直線の節目より後の時刻で足す（その馬は規則でもう選んでいる）
    // ②手で選んだ道中の択を、もう1回選び直す（入力の時点で択が入っている）。どちらも頭からの結果と同じでなければならない。
    const againPatch = { phase: "mid", aggression: 0.2, lane: "in" };
    const late = resumeRaceSim(base, tStr, midPatch);
    const again = resumeRaceSim(mid, tMid + 3, againPatch);
    setFastPathsForTools(false);
    let midFull, strFull, lateFull, againFull;
    try {
      midFull = resumeRaceSim(base, tMid, midPatch);
      strFull = resumeRaceSim(midFull, tStr, strPatch);
      lateFull = resumeRaceSim(base, tStr, midPatch);
      againFull = resumeRaceSim(midFull, tMid + 3, againPatch);
    } finally {
      setFastPathsForTools(true);
    }
    const direct = runRaceSim({ ...input, plan: { ...input.plan, moves: [{ ...midPatch, at: tMid }, { ...strPatch, at: tStr }] } });
    sameResult(flat(mid), flat(midFull), `入力${c}：道中の択の後が違う`);
    sameResult(flat(str), flat(strFull), `入力${c}：直線の択の後が違う`);
    sameResult(flat(late), flat(lateFull), `入力${c}：直線の節目より後に足した道中の択が違う`);
    sameResult(flat(again), flat(againFull), `入力${c}：道中の択の選び直しが違う`);
    sameResult(flat(str), flat(direct), `入力${c}：択を足した入力をそのまま走らせた結果と違う`);
    // 同じ結果から2回計算し直しても同じ（写しは使っても減らない）。
    sameResult(flat(resumeRaceSim(base, tMid, midPatch)), flat(mid), `入力${c}：2回目の計算し直しが違う`);
  }
  assert.ok(forkCounts.fromFork - before.fromFork >= 8, `節目の写しから始めた回数 ${forkCounts.fromFork - before.fromFork}`);
  assert.ok(forkCounts.fromStart - before.fromStart >= 1, "写しが使えない時は頭から計算し直している");
});

test("乱数のキーを2段に分けても同じ生成器（streamPrefix→streamRandomFrom）", () => {
  for (const [seed, raceKey, num, slot] of [["s1", "1994-w3-r5", 7, 0], ["dream-x", "dream", 18, 311], [12345, "k", 1, 99999]]) {
    const a = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "v2", "think", num, slot);
    const b = streamRandomFrom(streamPrefix(seed, RNG_STREAMS.SIM, raceKey, "v2", "think", num), slot);
    for (let k = 0; k < 50; k += 1) assert.equal(a(), b());
  }
});

// レースの計算v2の段3（力の層と横の判断）のテスト（`arch/race-sim-v2-tuning.md`§10-2 段3）。
// ①F8の後に体の重なりが残らない（ラチ沿いに押し込まれた組・後ろから追いついた組）②レースの中で重なりが残らない
// ③道中は傷みで並びが変わらない ④傷みの損（馬場の項）⑤最後の直線で「避ける」馬だけが荒れた内から外へ出る。
// 使い方： node --test tools/test-sim-v2-forces.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRaceSim, buildPlan } from "../src/sim/index.js";
import { resolveContacts } from "../src/sim/v2/forces.js";
import { HORSE_LENGTH, SIDE_MIN } from "../src/sim/v2/constants.js";
import { generateHorse } from "../src/domain/horse.js";
import { STRETCH_CARD_BEFORE_METERS } from "../src/data/judgmentSituations.js";
import { generateDreamHorse, generateDreamRivals, assignPostPositions } from "../src/domain/dreamDerby.js";

const STRATEGIES = ["nige", "senko", "sashi", "oikomi"];
const WEAR_ONE = [{ from: 0, amount: 1 }];

/** F8だけを試すための状態（`resolveContacts`が読む項目だけ）。 */
function stateOf(horses) {
  const n = horses.length;
  const st = {
    n,
    s: Float64Array.from(horses, (h) => h.s),
    sOld: Float64Array.from(horses, (h) => h.sOld ?? h.s),
    x: Float64Array.from(horses, (h) => h.x),
    vx: Float64Array.from(horses, (h) => h.vx ?? 0),
    v: Float64Array.from(horses, (h) => h.v ?? 16),
    ord: Array.from({ length: n }, (_, i) => i).sort((a, b) => horses[b].s - horses[a].s || a - b),
  };
  return st;
}
const blankStats = () => ({ contacts: 0, rearContacts: 0, overlapPairSteps: 0, overlapBefore: 0, overlapAfter: 0 });

/** 2頭の体（長さ1馬身×幅`SIDE_MIN`）が重なっているか。 */
function overlapping(st, i, j) {
  return Math.abs(st.s[i] - st.s[j]) < HORSE_LENGTH - 1e-6 && Math.abs(st.x[i] - st.x[j]) < SIDE_MIN - 1e-6;
}

test("F8：ラチ沿いに押し込まれた組も、後ろから追いついた組も、解いた後に重なりが残らない", () => {
  const cases = [
    // 内ラチ沿いに3頭が横に並んで押し込まれた（設計書の「2回くり返す」では重なりが残った組）。
    [{ s: 100, x: 0 }, { s: 100.2, x: 0.3 }, { s: 99.8, x: 0.6 }],
    // 4頭が横の間隔0.5mで並ぶ。
    [{ s: 50, x: 2 }, { s: 50.5, x: 2.5 }, { s: 49.7, x: 3 }, { s: 50.1, x: 3.5 }],
    // 外ラチの側に押し込まれた2頭。
    [{ s: 300, x: 9.9 }, { s: 300, x: 9.6 }],
  ];
  for (const horses of cases) {
    const st = stateOf(horses);
    const stats = blankStats();
    resolveContacts(st, 9.9, stats, horses.map(() => true));
    for (let i = 0; i < st.n; i += 1) {
      assert.ok(st.x[i] >= 0 && st.x[i] <= 9.9, `横の位置 ${st.x[i]}`);
      for (let j = i + 1; j < st.n; j += 1) assert.ok(!overlapping(st, i, j), `馬${i}と馬${j}が重なったまま`);
    }
    assert.ok(stats.overlapBefore > 0);
    assert.equal(stats.overlapAfter, 0);
  }
  // 内ラチに当たる馬は内へ動かさない（外の馬だけが動く）。
  const st = stateOf([{ s: 10, x: 0 }, { s: 10, x: 0.4 }]);
  resolveContacts(st, 9.9, blankStats(), [true, true]);
  assert.equal(st.x[0], 0);
  assert.ok(Math.abs(st.x[1] - SIDE_MIN) < 0.002);
});

test("F8：後ろから真っすぐ追いついた馬は尻の位置まで戻り、前の馬より速くならない（距離は1歩前より後ろへ戻らない）", () => {
  const st = stateOf([
    { s: 200, sOld: 198.4, x: 1.1, v: 15 },
    { s: 198.0, sOld: 195.5, x: 1.2, v: 17 }, // 1歩前は尻から0.1m後ろ・今は0.4m食い込んだ
  ]);
  const stats = blankStats();
  resolveContacts(st, 12, stats, [true, true]);
  assert.equal(stats.rearContacts, 1);
  assert.ok(Math.abs(st.s[1] - (200 - HORSE_LENGTH)) < 1e-6);
  assert.ok(st.s[1] >= 195.5);
  assert.ok(st.v[1] <= st.v[0]);
  assert.equal(stats.overlapAfter, 0);
});

/** 世界のレースと同じ形の入力（架空馬）。 */
function worldLike(seed, { size = 16, distance = 2000, courseId = "nakayama" } = {}) {
  const entries = Array.from({ length: size }, (_, k) => ({ num: k + 1, horse: generateHorse(seed, `f-${k + 1}`) }));
  const plan = buildPlan(entries, (e) => STRATEGIES[e.num % 4], null);
  return { seed, raceKey: `${seed}-race`, distance, surface: "turf", courseId, entries, plan };
}

/** 夢のダービーと同じ形の入力。 */
function dreamInput(seed) {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const plan = buildPlan(entries, (e) => e.horse.legStyle ?? "sashi", selfNum);
  plan.manualSelf = true;
  return { seed, raceKey: "dream", distance: 2400, surface: "turf", courseId: "tokyo", entries, plan, aptitudeFactors: false, fieldFactor: 1 };
}

test("レースの中：F8の後に重なりが残らない・解く前の重なりと接触はまれ", () => {
  let pairSteps = 0;
  let before = 0;
  let contacts = 0;
  let rear = 0;
  const inputs = [dreamInput("ov-d1"), dreamInput("ov-d2"), worldLike("ov-w1"), worldLike("ov-w2", { size: 18, distance: 1600, courseId: "tokyo" }),
    worldLike("ov-w3", { size: 12, distance: 1200, courseId: "kokura" })];
  for (const input of inputs) {
    for (const turfWearBands of [[], WEAR_ONE]) {
      const sim = runRaceSim({ ...input, turfWearBands, engine: "v2" });
      assert.equal(sim.overlaps.after, 0);
      pairSteps += sim.overlaps.pairSteps;
      before += sim.overlaps.before;
      contacts += sim.contacts;
      rear += sim.rearContacts;
    }
  }
  const runs = inputs.length * 2;
  assert.ok(before / pairSteps <= 0.001, `解く前の重なり ${before}/${pairSteps}`);
  assert.ok(contacts / runs <= 0.5, `接触 ${contacts}/${runs}本`);
  assert.ok(rear / runs <= 0.5, `前後の歯止め ${rear}/${runs}本`);
});

test("道中は傷みで並びが変わらない：横の判断は傷みを見ない（馬場の項を0にすると、直線のカードの手前まで全馬の位置が同じ）", () => {
  for (const input of [dreamInput("wear-d"), worldLike("wear-w", { size: 14 })]) {
    // ⭐馬場の項（`WEAR_COST`）を0にして比べる：残るのは騎手の判断の違いだけ。直線のカード（直線の入口の250m手前）からは、
    // 「避ける」構えの馬の択の点数が傷みを見るので、比べるのはその手前まで。
    const a = runRaceSim({ ...input, turfWearBands: [], engine: "v2" });
    const b = runRaceSim({ ...input, turfWearBands: WEAR_ONE, wearCost: 0, engine: "v2" });
    const cardFrom = Math.max(input.distance - a.course.finalStraight - STRETCH_CARD_BEFORE_METERS, input.distance / 2);
    const tCard = Math.min(...input.entries.map((e) => a.timeAtDistanceOf(e.num, cardFrom)));
    for (let r = 0; r * a.dt < tCard - a.dt; r += 1) {
      for (const e of input.entries) {
        assert.equal(b.distanceOf(e.num, r * a.dt), a.distanceOf(e.num, r * a.dt));
        assert.equal(b.lateralOf(e.num, r * a.dt), a.lateralOf(e.num, r * a.dt));
      }
    }
  }
});

test("馬場の項：傷みの日は全馬が傷みの損を払う（勝ちタイムが遅くなる）。道中の横の位置の割合は傷み0の日とほぼ同じ", () => {
  let inner0 = 0;
  let inner1 = 0;
  let all = 0;
  for (const input of [dreamInput("wear-d"), dreamInput("wear-d2"), worldLike("wear-w", { size: 14 }), worldLike("wear-w2", { size: 16, distance: 1600, courseId: "tokyo" })]) {
    const a = runRaceSim({ ...input, turfWearBands: [], engine: "v2" });
    const b = runRaceSim({ ...input, turfWearBands: WEAR_ONE, engine: "v2" });
    assert.ok(Math.min(...b.finishTime) > Math.min(...a.finishTime), "傷み1.0の日の勝ちタイムが傷み0の日より遅い");
    const fsFrom = input.distance - a.course.finalStraight;
    for (const e of input.entries) {
      for (let d = 200; d < fsFrom; d += 100) {
        all += 1;
        if (a.lateralOf(e.num, a.timeAtDistanceOf(e.num, d)) < 1.65) inner0 += 1;
        if (b.lateralOf(e.num, b.timeAtDistanceOf(e.num, d)) < 1.65) inner1 += 1;
      }
    }
  }
  // 発走から直線の入口まで100mごと：柵から2頭目までにいる馬の割合の差が3ポイント以内（設計書§7-2 T10の傷み1.0の行と同じ幅）。
  assert.ok(Math.abs(inner0 - inner1) / all <= 0.03, `内2頭目までの割合 傷み0 ${(inner0 / all).toFixed(3)}・傷み1.0 ${(inner1 / all).toFixed(3)}`);
});

test("馬場の項：パワーの無い馬ほど傷みの損が大きい（1頭だけ・柵沿い・傷み1.0）", () => {
  const base = generateHorse("rough-1", "rough-1");
  const loss = (power) => {
    const horse = { ...base, abilities: { ...base.abilities, power } };
    const entries = [{ num: 1, horse, railStance: "take" }];
    const run = (turfWearBands) => runRaceSim({
      seed: "rough-1", raceKey: "rough", distance: 2000, surface: "turf", courseId: "nakayama", entries,
      plan: buildPlan(entries, () => "senko", null), turfWearBands, fieldFactor: 1, engine: "v2",
    }).finishTime[0];
    return run(WEAR_ONE) - run([]);
  };
  const weak = loss("G");
  const strong = loss("S");
  assert.ok(strong > 0, `パワーSの馬の遅れ ${strong}`);
  assert.ok(weak > strong, `パワーGの馬の遅れ ${weak}・パワーSの馬の遅れ ${strong}`);
});

test("最後の直線：荒れた内を「避ける」馬は柵から約3.1mより外へ出て、「突く」馬と内の択を選んだ馬は内に残る（1頭だけ・傷み1.0）", () => {
  let wentOut = 0;
  for (let k = 1; k <= 8; k += 1) {
    const horse = generateHorse(`rail-${k}`, `rail-${k}`);
    for (const railStance of ["avoid", "take"]) {
      const entries = [{ num: 1, horse, railStance }];
      const sim = runRaceSim({
        seed: `rail-${k}`, raceKey: "rail", distance: 2000, surface: "turf", courseId: "nakayama", entries,
        plan: buildPlan(entries, () => "senko", null), turfWearBands: WEAR_ONE, engine: "v2",
      });
      const fsFrom = 2000 - sim.course.finalStraight;
      // 直線の入口の手前（4コーナー）は内ラチ沿い。
      assert.ok(sim.lateralOf(1, sim.timeAtDistanceOf(1, fsFrom - 50)) < 0.55);
      const x = sim.lateralOf(1, sim.timeAtDistanceOf(1, 1950));
      const card = sim.cardChoices.find((c) => c.phase === "stretch");
      // 先頭の馬の直線の択のうち「内に寄せる」は内の択（選んだ馬は「突く」と同じ扱い）。
      const outside = railStance === "avoid" && card.id !== "moveToRail";
      // ⚠️持ち出す先は傷みが0.3を下回る一番内（柵から約3.1m）。横の位置はそこへ寄り切らないことがある（3.09mなど）ので、3.0mで見る。
      assert.equal(x > 3.0, outside, `${railStance}・${card.id}：ゴール前50mの横の位置 ${x}`);
      if (railStance === "avoid" && x > 3.0) wentOut += 1;
    }
  }
  assert.ok(wentOut >= 4, `避ける構えで外へ出た本数 ${wentOut}/8`);
});

// ⚠️40本で数える（段7の7-2で6本から増やした）。割合の差は200本で前19.9ポイント・後18.5ポイントだが、6本ずつでは−5〜+36ポイントにばらつき、
// 元の「6本・15ポイント以上」は定数を変える前のコードでも33組のうち11組が落ちる線だった（`devlog/wave28.md`§2-5）。40本ずつでは16〜23ポイント。
test("最後の直線：荒れた内を「突く」馬は荒れた所の外へ広がらない（16頭・傷み1.0。残り100mで柵から3.1mより外にいる割合が「避ける」馬より低い）。傷みの無い日は構えで何も変わらない", () => {
  const out = { take: [0, 0], avoid: [0, 0] };
  for (let k = 1; k <= 40; k += 1) {
    const base = worldLike(`take-${k}`);
    // 3頭に1頭が「突く」（世界の割合は約3割）。
    const entries = base.entries.map((e) => ({ ...e, railStance: e.num % 3 === 0 ? "take" : "avoid" }));
    const sim = runRaceSim({ ...base, entries, turfWearBands: WEAR_ONE, engine: "v2" });
    for (const e of entries) {
      const x = sim.lateralOf(e.num, sim.timeAtDistanceOf(e.num, base.distance - 100));
      out[e.railStance][0] += 1;
      if (x > 3.1) out[e.railStance][1] += 1;
    }
    // 傷みの無い日：構えを渡しても、渡さない時と全馬のタイムが同じ（初めの6本で見る）。
    if (k > 6) continue;
    const clean = runRaceSim({ ...base, entries, engine: "v2" });
    const plain = runRaceSim({ ...base, engine: "v2" });
    assert.deepEqual(Array.from(clean.finishTime), Array.from(plain.finishTime));
  }
  const rate = (a) => a[1] / a[0];
  assert.ok(rate(out.take) < rate(out.avoid) - 0.1, `残り100mで外：突く ${out.take[1]}/${out.take[0]}・避ける ${out.avoid[1]}/${out.avoid[0]}`);
});

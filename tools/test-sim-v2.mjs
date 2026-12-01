// レースの計算v2（`src/sim/v2/`）の段1のテスト（`arch/race-sim-v2-tuning.md`§10-2 段1）。
// ①結果の全項目が今の計算と同じ名前・型 ②同じ入力で2回走らせて全く同じ ③計算し直しの前が変わらない
// ④横の位置が0〜xMaxの内 ⑤切り替え口の既定は今の計算のまま。
// 使い方： node --test tools/test-sim-v2.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRaceSim, resumeRaceSim, buildPlan, SIM_ENGINE, LANE_WIDTH } from "../src/sim/index.js";
import { runRaceSim as runRaceSimV1 } from "../src/sim/raceSim.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";
import { generateHorse } from "../src/domain/horse.js";
import { generateDreamHorse, generateDreamRivals, assignPostPositions } from "../src/domain/dreamDerby.js";

const STRATEGIES = ["nige", "senko", "sashi", "oikomi"];
const field = (seed, nums) => nums.map((num) => ({ num, horse: generateHorse(seed, `v2-${num}`) }));
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** 世界のレースと同じ形の入力（架空馬・JRAのコースの形）。 */
function inputOf(seed, { size = 14, distance = 2000, surface = "turf", courseId = "nakayama", selfNum = null } = {}) {
  const entries = field(seed, range(size)).map((e) => (e.num === selfNum ? { ...e, isSelf: true } : e));
  const plan = buildPlan(entries, (e) => STRATEGIES[e.num % 4], selfNum);
  return { seed, raceKey: `${seed}-race`, distance, surface, courseId, entries, plan };
}

/** 夢のダービーと同じ形の入力（史実馬18頭・東京芝2400m・プレイヤーの馬は手で選ぶ）。 */
function dreamInput(seed) {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const plan = buildPlan(entries, (e) => e.horse.legStyle ?? "sashi", selfNum);
  plan.manualSelf = true;
  return {
    seed, raceKey: "dream", distance: 2400, courseId: "tokyo", entries, plan, aptitudeFactors: false, fieldFactor: 1,
  };
}

/** 型の名前（配列は中身の型まで）。 */
function typeName(v) {
  if (Array.isArray(v)) return `array<${v.length ? typeName(v[0]) : "empty"}>`;
  if (v === null) return "null";
  return typeof v;
}

/** 記録の全部の刻みの、全馬の位置・横の位置。 */
function seriesOf(sim, nums, untilT = Infinity) {
  const out = [];
  for (let s = 0; s <= sim.lastStep; s += 1) {
    const t = s * sim.dt;
    if (t > untilT) break;
    for (const num of nums) out.push(sim.distanceOf(num, t), sim.lateralOf(num, t));
  }
  return out;
}

test("切り替え口：既定は今の計算のまま（engineを付けない呼び出しは今の計算と全く同じ）", () => {
  assert.equal(SIM_ENGINE, "v1");
  const input = inputOf("gate-default");
  const viaGate = runRaceSim(input);
  const direct = runRaceSimV1(input);
  const nums = input.entries.map((e) => e.num);
  assert.deepEqual(viaGate.finishTime, direct.finishTime);
  assert.deepEqual(viaGate.officialOrder, direct.officialOrder);
  assert.deepEqual(seriesOf(viaGate, nums), seriesOf(direct, nums));
  assert.equal(viaGate.poleTimes, undefined); // v2だけが持つ項目が無い＝今の計算が走った
  assert.equal(viaGate.input.engine, undefined);
  assert.throws(() => runRaceSim({ ...input, engine: "v3" }));
});

test("結果の全項目が今の計算と同じ名前・型で返る", () => {
  for (const input of [inputOf("shape-a"), inputOf("shape-b", { size: 9, distance: 1200, surface: "dirt", courseId: "kyoto" }), dreamInput("shape-d")]) {
    const v1 = runRaceSim(input);
    const v2 = runRaceSim({ ...input, engine: "v2" });
    for (const key of Object.keys(v1)) {
      assert.ok(key in v2, `v2の結果に${key}が無い`);
      // 中身が空のときは型を比べられないので、配列かどうかだけを見る（`fouls`・`cardChoices`）。
      if (Array.isArray(v1[key]) && (v1[key].length === 0 || v2[key].length === 0)) assert.ok(Array.isArray(v2[key]), key);
      else assert.equal(typeName(v2[key]), typeName(v1[key]), `${key}の型`);
    }
    for (const key of ["poleTimes", "cornerOrders", "speedOf", "contacts", "rearContacts"]) assert.ok(key in v2, `足す項目${key}`);
    const n = input.entries.length;
    for (const key of ["finishTime", "order", "officialOrder", "marginMeters", "blockedSeconds", "blockedStretchSeconds",
      "extraMeters", "stretchChecks", "windAvg", "windMidAvg", "energyLeft", "energyAtStretch"]) {
      assert.equal(v2[key].length, n, `${key}の長さ`);
    }
    assert.equal(v2.fieldSize, n);
    assert.equal(v2.timeScale, 1);
    assert.equal(v2.input.engine, "v2");
    assert.equal(v2.winnerNum, input.entries[v2.winnerIndex].num);
    assert.equal(v2.winnerTime, v2.finishTime[v2.winnerIndex]);
    assert.deepEqual([...v2.order].sort((a, b) => a - b), range(n).map((k) => k - 1));
    // 全馬がゴールしている・着順の並びとゴールの時刻が合う・記録の最後がゴールの後。
    for (let k = 1; k < n; k += 1) assert.ok(v2.finishTime[v2.order[k]] >= v2.finishTime[v2.order[k - 1]]);
    assert.ok(Math.max(...v2.finishTime) < 300);
    assert.ok(v2.lastStep * v2.dt >= Math.max(...v2.finishTime) - 1e-9);
    for (const e of input.entries) {
      assert.ok(v2.distanceOf(e.num, v2.lastStep * v2.dt) >= input.distance - 1e-3);
      const tGoal = v2.timeAtDistanceOf(e.num, input.distance);
      assert.ok(Math.abs(tGoal - v2.finishTime[input.entries.indexOf(e)]) < 0.01, `ゴールの時刻 ${tGoal}`);
    }
    // ハロンの棒：200mごと・時刻は増えていく・最後はゴール＝勝ちタイム。
    assert.equal(v2.poleTimes.length, Math.ceil(input.distance / 200));
    for (let k = 1; k < v2.poleTimes.length; k += 1) assert.ok(v2.poleTimes[k].t > v2.poleTimes[k - 1].t);
    assert.equal(v2.poleTimes.at(-1).d, input.distance);
    assert.ok(Math.abs(v2.poleTimes.at(-1).t - v2.winnerTime) < 1e-9);
    assert.equal(v2.cornerOrders.length, v2.course.corners.length);
    for (const c of v2.cornerOrders) assert.equal(c.nums.length, n);
  }
});

test("同じ入力で2回走らせて全く同じ", () => {
  for (const input of [inputOf("det-a", { size: 18, distance: 1600, courseId: "tokyo" }), dreamInput("det-d")]) {
    const a = runRaceSim({ ...input, engine: "v2" });
    const b = runRaceSim({ ...input, engine: "v2" });
    const nums = input.entries.map((e) => e.num);
    assert.deepEqual(seriesOf(a, nums), seriesOf(b, nums));
    for (const key of ["finishTime", "order", "officialOrder", "marginMeters", "extraMeters", "energyLeft", "poleTimes", "cornerOrders"]) {
      assert.deepEqual(a[key], b[key], key);
    }
    assert.equal(a.lastStep, b.lastStep);
    // 馬ごとに違う結果になっている（乱数と能力が効いている）。
    assert.ok(new Set(a.finishTime).size > 1);
  }
  // 種が違えば結果も違う。
  const x = runRaceSim({ ...inputOf("det-a"), engine: "v2" });
  const y = runRaceSim({ ...inputOf("det-a"), seed: "det-other", engine: "v2" });
  assert.notDeepEqual(x.finishTime, y.finishTime);
});

test("計算し直し：選んだ時刻より前は全馬の位置が1cmも変わらない（後は変わる）", () => {
  let strChanged = 0;
  let midChanged = 0;
  for (let k = 0; k < 5; k += 1) {
    const input = dreamInput(`fork${k}`);
    const nums = input.entries.map((e) => e.num);
    const selfNum = input.plan.selfNum;
    const base = runRaceSim({ ...input, engine: "v2" });
    const tMid = 60.04 + k; // 記録の刻みに乗らない時刻も試す
    const mid = resumeRaceSim(base, tMid, { phase: "mid", aggression: 0.9, lane: "out" });
    assert.equal(mid.input.engine, "v2"); // 元の計算と同じ種類で走る
    assert.deepEqual(seriesOf(mid, nums, tMid), seriesOf(base, nums, tMid));
    // 直線の択はゲームと同じ地点（直線の入口の250m手前）で選ぶ（段4から追い出しは残り250〜760mで始まるので、遅い時刻では効かない）。
    const tStr = mid.timeAtDistanceOf(selfNum, input.distance - mid.course.finalStraight - 250) + 0.05;
    const str = resumeRaceSim(mid, tStr, { phase: "stretch", early: true, effect: 2 });
    assert.deepEqual(seriesOf(str, nums, tStr), seriesOf(mid, nums, tStr));
    assert.equal(str.input.plan.moves.length, 2);
    // 選んだ後は、選んだ馬の位置が変わっている（段1の仮の効き）。
    // ⚠️段3から、直線で前の馬の後ろに詰まっていれば速さを上げても進めない（F2）ので、直線の択はゴールの時刻が変わらない種がある。
    const tEnd = base.lastStep * base.dt;
    // ⚠️段4から道中の択は「狙いの位置（先頭から何m後ろ）」を動かす（設計書§5-1の4）。先頭の馬は自分のペースで走るので、
    // 選んだ時に先頭なら位置は変わらない（先頭の馬の択の効き方は段6）。⇒5種のうち4種以上で変わればよい。
    if (mid.distanceOf(selfNum, tEnd) !== base.distanceOf(selfNum, tEnd)) midChanged += 1;
    if (str.finishTime[nums.indexOf(selfNum)] !== mid.finishTime[nums.indexOf(selfNum)]) strChanged += 1;
    // 同じ択を選び直しても同じ結果。
    const again = resumeRaceSim(base, tMid, { phase: "mid", aggression: 0.9, lane: "out" });
    assert.deepEqual(again.finishTime, mid.finishTime);
    // 元の結果は書き換わらない。
    assert.equal(base.input.plan.moves.length, 0);
  }
  assert.ok(strChanged >= 3, `直線の択でゴールの時刻が変わった種 ${strChanged}/5`);
  assert.ok(midChanged >= 4, `道中の択で位置が変わった種 ${midChanged}/5`);
});

test("横の位置が0〜xMaxの内（JRAのコース・狭いコース・多頭数）", () => {
  const cases = [
    inputOf("x-a", { size: 18, distance: 2400, courseId: "tokyo" }),
    inputOf("x-b", { size: 16, distance: 1200, courseId: "kokura" }),
    inputOf("x-c", { size: 16, distance: 1800, surface: "dirt", courseId: "nakayama" }),
    // 幅員が頭数より狭い（ゲートの間隔を詰める）。
    { ...inputOf("x-d", { size: 18, distance: 1600 }), courseId: undefined,
      course: { corners: [{ from: 300, to: 700, angle: Math.PI, corner: 3 }], width: { min: 12, max: 12 }, finalStraight: 400 } },
  ];
  for (const input of cases) {
    const sim = runRaceSim({ ...input, engine: "v2" });
    const xMax = Math.max(LANE_WIDTH, sim.course.width.min - LANE_WIDTH);
    for (let s = 0; s <= sim.lastStep; s += 1) {
      for (const e of input.entries) {
        const x = sim.lateralOf(e.num, s * sim.dt);
        assert.ok(x >= 0 && x <= xMax + 1e-5, `馬番${e.num} ${(s * sim.dt).toFixed(1)}秒 x=${x} xMax=${xMax}`);
      }
    }
    // 距離は後ろへ戻らない。
    for (const e of input.entries) {
      for (let s = 1; s <= sim.lastStep; s += 1) {
        assert.ok(sim.distanceOf(e.num, s * sim.dt) >= sim.distanceOf(e.num, (s - 1) * sim.dt));
      }
    }
  }
});

test("コーナーで外の馬ほど距離が伸びる量＝曲がり×内ラチからの距離を足したもの", () => {
  const course = { corners: [{ from: 0, to: 200, angle: Math.PI / 2, corner: 1 }], width: { min: 30, max: 30 }, finalStraight: 400 };
  const kappa = Math.PI / 2 / 200;
  const entries = field("v2-geo", [2, 6]);
  const sim = runRaceSim({
    seed: "v2-geo", raceKey: "geo", distance: 1200, surface: "turf", entries, course, engine: "v2",
    plan: buildPlan(entries, () => "senko", null),
  });
  // 段3から馬は横に動く（コーナーの損を見て内へ寄る）。記録の刻みごとに「進んだ内ラチ沿いの距離×曲がり×横の位置」を足すと、余分な距離に合う。
  for (const [i, e] of entries.entries()) {
    let expected = 0;
    for (let r = 1; r <= sim.lastStep; r += 1) {
      const s0 = sim.distanceOf(e.num, (r - 1) * sim.dt);
      const s1 = sim.distanceOf(e.num, r * sim.dt);
      const inCorner = Math.max(0, Math.min(s1, 200) - Math.min(s0, 200));
      const xMid = (sim.lateralOf(e.num, (r - 1) * sim.dt) + sim.lateralOf(e.num, r * sim.dt)) / 2;
      expected += inCorner * kappa * xMid;
    }
    // ⚠️段4から位置取りで内へ寄るのが早くなり、2番の枠の馬の余分な距離は約0.5m（段3では0.5mより大きかった）。
    assert.ok(expected > 0.2, `馬番${e.num}はコーナーを外で回った ${expected}`);
    assert.ok(Math.abs(sim.extraMeters[i] - expected) < 0.05 * expected + 0.05, `馬番${e.num} 余分な距離 ${sim.extraMeters[i]} 見込み ${expected}`);
  }
  // 外の枠の馬ほど余分に走る。
  assert.ok(sim.extraMeters[1] > sim.extraMeters[0]);
  assert.equal(courseShapeFor("tokyo", "turf", 2400).corners.length > 0, true);
});

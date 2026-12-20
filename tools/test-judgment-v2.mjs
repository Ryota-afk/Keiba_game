// レースの計算v2の段6の前半（判断：カード・NPCの択・構え・斜行の記録・降着）のテスト（`arch/race-sim-v2-tuning.md`§10-2 段6）。
// 今の計算のテスト（`tools/test-judgment.mjs`）と同じことを、v2（`engine: "v2"`）で確かめる。
// 使い方： node --test tools/test-judgment-v2.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRaceSim, buildPlan, demotedOrder } from "../src/sim/index.js";
import { isEarlyPush } from "../src/sim/raceSim.js";
import { SITUATION_CHOICES } from "../src/data/judgmentSituations.js";
import { generateHorse } from "../src/domain/horse.js";

const STR = ["nige", "senko", "sashi", "oikomi"];
const field = (seed, nums) => nums.map((num) => ({ num, horse: generateHorse(seed, `card-${num}`) }));
const weekly = (k, { selfNum = 3, stance = null, n = 14 } = {}) => {
  const entries = field(`card${k}`, Array.from({ length: n }, (_, i) => i + 1)).map((e) => ({
    ...e, isSelf: e.num === selfNum, ...(stance ? { stance: stance(e) } : {}),
  }));
  const distance = [1600, 2000, 2400][k % 3];
  const courseId = ["tokyo", "nakayama", "hanshin"][k % 3];
  return {
    engine: "v2", seed: `card${k}`, raceKey: "c", distance, surface: "turf", courseId, turfWear: 0.5, entries,
    plan: buildPlan(entries, (e) => STR[e.num % 4], selfNum),
  };
};
const choiceOf = (sim, num, phase) => sim.cardChoices.find((c) => c.num === num && c.phase === phase);

test("v2：全馬が、道中と直線の節目で、その位置の択から1つずつ選ぶ（プレイヤーの馬も同じ）", () => {
  for (let k = 0; k < 6; k += 1) {
    const input = weekly(k);
    const sim = runRaceSim(input);
    for (const e of input.entries) {
      for (const phase of ["mid", "stretch"]) {
        const cs = sim.cardChoices.filter((c) => c.num === e.num && c.phase === phase);
        assert.equal(cs.length, 1, `${e.num}番の${phase}の択の数`);
        const list = SITUATION_CHOICES[cs[0].situation];
        assert.ok(list.some((c) => c.id === cs[0].id), `${cs[0].situation}に無い択 ${cs[0].id}`);
        if (phase === "mid") assert.ok(!cs[0].situation.startsWith("dreamStretch") && cs[0].situation !== "boxed");
      }
    }
    // 道中の節目は距離の半分（選んだ時の距離がその少し先）。
    for (const c of sim.cardChoices) if (c.phase === "mid") assert.ok(c.d >= input.distance / 2 && c.d < input.distance / 2 + 5);
  }
});

test("v2：プレイヤーの馬だけの式が無い（自分の印を別の馬に付け替えても、着順も全馬の択も同じ）", () => {
  for (let k = 0; k < 4; k += 1) {
    const a = runRaceSim(weekly(k, { selfNum: 3 }));
    const b = runRaceSim(weekly(k, { selfNum: 9 }));
    assert.deepEqual(a.order, b.order);
    assert.deepEqual(a.cardChoices, b.cardChoices);
    assert.deepEqual(a.finishTime, b.finishTime);
  }
});

test("v2：`manualSelf`ならプレイヤーの馬は規則で選ばない・手で選んだ択は選んだ時より前の走りを変えない", () => {
  const base = weekly(1);
  const manual = { ...base, plan: { ...base.plan, manualSelf: true } };
  const sim = runRaceSim(manual);
  assert.equal(sim.cardChoices.filter((c) => c.num === 3).length, 0);
  assert.equal(sim.cardChoices.filter((c) => c.phase === "mid").length, base.entries.length - 1);
  // 60秒の時点で道中の択を入れる。そこまでのコマは、入れない回と同じ。
  const at = 60;
  const move = { phase: "mid", ...SITUATION_CHOICES.dreamMidPack.find((c) => c.id === "makuru"), at };
  const moved = runRaceSim({ ...manual, plan: { ...manual.plan, moves: [move] } });
  // ⚠️`distanceOf`の引数は馬番（添字ではない）。段7の7-4までは添字を渡していて、「自分の馬」として2番の馬（添字2）を見ていた。
  const selfNum = 3;
  let same = 0;
  let differs = false;
  for (let t = 1; t < Math.min(sim.finishTime[sim.order[0]], moved.finishTime[moved.order[0]]); t += 1) {
    if (t <= at) {
      for (const e of base.entries) assert.equal(moved.distanceOf(e.num, t), sim.distanceOf(e.num, t), `t=${t}の${e.num}番の距離`);
      same += 1;
    } else if (Math.abs(moved.distanceOf(selfNum, t) - sim.distanceOf(selfNum, t)) > 1) differs = true;
  }
  assert.ok(same > 10);
  assert.ok(differs, "択の後、自分の馬の位置が変わる");
});

test("v2：構え—包まれたとき、forceは必ず「強引に割って出る」・holdは割って出ない。包まれていないforceは「早く追う」択", () => {
  let boxedForce = 0;
  let boxedHold = 0;
  let freeForce = 0;
  for (let k = 0; k < 12; k += 1) {
    for (const st of ["force", "hold"]) {
      const sim = runRaceSim(weekly(k, { stance: () => st }));
      for (const c of sim.cardChoices) {
        if (c.phase !== "stretch") continue;
        if (c.situation === "boxed") {
          if (st === "force") {
            assert.equal(c.id, "forceOut");
            boxedForce += 1;
          } else {
            assert.notEqual(c.id, "forceOut");
            boxedHold += 1;
          }
        } else if (st === "force") {
          assert.ok(isEarlyPush(SITUATION_CHOICES[c.situation].find((x) => x.id === c.id)), `${c.situation}の${c.id}`);
          freeForce += 1;
        }
      }
    }
  }
  assert.ok(boxedForce > 0 && boxedHold > 0 && freeForce > 0);
});

test("v2：構えは道中の択を変えない", () => {
  for (let k = 0; k < 4; k += 1) {
    const mids = (st) => runRaceSim(weekly(k, { stance: () => st })).cardChoices.filter((c) => c.phase === "mid");
    assert.deepEqual(mids("force"), mids("hold"));
  }
});

test("v2：斜行の記録は割って出ることを選んだ馬だけに付く・確定の着順は降着の記録どおり", () => {
  let fouls = 0;
  let demoted = 0;
  for (let k = 0; k < 40; k += 1) {
    const input = weekly(k, { stance: (e) => (e.num % 2 ? "force" : "hold"), n: 16 });
    const sim = runRaceSim(input);
    const n = input.entries.length;
    assert.deepEqual([...sim.officialOrder].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
    const pairs = [];
    for (const f of sim.fouls) {
      fouls += 1;
      assert.ok(["bumped", "checked", "demotion"].includes(f.kind));
      const c = choiceOf(sim, f.num, "stretch");
      assert.equal(c?.id, "forceOut", `${f.num}番は割って出ていないのに記録が付いた`);
      assert.notEqual(f.num, f.victimNum);
      if (f.demoted) {
        demoted += 1;
        pairs.push({ off: input.entries.findIndex((e) => e.num === f.num), vic: input.entries.findIndex((e) => e.num === f.victimNum) });
        assert.ok(f.officialPosition > f.arrivalPosition);
      }
    }
    if (pairs.length === 0) assert.deepEqual(sim.officialOrder, sim.order);
    else assert.deepEqual(sim.officialOrder, demotedOrder(sim.order, pairs));
  }
  assert.ok(fouls > 0, "40本で記録が1つも付かない");
  console.log(`    記録 ${fouls}件・うち降着 ${demoted}件（40本）`);
});

test("v2：同じ入力は同じ結果（択の乱数は馬番と節目で決まる）", () => {
  const a = runRaceSim(weekly(2));
  const b = runRaceSim(weekly(2));
  assert.deepEqual(a.order, b.order);
  assert.deepEqual(a.cardChoices, b.cardChoices);
});

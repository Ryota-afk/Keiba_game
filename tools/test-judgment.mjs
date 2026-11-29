// 判断カードの横の意図・NPCも同じ節目で同じ4択から選ぶ・2馬身の規則のテスト（段3・`arch/judgment.md`・`devlog/wave17.md`§5）。
// 使い方： node --test tools/test-judgment.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRaceSim, buildPlan, LANE_WIDTH } from "../src/sim/index.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";
import { STRETCH_CARD_BEFORE_METERS, SITUATION_CHOICES } from "../src/data/judgmentSituations.js";
import { D_FINAL_STRETCH, D_STRETCH_CARD, D_MID_CARD } from "../src/data/dreamDerbyCourse.js";
import { generateHorse } from "../src/domain/horse.js";
import {
  generateDreamHorse,
  generateDreamRivals,
  assignPostPositions,
  startDreamDerbySim,
  forkDreamDerbySim,
  dreamStretchSituationAt,
} from "../src/domain/dreamDerby.js";

const STR = ["nige", "senko", "sashi", "oikomi"];
const field = (seed, nums) => nums.map((num) => ({ num, horse: generateHorse(seed, `card-${num}`) }));
const weekly = (k, selfNum = 3) => {
  const entries = field(`card${k}`, Array.from({ length: 14 }, (_, i) => i + 1)).map((e) => ({ ...e, isSelf: e.num === selfNum }));
  const distance = [1600, 2000, 2400][k % 3];
  const courseId = ["tokyo", "nakayama", "hanshin"][k % 3];
  return { seed: `card${k}`, raceKey: "c", distance, surface: "turf", courseId, turfWear: 0.5, entries, plan: buildPlan(entries, (e) => STR[e.num % 4], selfNum) };
};

test("NPCは全馬、距離の半分と直線の入口の250m手前で、その位置の4択から1つずつ選ぶ（週ごとのレースはプレイヤーの馬も）", () => {
  for (let k = 0; k < 3; k += 1) {
    const input = weekly(k);
    const sim = runRaceSim(input);
    const fsFrom = input.distance - sim.course.finalStraight;
    const strFrom = Math.max(fsFrom - STRETCH_CARD_BEFORE_METERS, input.distance / 2);
    for (const e of input.entries) {
      const mine = sim.cardChoices.filter((c) => c.num === e.num);
      assert.equal(mine.filter((c) => c.phase === "mid").length, 1, `k${k} ${e.num} mid`);
      assert.equal(mine.filter((c) => c.phase === "stretch").length, 1, `k${k} ${e.num} stretch`);
      for (const c of mine) {
        // その位置の組の択から選んでいる。
        assert.ok(SITUATION_CHOICES[c.situation].some((x) => x.id === c.id), `${c.situation} ${c.id}`);
        const from = c.phase === "mid" ? input.distance / 2 : strFrom;
        // 節目を通った最初のステップで選ぶ（1ステップ＝0.25秒で進む距離は5m未満）。
        assert.ok(c.d >= from && c.d < from + 5, `k${k} ${e.num} ${c.phase} ${c.d} ${from}`);
      }
    }
  }
});

test("夢のダービーはプレイヤーの馬だけ規則で選ばない（画面のカードを待つ）・直線のカードは4コーナーの中", () => {
  assert.equal(D_STRETCH_CARD, D_FINAL_STRETCH - STRETCH_CARD_BEFORE_METERS);
  assert.ok(D_STRETCH_CARD > D_MID_CARD);
  const seed = "card-dream";
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const sim = startDreamDerbySim(seed, entries);
  const selfNum = entries.find((e) => e.isSelf).num;
  assert.equal(sim.cardChoices.filter((c) => c.num === selfNum).length, 0);
  assert.equal(sim.cardChoices.filter((c) => c.phase === "stretch").length, entries.length - 1);
  // 直線の入口（コースの形）と画面の定数が食い違っていない。
  const fsFrom = 2400 - courseShapeFor("tokyo", "turf", 2400).finalStraight;
  assert.ok(Math.abs(fsFrom - D_FINAL_STRETCH) < 1, `${fsFrom}`);
});

test("横の意図：道中で「まくっていく」を選ぶと「内で待つ」より外を回る（全馬共通の動き）", () => {
  let diff = 0;
  const seeds = ["lane-a", "lane-b", "lane-c", "lane-d", "lane-e", "lane-f"];
  for (const seed of seeds) {
    const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
    const selfNum = entries.find((e) => e.isSelf).num;
    const base = startDreamDerbySim(seed, entries);
    const tMid = base.timeAtDistanceOf(selfNum, D_MID_CARD);
    const out = forkDreamDerbySim(base, tMid, "mid", "dreamMidPack", "makuru");
    const rail = forkDreamDerbySim(base, tMid, "mid", "dreamMidPack", "holdInside");
    // 3〜4コーナーの入口（1450m）を通った時点の横の位置。
    const tOut = out.timeAtDistanceOf(selfNum, 1450);
    const tRail = rail.timeAtDistanceOf(selfNum, 1450);
    diff += out.lateralOf(selfNum, tOut) - rail.lateralOf(selfNum, tRail);
  }
  assert.ok(diff / seeds.length > LANE_WIDTH, `平均の差 ${(diff / seeds.length).toFixed(2)}m`);
});

test("2馬身の規則：後半は、どの馬も横の1歩で後ろ2馬身未満の馬の筋に入らない（JRA施行規程第112条。「強引に割って出る」を選んだ馬を除く）", () => {
  // ⚠️最後の直線で外へ動く1歩は「脚が尽きて外へ流れる」（馬の癖・対象外）と区別できないので見ない。
  let moves = 0;
  for (let k = 0; k < 6; k += 1) {
    const input = weekly(k);
    const sim = runRaceSim(input);
    const nums = input.entries.map((e) => e.num);
    const fsFrom = input.distance - sim.course.finalStraight;
    // 包まれて「強引に割って出る」を選んだ馬は、選んだ地点から先は2馬身の規則を見ない（ここで斜行が起きる）。
    const forceFrom = new Map(sim.cardChoices.filter((c) => c.id === "forceOut").map((c) => [c.num, c.d]));
    for (let s = 1; s <= sim.lastStep; s += 1) {
      const t0 = (s - 1) * sim.dt;
      const t1 = s * sim.dt;
      for (const a of nums) {
        const dA = sim.distanceOf(a, t1);
        if (dA < input.distance / 2 || dA >= input.distance) continue;
        if (forceFrom.has(a) && dA >= forceFrom.get(a)) continue;
        const x0 = sim.lateralOf(a, t0);
        const x1 = sim.lateralOf(a, t1);
        if (Math.abs(x1 - x0) < 1e-4) continue;
        if (x1 > x0 && dA >= fsFrom) continue;
        moves += 1;
        for (const b of nums) {
          if (b === a) continue;
          const gap = dA - sim.distanceOf(b, t1);
          if (gap <= 0.01 || gap >= 4.8 - 0.01 || sim.distanceOf(b, t1) >= input.distance) continue;
          const xb = sim.lateralOf(b, t0);
          const now = Math.abs(xb - x1);
          const before = Math.abs(xb - x0);
          assert.ok(!(now < LANE_WIDTH - 1e-3 && before >= LANE_WIDTH + 1e-3), `k${k} ${a}→${b}の筋 s${s}`);
        }
      }
    }
  }
  assert.ok(moves > 0, "後半に横へ動いた馬が1頭もいない（テストになっていない）");
});

// ===== 包まれたときの3択と斜行の記録（6-1・`arch/judgment.md`「包まれたときの3択」「斜行の記録」・`devlog/wave18.md`§1） =====
const dreamRide = (seed) => {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const base = startDreamDerbySim(seed, entries);
  const t = base.timeAtDistanceOf(selfNum, D_STRETCH_CARD);
  return { entries, selfNum, base, t, boxed: dreamStretchSituationAt(base, entries, t, "mid") === "boxed" };
};

test("包まれた馬は直線のカードで3択から選ぶ（NPCも週ごとのレースのプレイヤーの馬も同じ）", () => {
  const ids = SITUATION_CHOICES.boxed.map((c) => c.id);
  assert.deepEqual(ids, ["wait", "forceOut", "pullBack"]);
  let boxedPicks = 0;
  for (let k = 0; k < 30; k += 1) {
    const { base } = dreamRide(`box-${k}`);
    for (const c of base.cardChoices.filter((c) => c.situation === "boxed")) {
      assert.equal(c.phase, "stretch");
      assert.ok(ids.includes(c.id), c.id);
      boxedPicks += 1;
    }
  }
  assert.ok(boxedPicks > 0, "包まれたNPCが1頭もいない（テストになっていない）");
});

test("斜行の記録：押しのけられた馬・筋に入られた馬には加害の記録が付かない（記録は割って出ることを選んだ馬だけ）", () => {
  let bumps = 0;
  let rides = 0;
  for (let k = 0; k < 120 && rides < 12; k += 1) {
    const r = dreamRide(`w${k}`);
    if (!r.boxed) continue;
    rides += 1;
    const sims = [r.base, forkDreamDerbySim(r.base, r.t, "stretch", "boxed", "forceOut")];
    for (const [j, sim] of sims.entries()) {
      // 割って出ることを選んだ馬（NPCは規則で選んだ択、プレイヤーの馬は2本目のフォークで選んだ）。
      const forcers = new Set(sim.cardChoices.filter((c) => c.id === "forceOut").map((c) => c.num));
      if (j === 1) forcers.add(r.selfNum);
      for (const f of sim.fouls) {
        assert.ok(forcers.has(f.num), `${r.base.input.seed} ${f.num}は割って出ていないのに記録が付いた（${f.kind}）`);
        assert.equal(f.cause, "force");
        assert.notEqual(f.num, f.victimNum);
        assert.ok(["demotion", "checked", "bumped"].includes(f.kind), f.kind);
        if (f.kind === "bumped") assert.ok(f.bump);
        if (f.kind === "demotion") {
          // 降着に当たる妨害＝手綱を引かせた相手が0.4秒以内の後ろに入線した。⚠️着順は入れ替えない（未決定）。
          const iOff = r.entries.findIndex((e) => e.num === f.num);
          const iVic = r.entries.findIndex((e) => e.num === f.victimNum);
          const gap = sim.finishTime[iVic] - sim.finishTime[iOff];
          assert.ok(gap > 0 && gap < 0.4, `${gap}`);
        }
        if (f.bump) bumps += 1;
      }
    }
  }
  assert.ok(rides >= 12, `包まれた鞍が${rides}しかない`);
  assert.ok(bumps > 0, "押しのけが1回も起きていない（テストになっていない）");
});

// 内外（馬の横の位置）のテスト（`devlog/wave16.md`§6・`arch/race-sim.md`「内外」）。
// 使い方： node --test tools/test-lane.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  runRaceSim, resumeRaceSim, buildPlan, LANE_WIDTH, windFactor, draftShelter, WIND_FACTOR_MAX, WIND_FACTOR_MIN,
} from "../src/sim/index.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";
import { turfGroundFor } from "../src/data/turfRail.js";
import { turfReportFor } from "../src/domain/turfReport.js";
import { generateHorse } from "../src/domain/horse.js";
import {
  generateDreamHorse,
  generateDreamRivals,
  assignPostPositions,
  startDreamDerbySim,
  forkDreamDerbySim,
} from "../src/domain/dreamDerby.js";

const field = (seed, nums) => nums.map((num) => ({ num, horse: generateHorse(seed, `lane-${num}`) }));

/** 全ステップで、縦に重なる（鼻先の差が1馬身未満）組が横にも重なっていない（差が1頭分未満）か。 */
function overlapsOf(sim, nums) {
  let count = 0;
  // ⭐「強引に割って出る」を選んだ馬は横に並んだ馬を押しのける（接触する）ので、その馬が絡む組は選んだ地点から先を見ない
  // （`tools/test-judgment.mjs`の2馬身の規則のテストと同じ除き方。6-2aで構えが入り、夢のダービーの相手馬が割って出るようになった）。
  const forceFrom = new Map((sim.cardChoices ?? []).filter((c) => c.id === "forceOut").map((c) => [c.num, c.d]));
  const forcing = (num, t) => forceFrom.has(num) && sim.distanceOf(num, t) >= forceFrom.get(num);
  for (let s = 0; s <= sim.lastStep; s += 1) {
    const t = s * sim.dt;
    for (let a = 0; a < nums.length; a += 1) {
      for (let b = a + 1; b < nums.length; b += 1) {
        if (forcing(nums[a], t) || forcing(nums[b], t)) continue;
        const dd = Math.abs(sim.distanceOf(nums[a], t) - sim.distanceOf(nums[b], t));
        const dx = Math.abs(sim.lateralOf(nums[a], t) - sim.lateralOf(nums[b], t));
        if (dd < 2.4 - 1e-3 && dx < LANE_WIDTH - 1e-3) count += 1;
      }
    }
  }
  return count;
}

test("コーナーで外の馬ほど距離が伸びる量＝角度×内ラチからの距離", () => {
  // 発走直後から90度のコーナー（0〜200m）。コーナー中は内へ切り込まないので、横の位置はゲートのまま。
  const course = { corners: [{ from: 0, to: 200, angle: Math.PI / 2, corner: 1 }], width: { min: 30, max: 30 }, finalStraight: 400 };
  const entries = field("lane-geo", [1, 5]);
  const sim = runRaceSim({
    seed: "lane-geo", raceKey: "geo", distance: 1200, surface: "turf", entries, course,
    plan: buildPlan(entries, () => "senko", null),
  });
  const xOuter = 4 * LANE_WIDTH;
  assert.ok(Math.abs(sim.lateralOf(5, 0) - xOuter) < 1e-5); // 時系列はFloat32で持つ
  assert.equal(sim.extraMeters[0], 0); // 内ラチ沿いの馬は余分に走らない
  // 境目のステップの分だけずれる（1ステップ≒4m×κx）。
  assert.ok(Math.abs(sim.extraMeters[1] - (Math.PI / 2) * xOuter) < 0.2, `余分な距離 ${sim.extraMeters[1]}`);
});

test("ゲートの位置は馬番から（走らない馬の馬番は欠番のまま）", () => {
  const entries = field("lane-gate", [1, 2, 4, 7]);
  const sim = runRaceSim({
    seed: "lane-gate", raceKey: "gate", distance: 1600, surface: "turf", courseId: "tokyo", entries,
    plan: buildPlan(entries, () => "sashi", null),
  });
  [0, 1, 3, 6].forEach((k, i) => assert.ok(Math.abs(sim.lateralOf([1, 2, 4, 7][i], 0) - k * LANE_WIDTH) < 1e-5));
});

test("縦にも横にも重ならない（夢のダービー30本・東京以外の多頭数10本）", () => {
  for (let k = 0; k < 30; k += 1) {
    const seed = `lane-ov${k}`;
    const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
    assert.equal(overlapsOf(startDreamDerbySim(seed, entries), entries.map((e) => e.num)), 0, seed);
  }
  for (let k = 0; k < 10; k += 1) {
    const nums = Array.from({ length: 16 }, (_, i) => i + 1);
    const entries = field(`lane-ov-n${k}`, nums);
    const sim = runRaceSim({
      seed: `lane-ov-n${k}`, raceKey: "ov", distance: [1200, 1800, 2000, 2500][k % 4], surface: k % 2 ? "dirt" : "turf",
      courseId: ["nakayama", "hanshin", "kokura", "fukushima", "kyoto"][k % 5], entries,
      plan: buildPlan(entries, (e) => ["nige", "senko", "sashi", "oikomi"][e.num % 4], null),
    });
    assert.equal(overlapsOf(sim, nums), 0, `n${k}`);
  }
});

test("直線で脚が尽きた馬は外ラチまで流れない（後ろに迫る馬がいる間だけ外へ。夢のダービー30本）", () => {
  // ⭐`FADE_YIELD_LOOK`（`devlog/wave20.md`§12）。止まる条件が無かったときはゴールで中央値27.9m・最大29.9m（外ラチ＝`xMax`）、
  // 入れた後は中央値7.1m・最大20.4m（この30本・実測）。
  const xs = [];
  for (let k = 0; k < 30; k += 1) {
    const seed = `fade${k}`;
    const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
    const sim = startDreamDerbySim(seed, entries);
    for (const e of entries) xs.push(sim.lateralOf(e.num, sim.timeAtDistanceOf(e.num, 2399)));
  }
  xs.sort((a, b) => a - b);
  assert.ok(xs[xs.length >> 1] < 10, `ゴールの中央値 ${xs[xs.length >> 1]}`);
  assert.ok(xs[xs.length - 1] < 29.9 - 5 * LANE_WIDTH, `ゴールの最大 ${xs[xs.length - 1]}`);
});

test("同じ入力なら同じ結果（横の位置も）", () => {
  const seed = "lane-det";
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const a = startDreamDerbySim(seed, entries);
  const b = startDreamDerbySim(seed, entries);
  for (let s = 0; s <= a.lastStep; s += 4) {
    for (const e of entries) {
      assert.equal(a.distanceOf(e.num, s * a.dt), b.distanceOf(e.num, s * b.dt));
      assert.equal(a.lateralOf(e.num, s * a.dt), b.lateralOf(e.num, s * b.dt));
    }
  }
  assert.deepEqual(a.blockedSeconds, b.blockedSeconds);
});

test("判断カードのフォーク前は、縦も横も1cmも変わらない", () => {
  for (let k = 0; k < 10; k += 1) {
    const seed = `lane-fork${k}`;
    const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
    const base = startDreamDerbySim(seed, entries);
    const selfNum = entries.find((e) => e.isSelf).num;
    const tFork = base.timeAtDistanceOf(selfNum, 1200);
    const forked = forkDreamDerbySim(base, tFork, "mid", "dreamMidPack", "makuru");
    for (let t = 0; t < tFork - base.dt; t += base.dt) {
      for (const e of entries) {
        assert.equal(forked.distanceOf(e.num, t), base.distanceOf(e.num, t));
        assert.equal(forked.lateralOf(e.num, t), base.lateralOf(e.num, t));
      }
    }
    // 直線のフォークも同じ（道中のフォークの上にさらに重ねる）。
    const tStretch = forked.timeAtDistanceOf(selfNum, 1874);
    const again = resumeRaceSim(forked, tStretch, { phase: "stretch", early: true, effect: 1 });
    for (let t = 0; t < tStretch - base.dt; t += base.dt) {
      for (const e of entries) assert.equal(again.lateralOf(e.num, t), forked.lateralOf(e.num, t));
    }
  }
});

test("コースの形：東京芝2400mは直線525.9m・4つのコーナーで360度、ゴール側の最後のコーナーの出口が直線の入口", () => {
  const sh = courseShapeFor("tokyo", "turf", 2400);
  assert.equal(sh.corners.length, 4);
  assert.ok(Math.abs(sh.corners.reduce((a, c) => a + c.angle, 0) - 2 * Math.PI) < 1e-9);
  assert.ok(Math.abs(sh.corners[3].to - (2400 - 525.9)) < 1e-6);
  // 発走地点（ゴールまで2400−2083.1m）より前に1コーナーは来ない。
  assert.ok(sh.corners[0].from > 2400 - 2083.1);
});

// ===== 段2：風よけ・詰まりの損（`devlog/wave16.md`§10） =====
test("風よけ：すぐ後ろは0.90・前に馬がいなければ1.18・横に1頭分ずれると風よけ0", () => {
  assert.equal(windFactor(draftShelter(2.4, 0)), WIND_FACTOR_MIN); // 1馬身後ろ・同じ筋
  assert.equal(windFactor(draftShelter(4, 0)), 0.9);
  assert.equal(windFactor(0), WIND_FACTOR_MAX); // 前に馬がいない（先頭・外で前が空いている）
  assert.equal(WIND_FACTOR_MAX, 1.18);
  assert.equal(draftShelter(3, LANE_WIDTH), 0); // 横に1頭分
  assert.ok(Math.abs(draftShelter(3, LANE_WIDTH / 2) - 0.5) < 1e-12); // 半分ずれると半分
  assert.ok(Math.abs(draftShelter(6, 0) - 0.5) < 1e-12); // 4〜8mで直線的に減る
  assert.equal(draftShelter(8, 0), 0);
  assert.equal(draftShelter(-1, 0), 0); // 後ろの馬は風よけにならない
  // 1頭だけのレースはずっと風を受ける（風の係数の平均1.18）。
  const entries = field("draft-solo", [1]);
  const sim = runRaceSim({
    seed: "draft-solo", raceKey: "solo", distance: 1600, surface: "turf", courseId: "tokyo", entries,
    plan: buildPlan(entries, () => "nige", null),
  });
  assert.ok(Math.abs(sim.windAvg[0] - WIND_FACTOR_MAX) < 1e-9, `${sim.windAvg[0]}`);
});

test("風よけ：多頭数では前に馬がいる時間があり、風の係数の平均は0.90〜1.18に収まる", () => {
  const nums = Array.from({ length: 16 }, (_, i) => i + 1);
  const entries = field("draft-many", nums);
  const sim = runRaceSim({
    seed: "draft-many", raceKey: "many", distance: 2000, surface: "turf", courseId: "nakayama", entries,
    plan: buildPlan(entries, (e) => ["nige", "senko", "sashi", "oikomi"][e.num % 4], null),
  });
  for (const w of sim.windAvg) assert.ok(w >= WIND_FACTOR_MIN - 1e-9 && w <= WIND_FACTOR_MAX + 1e-9, `${w}`);
  assert.ok(Math.min(...sim.windAvg) < WIND_FACTOR_MAX - 0.02, "どの馬も風よけを得ていない");
});

test("詰まりの損：直線で詰まり始めるたびに1秒手綱を引く（その間も詰まった秒数に数える）", () => {
  let checked = 0;
  for (let k = 0; k < 12; k += 1) {
    const nums = Array.from({ length: 16 }, (_, i) => i + 1);
    const entries = field(`blk${k}`, nums);
    const sim = runRaceSim({
      seed: `blk${k}`, raceKey: "blk", distance: [1200, 1600, 2000][k % 3], surface: "turf",
      courseId: ["nakayama", "kyoto", "hanshin", "kokura"][k % 4], entries,
      plan: buildPlan(entries, (e) => ["nige", "senko", "sashi", "oikomi"][e.num % 4], null),
    });
    sim.stretchChecks.forEach((c, i) => {
      checked += c;
      // 引いている間（1回1.0秒）は重ならないので、直線で詰まった秒数は回数×1.0秒以上
      // （最後の1回だけは、全馬がゴールして計算が止まると途中で切れる）。
      assert.ok(sim.blockedStretchSeconds[i] >= (c - 1) * 1.0 * sim.timeScale - 1e-6, `k${k} i${i}`);
      if (c > 0) assert.ok(sim.blockedStretchSeconds[i] > 0);
      // ⚠️直線の入口より前から詰まったまま直線に入った馬は「詰まり始め」が無いので引かない（段3で「内で待つ」の我慢が
      // 3倍になり、起きるようになった）。そのときは直線より前にも詰まっている。
      if (c === 0 && sim.blockedStretchSeconds[i] > 0) assert.ok(sim.blockedSeconds[i] > sim.blockedStretchSeconds[i] + 1e-9, `k${k} i${i}`);
    });
  }
  assert.ok(checked > 0, "12本で1回も詰まらなかった");
});

test("コースの形：東京芝2000mは発走から120mで最初のカーブ・1800mは200mから緩いカーブ（角度は仮）", () => {
  const s2000 = courseShapeFor("tokyo", "turf", 2000);
  assert.equal(s2000.corners[0].from, 120);
  assert.equal(s2000.corners[0].corner, 2);
  const s1800 = courseShapeFor("tokyo", "turf", 1800);
  assert.equal(s1800.corners[0].from, 200);
  assert.ok(s1800.corners[0].angle < Math.PI / 2);
  assert.ok(s1800.provisional.includes("startCurve") && s2000.provisional.includes("startCurve"));
});

test("芝の内が荒れた日（傷み0と1）も、フォーク前は縦も横も1cmも変わらず、重ならない", () => {
  const seed = "lane-trial";
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const dream = startDreamDerbySim(seed, entries);
  const selfNum = entries.find((e) => e.isSelf).num;
  for (const wear of [0, 1]) {
    const base = runRaceSim({ ...dream.input, turfWear: wear });
    const tFork = base.timeAtDistanceOf(selfNum, 1200);
    const forked = forkDreamDerbySim(base, tFork, "mid", "dreamMidPack", "makuru");
    for (let t = 0; t < tFork - base.dt; t += base.dt) {
      for (const e of entries) {
        assert.equal(forked.distanceOf(e.num, t), base.distanceOf(e.num, t));
        assert.equal(forked.lateralOf(e.num, t), base.lateralOf(e.num, t));
      }
    }
    assert.equal(overlapsOf(base, entries.map((e) => e.num)), 0, `wear ${wear}`);
  }
});

test("内の芝が荒れた日は、内ラチ沿いの馬ほど進む距離が減り（芝だけ）、どの馬も荒れた内へは寄らない", () => {
  const course = { corners: [], width: { min: 30, max: 30 }, finalStraight: 1200 };
  const entries = field("lane-wear", [1, 6]);
  const run = (wear, surface) =>
    runRaceSim({ seed: "lane-wear", raceKey: "w", distance: 1200, surface, course, turfWear: wear, entries, plan: buildPlan(entries, () => "senko", 1) });
  const fresh = run(0, "turf");
  const worn = run(1, "turf");
  const t = 20;
  assert.ok(worn.distanceOf(1, t) < fresh.distanceOf(1, t));
  assert.equal(run(1, "dirt").distanceOf(1, t), run(0, "dirt").distanceOf(1, t));
  // 道中の直線で空いた内へ寄る動き：傷み1の日は内ラチから2.2m（2頭分）より内へ寄らない。傷み0なら内ラチまで寄る。
  // ⚠️前が詰まったときに内を突く動きは傷みを見ない（荒れた内でも空いていれば入る）ので、1頭だけで確かめる。
  const course2 = { corners: [], width: { min: 30, max: 30 }, finalStraight: 300 };
  const entries2 = field("lane-drift", [4]);
  const innermost = (wear) => {
    const sim = runRaceSim({ seed: "lane-drift", raceKey: "d", distance: 1600, surface: "turf", course: course2, turfWear: wear, entries: entries2, plan: buildPlan(entries2, () => "senko", null) });
    let m = Infinity;
    for (let s = 0; s <= sim.lastStep; s += 1) for (const e of entries2) m = Math.min(m, sim.lateralOf(e.num, s * sim.dt));
    return m;
  };
  assert.ok(innermost(1) > 2.2 - 1e-3, `傷み1 ${innermost(1)}`);
  assert.ok(innermost(0) < 1e-3, `傷み0 ${innermost(0)}`);
  // 画面に見せる入口：絶対週は暦の週へ直す（土曜＝`day`無し）。simに渡す帯も同じ関数から。ダートは傷み0・帯なし・使用コースなし。
  const g = turfGroundFor("tokyo", 22, "sat");
  assert.deepEqual(turfReportFor({ courseId: "tokyo", surface: "turf" }, 22 + 52), { courseId: "tokyo", surface: "turf", wear: g.wear, wearBands: g.bands, railCourse: g.railCourse, round: 2, dayNo: 11 });
  assert.deepEqual(turfReportFor({ courseId: "tokyo", surface: "dirt" }, 22), { courseId: "tokyo", surface: "dirt", wear: 0, wearBands: [], railCourse: null, round: 2, dayNo: 11 });
  // 帯で渡しても、柵沿いに1本の帯なら`turfWear`の数1つと同じ結果（道具・テストの書き方と本体の書き方が同じsimになる）。
  const scalar = run(0.6, "turf");
  const banded = runRaceSim({ seed: "lane-wear", raceKey: "w", distance: 1200, surface: "turf", course, turfWearBands: [{ from: 0, amount: 0.6 }], entries, plan: buildPlan(entries, () => "senko", 1) });
  assert.equal(banded.winnerTime, scalar.winnerTime);
  assert.equal(banded.distanceOf(1, t), scalar.distanceOf(1, t));
});

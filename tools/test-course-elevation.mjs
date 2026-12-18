// 起伏の表（`src/data/courseElevation.js`）と、レースの計算v2の体の層（`src/sim/v2/physiology.js`）のテスト
// （`arch/race-sim-v2-tuning.md`§10-2 段2）。
// ①表が元の読み取り（`data-src/jra-course-elevation/elevation.json`）と同じ ②`gradeSegmentsFor`の区間が0〜距離をすき間なく覆い、
//   つないだ高さが表の点と一致する ③引き込み線は平ら・表の無いコースは平ら ④体の層の式 ⑤1頭だけで走らせた数字（A1・A2）。
// 使い方： node --test tools/test-course-elevation.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { COURSE_ELEVATION, gradeSegmentsFor, courseHeightAt } from "../src/data/courseElevation.js";
import { courseShapeFor, COURSE_LAYOUTS } from "../src/data/raceCourseShapes.js";
import { JRA_COURSES } from "../src/data/courses.js";
import { parSecondsFor } from "../src/data/parTimes.js";
import { runRaceSim } from "../src/sim/index.js";
import { bendFactor, slopeFactor, demandOf, nextW, vCapOf } from "../src/sim/v2/physiology.js";
import { evenPaceRatio } from "../src/sim/v2/riderPace.js";
import { SLOPE_COST, W_END } from "../src/sim/v2/constants.js";

const SOURCE = JSON.parse(fs.readFileSync(new URL("../data-src/jra-course-elevation/elevation.json", import.meta.url), "utf8"));

/** JRAの全レース（場×芝ダ×施行距離）。 */
function allRaces() {
  const out = [];
  for (const c of JRA_COURSES) for (const surface of ["turf", "dirt"]) for (const distance of c.profile[surface]) out.push([c.id, surface, distance]);
  return out;
}

test("起伏の表：元の読み取り（elevation.json）の25本と同じ点。周回のコースは1周で高さ0に戻る", () => {
  assert.equal(Object.keys(COURSE_ELEVATION).length, 25);
  assert.deepEqual(Object.keys(COURSE_ELEVATION).sort(), Object.keys(SOURCE.courses).sort());
  for (const [key, table] of Object.entries(COURSE_ELEVATION)) {
    const src = SOURCE.courses[key].toGoal;
    assert.equal(table.points.length, src.length, key);
    table.points.forEach((p, i) => {
      // 最後の点だけは周長ちょうどへ寄せてある（読み取りは1m刻み）。
      const last = i === src.length - 1;
      assert.ok(Math.abs(p.toGoal - src[i][0]) <= (last ? 1 : 0), `${key} ${i} toGoal`);
      assert.ok(p.height === src[i][1], `${key} ${i} height`); // ===：元の表の-0を0と同じに見る
      if (i > 0) assert.ok(p.toGoal > table.points[i - 1].toGoal, `${key} ${i} 並び`);
    });
    assert.deepEqual({ ...table.points[0] }, { toGoal: 0, height: 0 }, key);
    if (!key.endsWith(":straight")) {
      assert.equal(table.lap, COURSE_LAYOUTS[key].lap, `${key} 周長`);
      assert.deepEqual({ ...table.points.at(-1) }, { toGoal: table.lap, height: 0 }, key);
    }
  }
  // コースの形の表にある1周の形は、全部起伏の表にもある。
  for (const key of Object.keys(COURSE_LAYOUTS)) assert.ok(COURSE_ELEVATION[key], key);
});

test("gradeSegmentsFor：全レースで0〜距離をすき間なく覆い、ゴールから手前へつないだ高さが表の点と一致する", () => {
  let races = 0;
  let checkedPoints = 0;
  for (const [courseId, surface, distance] of allRaces()) {
    const segs = gradeSegmentsFor(courseId, surface, distance);
    const shape = courseShapeFor(courseId, surface, distance);
    const table = COURSE_ELEVATION[`${courseId}:${surface}:${shape.loop}`];
    const name = `${courseId}:${surface}:${distance}`;
    assert.ok(table, name);
    assert.ok(segs.length > 0, name);
    assert.equal(segs[0].from, 0, name);
    assert.equal(segs.at(-1).to, distance, name);
    segs.forEach((g, i) => {
      assert.ok(g.to > g.from, `${name} ${i} 長さ`);
      if (i > 0) assert.equal(g.from, segs[i - 1].to, `${name} ${i} すき間`);
      // 絵の読み取りで一番きつい勾配は3%に届かない（中山の急坂が約2.4%）。桁の取り違えの歯止め。
      assert.ok(Math.abs(g.grade) < 0.035, `${name} ${i} 勾配 ${g.grade}`);
    });
    // 引き込み線の区間は平ら。
    if (shape.chuteEnd > 0) {
      assert.deepEqual({ ...segs[0] }, { from: 0, to: Math.min(distance, shape.chuteEnd), grade: 0 }, name);
    }
    // ゴール（高さ0）から手前へ区間をつないだ高さ。
    const heightAtS = (s) => {
      let h = 0;
      for (let i = segs.length - 1; i >= 0 && segs[i].to > s; i -= 1) h -= segs[i].grade * (segs[i].to - Math.max(s, segs[i].from));
      return h;
    };
    // 表の点（本線の上にあるもの。1周を超える距離は周ごとに）と一致する。
    const laps = shape.loop === "straight" ? 1 : Math.ceil(distance / table.lap);
    for (let k = 0; k < laps; k += 1) {
      for (const p of table.points) {
        const s = distance - (p.toGoal + k * table.lap);
        if (s < shape.chuteEnd || s > distance) continue;
        assert.ok(Math.abs(heightAtS(s) - p.height) < 1e-6, `${name} toGoal ${p.toGoal} 周${k}：${heightAtS(s)} と ${p.height}`);
        assert.ok(Math.abs(courseHeightAt(courseId, surface, distance, s) - p.height) < 1e-6, `${name} courseHeightAt`);
        checkedPoints += 1;
      }
    }
    // 発走地点の高さ＝区間の上り下りの合計の符号を変えたもの（引き込み線は合流する所の高さ）。
    assert.ok(Math.abs(heightAtS(0) - courseHeightAt(courseId, surface, distance, 0)) < 1e-6, `${name} 発走地点`);
    races += 1;
  }
  assert.ok(races >= 140, `レースの数 ${races}`);
  assert.ok(checkedPoints > 1500, `点の数 ${checkedPoints}`);
});

test("gradeSegmentsFor：出典の文章の坂と合う（中山の急坂・東京の直線の坂・京都の3コーナー）。表の無いコースは平ら", () => {
  const rise = (courseId, surface, distance, fromToGoal, toToGoal) =>
    courseHeightAt(courseId, surface, distance, distance - toToGoal) - courseHeightAt(courseId, surface, distance, distance - fromToGoal);
  // 中山：残り180m→70mで約2.2mの上り（JRAのコース紹介）。絵の読みは189→88mで2.23m。
  const nakayama = rise("nakayama", "turf", 2000, 189, 88);
  assert.ok(Math.abs(nakayama - 2.23) < 0.01, `${nakayama}`);
  // 東京：残り460m→300mで約2mの上り。
  const tokyo = rise("tokyo", "turf", 2400, 456, 299);
  assert.ok(Math.abs(tokyo - 1.9) < 0.01, `${tokyo}`);
  // 京都の外回り：3コーナーの頂上は残り833m（高さ4.02m）。そこから4コーナーへ下る。
  assert.ok(Math.abs(courseHeightAt("kyoto", "turf", 2400, 2400 - 833) - 4.02) < 1e-6);
  assert.ok(rise("kyoto", "turf", 2400, 833, 376) < -3.9);
  // 同じ引数なら同じ配列（覚えてある）。表の無いコース（地方・一般形）は空＝平ら。
  assert.equal(gradeSegmentsFor("tokyo", "turf", 2400), gradeSegmentsFor("tokyo", "turf", 2400));
  assert.deepEqual(gradeSegmentsFor("ooi", "dirt", 2000), []);
  assert.deepEqual(gradeSegmentsFor("generic", "turf", 1600), []);
  assert.equal(courseHeightAt("ooi", "dirt", 2000, 500), 0);
});

test("体の層の式：要る力・脚の減りと戻り・出せる速さの上限", () => {
  // 持続できる速さ・平ら・直線・単独なら要る力は1で、余力は動かない。
  assert.equal(demandOf(1, 1), 1);
  assert.equal(nextW(0.6, 1, 40, 0.1), 0.6);
  // 速く走れば減り、遅く走れば少し戻る（1で頭打ち・0で止まる）。
  assert.ok(nextW(0.6, demandOf(1.1, 1), 40, 0.1) < 0.6);
  assert.ok(nextW(0.6, demandOf(0.9, 1), 40, 0.1) > 0.6);
  assert.equal(nextW(1, 0.5, 40, 0.1), 1);
  assert.equal(nextW(0.0001, 3, 40, 0.1), 0);
  // 曲がり：直線は1。半径132m・17m/sで約+2.5%（設計書§3-2）。
  assert.equal(bendFactor(17, 0), 1);
  assert.ok(Math.abs(bendFactor(17, 1 / 132) - 1.025) < 0.001, `${bendFactor(17, 1 / 132)}`);
  // 坂：上り1%で要る力+12%×坂の係数。下りの得は半分。平らは1。
  assert.equal(slopeFactor(0, 1), 1);
  assert.ok(Math.abs(slopeFactor(0.01, 1) - (1 + SLOPE_COST * 0.01)) < 1e-12);
  assert.ok(Math.abs(slopeFactor(0.01, 1.5) - (1 + SLOPE_COST * 0.015)) < 1e-12);
  assert.ok(Math.abs(slopeFactor(-0.01, 1) - (1 - SLOPE_COST * 0.005)) < 1e-12);
  // 出せる速さの上限：余力がknee以上なら一番の速さ・使い切ると持続できる速さ・その間は単調に下がる。
  const trait = { vc: 15, peak: 0.25, knee: 0.25 };
  assert.equal(vCapOf(trait, 1), 15 * 1.25);
  assert.equal(vCapOf(trait, 0.25), 15 * 1.25);
  assert.equal(vCapOf(trait, 0), 15);
  assert.ok(vCapOf(trait, 0.1) < vCapOf(trait, 0.2) && vCapOf(trait, 0.2) < vCapOf(trait, 0.25));
  // 走り切れる一定の速さ：その倍率で残りを走ると、余力がちょうど`W_END`になる。
  const r = evenPaceRatio(1, 41.5, 14.96, 2400);
  const seconds = 2400 / (14.96 * r);
  const used = ((r ** 3 - 1) * seconds) / 41.5;
  assert.ok(Math.abs(1 - used - W_END) < 0.01, `残る余力 ${1 - used}`);
});

/** 真ん中あたりの能力の馬1頭だけを走らせる（計算v2）。 */
function solo(distance, course, courseId) {
  const horse = {
    id: "solo",
    abilities: { speed: 50, stamina: 50, sharpness: "C+", grit: "C", flexibility: "C", wisdom: "C", health: "C", power: "C", mentalStrength: "C" },
    adaptability: { burst: 1, endurance: 1, attrition: 1 },
  };
  return runRaceSim({
    engine: "v2", seed: "solo-test", raceKey: `solo-${distance}`, distance, surface: "turf", course, courseId, entries: [{ num: 1, horse }],
    plan: { selfNum: null, strategies: { 1: "senko" }, moves: [] }, fieldFactor: 1, aptitudeFactors: false,
  });
}
const straight = (distance, grades = []) => ({ corners: [], width: { min: 25, max: 25 }, finalStraight: distance, grades });

test("1頭だけ（計算v2）：ゴールで余力がほぼ尽きる・上り坂は遅く下り坂は速い・コーナーのぶん遅い・起伏は`courseId`のときだけ入る", () => {
  const flat = solo(2400, straight(2400));
  // 走り切れる一定の速さで走り、ゴールで余力が`W_END`あたりになる。タイムは基準タイムの±5%の内（細かい幅は`tools/measure-solo.mjs`）。
  assert.ok(Math.abs(flat.energyLeft[0] - W_END) < 0.03, `余力 ${flat.energyLeft[0]}`);
  assert.ok(Math.abs(flat.winnerTime / parSecondsFor("turf", 2400) - 1) < 0.05, `${flat.winnerTime}`);
  // 途中に1%の上りを400m置くと遅くなり、同じ下りを置くと速くなる。上りの損のほうが下りの得より大きい。
  const up = solo(2400, straight(2400, [{ from: 0, to: 1000, grade: 0 }, { from: 1000, to: 1400, grade: 0.01 }, { from: 1400, to: 2400, grade: 0 }]));
  const down = solo(2400, straight(2400, [{ from: 0, to: 1000, grade: 0 }, { from: 1000, to: 1400, grade: -0.01 }, { from: 1400, to: 2400, grade: 0 }]));
  assert.ok(up.winnerTime > flat.winnerTime + 0.05, `上り ${up.winnerTime} 平ら ${flat.winnerTime}`);
  assert.ok(down.winnerTime < flat.winnerTime - 0.02, `下り ${down.winnerTime}`);
  assert.ok(up.winnerTime - flat.winnerTime > flat.winnerTime - down.winnerTime);
  // 実際のコースの形（起伏は平ら）は、直線だけより0〜+0.6%遅い（A2）。
  const shape = courseShapeFor("tokyo", "turf", 2400);
  const bends = solo(2400, { ...shape, grades: [] });
  const d = bends.winnerTime / flat.winnerTime - 1;
  assert.ok(d > 0 && d < 0.006, `コーナーの差 ${d}`);
  // `course`を直に渡したレースは`course.grades`だけを見る（無ければ平ら）。`courseId`のレースは起伏の表を読む。
  const noGrades = solo(2400, { corners: shape.corners, width: shape.width, finalStraight: shape.finalStraight });
  assert.equal(noGrades.winnerTime, bends.winnerTime);
  const hills = solo(2400, undefined, "tokyo");
  assert.notEqual(hills.winnerTime, bends.winnerTime);
  const same = solo(2400, { ...shape, grades: gradeSegmentsFor("tokyo", "turf", 2400) });
  assert.equal(same.winnerTime, hills.winnerTime);
});

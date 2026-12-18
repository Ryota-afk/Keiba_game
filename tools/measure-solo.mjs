// レースの計算v2の体の層（`arch/race-sim-v2.md`§3）を、1頭だけ走らせて測る（`arch/race-sim-v2-tuning.md`§7-1のA1・A2。段2）。
// A1：平均の強さの馬1頭・直線だけ・出走馬の強さの倍率1。
//     ①最初の200m÷平均1Fが1.03〜1.07 ②一定の速さで走ったタイムが芝1200・1600・2000・2400・3200mで基準タイムの±2.5%以内。
// A2：同じ馬1頭・実際のコース。直線だけのときとのタイムの差が0〜+0.6%（起伏は平らにして測る）。
//     起伏を入れたときの差はコースごとに記録する（幅は決めていない）。
// ⭐「平均の強さの馬」＝余力の大きさが`TW_REF`になる馬（`staminaCapacity` 0.7）。距離ごとに、スタミナと柔軟性を
//   総当たりして0.7に一番近い馬を作る（ほかの能力は真ん中あたりの値。持続できる速さは1頭だけなら`VC_REF`×その日の出来）。
//   発走の良さとその日の出来は種で変わるので、種を替えて走らせた中央値を出す。
// 使い方： node tools/measure-solo.mjs [種の数=40]
import { runRaceSim } from "../src/sim/index.js";
import { parSecondsFor } from "../src/data/parTimes.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";
import { gradeSegmentsFor } from "../src/data/courseElevation.js";
import { GRADE_SCALE } from "../src/data/grades.js";
import { staminaCapacity, staminaAptitude } from "../src/sim/stamina.js";
import { TW_REF, TW_CAPACITY_REF, VC_REF, START_ACCEL } from "../src/sim/v2/constants.js";

const SEEDS = Number(process.argv[2] ?? 40);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;

/** 真ん中あたりの能力の馬。傾向への適応は真ん中（どの傾向でも1.0）。 */
function horseOf(stamina, flexibility) {
  return {
    id: "solo",
    abilities: { speed: 50, stamina, sharpness: "C+", grit: "C", flexibility, wisdom: "C", health: "C", power: "C", mentalStrength: "C" },
    adaptability: { burst: 1, endurance: 1, attrition: 1 },
  };
}

/** その距離で`staminaCapacity`が0.7に一番近い馬。 */
function referenceHorse(distance) {
  let best = null;
  for (let stamina = 0; stamina <= 100; stamina += 1) {
    for (const flexibility of GRADE_SCALE) {
      const horse = horseOf(stamina, flexibility);
      const capacity = staminaCapacity({ staminaNorm: stamina / 100, distanceApt: staminaAptitude(horse, distance), trendAdaptation: 1 });
      const err = Math.abs(capacity - TW_CAPACITY_REF);
      if (!best || err < best.err) best = { horse, capacity, err };
    }
  }
  return best;
}

const STRAIGHT = (distance) => ({ corners: [], width: { min: 25, max: 25 }, finalStraight: distance, grades: [] });

/** 1頭だけを種の数だけ走らせて、中央値を返す。`course`を渡せばその形（起伏は`course.grades`）、無ければ`courseId`の形と起伏。 */
function solo({ distance, surface = "turf", courseId, course }) {
  const { horse, capacity } = referenceHorse(distance);
  const times = [], first = [], last = [], left = [];
  for (let k = 0; k < SEEDS; k += 1) {
    const entries = [{ num: 1, horse }];
    const sim = runRaceSim({
      engine: "v2", seed: `solo${k}`, raceKey: `solo-${distance}`, distance, surface, courseId, course, entries,
      plan: { selfNum: null, strategies: { 1: "senko" }, moves: [] }, fieldFactor: 1, aptitudeFactors: false,
    });
    const laps = sim.poleTimes.map((p, i) => (p.t - (i ? sim.poleTimes[i - 1].t : 0)) / ((p.d - (i ? sim.poleTimes[i - 1].d : 0)) / 200));
    const avg = sim.winnerTime / (distance / 200);
    times.push(sim.winnerTime);
    if (sim.poleTimes[0].d === 200) first.push(laps[0] / avg);
    last.push(laps[laps.length - 1] / avg);
    left.push(sim.energyLeft[0]);
  }
  return { time: median(times), first: first.length ? median(first) : NaN, last: median(last), left: median(left), capacity };
}

console.log(`1頭だけ・種${SEEDS}個の中央値（計算v2・VC_REF 芝${VC_REF.turf}/ダ${VC_REF.dirt}・TW_REF ${TW_REF}・START_ACCEL ${START_ACCEL}）`);
console.log("\nA1 直線だけ・平ら（幅：最初の200m÷平均1F 1.03〜1.07／タイム÷基準 ±2.5%。ダートは幅を決めていない＝記録だけ）");
console.log("馬場 距離   基準タイム  出たタイム  差      最初の200m÷平均1F  最後の200m÷平均1F  ゴールの余力  余力の大きさ÷TW_REF  判定");
const straightTime = {};
for (const [surface, distance] of [["turf", 1200], ["turf", 1600], ["turf", 2000], ["turf", 2400], ["turf", 3200], ["dirt", 1200], ["dirt", 1800]]) {
  const r = solo({ distance, surface, course: STRAIGHT(distance) });
  straightTime[`${surface}${distance}`] = r.time;
  const par = parSecondsFor(surface, distance);
  const dev = r.time / par - 1;
  const ok = surface === "turf" ? (Math.abs(dev) <= 0.025 && r.first >= 1.03 && r.first <= 1.07 ? "幅の内" : "⚠️幅の外") : "—";
  console.log(
    `${surface.padEnd(5)}${String(distance).padStart(5)}${par.toFixed(2).padStart(11)}${r.time.toFixed(2).padStart(12)}  ${pct(dev).padStart(7)}` +
      `${r.first.toFixed(3).padStart(14)}${r.last.toFixed(3).padStart(19)}${r.left.toFixed(3).padStart(16)}${(r.capacity / TW_CAPACITY_REF).toFixed(3).padStart(16)}       ${ok}`
  );
}

console.log("\nA2 実際のコース（幅：起伏を平らにしたときの、直線だけとの差が0〜+0.6%。起伏を入れたときの差は記録だけ）");
console.log("コース                 コーナーの角度  上りの合計  下りの合計  直線だけ  平らなコース  差(平ら−直線)  起伏あり  差(起伏−平ら)  差(秒)  判定");
const COURSES = [
  ["tokyo", "turf", 2400], ["nakayama", "turf", 2000], ["kokura", "turf", 1200],
  ["tokyo", "turf", 1600], ["nakayama", "turf", 1200], ["nakayama", "turf", 2500], ["kyoto", "turf", 2400], ["kyoto", "turf", 3200],
  ["kyoto", "turf", 1200], ["kokura", "turf", 2000], ["hanshin", "turf", 2000], ["hanshin", "turf", 1600], ["chukyo", "turf", 2000],
  ["hakodate", "turf", 1200], ["sapporo", "turf", 2000], ["fukushima", "turf", 1200], ["niigata", "turf", 1600], ["niigata", "turf", 1000],
  ["nakayama", "dirt", 1800], ["tokyo", "dirt", 1600],
];
for (const [courseId, surface, distance] of COURSES) {
  const shape = courseShapeFor(courseId, surface, distance);
  const segs = gradeSegmentsFor(courseId, surface, distance);
  const up = segs.reduce((a, g) => a + Math.max(0, g.grade) * (g.to - g.from), 0);
  const down = segs.reduce((a, g) => a + Math.max(0, -g.grade) * (g.to - g.from), 0);
  const deg = (shape.corners.reduce((a, c) => a + c.angle, 0) * 180) / Math.PI;
  const k = `${surface}${distance}`;
  const st = straightTime[k] ?? (straightTime[k] = solo({ distance, surface, course: STRAIGHT(distance) }).time);
  const flat = solo({ distance, surface, course: { ...shape, grades: [] } });
  const hill = solo({ distance, surface, courseId });
  const d1 = flat.time / st - 1;
  const ok = d1 >= -0.00005 && d1 <= 0.006 ? "幅の内" : "⚠️幅の外";
  console.log(
    `${`${courseId}:${surface}:${distance}`.padEnd(24)}${`${deg.toFixed(0)}°`.padStart(8)}${`${up.toFixed(2)}m`.padStart(12)}${`${down.toFixed(2)}m`.padStart(11)}` +
      `${st.toFixed(2).padStart(10)}${flat.time.toFixed(2).padStart(12)}${pct(d1).padStart(13)}${hill.time.toFixed(2).padStart(12)}${pct(hill.time / flat.time - 1).padStart(12)}${(hill.time - flat.time).toFixed(2).padStart(9)}   ${ok}`
  );
}

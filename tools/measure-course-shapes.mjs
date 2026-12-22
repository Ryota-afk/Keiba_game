// コースの形（`data/raceCourseShapes.js`）を変えたときに、レースの計算の結果がどれだけ動くかを
// 競馬場×芝ダ×距離ごとに測る（CLAUDE.md §10。`devlog/wave21.md`§19で、コーナーの位置を図の値に直す前と後に使った）。
// 出すもの：勝ちタイム÷狙いのタイム（中央値）／脚質ごとの「勝った数÷見込む数」／馬番の内・中・外ごとの同じ比／
// 外を回った距離の平均(m)。同じ種・同じ出走馬（架空馬16頭・脚質は馬番を4で割った余り）なので、前と後をそのまま比べられる。
// 使い方： node tools/measure-course-shapes.mjs [1コースあたりのレース数=60] [v1|v2] [json]
//   3つ目に`json`を付けると、表の代わりに行の配列をJSONで出す（前と後の差を取る用）。
import { runRaceSim, buildPlan, fieldSpeedFactor } from "../src/sim/index.js";
import { parSecondsFor } from "../src/data/parTimes.js";
import { generateHorse } from "../src/domain/horse.js";
import { JRA_COURSES } from "../src/data/courses.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";

const RACES = Number(process.argv[2] ?? 60);
const ENGINE = process.argv[3] ?? "v1";
const AS_JSON = process.argv[4] === "json";
const SIZE = 16;
const STRATS = ["nige", "senko", "sashi", "oikomi"];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const rows = [];
for (const course of JRA_COURSES) {
  for (const surface of ["turf", "dirt"]) {
    for (const distance of course.profile[surface]) {
      const ratios = [];
      const wins = { nige: 0, senko: 0, sashi: 0, oikomi: 0 };
      const band = [0, 0, 0]; // 馬番1〜5・6〜11・12〜16
      let extra = 0;
      for (let r = 0; r < RACES; r += 1) {
        const seed = `cs${r}`;
        const entries = [];
        for (let i = 0; i < SIZE; i += 1) entries.push({ num: i + 1, horse: generateHorse(`${seed}-h${i}`, { bornYear: 1974 }) });
        // 脚質は馬番とレースの番号から（どの脚質も全部の馬番に同じ回数だけ当たる）。
        const plan = buildPlan(entries, (e) => STRATS[(e.num + r) % 4], null);
        const sim = runRaceSim({ seed, raceKey: `${seed}-${distance}`, distance, surface, courseId: course.id, entries, plan, engine: ENGINE });
        ratios.push(sim.winnerTime / (parSecondsFor(surface, distance) / fieldSpeedFactor(entries, surface, distance)));
        const w = entries[(sim.officialOrder ?? sim.order)[0]].num;
        wins[STRATS[(w + r) % 4]] += 1;
        band[w <= 5 ? 0 : w <= 11 ? 1 : 2] += 1;
        extra += sim.extraMeters.reduce((a, b) => a + b, 0) / SIZE;
      }
      const shape = courseShapeFor(course.id, surface, distance);
      rows.push({
        key: `${course.id}:${surface}:${distance}`, loop: shape.loop, races: RACES, ratio: median(ratios),
        // 見込む数＝レース数×その組の頭数÷16
        nige: wins.nige / (RACES / 4), senko: wins.senko / (RACES / 4), sashi: wins.sashi / (RACES / 4), oikomi: wins.oikomi / (RACES / 4),
        inner: band[0] / (RACES * 5 / SIZE), middle: band[1] / (RACES * 6 / SIZE), outer: band[2] / (RACES * 5 / SIZE),
        extraMeters: extra / RACES,
      });
    }
  }
}
if (AS_JSON) {
  console.log(JSON.stringify(rows));
} else {
  console.log(`1コースあたり${RACES}レース（16頭・架空馬・種cs0〜cs${RACES - 1}・傷み0・計算${ENGINE}）`);
  console.log("コース                       勝ちタイム÷狙い  逃げ  先行  差し  追込   内   中   外   外を回った距離");
  const f = (x) => x.toFixed(2).padStart(6);
  for (const r of rows) {
    console.log(`${r.key.padEnd(26)}${r.loop.padEnd(9)}${r.ratio.toFixed(4)}  ${f(r.nige)}${f(r.senko)}${f(r.sashi)}${f(r.oikomi)} ${f(r.inner)}${f(r.middle)}${f(r.outer)}${r.extraMeters.toFixed(1).padStart(8)}m`);
  }
}

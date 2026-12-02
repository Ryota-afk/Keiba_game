// その日の芝の馬場の情報（使用コース・柵から見た傷み）。レースの計算（`sim/raceSim.js`の`input.turfWearBands`）と、
// レースの前にプレイヤーへ見せる画面（週の画面の「内側に傷みがあります」）が同じ値を読むための入口
// （`devlog/wave17.md`§1・§2・`devlog/wave20.md`§15）。
// 純ロジック（JSX無し）。⭐規則は全馬・全レース同じ（プレイヤーの鞍だけ別の求め方をしない。CLAUDE.md §1）。

import { meetingDayFor } from "../data/jraMeetingSchedule.js";
import { turfGroundFor } from "../data/turfRail.js";
import { weekOfYear } from "../data/calendar.js";

/**
 * あるレースの芝の馬場の情報。
 * @param {{ courseId: string, surface: string, day?: string }} race - `day`＝"sat"|"sun"（開催カードのレースが持つ値。無ければ土曜扱い）
 * @param {number} week - 絶対週（年をまたいで数える。暦の週への変換はここでする）
 * @returns {{ courseId: string, surface: string, wear: number, wearBands: {from:number, amount:number}[],
 *   railCourse: string|null, round: number|null, dayNo: number|null }}
 *   `wear`＝その日の柵沿いの傷み0〜1（`data/turfRail.js`の`turfGroundFor`。ダート・開いていない週は0）。
 *   `wearBands`＝その日の柵から見た傷みの帯（simに渡す形。柵から`x`mの傷みは`wearAtLane(wearBands, x)`・x=0で`wear`）。
 *   `railCourse`＝使用コース（芝は"A"〜"D"・ダートと開いていない週はnull）。
 *   `round`・`dayNo`＝「第◯回・◯日目」（`meetingDayFor`。芝・ダート両方で出す。開いていない週はnull）。
 */
export function turfReportFor(race, week) {
  const turf = race.surface === "turf";
  const w = weekOfYear(week);
  const md = meetingDayFor(race.courseId, w, race.day);
  const ground = turf ? turfGroundFor(race.courseId, w, race.day) : null;
  return {
    courseId: race.courseId,
    surface: race.surface,
    wear: ground ? ground.wear : 0,
    wearBands: ground ? ground.bands : [],
    railCourse: ground ? ground.railCourse : null,
    round: md ? md.round : null,
    dayNo: md ? md.dayNo : null,
  };
}

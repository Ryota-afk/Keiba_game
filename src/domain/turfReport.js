// その日の芝の馬場の情報（内の傷み・使用コース）。レースの計算（`sim/raceSim.js`の`input.turfWear`）と、
// レースの前にプレイヤーへ見せる画面（段4・未作成）が同じ値を読むための入口（`devlog/wave17.md`§1・§2）。
// 純ロジック（JSX無し）。⭐規則は全馬・全レース同じ（プレイヤーの鞍だけ別の求め方をしない。CLAUDE.md §1）。

import { turfWearFor, meetingDayFor } from "../data/jraMeetingSchedule.js";
import { weekOfYear } from "../data/calendar.js";

/**
 * ⚠️**仮**：柵を外へ動かす日（Bコース以降）はまだ入れていない。今はどの芝のレースも最内柵（Aコース）で走り、
 * 傷みは連続開催の中で直線的に増えるだけ（`data/jraMeetingSchedule.js`の`turfWearFor`・`design/jra-courses.md`§5）。
 */
export const RAIL_COURSE_DEFAULT = "A";

/**
 * あるレースの芝の馬場の情報。
 * @param {{ courseId: string, surface: string, day?: string }} race - `day`＝"sat"|"sun"（開催カードのレースが持つ値。無ければ土曜扱い）
 * @param {number} week - 絶対週（年をまたいで数える。暦の週への変換はここでする）
 * @returns {{ courseId: string, surface: string, wear: number, railCourse: string|null, round: number|null, dayNo: number|null }}
 *   `wear`＝内の芝の傷み0〜1（0＝連続開催の初週・1＝最終週。ダートは0）。
 *   `railCourse`＝使用コース（芝は今は常に"A"・ダートはnull）。
 *   `round`・`dayNo`＝「第◯回・◯日目」（`meetingDayFor`。芝・ダート両方で出す。開いていない週はnull）。
 */
export function turfReportFor(race, week) {
  const turf = race.surface === "turf";
  const md = meetingDayFor(race.courseId, weekOfYear(week), race.day);
  return {
    courseId: race.courseId,
    surface: race.surface,
    wear: turf ? turfWearFor(race.courseId, weekOfYear(week)) : 0,
    railCourse: turf ? RAIL_COURSE_DEFAULT : null,
    round: md ? md.round : null,
    dayNo: md ? md.dayNo : null,
  };
}

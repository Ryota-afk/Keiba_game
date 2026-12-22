// 「攻める」を選ぶ一覧・制裁・騎乗停止の週の並びの文字づくり
// （見本：`design/mocks/discipline-week-v2.html`の案2・2026-11-29に合意）。
// DOM無し・JSX無し（Node単体で検証できる）。`data/`と`view/`だけに依存。
// 計算はしない——決まった値（`domain/discipline.js`・`advanceWeek`の`sanctions`）を画面の言葉に直すだけ。

import { DAY } from "../data/weekDays.js";
import { findCourse } from "../data/courses.js";
import { raceNumberLabel } from "./raceNumberView.js";
import { raceHeadline, monthWeekLabel } from "./weekOffersView.js";

const DAY_LABEL = Object.freeze({ [DAY.SAT]: "土曜", [DAY.SUN]: "日曜" });

/** 攻める馬があるときに出す2行（1行目＝攻めると何をするか、2行目＝制裁）。 */
export const FORCE_MEANING_TEXT = "早めに追い出します。前がふさがったら割って出ます";
export const FORCE_WARNING_TEXT = "ほかの馬の進路を狭めると騎乗停止か過怠金になります";

/**
 * 3か月以内に騎乗停止の前歴があるときの1行。
 * @param {number|null} endsAt - `repeatWindowEndsAt`の戻り値（絶対週）。nullなら出さない
 * @returns {string|null}
 */
export function repeatWindowText(endsAt) {
  return endsAt == null ? null : `${monthWeekLabel(endsAt)}までは制裁が1段重くなります`;
}

/**
 * 乗ると決めた馬を「土曜→日曜」「レース番号の小さい順」に組む（「この週を進める」の上の一覧）。
 * 乗る馬の無い日は出さない。
 * @param {object[]} pickedRequests - 乗ると決めた依頼（`generateWeeklyRequests`の要素）
 * @param {(horseId: string) => string} horseNameOf
 * @returns {{ day: string, dayLabel: string, courseName: string,
 *   picks: { horseId: string, raceNo: string, horseName: string, surface: string,
 *            surfaceLabel: string, distanceLabel: string, classLabel: string }[] }[]}
 */
export function forcePickGroups(pickedRequests, horseNameOf) {
  const groups = [];
  for (const day of [DAY.SAT, DAY.SUN]) {
    const dayRequests = pickedRequests
      .filter((r) => (r.day === DAY.SUN ? DAY.SUN : DAY.SAT) === day)
      .sort((a, b) => (a.raceNumber ?? 99) - (b.raceNumber ?? 99));
    if (dayRequests.length === 0) continue;
    groups.push({
      day,
      dayLabel: DAY_LABEL[day],
      courseName: findCourse(dayRequests[0].courseId)?.name ?? dayRequests[0].courseId,
      picks: dayRequests.map((r) => {
        const head = raceHeadline(r);
        return {
          horseId: r.horseId,
          raceNo: raceNumberLabel(r.raceNumber),
          horseName: horseNameOf(r.horseId),
          surface: r.surface,
          surfaceLabel: head.surfaceLabel,
          distanceLabel: head.distanceLabel,
          classLabel: head.classLabel,
        };
      }),
    });
  }
  return groups;
}

/**
 * 今週から`count`週ぶんの並び（騎乗停止の週を面の明暗で見せる）。
 * @param {number} week - 今週（絶対週）
 * @param {(week: number) => boolean} isStopWeek - その週が騎乗停止か
 * @returns {{ week: number, label: string, isStop: boolean, isNow: boolean }[]}
 */
export function suspensionStrip(week, isStopWeek, count = 4) {
  return Array.from({ length: count }, (_, i) => ({
    week: week + i,
    label: monthWeekLabel(week + i),
    isStop: isStopWeek(week + i),
    isNow: i === 0,
  }));
}

/**
 * 週の結果の画面の「制裁」の段の1行。
 * @param {object} sanction - `advanceWeek`の`sanctions`の1件
 * @param {object|null} ride - その鞍（`buildWeekResultSummary`の`rides`の1件。`day`・`courseName`・`raceNumber`・`horseName`）
 * @param {string} victimName - 相手の馬名
 * @returns {{ key: string, label: string, reason: string, penalty: string, period: string }}
 *   `period`＝止まる週（「10月4週」「7月1週〜7月2週」）。過怠金は空文字
 */
export function sanctionLine(sanction, ride, victimName) {
  const where = ride
    ? `${DAY_LABEL[ride.day] ?? ""}${ride.courseName ?? ""}${raceNumberLabel(ride.raceNumber)}`
    : sanction.raceName ?? "";
  const label = [where, ride?.horseName ?? ""].filter(Boolean).join("　");
  const isSuspend = sanction.sanction === "suspend";
  return {
    key: `${sanction.raceId}-${sanction.horseId}`,
    label,
    reason: sanction.kind === "bumped" ? `${victimName}を押しのけました` : `${victimName}の進路を狭めました`,
    penalty: isSuspend ? `騎乗停止 ${sanction.weeks}週` : `過怠金 ${sanction.fine.toLocaleString("ja-JP")}円`,
    period: !isSuspend
      ? ""
      : sanction.startWeek === sanction.endWeek
        ? monthWeekLabel(sanction.startWeek)
        : `${monthWeekLabel(sanction.startWeek)}〜${monthWeekLabel(sanction.endWeek)}`,
  };
}

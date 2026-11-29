// 週の結果画面（`screens/WeekResultScreen.jsx`）に渡すデータを組む純関数
// （ARCHITECTURE.md §2「週の流れ」・2026-09-25のユーザー決定「案C 掲示板」）。
// `advanceWeek`（`domain/weekLoop.js`）が返した値から、画面が必要とする形へ整えるだけの
// 合成レイヤー。JSX無し。
//
// ⚠️`view/weekOffersView.js`の`formatWeekLabel`をそのまま使う（週表記の書式を2箇所に
// 持たないため）。`view/`側は`domain/`をimportしない一方通行を守ったままなので、
// `domain → view`のこの1本の参照はサイクルにならない。

import { formatWeekLabel, raceHeadline, raceHeadlineText } from "../view/weekOffersView.js";
import { findCourse } from "../data/courses.js";
import { courseRaceLabel } from "../view/raceNumberView.js";
import { sanctionLine } from "../view/disciplineView.js";
import { classDisplayName } from "../data/classes.js";
import { gradedRacesForYear } from "../data/gradedRacesByYear.js";
import { weekOfYear } from "../data/calendar.js";
import { MAIN_MOUNT_RIDES_REQUIRED, isMainMount } from "./mainMount.js";
import { trustFor } from "./player.js";
import { assignStablePrimaryJockeys, jockeyIdForHorse } from "./jockeyAssignment.js";

// 「信頼が大きく動いた」を言葉で表すときの境目。⚠️根拠の無い仮の値
// （2026-09-25・ユーザーに根拠が無いと伝えた上で、それでも言葉で出すことが決まった）。
// `domain/notifications.js`の`BIG_TRUST_CHANGE_THRESHOLD`（通知を出すかどうかの境目・4）
// とは別物——あちらは「知らせるかどうか」、こちらは「大きい／小さいをどの言葉にするか」。
export const TRUST_BIG_CHANGE_WORD = 5;

function trustChangeWord(delta) {
  if (delta >= TRUST_BIG_CHANGE_WORD) return "bigUp";
  if (delta > 0) return "up";
  if (delta <= -TRUST_BIG_CHANGE_WORD) return "bigDown";
  return "down"; // delta < 0（0はここへ来る前に呼び出し側で除外する）
}

/**
 * その週の重賞のうち、実際に行われたもの（1着の馬が見つかったもの）だけを組む。
 * ⚠️勝ち騎手は、`domain/weekLoop.js`が勝った1走の記録（`recentFinishes[0].jockeyId`）に
 * 添えた、実際にレースへ渡した騎手を使う（騎乗は週の最初に日ごとに割り当てられ、
 * あとからは求められないため）。記録が無い古い状態は、従来の厩舎の主戦
 * （`jockeyIdForHorse`）で補う。プレイヤーがその馬に乗った週はプレイヤー自身が騎手なので、
 * `rides`（この週プレイヤーが乗った鞍）にその馬がいればプレイヤーの名前を使う。
 */
function buildGradedResults(afterRoster, afterPlayer, rides, week, year) {
  const racesThisWeek = gradedRacesForYear(year).filter((r) => r.week === weekOfYear(week));
  if (racesThisWeek.length === 0) return [];

  const stableJockeys = assignStablePrimaryJockeys(afterRoster.stables, afterRoster.npcJockeys);
  const jockeyById = new Map(afterRoster.npcJockeys.map((j) => [j.id, j]));
  const riddenHorseIds = new Set(rides.map((r) => r.horseId));

  const results = [];
  for (const race of racesThisWeek) {
    const winner = afterRoster.horses.find((h) => {
      const last = h.record?.recentFinishes?.[0];
      return last && last.week === week && last.raceName === race.name && last.position === 1;
    });
    if (!winner) continue; // 行われなかった（候補不足等）

    const jockeyName = riddenHorseIds.has(winner.id)
      ? afterPlayer.jockey.name
      : jockeyById.get(winner.record.recentFinishes[0].jockeyId ?? jockeyIdForHorse(winner, stableJockeys))?.name ?? "";

    const last = winner.record.recentFinishes[0];
    results.push({
      raceName: race.name,
      courseName: findCourse(race.courseId)?.name ?? race.courseId,
      surface: race.surface,
      distance: race.distance,
      winnerName: winner.name,
      jockeyName,
      popularity: last.popularity ?? null,
      fieldSize: last.fieldSize ?? null,
    });
  }
  return results;
}

/**
 * 週の結果画面に渡すデータを組む。純関数。
 * @param {{ beforePlayer: object, afterPlayer: object, afterRoster: object,
 *   rides: object[], week: number, year: number, growth?: { aptitudeChanges: object[],
 *   rankChange: {from:string, to:string, week:number}|null } }} args - `week`・`year`は
 *   進める前の絶対週・暦年（`beforePlayer.currentWeek`・`beforePlayer.currentYear`）。
 *   `sanctions`・`demotions`は`advanceWeek`の戻り値の同じ名前の欄（制裁・降着の鞍。渡されなければ空）。
 *   `rides`・`afterPlayer`・`afterRoster`・`growth`は`advanceWeek`の戻り値の
 *   `rides`・`player`・`roster`・`growth`（`growth`は⚠️2026-09-27追加・画面ではまだ使わない
 *   ——ARCHITECTURE.md §4「適性の成長」・§8「騎手ランク」）。
 */
export function buildWeekResultSummary({
  beforePlayer,
  afterPlayer,
  afterRoster,
  rides,
  week,
  year,
  growth,
  sanctions = [],
  demotions = [],
}) {
  const horseById = new Map(afterRoster.horses.map((h) => [h.id, h]));
  const demotionByHorseId = new Map(demotions.map((d) => [d.horseId, d]));

  const rideSummaries = rides.map((ride) => ({
    horseId: ride.horseId,
    horseName: ride.horseName,
    day: ride.day ?? null, // "sat"/"sun"（古い記録には無い）
    courseId: ride.courseId,
    courseName: findCourse(ride.courseId)?.name ?? ride.courseId,
    raceNumber: ride.raceNumber ?? null, // 第13弾§22
    raceLabel: courseRaceLabel(ride.courseId, ride.raceNumber), // 「小倉 3R」（`view/raceNumberView.js`）
    raceId: ride.raceId ?? null,
    surface: ride.surface,
    distance: ride.distance,
    className: ride.raceName ?? classDisplayName(ride.classId),
    // 週の画面と同じ見出し（`view/weekOffersView.js`）：`headline`＝芝ダ字・距離・格の部品、
    // `headlineText`＝「ダート1700m 未勝利」の1行。
    headline: raceHeadline(ride),
    headlineText: raceHeadlineText(ride),
    fell: ride.fell,
    position: ride.position,
    fieldSize: ride.fieldSize,
    popularity: ride.popularity,
    won: ride.won,
    // 降着の鞍だけ：入線の順位（`advanceWeek`の`demotions`）。`position`は確定の着順のまま。画面は「2→3着」と「降着」を出す。
    ...(demotionByHorseId.has(ride.horseId) && !ride.fell
      ? { arrivalPosition: demotionByHorseId.get(ride.horseId).arrivalPosition }
      : {}),
    income: ride.income,
    // ⭐⑭（`domain/horseForm.js`）：性（"colt"|"filly"|"gelding"）・馬齢・毛色のid・当日の馬体重（kg）と前走比（kg）。
    // 古い記録には無い（null）。⚠️前走比は画面との取り決めで、nullは初出走だけ・前走の体重が分からなければ
    // 欄ごと無い（undefined）——`?? null`で潰さない。
    gender: ride.gender ?? null,
    age: ride.age ?? null,
    coat: ride.coat ?? null,
    bodyKg: ride.bodyKg ?? null,
    ...(ride.bodyKgDiff !== undefined ? { bodyKgDiff: ride.bodyKgDiff } : {}),
  }));

  const mainMounts = [];
  for (const ride of rides) {
    if (ride.fell) continue; // 落馬した鞍は対象外
    if (isMainMount(beforePlayer.mainMounts, ride.horseId)) continue; // 既に主戦だった馬は対象外
    const entry = afterPlayer.mainMounts[ride.horseId] ?? { rides: 0, hasWon: false, isMain: false };
    mainMounts.push({
      horseId: ride.horseId,
      horseName: ride.horseName,
      status: entry.isMain ? "became" : "progress",
      ridesLeft: Math.max(0, MAIN_MOUNT_RIDES_REQUIRED - entry.rides),
      needsWin: !entry.hasWon,
    });
  }

  // 乗った鞍の厩舎を先に並べ、そのあとに乗っていない厩舎を足す。⚠️主戦を断って下がった
  // 信頼（乗っていない厩舎で起きる）もここに出す——`bigTrustChange`通知の閾値4に
  // 減点2が届かず、断った後に下がったことを見せる経路が無かった（`TODO.md` #100）。
  const stableIds = new Set();
  for (const ride of rides) {
    const stableId = horseById.get(ride.horseId)?.stableId;
    if (stableId) stableIds.add(stableId);
  }
  for (const stableId of Object.keys({ ...beforePlayer.trainerTrust, ...afterPlayer.trainerTrust })) {
    stableIds.add(stableId);
  }
  const stableById = new Map(afterRoster.stables.map((s) => [s.id, s]));
  const trust = [];
  for (const stableId of stableIds) {
    const before = trustFor(beforePlayer.trainerTrust, stableId);
    const after = trustFor(afterPlayer.trainerTrust, stableId);
    const delta = after - before;
    if (delta === 0) continue;
    trust.push({
      stableId,
      trainerName: stableById.get(stableId)?.trainerName ?? stableId,
      delta,
      change: trustChangeWord(delta),
    });
  }

  // 「制裁」の段（`advanceWeek`の`sanctions`＝プレイヤーの分）。文字づくりは`view/disciplineView.js`。
  const sanctionLines = sanctions.map((s) =>
    sanctionLine(
      s,
      rideSummaries.find((r) => r.horseId === s.horseId) ?? null,
      horseById.get(s.victimHorseId)?.name ?? s.victimHorseId
    )
  );

  return {
    weekLabel: formatWeekLabel(year, week),
    moneyGained: afterPlayer.money - beforePlayer.money,
    moneyAfter: afterPlayer.money,
    rides: rideSummaries,
    sanctions: sanctionLines,
    mainMounts,
    trust,
    graded: buildGradedResults(afterRoster, afterPlayer, rides, week, year),
    // ⭐画面ではまだ使わない（ARCHITECTURE.md §4「適性の成長」・§8「騎手ランク」・
    // `devlog/wave12.md`§9）。渡されなければ空にしておく（呼び出し側が古いままでも壊れない）。
    growth: growth ?? { aptitudeChanges: [], rankChange: null },
  };
}

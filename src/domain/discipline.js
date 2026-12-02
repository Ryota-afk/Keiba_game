// 斜行の制裁（騎乗停止・過怠金）。6-2b・2026-11-29（`devlog/wave18.md`§2・§4・`arch/judgment.md`「制裁」）。
// 純ロジック（JSX無し。`data/`・`core/`だけに依存。`weekLoop.js`・`bootstrap.js`が呼ぶ）。
// ⭐全騎手同じ規則（CLAUDE.md §1。NPCもプレイヤーも同じ関数・同じ形の記録）。違いは「引く先の財布があるか」だけ
//   （プレイヤーは`player.money`から引き、NPCは年ごとの記録に積むだけ。引く処理は`weekLoop.js`）。
//
// 規則（`devlog/wave18.md`§2のユーザー決定）：
//   ・斜行の種類→制裁：降着に当たる妨害（`kind:"demotion"`）＝停止2週／相手に手綱を引かせた（`"checked"`）＝停止1週／押しのけただけ（`"bumped"`）＝過怠金。
//   ・1つのレースで同じ騎手に何件あっても、一番重い1件だけ。
//   ・3か月（13週）以内に騎乗停止の前歴があれば1段重く（過怠金→1週・1週→2週・2週→3週）。前歴に数えるのは騎乗停止だけ。
//   ・停止の始まり：2019年までは翌週から・2020年からは2週後から（1993年までの即時・翌日も翌週へ丸める）。停止が重なれば、前の停止の最後の週の次から。
//   ・過怠金：3万・5万・10万円を2：3：4で引く（`core/rng.js`の`RNG_STREAMS.FINE`）。

import { streamRandom, RNG_STREAMS } from "../core/rng.js";

export const SANCTION = Object.freeze({ NONE: "none", FINE: "fine", SUSPEND: "suspend" });

/** 斜行の種類ごとの最初の制裁（週数0＝過怠金）。 */
export const BASE_SUSPEND_WEEKS = Object.freeze({ demotion: 2, checked: 1, bumped: 0 });
/** 重さの順（1つのレースの一番重い1件を選ぶ）。 */
const KIND_SEVERITY = Object.freeze({ bumped: 1, checked: 2, demotion: 3 });
/** 繰り返しで重くなる停止の上限（2週の繰り返し＝3週。それ以上は重くしない）。 */
export const MAX_SUSPEND_WEEKS = 3;
/** 「3か月以内」＝13週。 */
export const REPEAT_WINDOW_WEEKS = 13;
/** 過怠金の額と割合（実例の件数：3万2件・5万3件・10万4件＝`design/jra-courses.md`§6）。 */
export const FINE_AMOUNTS = Object.freeze([
  { amount: 30000, weight: 2 },
  { amount: 50000, weight: 3 },
  { amount: 100000, weight: 4 },
]);
/** 停止が2020年から2週後になる（それより前は翌週）。 */
export const TWO_WEEK_DELAY_FROM_YEAR = 2020;

let enabled = true;
/** 計測の道具用：`false`にすると制裁を一切科さない（「制裁なし」の比較）。ゲームの計算には使わない。 */
export function setDisciplineEnabled(flag) {
  enabled = !!flag;
}

export function emptyDiscipline() {
  return { suspendedWeeks: [], recent: [] };
}

/** その週（絶対週）に騎乗停止中か。NPCもプレイヤーも同じ関数。古いセーブ（欄が無い）は偽。 */
export function isSuspended(jockey, week) {
  const weeks = jockey?.discipline?.suspendedWeeks;
  return !!weeks && weeks.length > 0 && weeks.includes(week);
}

/** その週に騎乗停止中の騎手のidの集合。 */
export function suspendedJockeyIds(jockeys, week) {
  const ids = new Set();
  for (const j of jockeys) if (isSuspended(j, week)) ids.add(j.id);
  return ids;
}

/** 停止の最初の週。斜行が起きた週`week`・その年`year`から。 */
export function suspensionStartWeek(week, year) {
  return year >= TWO_WEEK_DELAY_FROM_YEAR ? week + 2 : week + 1;
}

/** 斜行の種類だけで決まる最初の制裁。`kind`が制裁の対象外なら`null`。 */
export function baseSanction(kind) {
  if (!(kind in BASE_SUSPEND_WEEKS)) return null;
  const weeks = BASE_SUSPEND_WEEKS[kind];
  return weeks > 0 ? { sanction: SANCTION.SUSPEND, weeks } : { sanction: SANCTION.FINE, weeks: 0 };
}

/** 同じレース・同じ騎手の斜行の記録の中で一番重い1件。 */
export function heaviestFoul(fouls) {
  let best = null;
  for (const f of fouls) {
    if (!(f.kind in KIND_SEVERITY)) continue;
    if (!best || KIND_SEVERITY[f.kind] > KIND_SEVERITY[best.kind]) best = f;
  }
  return best;
}

/** 3か月（13週）以内に騎乗停止の前歴があるか。前歴に数えるのは騎乗停止だけ（過怠金は数えない）。 */
export function hasRecentSuspension(jockey, week) {
  const recent = jockey?.discipline?.recent ?? [];
  return recent.some((r) => r.sanction === SANCTION.SUSPEND && week - r.week <= REPEAT_WINDOW_WEEKS && week - r.week >= 0);
}

/**
 * 制裁を決める（前歴で1段重くする）。
 * @returns {{ sanction: string, weeks: number, escalated: boolean }|null} 制裁の対象外の種類なら`null`
 */
export function sanctionFor(kind, jockey, week) {
  const base = baseSanction(kind);
  if (!base) return null;
  if (!hasRecentSuspension(jockey, week)) return { ...base, escalated: false };
  // 過怠金→1週・1週→2週・2週→3週（上限3週）
  const weeks = Math.min(MAX_SUSPEND_WEEKS, base.weeks + 1);
  return { sanction: SANCTION.SUSPEND, weeks, escalated: true };
}

/** 過怠金の額（3万・5万・10万円を2：3：4）。週×レース×騎手で固定。 */
export function fineAmount(saveSeed, week, raceId, jockeyId) {
  const r = streamRandom(saveSeed, RNG_STREAMS.FINE, week, raceId, jockeyId)();
  const total = FINE_AMOUNTS.reduce((s, f) => s + f.weight, 0);
  let acc = 0;
  for (const f of FINE_AMOUNTS) {
    acc += f.weight / total;
    if (r < acc) return f.amount;
  }
  return FINE_AMOUNTS[FINE_AMOUNTS.length - 1].amount;
}

/**
 * 1件の制裁を騎手へ書き込む。純関数。
 * @param {object} jockey
 * @param {object} rec - `{ week, year, raceId, raceName, horseId, victimHorseId, kind, sanction, weeks, fine, escalated }`
 * @returns {object} 新しい騎手（`discipline`・`sanctionsByYear`を更新）
 */
export function recordSanction(jockey, rec) {
  const d = jockey.discipline ?? emptyDiscipline();
  // 過ぎた停止の週は捨てる。停止が重なったら前の停止の最後の週の次から。
  const pending = d.suspendedWeeks.filter((w) => w >= rec.week);
  let startWeek = null;
  let endWeek = null;
  let suspendedWeeks = pending;
  if (rec.sanction === SANCTION.SUSPEND) {
    const last = pending.length > 0 ? Math.max(...pending) : -Infinity;
    startWeek = Math.max(suspensionStartWeek(rec.week, rec.year), last + 1);
    endWeek = startWeek + rec.weeks - 1;
    suspendedWeeks = [...pending];
    for (let w = startWeek; w <= endWeek; w += 1) suspendedWeeks.push(w);
  }
  const record = { ...rec, startWeek, endWeek };
  // 前歴の判定に要るのは13週以内だけ。画面のために最後の1件は古くても残す。
  const kept = d.recent.filter((r) => rec.week - r.week <= REPEAT_WINDOW_WEEKS);
  const recent = kept.length > 0 || d.recent.length === 0 ? [...kept, record] : [...d.recent.slice(-1), record];
  const year = rec.year;
  const prev = jockey.sanctionsByYear?.[year] ?? { suspensions: 0, suspendedWeeks: 0, fines: 0, fineTotal: 0 };
  const sanctionsByYear = {
    ...(jockey.sanctionsByYear ?? {}),
    [year]: {
      suspensions: prev.suspensions + (rec.sanction === SANCTION.SUSPEND ? 1 : 0),
      suspendedWeeks: prev.suspendedWeeks + (rec.sanction === SANCTION.SUSPEND ? rec.weeks : 0),
      fines: prev.fines + (rec.fine > 0 ? 1 : 0),
      fineTotal: prev.fineTotal + (rec.fine ?? 0),
    },
  };
  return { ...jockey, discipline: { suspendedWeeks, recent }, sanctionsByYear };
}

/**
 * その週の斜行の記録から制裁を決め、騎手へ書き込む。純関数。
 * @param {{ saveSeed: number|string, week: number, year: number,
 *   fouls: { raceId: string, raceName?: string|null, jockeyId: string|null, horseId: string, victimHorseId: string, kind: string }[],
 *   jockeys: Map<string, object>|object[], orderOf?: (raceId: string) => number }} args
 *   `jockeys`＝制裁を科しうる全騎手（NPCとプレイヤー）。`orderOf`＝レースの並び（日・レースの番号の順。
 *   同じ週に2件あれば先のものが後のものの前歴になる）。無ければ渡された順。
 * @returns {{ jockeys: Map<string, object>, records: (object & { jockeyId: string })[] }}
 *   `jockeys`＝変わった騎手だけ（id→新しい騎手）。`records`＝科した制裁の一覧（誰が・何・何週・いくら・いつから）
 */
export function applyWeekSanctions({ saveSeed, week, year, fouls, jockeys, orderOf }) {
  const changed = new Map();
  const records = [];
  if (!enabled || fouls.length === 0) return { jockeys: changed, records };
  const byId = jockeys instanceof Map ? jockeys : new Map(jockeys.map((j) => [j.id, j]));
  // レース×騎手ごとに一番重い1件へまとめる
  const groups = new Map(); // raceId -> Map<jockeyId, fouls[]>
  const raceOrderIndex = new Map();
  fouls.forEach((f, i) => {
    if (!f.jockeyId) return;
    let g = groups.get(f.raceId);
    if (!g) {
      g = new Map();
      groups.set(f.raceId, g);
      raceOrderIndex.set(f.raceId, i);
    }
    const list = g.get(f.jockeyId) ?? [];
    list.push(f);
    g.set(f.jockeyId, list);
  });
  const raceIds = [...groups.keys()].sort((a, b) => {
    const d = (orderOf?.(a) ?? 0) - (orderOf?.(b) ?? 0);
    return d !== 0 ? d : raceOrderIndex.get(a) - raceOrderIndex.get(b);
  });
  for (const raceId of raceIds) {
    for (const [jockeyId, list] of groups.get(raceId)) {
      const jockey = changed.get(jockeyId) ?? byId.get(jockeyId);
      if (!jockey) continue;
      const foul = heaviestFoul(list);
      if (!foul) continue;
      const s = sanctionFor(foul.kind, jockey, week);
      if (!s) continue;
      const fine = s.sanction === SANCTION.FINE ? fineAmount(saveSeed, week, raceId, jockeyId) : 0;
      const rec = {
        week,
        year,
        raceId,
        raceName: foul.raceName ?? null,
        horseId: foul.horseId,
        victimHorseId: foul.victimHorseId,
        kind: foul.kind,
        sanction: s.sanction,
        weeks: s.weeks,
        fine,
        escalated: s.escalated,
      };
      const next = recordSanction(jockey, rec);
      changed.set(jockeyId, next);
      const stored = next.discipline.recent[next.discipline.recent.length - 1];
      records.push({ ...stored, jockeyId });
    }
  }
  return { jockeys: changed, records };
}

/**
 * 画面のための取り出し口：今後の停止の期間（連続した週のまとまり）。
 * @returns {{ startWeek: number, endWeek: number }|null} `week`以降で最初の停止のまとまり
 */
export function upcomingSuspension(jockey, week) {
  const weeks = (jockey?.discipline?.suspendedWeeks ?? []).filter((w) => w >= week).sort((a, b) => a - b);
  if (weeks.length === 0) return null;
  let end = weeks[0];
  for (const w of weeks) {
    if (w === end + 1 || w === end) end = w;
    else break;
  }
  return { startWeek: weeks[0], endWeek: end };
}

/** 画面のための取り出し口：次の斜行が1段重くなる期間の終わり（絶対週）。前歴が無い・もう過ぎていれば`null`。 */
export function repeatWindowEndsAt(jockey, week) {
  const recent = (jockey?.discipline?.recent ?? []).filter((r) => r.sanction === SANCTION.SUSPEND);
  if (recent.length === 0) return null;
  const end = recent[recent.length - 1].week + REPEAT_WINDOW_WEEKS;
  return end >= week ? end : null;
}

/**
 * 週の番組表（`domain/weeklyCard.js`の`buildWeeklyCard`）から、レースの並び（土曜→日曜・その日のレースの番号の順）を作る。
 * 同じ週に斜行が2件あれば、先のレースのものが後のものの前歴になる（`applyWeekSanctions`の`orderOf`）。
 * @param {{ raceId: string, day: string, raceNumber?: number|null }[]} card
 * @returns {(raceId: string) => number}
 */
export function raceOrderFromCard(card) {
  const order = new Map();
  for (const r of card) order.set(r.raceId, (r.day === "sat" ? 0 : 1) * 100 + (r.raceNumber ?? 0));
  return (raceId) => order.get(raceId) ?? 0;
}

// 1レースを走らせる共通の部品（一般競走・オープン特別の`npcWeeklyRace.js`と重賞の`npcGradedRace.js`が使う）。
// ⭐2026-11-28（`devlog/wave14.md`§18・§19）：プレイヤーが乗るレースも、世界のほかのレースと
// **同じこの関数で走らせる**。違いは「その馬の騎手がプレイヤーである」ことだけで、それは`riders`
// （馬id → { jockey, jockeyPenalty, strategy, fatigue }）として、NPC騎手の`getJockey`と同じ入口から渡す。
// 純ロジック（JSX無し）。

import { runRaceSim, buildPlan } from "../sim/index.js";
import { deriveFavoredStrategy } from "./strategy.js";
import { checkFall, applyInjuryToHorse } from "./fall.js";
import { rollFractureRetirement } from "./retirement.js";
import { rollActualCondition } from "./weather.js";
import { computePopularity } from "./popularity.js";
import { raceDayFormsFor } from "./horseForm.js";
import { drawPostOrder } from "./postDraw.js";
import { turfReportFor } from "./turfReport.js";
import { npcStanceFor, npcRailStanceFor, PLAYER_DEFAULT_STANCE, PLAYER_DEFAULT_RAIL_STANCE } from "./stance.js";

/**
 * @typedef {{ jockey: object, jockeyPenalty?: number, strategy?: string|null, fatigue?: number, stance?: "force"|"hold",
 *   railStance?: "take"|"avoid" }} Rider
 *   プレイヤーが乗る馬の騎乗。`jockey`＝プレイヤーの騎手、`jockeyPenalty`＝疲労による腕の倍率、
 *   `strategy`＝宣言した脚質（無ければ馬の得意脚質）、`fatigue`＝落馬の判定に使う疲労、
 *   `stance`＝その鞍の構え（`domain/stance.js`。無ければ`PLAYER_DEFAULT_STANCE`＝"hold"）、
 *   `railStance`＝荒れた内の構え（無ければ`PLAYER_DEFAULT_RAIL_STANCE`＝"avoid"。選ぶ画面はまだ無い）。
 */

let raceObserver = null;
/**
 * 計測の道具用：1レース走らせるたびに`{ raceKey, race, entries, plan, sim, condition, popularityByHorseId }`を渡す（`tools/measure-*.mjs`）。
 * ゲームの計算には一切関わらない（観測するだけ）。`null`で解除。
 */
export function setRaceObserver(fn) {
  raceObserver = fn;
}

/**
 * 出走枠を走らせる。落馬した馬は走らない（`fallen`へ。怪我の反映は`applyFall`）。
 * @param {{ saveSeed: number|string, week: number, year: number, raceKey: string, popularityKey: string,
 *   race: { courseId: string, distance: number, surface: string }, field: object[],
 *   getJockey?: (h: object) => object|undefined, riders?: Map<string, Rider>,
 *   horseById: Map<string, object>, stableStrengthById: Map<string, number> }} args
 * @returns {{ condition: string, fieldSize: number, finishers: { h: object, position: number }[],
 *   fallen: { h: object, fall: object }[], popularityByHorseId: Map<string, number>, dayById: Map<string, object>,
 *   fouls: object[] }}
 */
export function runFieldRace({
  saveSeed,
  week,
  year,
  raceKey,
  popularityKey,
  race,
  field,
  getJockey,
  riders = new Map(),
  horseById,
  stableStrengthById,
}) {
  const condition = rollActualCondition(saveSeed, week, race.courseId);
  const fallen = [];
  const runners = [];
  // ⭐馬番は抽選（`domain/postDraw.js`）。計画の段階で引いてあれば並びは変わらない（同じ関数・同じキー）。
  // ⭐走らない馬（落馬）の馬番は欠番のまま残す（JRAどおり・`devlog/wave16.md`§5）。ゲートの位置が馬番から決まるため。
  const postNumById = new Map();
  for (const [k, h] of drawPostOrder(saveSeed, raceKey, field).entries()) {
    postNumById.set(h.id, k + 1);
    const fall = checkFall(saveSeed, week, h.id, h.abilities.health, riders.get(h.id)?.fatigue ?? 0);
    if (fall.fell) fallen.push({ h, fall });
    else runners.push(h);
  }
  if (runners.length < 2) {
    return { condition, fieldSize: runners.length, finishers: [], fallen, popularityByHorseId: new Map(), dayById: new Map(), fouls: [] };
  }
  const jockeyOf = (h) => riders.get(h.id)?.jockey ?? getJockey?.(h);
  // ⚠️`runners`の並び（馬番。抽選済み）はそのまま使い、人気は別の並びとして「公開されている情報」だけから
  // 作る（`domain/popularity.js`。2026-09-20のユーザー決定）。
  const popularityByHorseId = computePopularity(saveSeed, week, popularityKey, runners, horseById, stableStrengthById, jockeyOf);
  // ⭐調子と当日の馬体重（`domain/horseForm.js`）：倍率をsimの入口で渡し、体重を戦績に残す。
  const dayById = raceDayFormsFor(runners, saveSeed, week, year);
  const entries = runners.map((h) => {
    const rider = riders.get(h.id);
    return {
      num: postNumById.get(h.id),
      horse: h,
      isSelf: !!rider,
      jockey: jockeyOf(h),
      jockeyPenalty: rider?.jockeyPenalty ?? 1,
      formFactor: dayById.get(h.id).factor,
      // ⭐構え（6-2a）：プレイヤーは`riders`の`stance`（既定"hold"）、NPCは鞍ごとに度胸・レースの格・人気で決まる（`domain/stance.js`）。
      stance: rider ? rider.stance ?? PLAYER_DEFAULT_STANCE : npcStanceFor(jockeyOf(h), week, saveSeed, { horseId: h.id, raceKey, race, popularity: popularityByHorseId.get(h.id) }),
      // ⭐荒れた内の構え（V4の前半・`devlog/wave26.md`§4）：`stance`と同じ入口。読むのは作り直しの計算（v2）だけで、今の計算は読まない。
      railStance: rider ? rider.railStance ?? PLAYER_DEFAULT_RAIL_STANCE : npcRailStanceFor(jockeyOf(h), week, saveSeed, { horseId: h.id, raceKey }),
    };
  });
  const plan = buildPlan(
    entries,
    (e) => riders.get(e.horse.id)?.strategy || deriveFavoredStrategy(e.horse),
    entries.find((e) => e.isSelf)?.num ?? 1
  );
  const sim = runRaceSim({
    seed: saveSeed,
    raceKey,
    distance: race.distance,
    surface: race.surface,
    // ⭐コースの形（コーナーの区間と幅員。`data/raceCourseShapes.js`）。
    courseId: race.courseId,
    // ⭐芝の傷み（その日の柵から見た帯）。画面に見せる値と同じ関数から取る（`domain/turfReport.js`）。
    turfWearBands: turfReportFor(race, week).wearBands,
    condition,
    entries,
    plan,
  });
  raceObserver?.({ raceKey, race, entries, plan, sim, condition, popularityByHorseId });
  // ⭐着順は降着を反映した確定の着順（`sim.officialOrder`・6-2a）。賞金・勝ち数・収得賞金は全部これを読む。
  const finishers = sim.officialOrder.map((entryIndex, idx) => ({ h: entries[entryIndex].horse, position: idx + 1 }));
  // ⭐斜行の記録（6-1・`arch/judgment.md`「斜行の記録」）。simの`fouls`を馬id・騎手idで引ける形にしただけ（制裁は6-2の`domain/discipline.js`）。
  // 降着の組は`demoted: true`・`arrivalPosition`（入線の順位）・`officialPosition`（降着後）を持つ。
  const byNum = new Map(entries.map((e) => [e.num, e]));
  const fouls = sim.fouls.map((f) => ({
    ...f,
    horseId: byNum.get(f.num).horse.id,
    jockeyId: byNum.get(f.num).jockey?.id ?? null,
    isSelf: byNum.get(f.num).isSelf,
    victimHorseId: byNum.get(f.victimNum).horse.id,
  }));
  return { condition, fieldSize: runners.length, finishers, fallen, popularityByHorseId, dayById, fouls };
}

/** 落馬の結果を馬へ反映する（怪我。骨折は引退することがある）。純関数。 */
export function applyFall(saveSeed, week, horse, fall) {
  let updated = applyInjuryToHorse(horse, fall);
  if (fall.injuryType === "fracture" && rollFractureRetirement(saveSeed, week, horse.id)) {
    updated = { ...updated, isRetired: true };
  }
  return updated;
}

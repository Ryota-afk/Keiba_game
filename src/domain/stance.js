// 騎手の鞍ごとの構え（6-2a・2026-11-29に週ごと→鞍ごと・`devlog/wave18.md`§5）・2026-11-29・`devlog/wave18.md`§2・§3・`arch/judgment.md`「構え」）。純ロジック（JSX無し）。
// ⭐構え＝その鞍で「強引に行くか」。全騎手が持つ（CLAUDE.md §1。プレイヤーだけの仕組みにしない）。
//   "force"＝直線のカードの地点で包まれたら必ず「強引に割って出る」・⭐包まれていなければ時機を待たずに早めに追い出す（その位置の「早く追う」択。
//   2026-11-29のユーザー決定・`devlog/wave19.md`§6）／"hold"＝今の規則で選ぶ（包まれたら割って出る択を外す）。中身は`sim/raceSim.js`の`decideCard`。
// ⭐プレイヤーは週の画面で乗る馬ごとに選ぶ（`player.forceHorseIdsThisWeek`・毎週空に戻る）。NPCは鞍ごとに度胸・レースの格・人気で決まる（`npcStanceFor`）。

import { streamRandom, RNG_STREAMS } from "../core/rng.js";

export const STANCE_FORCE = "force";
export const STANCE_HOLD = "hold";
/** プレイヤーの既定の構え（ユーザー決定：毎週「行かない」に戻る）。 */
export const PLAYER_DEFAULT_STANCE = STANCE_HOLD;
/** 騎手が渡らない馬（夢のダービーの相手馬）の度胸。simの`cardFeaturesOf`の既定（0.5）と同じ。 */
const DEFAULT_COURAGE = 50;

/** レースの格の倍率（仮）。重賞2.0・特別（オープン特別・リステッド）1.5・それ以外1.0。 */
export const STANCE_GRADE_MULT = Object.freeze({ graded: 2.0, special: 1.5, other: 1.0 });
/** 人気の倍率（仮）。1〜3番人気1.5・それ以外1.0。 */
export const STANCE_POPULAR_MULT = 1.5;
export const STANCE_POPULAR_TOP = 3;
/** 攻める確率の上限（仮）。 */
export const STANCE_MAX_PROB = 0.95;
/** 度胸にかける係数（仮）。度胸100・倍率1.0で0.25。 */
export const STANCE_BASE_FACTOR = 0.25;

/**
 * レースの格の区分。重賞（`gradedRacesForYear`の1件・`grade`がg1〜g3・`source:"graded"`）／特別（`classId`がopen・listed）／それ以外。
 * ⚠️条件特別（1〜3勝クラスの特別）は番組表に名前が無く見分けられないので「それ以外」。
 * @param {object|null|undefined} race
 * @returns {"graded"|"special"|"other"}
 */
export function raceStanceGrade(race) {
  if (!race) return "other";
  const graded = race.source === "graded" || ["g1", "g2", "g3"].includes(race.grade) || ["g1", "g2", "g3"].includes(race.classId) || race.g1Like === true || (race.raceId == null && race.id != null);
  if (graded) return "graded";
  return race.classId === "open" || race.classId === "listed" ? "special" : "other";
}

/**
 * NPCがその鞍で「強引に行く」確率。⚠️仮：min(0.95, 度胸/100 × 0.5 × 格の倍率 × 人気の倍率)。
 * @param {number} courage - 度胸（0〜99）
 * @param {"graded"|"special"|"other"} [grade]
 * @param {number|null} [popularity] - 人気順（1が一番人気）。分からなければ人気の倍率なし
 */
export function npcForceProbability(courage, grade = "other", popularity = null) {
  const popMult = popularity != null && popularity <= STANCE_POPULAR_TOP ? STANCE_POPULAR_MULT : 1;
  const p = (Math.max(0, courage) / 100) * STANCE_BASE_FACTOR * STANCE_GRADE_MULT[grade] * popMult;
  return Math.min(STANCE_MAX_PROB, Math.max(0, p));
}

/**
 * NPC騎手のその鞍の構え。騎手×週×レース×馬で固定（鞍ごと）。
 * @param {{ id?: string, courage?: number }|null|undefined} jockey - 騎手（無ければ度胸50）
 * @param {number|string} week - 絶対週（夢のダービーは任意の固定キー）
 * @param {number|string} saveSeed
 * @param {{ horseId?: string, raceKey?: string, race?: object|null, popularity?: number|null }} [ctx]
 * @returns {"force"|"hold"}
 */
export function npcStanceFor(jockey, week, saveSeed, { horseId = "none", raceKey = "", race = null, popularity = null } = {}) {
  const courage = typeof jockey?.courage === "number" ? jockey.courage : DEFAULT_COURAGE;
  const r = streamRandom(saveSeed, RNG_STREAMS.STANCE, week, jockey?.id ?? "none", raceKey, horseId)();
  return r < npcForceProbability(courage, raceStanceGrade(race), popularity) ? STANCE_FORCE : STANCE_HOLD;
}

// ⭐荒れた内の構え（V4の前半・2026-12-16・`arch/race-sim-v2-judgment.md`§5-5・`devlog/wave26.md`§4）。
//   "take"＝最後の直線で荒れた内も突く／"avoid"＝荒れた所の外へ持ち出す。読むのは作り直しの計算（`sim/v2/`）だけで、今の計算は読まない。
//   全騎手が持つ。プレイヤーの画面はまだ無いので、プレイヤーの鞍は既定の"avoid"（`riders`の`railStance`で渡せば替わる。`stance`と同じ入口）。
export const RAIL_TAKE = "take";
export const RAIL_AVOID = "avoid";
/** プレイヤーの既定の荒れた内の構え（設計書§5-5の既定）。 */
export const PLAYER_DEFAULT_RAIL_STANCE = RAIL_AVOID;
/**
 * 度胸にかける係数。「世界の騎手の度胸の分布で、突く構えの鞍が3割（決定V2。線25〜35%）になる値」を測って決める。
 * 実測（`devlog/wave26.md`§4）：0.52で世界の芝の鞍の29〜30%。騎手の度胸の分布が変わったら測り直す。
 */
export const RAIL_TAKE_K = 0.52;

/** NPCがその鞍で荒れた内を突く確率＝`RAIL_TAKE_K × 度胸/100`（0〜1に収める）。 */
export function npcRailTakeProbability(courage) {
  return Math.min(1, Math.max(0, (RAIL_TAKE_K * Math.max(0, courage)) / 100));
}

/**
 * NPC騎手のその鞍の荒れた内の構え。騎手×週×レース×馬で固定。レースの格・人気・その日の傷みは見ない。
 * ⚠️乱数の鍵は`npcStanceFor`の鍵の末尾に"rail"を足したもの（別の種になる。ほかの乱数は動かない）。
 * @param {{ id?: string, courage?: number }|null|undefined} jockey - 騎手（無ければ度胸50）
 * @param {number|string} week
 * @param {number|string} saveSeed
 * @param {{ horseId?: string, raceKey?: string }} [ctx]
 * @returns {"take"|"avoid"}
 */
export function npcRailStanceFor(jockey, week, saveSeed, { horseId = "none", raceKey = "" } = {}) {
  const courage = typeof jockey?.courage === "number" ? jockey.courage : DEFAULT_COURAGE;
  const r = streamRandom(saveSeed, RNG_STREAMS.STANCE, week, jockey?.id ?? "none", raceKey, horseId, "rail")();
  return r < npcRailTakeProbability(courage) ? RAIL_TAKE : RAIL_AVOID;
}

/** プレイヤーのその鞍の構え。今週攻める馬のid一覧に入っていれば"force"。 */
export function playerStanceFor(forceHorseIds, horseId) {
  return Array.isArray(forceHorseIds) && forceHorseIds.includes(horseId) ? STANCE_FORCE : PLAYER_DEFAULT_STANCE;
}

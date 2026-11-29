// プレイヤー騎手の状態（ARCHITECTURE.md §6「信頼」・§8「騎手ランク」）。
// 純ロジック（JSX無し。`data/`・`domain/jockey.js`だけに依存）。
// ⚠️セーブ形式そのもの（localStorageへの読み書き）は`state/`が別途持つ。ここは
// 「プレイヤー状態とは何か」という形と、初期値を作る関数だけを持つ。

import { generateJockey, withJockeyDefaults } from "./jockey.js";
import { RANK_LADDER } from "../data/ranks.js";
import { DEFAULT_START_YEAR } from "../data/startYears.js";
import { DEFAULT_DIFFICULTY } from "../data/difficulty.js";
import { MAIN_TIMELINE_START_WEEK } from "../data/calendar.js";
import { createEmptyPlayerRecord } from "./playerRecord.js";

// 初期所持金（暫定・ARCHITECTURE.md §15「暫定・未定の数値」）。
export const STARTING_MONEY = 100000;

/**
 * 新人騎手のプレイヤー状態を作る。自己完結の純関数。
 * @param {number|string} saveSeed
 * @param {{ stableId?: string|null, startYear?: number, difficulty?: string,
 *           familyName?: string, givenName?: string, aptitudes?: object,
 *           usedNames?: Set<string> }} [opts] - `familyName`/`givenName`/`aptitudes`は
 *   卒業式（`domain/graduation.js`の`createGraduatedJockey`）が渡す
 *   （2026-09-04・`devlog/wave02.md`）。`usedNames`はNPC騎手との同名を避けるための
 *   集合（`domain/career.js`の`createInitialRoster`が返す`usedJockeyNames`）。
 */
export function createPlayer(saveSeed, opts = {}) {
  const jockey = generateJockey(saveSeed, "player", {
    rank: RANK_LADDER[0],
    stableId: opts.stableId ?? null,
    familyName: opts.familyName,
    givenName: opts.givenName,
    aptitudes: opts.aptitudes,
    usedNames: opts.usedNames,
  });
  return {
    jockey,
    money: STARTING_MONEY,
    trainerTrust: {}, // stableId -> 信頼値（0始まり。関わったことのある相手だけ持つ）
    ownerTrust: {}, // ownerId -> 信頼値
    reputation: 0, // 評判（信頼の上位数件の平均。実装の弾で計算方法を確定）
    mainMounts: {}, // horseId -> { rides: number, hasWon: boolean, isMain: boolean }（主戦の座の進捗）
    record: createEmptyPlayerRecord(), // 通算成績（§4「騎手」・`domain/playerRecord.js`）
    fatigue: 0, // 疲労（0〜100。§6「疲労」。詳細は`domain/fatigue.js`）
    // ⭐本編は週1からではなく、事前シミュレーション104週の続き（週105）から始まる
    // （2026-09-20のユーザー決定・`data/calendar.js`の`MAIN_TIMELINE_START_WEEK`）。
    // `domain/bootstrap.js`が立てた馬の出走計画（`horse.plan.targetWeek`）が
    // そのまま本編でも通用するようにするため。
    currentWeek: MAIN_TIMELINE_START_WEEK,
    currentYear: opts.startYear ?? DEFAULT_START_YEAR,
    startYear: opts.startYear ?? DEFAULT_START_YEAR, // キャリア開始年（最後の年＝startYear+29の判定。`domain/careerEnd.js`）
    forceHorseIdsThisWeek: [], // 今週攻める（包まれたら強引に割って出る）馬のid一覧。週を進めたら空に戻る（`domain/stance.js`）
    difficulty: opts.difficulty ?? DEFAULT_DIFFICULTY, // §9「難易度（悪魔の釜）」。年1回のみ変更可
  };
}

/** 信頼マップから特定の相手への信頼値を取り出す（関わったことが無ければ0）。 */
export function trustFor(trustMap, id) {
  return trustMap[id] ?? 0;
}

/** 信頼値を加算する。純関数——引数のtrustMapを書き換えず新しいオブジェクトを返す。 */
export function adjustTrust(trustMap, id, delta) {
  return { ...trustMap, [id]: trustFor(trustMap, id) + delta };
}

/**
 * 古いセーブ（`record`・騎手の`aptitudeXp`等を持たないプレイヤー）に既定値を補う。
 * 純関数——既に全部持っていれば同じオブジェクトを返す（2026-09-27・`devlog/wave12.md`§9）。
 * `domain/weekLoop.js`の`advanceWeek`の入口で必ず通す。
 */
export function withPlayerDefaults(player) {
  const jockey = withJockeyDefaults(player.jockey);
  const record = player.record ?? createEmptyPlayerRecord();
  const forceHorseIdsThisWeek = Array.isArray(player.forceHorseIdsThisWeek) ? player.forceHorseIdsThisWeek : [];
  // 古いセーブの週ごとの構え（stanceThisWeek）は読み捨てる
  if (jockey === player.jockey && record === player.record && forceHorseIdsThisWeek === player.forceHorseIdsThisWeek && !("stanceThisWeek" in player)) return player;
  const { stanceThisWeek: _old, ...rest } = player;
  return { ...rest, jockey, record, forceHorseIdsThisWeek };
}

// 騎手の週の構え（6-2a・2026-11-29・`devlog/wave18.md`§2・§3・`arch/judgment.md`「構え」）。純ロジック（JSX無し）。
// ⭐構え＝その週「強引に行くか」。全騎手が持つ（CLAUDE.md §1。プレイヤーだけの仕組みにしない）。
//   "force"＝直線のカードの地点で包まれたら必ず「強引に割って出る」／"hold"＝割って出ない（じっと待つ・一度下げて外へ回すを今の規則で選ぶ）。
//   包まれていないときの選び方は変えない（`sim/raceSim.js`の`decideCard`）。
// ⭐プレイヤーは週の画面で選ぶ（毎週「行かない」に戻る＝既定`PLAYER_DEFAULT_STANCE`）。NPCは毎週、度胸で決まる（`npcStanceFor`）。

import { streamRandom, RNG_STREAMS } from "../core/rng.js";

export const STANCE_FORCE = "force";
export const STANCE_HOLD = "hold";
/** プレイヤーの既定の構え（ユーザー決定：毎週「行かない」に戻る）。 */
export const PLAYER_DEFAULT_STANCE = STANCE_HOLD;
/** 騎手が渡らない馬（夢のダービーの相手馬）の度胸。simの`cardFeaturesOf`の既定（0.5）と同じ。 */
const DEFAULT_COURAGE = 50;

/**
 * NPCがその週「強引に行く」確率。⚠️仮：度胸そのもの（度胸0〜99 → 0〜0.99）。
 * 根拠は無い（世界の斜行の件数を見て決める値。`devlog/wave18.md`§3に案ごとの件数）。
 * @param {number} courage - 度胸（0〜99）
 */
export function npcForceProbability(courage) {
  return Math.min(1, Math.max(0, courage / 100));
}

/**
 * NPC騎手のその週の構え。週×騎手で固定（同じ週の鞍は全部同じ構え）。
 * @param {{ id?: string, courage?: number }|null|undefined} jockey - 騎手（無ければ度胸50・`fallbackKey`で引く）
 * @param {number|string} week - 絶対週（夢のダービーは任意の固定キー）
 * @param {number|string} saveSeed
 * @param {string} [fallbackKey] - 騎手が無いときの乱数のキー（馬idなど）
 * @returns {"force"|"hold"}
 */
export function npcStanceFor(jockey, week, saveSeed, fallbackKey = "none") {
  const courage = typeof jockey?.courage === "number" ? jockey.courage : DEFAULT_COURAGE;
  const key = jockey?.id ?? `horse:${fallbackKey}`;
  const r = streamRandom(saveSeed, RNG_STREAMS.STANCE, week, key)();
  return r < npcForceProbability(courage) ? STANCE_FORCE : STANCE_HOLD;
}

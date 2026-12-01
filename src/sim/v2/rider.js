// レースの計算v2：騎手の判断の層（`arch/race-sim-v2-judgment.md`§5）。狙いの速さ`vT`・狙いの横の位置`xT`を書く。
// ⚠️段1は仮の中身だけ：全馬が「狙いのタイムで走り切る一定の速さ」を狙い、横は動かない。
// 位置取り・先頭のペース・追い出し（§5-1）は段4、横の判断（§5-2）は段3、カード（§5-3〜）は段6で入れる。

// ⚠️積極性の式は今の計算と同じものを使う（段8で`raceSim.js`を退かすときに`sim/v2/`へ移す）。
import {
  midAggressionOf, stretchAggressionOf, NEUTRAL_MID_AGGRESSION, NEUTRAL_STRETCH_AGGRESSION,
} from "../raceSim.js";
import { STAGE1_CARD_DV } from "./constants.js";

/**
 * 手で選んだ択（`plan.moves`）を、プレイヤーの馬の状態として読む。
 * ⭐択は選んだ時刻`at`から後にしか効かせない（計算し直しで前が変わらない理由。設計書§6-2）。
 * @returns {{ index:number, midAt:number, midDelta:number, strAt:number, strDelta:number }}
 */
export function readManualMoves(entries, plan) {
  const index = entries.findIndex((e) => e.num === plan.selfNum);
  const mid = (plan.moves ?? []).find((m) => m.phase === "mid") ?? null;
  const str = (plan.moves ?? []).find((m) => m.phase === "stretch") ?? null;
  return {
    index,
    midAt: mid ? mid.at : Infinity,
    midDelta: mid ? midAggressionOf(mid) - NEUTRAL_MID_AGGRESSION : 0,
    strAt: str ? str.at : Infinity,
    strDelta: str ? stretchAggressionOf(str) - NEUTRAL_STRETCH_AGGRESSION : 0,
  };
}

/**
 * 全馬の狙いの速さを決める（毎歩）。
 * @param {object} st - 状態
 * @param {object[]} traits
 * @param {number} cruiseRatio - 段1の仮：狙いの速さ÷持続できる速さ（全馬同じ）
 * @param {object} manual - `readManualMoves`の戻り値
 * @param {number} t - この歩の頭の時刻(秒)
 */
export function decideTargets(st, traits, cruiseRatio, manual, t) {
  for (let i = 0; i < st.n; i += 1) st.vT[i] = traits[i].vc * cruiseRatio;
  if (manual.index >= 0) {
    // 段1の仮の効き（`STAGE1_CARD_DV`）。全馬共通の式で、択を手で選べるのがプレイヤーの馬だけ、という形は保つ。
    if (t >= manual.midAt) st.vT[manual.index] += STAGE1_CARD_DV * manual.midDelta;
    if (t >= manual.strAt) st.vT[manual.index] += STAGE1_CARD_DV * manual.strDelta;
  }
}

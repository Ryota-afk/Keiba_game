// レースの計算v2：騎手の判断の層（`arch/race-sim-v2-judgment.md`§5）。狙いの速さ`vT`・狙いの横の位置`xT`を書く。
// ⚠️段2までの中身：全馬が自分の「走り切れる一定の速さ」（§5-1の1）を狙い、横は動かない。
// 位置取り・先頭のペース・追い出し（§5-1の2〜5）は段4、横の判断（§5-2）は段3、カード（§5-3〜）は段6で入れる。

// ⚠️積極性の式は今の計算と同じものを使う（段8で`raceSim.js`を退かすときに`sim/v2/`へ移す）。
import {
  midAggressionOf, stretchAggressionOf, NEUTRAL_MID_AGGRESSION, NEUTRAL_STRETCH_AGGRESSION,
} from "../raceSim.js";
import { STAGE1_CARD_DV, PACE_EXP, W_END } from "./constants.js";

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
 * 走り切れる一定の速さ（設計書§5-1の1）：ゴールで余力が`W_END`になる一定の速さの、持続できる速さに対する倍率。
 * ⚠️平らな直線を単独で走る見込み（コーナー・坂・風は見込まない・仮）。毎歩決め直すので、見込みとの差はその後の速さに出る。
 * @param {number} W - 今の余力 @param {number} Tw - 余力の大きさ(秒) @param {number} vc @param {number} remaining - 残りの距離(m)
 */
export function evenPaceRatio(W, Tw, vc, remaining) {
  const budget = (W - W_END) * Tw;
  let r = 1.1;
  for (let k = 0; k < 2; k += 1) {
    const seconds = remaining / (vc * r);
    const base = 1 + budget / Math.max(seconds, 0.1);
    r = base <= 0.5 ? 0.8 : Math.pow(base, 1 / PACE_EXP);
  }
  return r;
}

/**
 * 全馬の狙いの速さを決める（毎歩）。
 * @param {object} st - 状態
 * @param {object[]} traits
 * @param {number} distance
 * @param {object} manual - `readManualMoves`の戻り値
 * @param {number} t - この歩の頭の時刻(秒)
 */
export function decideTargets(st, traits, distance, manual, t) {
  for (let i = 0; i < st.n; i += 1) {
    const remaining = distance - st.s[i];
    // ゴールした馬は、そのままの狙いの速さで走り続ける。
    if (remaining <= 0) continue;
    st.vT[i] = traits[i].vc * evenPaceRatio(st.W[i], traits[i].Tw, traits[i].vc, remaining);
    if (i === manual.index) {
      // 仮の効き（`STAGE1_CARD_DV`）。全馬共通の式で、択を手で選べるのがプレイヤーの馬だけ、という形は保つ。
      if (t >= manual.midAt) st.vT[i] += STAGE1_CARD_DV * manual.midDelta;
      if (t >= manual.strAt) st.vT[i] += STAGE1_CARD_DV * manual.strDelta;
    }
  }
}

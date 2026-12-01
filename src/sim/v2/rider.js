// レースの計算v2：騎手の判断の層（`arch/race-sim-v2-judgment.md`§5）。狙いの速さ`vT`・狙いの横の位置`xT`を書く。
// ⚠️段3までの中身：縦は全馬が自分の「走り切れる一定の速さ」（§5-1の1）を狙う（位置取り・先頭のペース・追い出し＝§5-1の2〜5は段4）。
// 横は§5-2（この先300mで何m損するかを候補ごとに比べる）と、§5-5の最後の直線で「避ける」馬が荒れた内を捨てるところまで。
// カード（§5-3〜）は段6。⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { streamRandom, RNG_STREAMS } from "../../core/rng.js";
import { wearAtLane } from "../../data/turfRail.js";
import { draftShelter } from "../stamina.js";
// ⚠️積極性の式は今の計算と同じものを使う（段8で`raceSim.js`を退かすときに`sim/v2/`へ移す）。
import {
  midAggressionOf, stretchAggressionOf, NEUTRAL_MID_AGGRESSION, NEUTRAL_STRETCH_AGGRESSION,
} from "../raceSim.js";
import { frontOverlapWeight } from "./forces.js";
import {
  STAGE1_CARD_DV, PACE_EXP, W_END, HORSE_LENGTH, SIDE_COMFORT, SIDE_MIN, GAP_MIN, DRAFT_GAIN, THINK_STEPS, LOOK_AHEAD,
  SWITCH_MIN, SWITCH_COST, BLOCK_LOOK, BLOCK_WEIGHT, THINK_NOISE, NEAR_AHEAD, NEAR_BEHIND, ENTER_AHEAD_EXTRA,
  LATE_BEHIND_LENGTHS, TUCK_DV, WEAR_SEEN,
} from "./constants.js";

/** 候補の位置を同じとみなす差(m)。 */
const SAME_X = 0.05;
/** 入る先を確かめるときに見る後ろの範囲(m・鼻先の差)。下がって入る候補の後ろの馬まで見る。 */
const CHECK_BEHIND = 25;
/** 風よけを見る一番遠い前の馬(m)。 */
const DRAFT_FAR = 8;
/** 風よけの得(m)＝見通す距離×要る力の減り÷速さの何乗か×風よけ（真後ろで7m）。 */
const DRAFT_METERS = (LOOK_AHEAD * DRAFT_GAIN) / PACE_EXP;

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
 * 手綱を引いている間（F2'）は前の馬の速さ−`CHECK_DROP`まで、入る先の前の馬の後ろへ下がっている間はその馬−`TUCK_DV`まで落とす。
 * @param {object} st - 状態
 * @param {object[]} traits
 * @param {number} distance
 * @param {object} manual - `readManualMoves`の戻り値
 * @param {number} t - この歩の頭の時刻(秒)
 */
export function decideTargets(st, traits, distance, manual, t) {
  const { s, v, vT, vWant, checkUntil, checkV, tuckRef } = st;
  for (let i = 0; i < st.n; i += 1) {
    const remaining = distance - s[i];
    // ゴールした馬は、そのままの狙いの速さで走り続ける。
    if (remaining <= 0) continue;
    let want = traits[i].vc * evenPaceRatio(st.W[i], traits[i].Tw, traits[i].vc, remaining);
    if (i === manual.index) {
      // 仮の効き（`STAGE1_CARD_DV`）。全馬共通の式で、択を手で選べるのがプレイヤーの馬だけ、という形は保つ。
      if (t >= manual.midAt) want += STAGE1_CARD_DV * manual.midDelta;
      if (t >= manual.strAt) want += STAGE1_CARD_DV * manual.strDelta;
    }
    vWant[i] = want;
    let target = want;
    if (t < checkUntil[i] && checkV[i] < target) target = checkV[i];
    const k = tuckRef[i];
    if (k >= 0) {
      if (s[k] - HORSE_LENGTH - s[i] < GAP_MIN + ENTER_AHEAD_EXTRA * 0.5) {
        const slow = Math.max(0, v[k] - TUCK_DV);
        if (slow < target) target = slow;
      } else {
        tuckRef[i] = -1;
      }
    }
    vT[i] = target;
  }
}

/**
 * 横の判断がレースごとに1回だけ用意する値。
 * @param {{ seed:string, raceKey:string, distance:number, corners:object[], finalStraightFrom:number,
 *   wearBands:{from:number,amount:number}[], xMax:number }} opts
 */
export function laneContext({ seed, raceKey, distance, corners, finalStraightFrom, wearBands, xMax }) {
  // 「避ける」馬が持ち出す先：傷みが`WEAR_SEEN`を下回る一番内（柵沿いが下回っていれば持ち出さない）。
  let xClear = null;
  if (wearBands.length > 0 && wearAtLane(wearBands, 0) >= WEAR_SEEN) {
    for (let xx = 0; xx <= xMax; xx += 0.05) {
      if (wearAtLane(wearBands, xx) < WEAR_SEEN) {
        xClear = Math.min(xMax, xx + 0.05);
        break;
      }
    }
  }
  // 横の判断の作業用の配列（レースごとに1回だけ取る。中身は毎回上書きする）。
  const n = 64;
  return {
    seed, raceKey, distance, corners, finalStraightFrom, wearBands, xMax, xClear,
    near: new Int32Array(n), cands: new Float64Array(3 * n + 8), seen: new Float64Array(3 * n + 8),
  };
}

/** この先`LOOK_AHEAD`mに残るコーナーの角度(rad)。 */
function cornerAngleAhead(corners, s0) {
  const s1 = s0 + LOOK_AHEAD;
  let sum = 0;
  for (const c of corners) {
    if (c.to <= s0) continue;
    if (c.from >= s1) break;
    const lo = c.from > s0 ? c.from : s0;
    const hi = c.to < s1 ? c.to : s1;
    if (hi > lo) sum += (c.angle * (hi - lo)) / Math.max(1e-9, c.to - c.from);
  }
  return sum;
}

/**
 * 横の判断（0.5秒ごと・馬ごとにずらす）。`(歩の番号＋馬番)`が`THINK_STEPS`で割り切れる歩の馬が考える。
 * ⭐揺れは「0.5秒の何番目の区切りか」から決まる（列を順に消費しない。設計書§2-5）。
 * @param {object} st @param {object[]} traits @param {object} ctx - `laneContext`の戻り値
 * @param {number} k - 歩の番号（1から） @param {boolean[]} racing - まだゴールしていない馬
 */
export function thinkLanes(st, traits, ctx, k, racing) {
  for (let i = 0; i < st.n; i += 1) {
    if (!racing[i]) continue;
    const phase = k + traits[i].num;
    if (phase % THINK_STEPS !== 0) continue;
    chooseLane(st, traits, ctx, i, phase / THINK_STEPS);
  }
}

/**
 * 1頭の狙いの横の位置を決める（設計書§5-2の表）。候補ごとに「この先300mで何m損するか」を足し、一番小さい候補を選ぶ。
 * 今の位置より`SWITCH_MIN`以上得でなければ動かない。
 * - 入る先の前に馬が詰まっている候補は、その馬の後ろまで下がって入る（下がった距離が「縦の位置の損」）。後ろに馬がいる候補は捨てる。
 * - ⭐道中は傷みの項が無い。最後の直線に入ってから、荒れた内の構えが「避ける」の馬だけ、傷みが`WEAR_SEEN`以上の候補（今の位置も）を捨てる。
 */
function chooseLane(st, traits, ctx, i, slot) {
  const { s, x, v, xT, vWant, ord, rank, n } = st;
  const tr = traits[i];
  const s0 = s[i];
  const x0 = x[i];
  const avoid = s0 >= ctx.finalStraightFrom && tr.railStance === "avoid" && ctx.xClear != null;
  const backClear = (s0 >= ctx.distance / 2 ? LATE_BEHIND_LENGTHS : 1) * HORSE_LENGTH;
  const theta = cornerAngleAhead(ctx.corners, s0);

  // 近くの馬（入る先を確かめる範囲）を`s`の大きい順に。候補を作るのはそのうち後ろ`NEAR_BEHIND`mまで。
  const { near, cands, seen } = ctx;
  let nNear = 0;
  let q = rank[i];
  while (q > 0 && s[ord[q - 1]] - s0 < NEAR_AHEAD) q -= 1;
  for (; q < rank[i]; q += 1) near[nNear++] = ord[q];
  for (q = rank[i] + 1; q < n && s0 - s[ord[q]] < CHECK_BEHIND; q += 1) near[nNear++] = ord[q];
  let nCand = 0;
  cands[nCand++] = x0;
  cands[nCand++] = xT[i];
  cands[nCand++] = 0;
  for (let m = 0; m < nNear; m += 1) {
    const j = near[m];
    if (s0 - s[j] >= NEAR_BEHIND) continue;
    cands[nCand++] = x[j];
    cands[nCand++] = x[j] - SIDE_COMFORT;
    cands[nCand++] = x[j] + SIDE_COMFORT;
  }
  if (avoid) {
    cands[nCand++] = ctx.xClear;
    cands[nCand++] = ctx.xClear + SIDE_COMFORT;
  }

  const rand01 = streamRandom(ctx.seed, RNG_STREAMS.SIM, ctx.raceKey, "v2", "think", tr.num, slot);
  const noiseAmp = THINK_NOISE * (1.5 - tr.wisdom);
  const want = vWant[i];
  const aim = st.sLead - tr.gap;
  const aimNow = Math.abs(s0 - aim);
  let nSeen = 0;
  let curCost = null;
  let bestCost = Infinity;
  let bestX = x0;
  let bestSlot = s0;
  let bestRef = -1;
  for (let c = 0; c < nCand; c += 1) {
    const xc = Math.max(0, Math.min(ctx.xMax, cands[c]));
    const noise = noiseAmp * (2 * rand01() - 1);
    const isCur = c === 0;
    let dup = false;
    for (let m = 0; m < nSeen; m += 1) if (Math.abs(seen[m] - xc) < SAME_X) { dup = true; break; }
    if (!isCur && dup) continue;
    seen[nSeen++] = xc;
    if (avoid && wearAtLane(ctx.wearBands, xc) >= WEAR_SEEN) continue;
    // 速くする工夫（結果は変わらない）：縦の位置のずれが0になり、前がふさがる損が0で、風よけが一番大きくても今までの一番に勝てない候補は調べない。
    const base = theta * xc + SWITCH_COST * Math.abs(xc - x0) + noise;
    if (!isCur && base - aimNow - DRAFT_METERS >= bestCost) continue;
    // 入る先を確かめる（今の位置はそのまま）。動く向きに体の幅以上ずれていて、候補の1頭分先までにいる馬だけを見る
    // （同じ筋の前後の馬は、動いても前後の関係が変わらない）。
    // ⭐前に詰まっていれば、その馬の後ろまで下がった位置（`s`の大きい順に1回なめれば決まる）。後ろに近い馬がいれば入れない。
    let fit = s0;
    let ref = -1;
    if (!isCur) {
      const dir = xc > x0 ? 1 : -1;
      let ok = true;
      for (let m = 0; m < nNear; m += 1) {
        const j = near[m];
        if (dir * (x[j] - x0) < SIDE_MIN || dir * (x[j] - xc) >= SIDE_COMFORT - SAME_X) continue;
        const ds = s[j] - fit;
        if (ds >= 0) {
          if (ds - HORSE_LENGTH < GAP_MIN + ENTER_AHEAD_EXTRA) {
            fit = s[j] - HORSE_LENGTH - GAP_MIN - ENTER_AHEAD_EXTRA;
            ref = j;
          }
        } else if (fit - HORSE_LENGTH - s[j] < backClear) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
    }
    // 風よけの得と、前がふさがる損（入った位置で、前の馬を見る）。
    let shelter = 0;
    let block = 0;
    for (let m = 0; m < nNear; m += 1) {
      const j = near[m];
      const dd = s[j] - fit;
      if (dd <= 0) break; // `s`の大きい順なので、ここから後ろは全部後ろの馬
      const dx = x[j] - xc;
      if (dd < DRAFT_FAR) {
        const sh = draftShelter(dd, dx);
        if (sh > shelter) shelter = sh;
      }
      const gap = dd - HORSE_LENGTH;
      if (gap > BLOCK_LOOK) continue;
      const closing = want - v[j];
      if (closing <= 0) continue;
      const w = frontOverlapWeight(dx);
      if (w <= 0) continue;
      // ⚠️迫る速さは「自分が走りたい速さ（手綱を引く前の狙い）−前の馬の速さ」（付いて走っている馬の後ろでも、走りたいのに走れない分を損とする）。
      const b = closing * BLOCK_WEIGHT * (1 - Math.max(0, gap) / BLOCK_LOOK) * w;
      if (b > block) block = b;
    }
    // 縦の位置の損：入った位置と狙いの位置（先頭−gap）とのずれが、今よりどれだけ増えるか（減れば得）。
    const cost = base + Math.abs(fit - aim) - aimNow - DRAFT_METERS * shelter + block;
    if (isCur) curCost = cost;
    if (cost < bestCost) {
      bestCost = cost;
      bestX = xc;
      bestSlot = fit;
      bestRef = ref;
    }
  }
  // 入れる候補が無い（避ける馬で、今の位置も捨てた）か、今の位置より`SWITCH_MIN`以上得でなければ、今の位置に残る。
  if (bestCost === Infinity || (curCost != null && curCost - bestCost < SWITCH_MIN)) {
    xT[i] = x0;
    st.tuckRef[i] = -1;
    return;
  }
  xT[i] = bestX;
  st.tuckRef[i] = bestSlot < s0 - SAME_X ? bestRef : -1;
}

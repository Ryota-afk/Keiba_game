// レースの計算v2：騎手の判断の層のうち横（`arch/race-sim-v2-judgment.md`§5-2・§5-5）。狙いの横の位置`xT`を書く。
// 縦（狙いの速さ`vT`・§5-1）は`riderPace.js`。
// 横は§5-2（この先300mで何m損するかを候補ごとに比べる）と、§5-5（最後の直線で「避ける」馬が荒れた内を捨てる。内の択を選んだ馬は捨てない。「突く」馬は荒れた所の外へ広がらない）。
// 択の横の意図（§5-3・§5-4。段6）は`cards.js`の状態を読む。⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { streamRandom, streamPrefix, streamRandomFrom, RNG_STREAMS } from "../../core/rng.js";
import { wearAtLane } from "../../data/turfRail.js";
import { draftShelter, DRAFT_LATERAL } from "../stamina.js";
import { frontOverlapWeight } from "./forces.js";
import { LANE, intentOf, intentPhaseOf, tookInside } from "./cards.js";
import { tryForce } from "./riderForce.js";
import { FAST } from "./fast.js";
import {
  PACE_EXP, HORSE_LENGTH, SIDE_COMFORT, SIDE_MIN, GAP_MIN, DRAFT_SEEN, THINK_STEPS, LOOK_AHEAD,
  SWITCH_MIN, SWITCH_COST, BLOCK_LOOK, BLOCK_WEIGHT, THINK_NOISE, NEAR_AHEAD, NEAR_BEHIND, ENTER_AHEAD_EXTRA,
  LATE_BEHIND_LENGTHS, WEAR_SEEN, BLOCK_BEHIND_WEIGHT, BLOCK_PUSH_CORNER, BLOCK_PUSH_WEIGHT, BLOCK_PUSH_BASE, BLOCK_PUSH_COURAGE,
  STRETCH_FAN, STRETCH_FAN_WEIGHT, MOVE_UP_LOOK, T_HEAD, PACK_ROW_METERS, NIGE_DRAFT_RATIO, TUCK_LOOK, INTENT_HOLD_SECONDS, OUT_LOOK, WIDE_AHEAD,
  WIDE_BEHIND, INSIDE_LOOK, TAKE_FAN_INSIDE, INTENT_BLOCK_K, INTENT_OUT_COST_K, FRONT_OVERLAP,
} from "./constants.js";

/** 候補の位置を同じとみなす差(m)。 */
const SAME_X = 0.05;
/** 入る先を確かめるときに見る後ろの範囲(m・鼻先の差)。下がって入る候補の後ろの馬まで見る。 */
const CHECK_BEHIND = 25;
/** 風よけを見る一番遠い前の馬(m)。 */
const DRAFT_FAR = 8;
/** 風よけの得(m)＝見通す距離×騎手が見込む要る力の減り（`DRAFT_SEEN`）÷速さの何乗か×風よけ（真後ろで7m）。 */
const DRAFT_METERS = (LOOK_AHEAD * DRAFT_SEEN) / PACE_EXP;
// ===== 速くする工夫（結果は変わらない。`fast.js`）が使う幅 =====
/** 入る先を確かめる時、鼻先がこれ以上前の馬は見ない(m)：尻までの空きが`GAP_MIN + ENTER_AHEAD_EXTRA`以上で、何も起きない（余白1e-6は丸めの分）。 */
const ENTER_AHEAD_FAR = HORSE_LENGTH + GAP_MIN + ENTER_AHEAD_EXTRA + 1e-6;
/** 横の差がこれ以上の前の馬は、風よけ（`draftShelter`）も前がふさがる損の重み（`frontOverlapWeight`）も0(m)。 */
const SIDE_FAR = Math.max(DRAFT_LATERAL, FRONT_OVERLAP);

/**
 * 横の判断がレースごとに1回だけ用意する値。
 * @param {{ seed:string, raceKey:string, distance:number, corners:object[], finalStraightFrom:number,
 *   wearBands:{from:number,amount:number}[], xMax:number, posEnd?:number }} opts - `posEnd`＝位置取りの終わり(m・`paceContext`)
 */
export function laneContext({ seed, raceKey, distance, corners, finalStraightFrom, wearBands, xMax, posEnd = 0 }) {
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
    // 位置取りの区間の中にコーナーがあるコースだけ、位置取りの終わり（それ以外は0＝掛けない）。`chooseLane`の「下がって入る候補を捨てる」が読む。
    posHold: corners.length > 0 && corners[0].from < posEnd ? posEnd : 0,
    near: new Int32Array(n), cands: new Float64Array(3 * n + 8), seen: new Float64Array(3 * n + 8),
    nearOut: new Int32Array(n), nearIn: new Int32Array(n),
    thinkKeys: [], // 馬ごとの、横の判断の乱数のキーの前の部分（最初に考える時に作る）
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
 * @param {object} cards - 択の状態（`cards.js`） @param {number} t - この歩の頭の時刻(秒)
 */
export function thinkLanes(st, traits, ctx, k, racing, cards, t) {
  for (let i = 0; i < st.n; i += 1) {
    if (!racing[i]) continue;
    const phase = k + traits[i].num;
    if (phase % THINK_STEPS !== 0) continue;
    chooseLane(st, traits, ctx, i, phase / THINK_STEPS, cards, t);
  }
}

/**
 * 1頭の狙いの横の位置を決める（設計書§5-2の表）。候補ごとに「この先300mで何m損するか」を足し、一番小さい候補を選ぶ。
 * 今の位置より`SWITCH_MIN`以上得でなければ動かない。
 * - 入る先の前に馬が詰まっている候補は、その馬の後ろまで下がって入る（下がった距離が「縦の位置の損」）。後ろに馬がいる候補は捨てる。
 * - ⭐道中は傷みの項が無い。最後の直線に入ってから、荒れた内の構えが「避ける」の馬だけ、傷みが`WEAR_SEEN`以上の候補（今の位置も）を捨てる。
 * - ⭐先頭に立っていない逃げの馬は、道中（追い出す前）、風よけの得を`NIGE_DRAFT_RATIO`倍で見込む（段5の6回り目）。
 * - ⭐道中、狙いの位置より後ろの馬は、前へ詰められる空きが大きい筋ほど損が小さい（段5の5回り目。`MOVE_UP_LOOK`mまで見る）。
 * - ⭐最後の直線（段5の4回り目）：入った時に進路`xFan`を1つ定め（後ろの馬ほど外。後で決め直さない）、候補ごとの損に進路からのずれを足す。
 *   下がって入る候補は捨てる（直線では手綱を引いて下がらない）。入れない候補の決まり（後ろ2馬身）と前がふさがる損は道中と同じ。
 *   ⭐荒れた内を「突く」構えの馬の進路は、傷みのある日、荒れた所の端の`TAKE_FAN_INSIDE`内まで（外へ広がらない。決定⑦）。
 * - ⭐択の横の意図（段6・設計書§5-3の表。全馬同じ）：`rail`＝前がふさがる損×`INTENT_BLOCK_K`・外向きの動く手間×`INTENT_OUT_COST_K`／
 *   `tuck`＝前の一番近い馬の筋だけを候補にする／`out`・`out2`・`wide`＝択が効き始めた時に定めた線より内の候補を捨てる／
 *   `inside`＝同じ筋の前の馬の内1頭分より外の候補を捨てる（前がふさがる損×`INTENT_BLOCK_K`）／`force`＝`tryForce`（設計書§5-4）。
 *   ⚠️どの意図も、入る先が空いていなければ待つ（2馬身の決まりも同じ）。決まりを見ないのは`force`の1歩だけ。
 */
function chooseLane(st, traits, ctx, i, slot, cards, t) {
  const { s, x, v, xT, vWant, ord, rank, n } = st;
  const tr = traits[i];
  const s0 = s[i];
  const x0 = x[i];
  const inStraight = s0 >= ctx.finalStraightFrom;
  // ⭐直線の択で内の択（`rail`・`inside`）を選んだ馬は「突く」構えと同じに扱う（設計書§5-5。意図の3秒が切れた後も、荒れた内を理由には外へ出さない）。
  const avoid = inStraight && tr.railStance === "avoid" && ctx.xClear != null && !tookInside(cards, i, t);
  // 「突く」構えが進路に効くのは、避ける馬が持ち出す日（柵沿いの傷みが`WEAR_SEEN`以上）だけ。
  const take = inStraight && tr.railStance === "take" && ctx.xClear != null;
  let intent = intentOf(cards, i, t);
  // ⭐直線の択の「外へ」「内へ」（`out`・`out2`・`wide`・`inside`）は、最後の直線に入ってから効く（コーナーの途中で外へ出ると、外を回る距離の損だけが先に付く）。
  const strWaits = !inStraight && intentPhaseOf(cards, i, t) === 2
    && (intent === LANE.out || intent === LANE.out2 || intent === LANE.wide || intent === LANE.inside);
  if (strWaits) intent = 0;
  // ⭐直線の択の横の意図（`rail`・`inside`・`wide`・`out`）は、最後の直線に入って`INTENT_HOLD_SECONDS`秒まで。その後はふつうの判断に戻る
  // （内で待って開かなければ、そこから外へ出す。待った分の遅れは残る）。進路`xFan`もその時に定め直す。
  if (inStraight && intent !== 0 && intent !== LANE.force && intentPhaseOf(cards, i, t) === 2) {
    if (cards.holdUntil[i] < 0) cards.holdUntil[i] = t + INTENT_HOLD_SECONDS;
    else if (t >= cards.holdUntil[i]) {
      if (cards.holdUntil[i] < 1e8) {
        cards.holdUntil[i] = 1e9;
        if (intent === LANE.rail || intent === LANE.inside) st.xFan[i] = -1;
        cards.laneFloor[i] = -1;
      }
      intent = 0;
    }
  }
  // 最後の直線の進路：入って最初に考える時に1回だけ定める。「避ける」馬は、荒れた内を外した一番内より内には定めない。
  // ⭐内の択（`rail`・`inside`）を選んでいる馬は、入った時の位置のまま（外へ開かない）。
  if (inStraight && st.xFan[i] < 0) {
    const fan = intent === LANE.rail || intent === LANE.inside ? x0 : x0 + STRETCH_FAN * Math.max(0, st.sLead - s0);
    st.xFan[i] = Math.max(avoid ? ctx.xClear : 0, Math.min(Math.max(x0, ctx.xMax - SIDE_COMFORT), fan));
    // ⭐荒れた内を「突く」構えの馬は、荒れた所の外へは広がらない（決定⑦・設計書§5-5）：進路は、荒れた所を外した一番内（`xClear`）の
    // `TAKE_FAN_INSIDE`内まで。入った時にそれより外にいた馬は、入った時の位置のまま。前がふさがれば、ふつうの判断で1頭分ずつ外を探す
    // （進路は定め直さないので、内が空けば戻る）。⚠️突く馬だけの「待つ」決まりは置いていない（置くと遅れるだけで、着順の散らばりは増えなかった。`devlog/wave26.md`§1-2）。
    if (take) st.xFan[i] = Math.min(st.xFan[i], Math.max(x0, ctx.xClear - TAKE_FAN_INSIDE));
  }
  const backClear = (s0 >= ctx.distance / 2 ? LATE_BEHIND_LENGTHS : 1) * HORSE_LENGTH;
  const theta = cornerAngleAhead(ctx.corners, s0);

  // 近くの馬（入る先を確かめる範囲）を`s`の大きい順に。候補を作るのはそのうち後ろ`NEAR_BEHIND`mまで。
  const { near, cands, seen } = ctx;
  let nNear = 0;
  let q = rank[i];
  while (q > 0 && s[ord[q - 1]] - s0 < NEAR_AHEAD) q -= 1;
  for (; q < rank[i]; q += 1) near[nNear++] = ord[q];
  for (q = rank[i] + 1; q < n && s0 - s[ord[q]] < CHECK_BEHIND; q += 1) near[nNear++] = ord[q];
  // ===== 択の横の意図（段6） =====
  // 同じ筋（横`SIDE_COMFORT`未満）の前の一番近い馬（`near`は前の馬が遠い順に並ぶ）。
  let ahead = -1;
  for (let m = 0; m < nNear; m += 1) {
    const j = near[m];
    if (s[j] <= s0) break;
    if (Math.abs(x[j] - x0) < SIDE_COMFORT - SAME_X) ahead = j;
  }
  // `out`・`out2`・`wide`：択が効き始めて最初に考える時に、「これより内へ戻らない線」を1回だけ定める（今の計算の「最初の動き」と同じ形）。
  const phaseNow = intentPhaseOf(cards, i, t);
  if (cards.floorPhase[i] !== phaseNow && !strWaits) {
    cards.floorPhase[i] = phaseNow;
    cards.laneFloor[i] = -1;
    if (intent === LANE.out || intent === LANE.out2) {
      const base = ahead >= 0 && s[ahead] - s0 <= OUT_LOOK ? x[ahead] : x0;
      cards.laneFloor[i] = Math.min(ctx.xMax, base + (intent === LANE.out2 ? 2 : 1) * SIDE_COMFORT);
    } else if (intent === LANE.wide) {
      let outer = x0;
      for (let m = 0; m < nNear; m += 1) {
        const dd = s[near[m]] - s0;
        if (dd > -WIDE_BEHIND && dd < WIDE_AHEAD && x[near[m]] > outer) outer = x[near[m]];
      }
      cards.laneFloor[i] = Math.min(ctx.xMax, outer + SIDE_COMFORT);
    }
    // 線を定めた後に直線に入る馬の進路は、線より内にしない。
    if (inStraight && cards.laneFloor[i] > st.xFan[i]) st.xFan[i] = cards.laneFloor[i];
  }
  const floorX = intent === LANE.out || intent === LANE.out2 || intent === LANE.wide ? cards.laneFloor[i] : -1;
  if (inStraight && floorX > st.xFan[i]) st.xFan[i] = floorX;
  // `tuck`：前`TUCK_LOOK`m以内・横2頭分以内の一番近い馬（真後ろに付く相手）。
  let tuckTo = -1;
  if (intent === LANE.tuck) {
    for (let m = 0; m < nNear; m += 1) {
      const j = near[m];
      if (s[j] <= s0) break;
      if (s[j] - s0 <= TUCK_LOOK && Math.abs(x[j] - x0) <= 2 * SIDE_COMFORT + SAME_X) tuckTo = j;
    }
  }
  cards.tuckTo[i] = tuckTo;
  // `inside`：同じ筋の前`INSIDE_LOOK`m以内の馬の内1頭分より外の候補を捨てる（内に筋が無ければ今の位置で待つ）。前に馬がいなければ今より外を捨てる。
  let ceilX = Infinity;
  let insideOf = false;
  if (intent === LANE.inside) {
    if (ahead >= 0 && s[ahead] - s0 <= INSIDE_LOOK && x[ahead] - SIDE_COMFORT >= -SAME_X) {
      ceilX = Math.max(0, x[ahead] - SIDE_COMFORT);
      insideOf = true;
    } else {
      ceilX = x0;
    }
  }
  const blockK = intent === LANE.rail || intent === LANE.inside ? INTENT_BLOCK_K : 1;
  const outCostK = intent === LANE.rail ? INTENT_OUT_COST_K : 1;
  // `force`（強引に割って出る）：動いている最中は狙いを変えない。始められれば始める。どちらでもなければ、下のふつうの判断。
  if (intent === LANE.force && tryForce(st, ctx, cards, i, ahead, nNear, inStraight, t, tr)) return;

  // ⭐速くする工夫（結果は変わらない）：入る先を確かめる時に見る馬を、先に「外へ動く時」「内へ動く時」の2つに分けておく。
  // 動く向きに体の幅（`SIDE_MIN`）以上ずれていない馬は下の1つ目の条件で飛ばされ、鼻先が`ENTER_AHEAD_FAR`以上前の馬は
  // どの枝にも入らない（入った位置`fit`は今の位置より前へは行かない）。並びの順（`s`の大きい順）は保つ。
  const { nearOut, nearIn } = ctx;
  let nOut = 0;
  let nIn = 0;
  if (FAST) {
    for (let m = 0; m < nNear; m += 1) {
      const j = near[m];
      if (s[j] - s0 >= ENTER_AHEAD_FAR) continue;
      const dxj = x[j] - x0;
      if (dxj >= SIDE_MIN) nearOut[nOut++] = j;
      else if (-dxj >= SIDE_MIN) nearIn[nIn++] = j;
    }
  }
  const xFan = inStraight ? st.xFan[i] : -1;
  let nCand = 0;
  cands[nCand++] = x0;
  cands[nCand++] = xT[i];
  cands[nCand++] = 0;
  if (floorX >= 0) cands[nCand++] = floorX;
  if (tuckTo >= 0) cands[nCand++] = x[tuckTo];
  if (insideOf) cands[nCand++] = ceilX;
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
  if (inStraight) cands[nCand++] = xFan;

  // 速くする工夫（結果は変わらない）：乱数のキーの、馬ごとに変わらない前の部分は1回だけ混ぜておく（`core/rng.js`の`streamPrefix`）。
  let rand01;
  if (FAST) {
    if (ctx.thinkKeys[i] === undefined) ctx.thinkKeys[i] = streamPrefix(ctx.seed, RNG_STREAMS.SIM, ctx.raceKey, "v2", "think", tr.num);
    rand01 = streamRandomFrom(ctx.thinkKeys[i], slot);
  } else rand01 = streamRandom(ctx.seed, RNG_STREAMS.SIM, ctx.raceKey, "v2", "think", tr.num, slot);
  const noiseAmp = THINK_NOISE * (1.5 - tr.wisdom);
  const want = vWant[i];
  const aim = st.sLead - st.gapNow[i];
  const aimNow = Math.abs(s0 - aim);
  const pushed = st.pushAt[i] < Infinity;
  const blockHorizon = LOOK_AHEAD / Math.max(1, v[i]);
  // 風よけの得(m・真後ろで)。⭐先頭に立っていない逃げの馬は、道中（追い出す前）、`NIGE_DRAFT_RATIO`倍で見込む（段5の6回り目）：
  // 前に馬を置かずに運びたい馬なので、先頭の真後ろへ入るより先頭の外に並ぶ（`devlog/wave24.md`§3。持たないと見れば下がる＝`riderPace.js`の脚の予算）。
  const draftMeters = tr.strategy === "nige" && i !== st.lead && !inStraight && !pushed ? DRAFT_METERS * NIGE_DRAFT_RATIO : DRAFT_METERS;
  // F2の要る間（前の馬の尻から自分の鼻先まで）。これより空いている分が「前へ詰められる空き」。
  const needGap = GAP_MIN + T_HEAD * v[i];
  // 前がふさがる損の重み：追い出した後は度胸の低い騎手ほど大きい（前が開くのを内で待たない）。
  // ⚠️最後の直線の手前（コーナーの中）で追い出した馬は、直線に入るまで重みを`BLOCK_PUSH_CORNER`倍にする（コーナーの中で外へ持ち出しにくい。段5）。
  // ⚠️直線のカードの早い択で手前から追い出した馬は、コーナーの中でも重みを下げない（段5の4回り目。全馬が直線の入口までに追い出す形にしたので、
  // 早い択は「コーナーの中から動く」択になった。重みを下げたままだと、前の馬の後ろで待つだけで、択を選んでもゴールの時刻が変わらない種が5つのうち3つあった）。
  const pushWeight = BLOCK_PUSH_WEIGHT * (BLOCK_PUSH_BASE - BLOCK_PUSH_COURAGE * tr.courage) * (inStraight || st.pushEarly[i] ? 1 : BLOCK_PUSH_CORNER);
  const blockWeight = pushed ? Math.max(BLOCK_WEIGHT, pushWeight) : BLOCK_WEIGHT;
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
    // 択の横の意図で捨てる候補（今の位置も捨てる＝入れる先が無ければ、今の位置で待つ）。
    if (floorX >= 0 && xc < floorX - SAME_X) continue;
    if (xc > ceilX + SAME_X && (insideOf || !isCur)) continue;
    if (tuckTo >= 0 && !isCur && Math.abs(xc - x[tuckTo]) > SAME_X) continue;
    // 速くする工夫（結果は変わらない）：縦の位置のずれが0になり、前がふさがる損が0で、風よけが一番大きくても今までの一番に勝てない候補は調べない。
    const base = theta * xc + SWITCH_COST * Math.abs(xc - x0) * (xc > x0 ? outCostK : 1) + noise + (inStraight ? STRETCH_FAN_WEIGHT * Math.abs(xc - xFan) : 0);
    if (!isCur && base - aimNow - DRAFT_METERS >= bestCost) continue;
    // 入る先を確かめる（今の位置はそのまま）。動く向きに体の幅以上ずれていて、候補の1頭分先までにいる馬だけを見る
    // （同じ筋の前後の馬は、動いても前後の関係が変わらない）。
    // ⭐前に詰まっていれば、その馬の後ろまで下がった位置（`s`の大きい順に1回なめれば決まる）。後ろに近い馬がいれば入れない。
    let fit = s0;
    let ref = -1;
    if (!isCur) {
      const dir = xc > x0 ? 1 : -1;
      let ok = true;
      const list = !FAST ? near : dir > 0 ? nearOut : nearIn;
      const nList = !FAST ? nNear : dir > 0 ? nOut : nIn;
      for (let m = 0; m < nList; m += 1) {
        const j = list[m];
        if (dir * (x[j] - x0) < SIDE_MIN || dir * (x[j] - xc) >= SIDE_COMFORT - SAME_X) continue;
        const ds = s[j] - fit;
        if (ds >= 0) {
          if (ds - HORSE_LENGTH < GAP_MIN + ENTER_AHEAD_EXTRA) {
            fit = s[j] - HORSE_LENGTH - GAP_MIN - ENTER_AHEAD_EXTRA;
            ref = j;
          }
        } else if (fit - HORSE_LENGTH - s[j] < backClear) {
          // ⭐入る先の空き：すぐ後ろに馬がいれば、その馬の後ろまで下がって入る（段4で決めた。前は「入れない」として捨てていた。
          // 隊列が縮むと筋の中の馬の間がどこも空かず、外の馬が内へ入れなかった。`devlog/wave22.md`§6）。
          fit = s[j] - HORSE_LENGTH - GAP_MIN - ENTER_AHEAD_EXTRA;
          ref = j;
          // 近くの馬の一覧（後ろ`CHECK_BEHIND`m）より後ろは確かめられないので、そこまで下がる候補は捨てる。
          if (s0 - fit > CHECK_BEHIND - HORSE_LENGTH - backClear) {
            ok = false;
            break;
          }
        }
      }
      // 最後の直線では、下がって入る候補を捨てる。
      if (!ok || (inStraight && fit < s0 - SAME_X)) continue;
      // ⭐入る先の馬が自分も別の馬の後ろへ下がっている最中なら、その後ろへ下がる候補を捨てる（段5の5回り目）。下がる馬は相手より`TUCK_DV`遅くするので、
      // 下がっている馬の後ろへ下がると鎖になり、発走のすぐ先がコーナーのコースで外の枠の馬が先頭の60〜150m後ろまで落ちていた（`devlog/wave23.md`§5）。
      if (ref >= 0 && fit < s0 - SAME_X && st.tuckRef[ref] >= 0) continue;
      // ⭐位置取りの区間の中にコーナーがあるコース（発走のすぐ先がコーナー）では、位置取りの間、狙いの位置より1列（`PACK_ROW_METERS`）より
      // 後ろにいる馬は、下がって入る候補を捨てる（段5の5回り目）。外の枠の馬が、内へ入るたびに入る先の馬の後ろへ下がり直し、
      // 狙いの位置より数十m後ろまで落ちていた（`devlog/wave23.md`§5）。最初のコーナーが遠いコースには掛けない（掛けると向正面で外を走る馬が増えた）。
      if (fit < s0 - SAME_X && s0 < ctx.posHold && aim - s0 > PACK_ROW_METERS) continue;
    }
    // 風よけの得と、前がふさがる損（入った位置で、前の馬を見る）。
    let shelter = 0;
    let block = 0;
    for (let m = 0; m < nNear; m += 1) {
      const j = near[m];
      const dd = s[j] - fit;
      if (dd <= 0) break; // `s`の大きい順なので、ここから後ろは全部後ろの馬
      const dx = x[j] - xc;
      // 速くする工夫（結果は変わらない）：横の差が`SIDE_FAR`以上の馬は、風よけも前がふさがる損の重みも0。
      if (FAST && (dx >= SIDE_FAR || -dx >= SIDE_FAR)) continue;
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
      // 道中、狙いの位置より後ろにいる馬は、詰められない分も損に数える（段5。段5の5回り目で形を変えた）：
      // 詰めたい距離（狙いの位置までの差・見通す間に詰められる距離・`MOVE_UP_LOOK`の小さいもの）から、その筋で前へ詰められる空きを引いた残り。
      // ⇒すぐ前に馬がいる筋より、2〜3m空いている隣の筋のほうが損が小さい（隊列の最後が柵沿いの1列にならない）。
      const fade = 1 - Math.max(0, gap) / BLOCK_LOOK;
      const stuck = pushed || aim <= fit
        ? 0
        : Math.max(0, Math.min(aim - fit, closing * blockHorizon, MOVE_UP_LOOK) - Math.max(0, gap - needGap)) * BLOCK_BEHIND_WEIGHT;
      const b = Math.max(closing * blockWeight * fade, stuck) * w;
      if (b > block) block = b;
    }
    // 縦の位置の損：入った位置と狙いの位置（先頭−gap）とのずれが、今よりどれだけ増えるか（減れば得）。
    const cost = base + Math.abs(fit - aim) - aimNow - draftMeters * shelter + block * blockK;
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
    // ⭐道中は、前に決めた狙いが今より内で体の幅未満の差なら、狙いを書き直さない（段5の5回り目）。毎回「今いる所」に書き直すと、
    // コーナーで外へふくれた分がそのまま次の狙いになって戻らず、3頭目の馬が柵から2.75mより外（4頭目より外に数える所）を走っていた。
    if (inStraight || !(xT[i] < x0 && x0 - xT[i] < SIDE_MIN)) xT[i] = x0;
    st.tuckRef[i] = -1;
    return;
  }
  xT[i] = bestX;
  st.tuckRef[i] = bestSlot < s0 - SAME_X ? bestRef : -1;
}

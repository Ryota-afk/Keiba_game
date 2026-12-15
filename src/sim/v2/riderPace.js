// レースの計算v2：騎手の判断の層のうち縦（`arch/race-sim-v2-judgment.md`§5-1。段4）。狙いの速さ`vT`を書く。
// 位置取り・先頭のペース・後ろの馬の付いていき方・脚の予算・追い出し。横（§5-2・§5-5）は`rider.js`。
// ⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。択の状態（`cards.js`）は全馬が持ち、効き方の式は全馬共通。

import { LANE, intentOf } from "./cards.js";
import { leaderShapeTable, shapeAt, shapeCubeTail } from "./paceShape.js";
import { windTerm } from "./forces.js";
import { vCapOf } from "./physiology.js";
import {
  DT, PACE_EXP, W_END, HORSE_LENGTH, GAP_MIN, ENTER_AHEAD_EXTRA, TUCK_DV, POS_END_MAX, POS_END_MIN, POS_SURGE, LEAD_MARGIN,
  LEAD_SMOOTH, FOLLOW_MIN, FOLLOW_MAX, FOLLOW_MAX_CARD, GAP_GIVE, GIVE_SHELTER, GIVE_MAX, LEAD_PACE, KICK_MIN, KICK_MAX, KICK_R, KICK_FRONT, KICK_CARD_EARLY,
  KICK_CARD_WAIT, POLE_METERS, CARD_MOVE_METERS, CARD_RAMP_SECONDS, MOVE_RAMP_SECONDS, MAX_MOVES, TUCK_GAP, TUCK_SNAP, PULL_BACK_GAP,
  PULL_BACK_RAMP, LEAD_CARD_PACE, KICK_EARLY_DRAIN_W,
} from "./constants.js";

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
 * 追い出して走り切れる距離(m)（設計書§5-1の5）：今の余力で、持続できる速さの`KICK_R`倍をゴールまで保てる距離。
 * ⚠️段4までは「出せる一番の速さ（`vCap`）が何m続くか」だった。段5で、追い出した後の速さを「残りを走り切れる一定の速さ」にしたので、
 * 追い出す地点も「この速さなら最後まで持つ」距離で決める（`devlog/wave23.md`§1）。平らな直線・単独の見込み。
 * @param {object} tr - 固定の値 @param {number} W - 今の余力
 */
export function kickReachOf(tr, W) {
  return (Math.max(0, W - W_END) * tr.Tw * tr.vc * KICK_R) / (KICK_R * KICK_R * KICK_R - 1);
}

/**
 * 追い出す地点(m・残りの距離)。`kickFloor`＝遅くともここで追い出す地点（`paceContext`。最後の直線の入口か`KICK_MIN`の遠いほう）。
 * ⚠️段5の4回り目で下限を`KICK_MIN`から変えた：余力の少ない馬が直線に入っても残り300mまで追い出さず、先頭の速さで走って後ろの馬の壁になっていた（`devlog/wave23.md`§3）。
 * 脚質ごとの足し引き（逃げ+60／先行+30／差し0／追込−20m）は無くした（全馬が直線の入口までに追い出すので、付けると前の馬だけ直線の手前から速くなる）。
 */
function kickPointOf(tr, W, cardKick, kickFloor) {
  const reach = kickReachOf(tr, W);
  const base = reach < kickFloor ? kickFloor : reach > KICK_MAX ? KICK_MAX : reach;
  return base + cardKick;
}

/**
 * レースごとに1回だけ用意する、縦の判断の値。
 * @param {{ distance:number, surface:string, corners:object[], finalStraightFrom:number, trend:object, strategies:string[],
 *   trendBase?:object }} opts
 */
export function paceContext({ distance, surface, corners, finalStraightFrom, trend, strategies, trendBase }) {
  const firstCorner = corners.length > 0 ? corners[0].from : Infinity;
  const posEnd = Math.min(distance, Math.max(POS_END_MIN, Math.min(firstCorner, POS_END_MAX)));
  const shape = leaderShapeTable({ surface, distance, trend, strategies, trendBase });
  // 最初のハロンの棒（発走からの距離）。200mで割り切れない距離は1本目が短い。
  const firstPole = distance - POLE_METERS * (Math.ceil(distance / POLE_METERS - 1e-9) - 1);
  // 遅くともここで追い出す（残りの距離）：最後の直線の長さ。`KICK_MIN`〜`KICK_MAX`で切る。
  const kickFloor = Math.max(KICK_MIN, Math.min(KICK_MAX, distance - finalStraightFrom));
  // 位置取りの間に出す一番の速さの倍率：その距離の形の、発走から`POS_END_MAX`mまででいちばん速い所（`POS_SURGE`まで）。
  // ⚠️段5の5回り目で距離ごとにした（芝3200mの実際の2本目は平均の1.02倍で、1.08倍まで許すと前半で脚を使いすぎた。`devlog/wave23.md`§5）。
  let surge = 1;
  for (let g = 0; g <= 40; g += 1) surge = Math.max(surge, shapeAt(shape, ((g / 40) * Math.min(POS_END_MAX, distance)) / distance));
  if (surge > POS_SURGE) surge = POS_SURGE;
  return { distance, posEnd, finalStraightFrom, shape, shapeTail: shapeCubeTail(shape), firstPole, kickFloor, surge };
}

/**
 * 先頭の馬と、その速さの直近の平均を書く（毎歩・判断の前）。
 * @param {object} st @param {boolean[]} racing
 */
export function observeLeader(st, racing) {
  let lead = -1;
  let s1 = -Infinity;
  let s2 = -Infinity;
  for (let i = 0; i < st.n; i += 1) {
    if (!racing[i]) continue;
    if (st.s[i] > s1) {
      s2 = s1;
      s1 = st.s[i];
      lead = i;
    } else if (st.s[i] > s2) {
      s2 = st.s[i];
    }
  }
  st.lead = lead;
  st.sSecond = s2 === -Infinity ? s1 : s2;
  if (lead < 0) return;
  const len = Math.round(LEAD_SMOOTH / DT);
  st.leadHist[st.leadHistPos] = st.v[lead];
  st.leadHistPos = (st.leadHistPos + 1) % len;
  if (st.leadHistLen < len) st.leadHistLen += 1;
  let sum = 0;
  for (let k = 0; k < st.leadHistLen; k += 1) sum += st.leadHist[k];
  st.vLeadAvg = sum / st.leadHistLen;
}

/**
 * 全馬の狙いの速さを決める（毎歩。設計書§5-1）。
 * - 追い出す：残りの距離が追い出す地点を切ったら、残りを走り切れる一定の速さの`KICK_FRONT`倍（`vCap`まで）。一度追い出したらゴールまで。
 *   遅くとも最後の直線の入口で全馬が追い出す（`kickFloor`）。
 * - 位置取り（発走〜`posEnd`）：自分の「走り切れる一定の速さ×先頭のペースの形」を基準に、狙いの位置（先頭−gap）へ向かう。
 *   逃げは他の馬より`LEAD_MARGIN`前に出ようとする（逃げが多ければ前半が速くなる）。「走り切れる一定の速さ」の`ctx.surge`倍（その距離の形のいちばん速い所。`POS_SURGE`まで）より速くは走らない。
 * - 道中の先頭：自分の「走り切れる一定の速さ×先頭のペースの形」の`LEAD_PACE`倍。
 * - 道中の後ろ：先頭の速さ（直近の平均）＋位置を守る強さ×狙いの位置とのずれ。この速さではゴールまで持たないと見込めば、
 *   狙いの位置を後ろへずらす（脚の予算。`GIVE_MAX`まで）。
 * 手綱を引いている間（F2'）は前の馬の速さ−`CHECK_DROP`まで、入る先の前の馬の後ろへ下がっている間はその馬−`TUCK_DV`まで落とす。
 * @param {object} st - 状態
 * @param {object[]} traits
 * @param {object} ctx - `paceContext`の戻り値
 * @param {object} cards - 択の状態（`cards.js`の`createCards`。全馬ぶん。択は選んだ時刻から後にしか効かせない＝計算し直しで前が変わらない）
 * @param {number} t - この歩の頭の時刻(秒)
 */
export function decideTargets(st, traits, ctx, cards, t) {
  const { s, v, vT, vWant, checkUntil, checkV, tuckRef, W } = st;
  const { distance, posEnd, finalStraightFrom, shape } = ctx;
  const vLead = st.vLeadAvg;
  // 脚の予算の見込みに使う先頭のペース：先頭の馬が1歩前に狙っていた速さを、その地点の形の倍率で割って「形を除いた速さ」にし、
  // この先ゴールまでの形（3乗の平均）を掛けて余力の減りを見込む。⚠️段4は「今の速さのままゴールまで」で見込んでいたので、
  // 2本目の速い区間（平均の1.07〜1.09倍）で全馬が「持たない」と見て下がり、そのまま戻らなかった（`devlog/wave23.md`§1）。
  // ⚠️この歩の値を使うと、先頭の馬の添字との前後で結果が変わる（並びの順に依らないように1歩前の値）。
  const uLead = st.sLead / distance;
  const vBase = st.lead >= 0 && vT[st.lead] > 0 ? vT[st.lead] / (shapeAt(shape, uLead) * LEAD_PACE) : 0;
  const cubeAhead = shapeAt(ctx.shapeTail, uLead);
  for (let i = 0; i < st.n; i += 1) {
    const remaining = distance - s[i];
    // ゴールした馬は、そのままの狙いの速さで走り続ける。
    if (remaining <= 0) continue;
    const tr = traits[i];
    const midOn = t >= cards.midAt[i];
    const strOn = t >= cards.strAt[i];
    // 道中の択の積極性の振れ×動かせる量の倍率×効き始めてからの割合（正＝前へ）。
    const midSwing = midOn ? cards.midDelta[i] * tr.cardScale * clamp01((t - cards.midAt[i]) / CARD_RAMP_SECONDS) : 0;
    const vCap = vCapOf(tr, W[i]);
    // 狙いの位置（先頭から何m後ろ）：脚質の帯の中の1点＋仕掛け＋道中のカード＋脚の予算。
    let gap = tr.gap + st.gapGive[i];
    for (let k = 0; k < tr.moves.length; k += 1) {
      const key = i * MAX_MOVES + k;
      if (st.moveStart[key] < 0 && s[i] >= tr.moves[k].at) st.moveStart[key] = t;
      if (st.moveStart[key] >= 0) gap += tr.moves[k].delta * clamp01((t - st.moveStart[key]) / MOVE_RAMP_SECONDS);
    }
    gap -= midSwing * CARD_MOVE_METERS;
    // 「一度下げて外へ回す」：狙いの位置を`PULL_BACK_GAP`後ろへ。
    if (strOn && cards.pullBack[i]) gap += PULL_BACK_GAP * clamp01((t - cards.strAt[i]) / PULL_BACK_RAMP);
    // 「位置を下げる・控える」（`tuck`）：真後ろに付く相手（`rider.js`が決める）の鼻先から`TUCK_GAP`後ろを狙いの位置にする（差が`TUCK_SNAP`以内のとき）。
    if (cards.tuckTo[i] >= 0 && intentOf(cards, i, t) === LANE.tuck) {
      const aimS = s[cards.tuckTo[i]] - TUCK_GAP;
      if (Math.abs(aimS - (st.sLead - gap)) < TUCK_SNAP) gap = st.sLead - aimS;
    }
    st.gapNow[i] = gap;
    const cardKick = strOn ? (cards.strEarly[i] > 0 ? KICK_CARD_EARLY : cards.strEarly[i] < 0 ? -KICK_CARD_WAIT : 0) * tr.cardScale : 0;
    let want;
    if (st.pushAt[i] < Infinity || remaining <= kickPointOf(tr, W[i], cardKick, ctx.kickFloor)) {
      if (st.pushAt[i] === Infinity) {
        st.pushAt[i] = t;
        // 直線のカードの早い択で、ふだんの地点より手前から追い出したか（横の判断が読む）。
        if (cardKick > 0 && remaining > kickPointOf(tr, W[i], 0, ctx.kickFloor)) {
          st.pushEarly[i] = 1;
          // ⭐早い択で手前から追い出した馬は、動き出しで脚`W`を`KICK_EARLY_DRAIN_W`使う（全馬共通。決定Q4の手順で戻した「早く動く損」）。
          W[i] = Math.max(0, W[i] - KICK_EARLY_DRAIN_W * tr.cardScale);
        }
      }
      // 追い出した後：残りを走り切れる一定の速さの`KICK_FRONT`倍（少し前がかり）。出せる速さの上限まで。毎歩決め直すので、
      // 風よけで浮いた分・前がふさがって使えなかった分は、その後の速さに回る。
      want = Math.min(vCap, tr.vc * evenPaceRatio(W[i], tr.Tw, tr.vc, remaining) * KICK_FRONT);
    } else {
      const even = tr.vc * evenPaceRatio(W[i], tr.Tw, tr.vc, remaining);
      const own = even * shapeAt(shape, s[i] / distance);
      if (s[i] < posEnd) {
        // 位置取り。上限は自分の「走り切れる一定の速さ」の`ctx.surge`倍（その距離の形のいちばん速い所。`POS_SURGE`まで。形がそれより速ければ形の速さ）。
        // ⚠️1本目のハロン（発走〜最初の棒）は形の速さまで（段4で決めた。実際の1本目は「一定の速さ＋発走の加速の分」とほぼ同じで、
        // 1本目から争うと1本目が実データより2〜4%速くなった。`devlog/wave22.md`§6）。
        const vMax = s[i] < ctx.firstPole ? own : Math.max(own, even * ctx.surge);
        const follow = Math.max(FOLLOW_MIN * own, own + tr.gain * (st.sLead - gap - s[i]));
        if (tr.strategy === "nige" && st.sLead - s[i] <= HORSE_LENGTH) {
          // 逃げ：他の馬より`LEAD_MARGIN`前にいなければ、上限の速さで前へ出る。前にいれば自分の速さ。
          // ⚠️「位置を守る強さ×ずれ」の形にすると、2頭の争いでも自分の速さ＋0.5m/sほどにしかならなかった（`devlog/wave22.md`§6）。
          // 先頭から1馬身より後ろへ下がったら争いをやめ、後ろの馬と同じに狙いの位置へ向かう（並んでいなければ脚を使わない）。
          const ahead = (i === st.lead ? st.sSecond : st.sLead) + LEAD_MARGIN - s[i];
          want = ahead > 0 ? vMax : own;
        } else {
          want = follow;
        }
        if (want > vMax) want = vMax;
      } else if (i === st.lead) {
        // ⭐先頭の馬の道中の択（段6）：先頭にいる間は、自分のペースを積極性の振れの分だけ上げ下げする（先頭は狙いの位置を見ないため）。
        // 損得は足さない：速く行けば余力が減り、遅くすれば2番手に替わられる（その後は、動かした狙いの位置へ下がる）。
        want = own * LEAD_PACE * (1 + LEAD_CARD_PACE * midSwing);
      } else {
        want = vLead + tr.gain * (st.sLead - gap - s[i]);
        // 上限：ふだんは`FOLLOW_MAX`。道中の択で前へ動かしている馬は`FOLLOW_MAX_CARD`（狙いの位置より後ろにいて上限に当たっている馬でも、択が効く）。
        const cap = (midOn && cards.midDelta[i] > 0 ? FOLLOW_MAX_CARD : FOLLOW_MAX) * vLead;
        if (want < FOLLOW_MIN * vLead) want = FOLLOW_MIN * vLead;
        else if (want > cap) want = cap;
        // 脚の予算：先頭のペースにゴールまで付いていくと、余力が`W_END`を切るか（＝付いていけない）。切る馬は狙いの位置を後ろへずらす。
        // ⚠️段4で設計書の`W_STRETCH_MIN`（0.35の決まった値）から変えた。段5で、見込みを「今の速さのまま」から「この先の形」に変えた。
        if (s[i] < finalStraightFrom && vBase > 0) {
          const r = vBase / tr.vc;
          // ⭐逃げの馬は、この先の風よけを見込まない（今受けている分だけで見込む。段5の6回り目）。馬の後ろへ入るつもりが薄いので（`rider.js`の`NIGE_DRAFT_RATIO`）、
          // 先頭に並びかけて風を受けたまま「持つ」と見込むと、下がらずに脚を使い切っていた（`devlog/wave24.md`§3）。
          const shelterSeen = tr.strategy === "nige" ? st.shelter[i] : Math.max(st.shelter[i], GIVE_SHELTER);
          const drain = Math.max(0, r * r * r * cubeAhead * windTerm(shelterSeen) - 1) / tr.Tw;
          if (W[i] - drain * (remaining / vBase) < W_END && st.gapGive[i] < GIVE_MAX) st.gapGive[i] += GAP_GIVE * DT;
        }
      }
    }
    vWant[i] = want;
    let target = want;
    if (t < checkUntil[i] && checkV[i] < target) target = checkV[i];
    const k = tuckRef[i];
    if (k >= 0) {
      // ⚠️先頭の馬は、入る先の馬の後ろへ下がるために速さを落とさない（段5の5回り目）。後ろの馬は先頭の速さに合わせて走るので、
      // 先頭が「相手より遅く」しようとすると相手も落ち、群れごと8m/sまで落ちる本があった（世界の芝120本に1本。`devlog/wave23.md`§5）。
      if (i === st.lead) {
        tuckRef[i] = -1;
      } else if (s[k] - HORSE_LENGTH - s[i] < GAP_MIN + ENTER_AHEAD_EXTRA * 0.5) {
        const slow = Math.max(0, v[k] - TUCK_DV);
        if (slow < target) target = slow;
      } else {
        tuckRef[i] = -1;
      }
    }
    vT[i] = target;
  }
}

const clamp01 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u);

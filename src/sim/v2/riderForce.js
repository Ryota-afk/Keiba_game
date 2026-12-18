// レースの計算v2：騎手の判断の層のうち横の、強引に割って出る動き（`arch/race-sim-v2-judgment.md`§5-4）。`rider.js`の`chooseLane`が呼ぶ。
// ⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { startForceMove } from "./cards.js";
import { HORSE_LENGTH, SIDE_COMFORT, FORCE_LOOK, FORCE_AHEAD_CLEAR, FORCE_MOVE_SECONDS } from "./constants.js";

/** 候補の位置を同じとみなす差(m)。`rider.js`と同じ値。 */
const SAME_X = 0.05;

/**
 * ⭐強引に割って出る（設計書§5-4。構え"force"で包まれた馬・「強引に割って出る」を選んだ馬。全馬同じ）。
 * 最後の直線（または直線の択の後でコーナーでない所）で、同じ筋の前`FORCE_LOOK`m以内に馬がいれば、その馬の外1頭分（だめなら内1頭分）を狙う。
 * 入れる条件は「その筋の前の馬の尻まで`FORCE_AHEAD_CLEAR`m空いている」だけ（後ろ・横に並ぶ馬・2馬身の決まりを見ない＝ここで斜行が起きる）。
 * 動いている間は、F3（横の馬と間を空ける力）と「並ぶ馬のいる側へは引かない」を切る（`forces.js`）。
 * @returns {boolean} 割って出る動きの最中か（真なら、この回のふつうの判断はしない）
 */
export function tryForce(st, ctx, cards, i, ahead, nNear, inStraight, t, trait) {
  const { s, x, xT } = st;
  const s0 = s[i];
  // 狙いに着いたら、その動きは終わり。
  // ⚠️`FORCE_MOVE_SECONDS`たっても着かなければやめる（相手が外ラチや別の馬に挟まれて動かない時に、押し続けない）。
  if (cards.forcing[i] && (Math.abs(xT[i] - x[i]) < SAME_X || t - cards.forceFrom[i] > FORCE_MOVE_SECONDS)) {
    cards.forcing[i] = 0;
    xT[i] = x[i];
  }
  if (cards.forcing[i]) return true;
  if (!(inStraight || st.kappa[i] === 0)) return false;
  if (ahead < 0 || s[ahead] - s0 > FORCE_LOOK) return false;
  const { near } = ctx;
  for (const xc of [x[ahead] + SIDE_COMFORT, x[ahead] - SIDE_COMFORT]) {
    if (xc < -SAME_X || xc > ctx.xMax + SAME_X) continue;
    const xn = Math.max(0, Math.min(ctx.xMax, xc));
    let free = true;
    for (let m = 0; m < nNear && free; m += 1) {
      const j = near[m];
      const tail = s[j] - HORSE_LENGTH - s0;
      if (tail >= 0 && tail < FORCE_AHEAD_CLEAR && Math.abs(x[j] - xn) < SIDE_COMFORT - SAME_X) free = false;
    }
    if (!free) continue;
    xT[i] = xn;
    st.tuckRef[i] = -1;
    startForceMove(cards, i, t, st, trait);
    return true;
  }
  return false;
}

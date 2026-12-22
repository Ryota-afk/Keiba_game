// レースの計算v2：力の層（`arch/race-sim-v2.md`§4）。全馬同じ式・乱数を使わない。
// 段3で F2（前の馬）・F3（横の馬）・F5（狙いの横の位置）・F6（コーナーでふくれる）・F7（風よけ）・F8（接触）を足した。
// ⭐全馬がこの歩の頭の位置を見て同時に計算する（並びの順に依らない。設計書§2-4）。
// ⚠️プレイヤーの馬だけの式・定数は置かない（CLAUDE.md §1）。

import { draftShelter } from "../stamina.js";
import { noteForceBump } from "./cards.js";
import { FAST } from "./fast.js";
import {
  TAU_V, B_COMFORT, RAIL_MARGIN, K_RAIL, C_LAT, AX_MAX, HORSE_LENGTH, SIDE_COMFORT, SIDE_MIN,
  GAP_MIN, T_HEAD, GAP_STOP, K_GAP, K_DV, B_HARD, FRONT_LOOK_EXTRA, FRONT_OVERLAP, FRONT_OVERLAP_FADE,
  CHECK_DECEL, STOP_BAND, GASSED_W, K_SIDE, K_LAT, BULGE, DRAFT_GAIN, BUMP_VX, BUMP_DV, BUMP_SELF_DV, OVERLAP_ITERATIONS, OVERLAP_COUNT_DEPTH,
} from "./constants.js";

/** 風よけを見る一番遠い前の馬(m・鼻先の差。`draftShelter`が0になる距離)。 */
const DRAFT_FAR = 8;

/**
 * F1：狙いの速さへ。上は`aMax`（体の層が決める）、下は楽に落とせる減速で切る。
 * @param {number} v @param {number} vT @param {number} aMax
 */
export function paceAccel(v, vT, aMax) {
  const a = (vT - v) / TAU_V;
  return a > aMax ? aMax : a < -B_COMFORT ? -B_COMFORT : a;
}

/** 要る間(m)＝前の馬の尻から自分の鼻先まで（設計書§4 F2）。 */
export function neededGap(v) {
  return GAP_MIN + T_HEAD * v;
}

/** F2の横の重なりの重み（横の差1.0m以上で0・0.7m以下で1）。 */
export function frontOverlapWeight(dx) {
  const w = (FRONT_OVERLAP - Math.abs(dx)) / FRONT_OVERLAP_FADE;
  return w <= 0 ? 0 : w >= 1 ? 1 : w;
}

/**
 * F2：前の馬にぶつからない。縦の加速度`a`に、横の重なりがある前の馬ごとの上限を掛ける（一番小さいものが効く）。
 * ①間を保つ ②止まり切る（迫っているときだけ）③合わせて引く（前の馬が減速しているとき）。下限`−B_HARD`。
 * F2'（手綱を引く）の判定に使う「一番きつい前の馬」も返す。
 * @param {object} st - 状態（`s`・`x`・`v`・`aPrev`）
 * @param {number} i - 馬の添字
 * @param {number} a - F1と体の限りの後の縦の加速度
 * @returns {{ a:number, checkBy:number }} `checkBy`＝止まり切れない前の馬の添字（無ければ−1）。
 *   ⚠️戻り値の入れ物は使い回す（歩ごと・馬ごとに作らない）。呼んだ側は次に呼ぶ前に読むこと。
 */
export function followAccel(st, i, a) {
  const { s, x, v, aPrev, ord, rank } = st;
  const vi = v[i];
  const need = neededGap(vi);
  let out = a;
  let checkBy = -1;
  let checkHard = CHECK_DECEL;
  for (let q = rank[i] - 1; q >= 0; q -= 1) {
    const k = ord[q];
    const gap = s[k] - HORSE_LENGTH - s[i];
    if (gap > need + FRONT_LOOK_EXTRA) break;
    if (s[k] <= s[i]) continue; // 鼻先が並ぶ馬は前の馬にしない（横の力が受け持つ）
    const w = frontOverlapWeight(x[k] - x[i]);
    if (w <= 0) continue;
    const dv = vi - v[k];
    const aFront = aPrev[k] < 0 ? aPrev[k] : 0;
    let cap = K_GAP * (gap - need) - K_DV * dv;
    if (dv > 0) {
      const room = Math.max(0.05, gap - GAP_STOP);
      // ②は「楽な減速（`B_COMFORT`）で速さを合わせきれる距離＋`STOP_BAND`m」より詰まったときだけ（段4で決めた）。どこでも掛けると、
      // 少しでも速い馬は前の馬より速く加速できず（上限が前の馬の加速度になる）、6m先の馬との間をほぼ詰められなかった（`devlog/wave22.md`§6）。
      const stop = aFront - (dv * dv) / (2 * room);
      if (gap < need + STOP_BAND + (dv * dv) / (2 * B_COMFORT) && stop < cap) cap = stop;
      // F2'：止まり切れない（進路に入られた・前の馬が急に止まった）。
      const hard = (dv * dv) / (2 * Math.max(0.1, gap));
      if (w >= 0.5 && hard > checkHard) {
        checkHard = hard;
        checkBy = k;
      }
    }
    if (gap < need + STOP_BAND && aFront < 0 && aFront < cap) cap = aFront;
    if (cap < -B_HARD) cap = -B_HARD;
    if (out > cap) out -= w * (out - cap);
  }
  FOLLOW_OUT.a = out < -B_HARD ? -B_HARD : out;
  FOLLOW_OUT.checkBy = checkBy;
  return FOLLOW_OUT;
}

/** `followAccel`の戻り値の入れ物（使い回す）。 */
const FOLLOW_OUT = { a: 0, checkBy: -1 };

/**
 * 横に並ぶ（鼻先の差が1馬身未満）馬を見る。F3の押し合いと、F5の「並ぶ馬のいる側へは引かない」に使う。
 * @returns {{ push:number, blockOut:boolean, blockIn:boolean }} ⚠️入れ物は使い回す（呼んだ側は次に呼ぶ前に読むこと）。
 */
export function sideContext(st, i) {
  const { s, x, ord, rank, n } = st;
  let push = 0;
  let blockOut = false;
  let blockIn = false;
  // 前の馬（並びの前へ）→後ろの馬（並びの後ろへ）の順に足す（足す順を変えない）。
  for (let dir = -1; dir <= 1; dir += 2) {
    for (let q = rank[i] + dir; q >= 0 && q < n; q += dir) {
      const k = ord[q];
      if (Math.abs(s[k] - s[i]) >= HORSE_LENGTH) break;
      const dx = x[k] - x[i];
      const adx = Math.abs(dx);
      if (adx >= SIDE_COMFORT) continue;
      // 同じ横の位置なら、添字の小さい馬を内とみなす（入力から決まる）。
      const kOuter = dx > 0 || (dx === 0 && k > i);
      push += kOuter ? -K_SIDE * (SIDE_COMFORT - adx) : K_SIDE * (SIDE_COMFORT - adx);
      if (kOuter) blockOut = true;
      else blockIn = true;
    }
  }
  SIDE_OUT.push = push;
  SIDE_OUT.blockOut = blockOut;
  SIDE_OUT.blockIn = blockIn;
  return SIDE_OUT;
}

/** `sideContext`の戻り値の入れ物（使い回す）。 */
const SIDE_OUT = { push: 0, blockOut: false, blockIn: false };

const NO_SIDE = Object.freeze({ push: 0, blockOut: false, blockIn: false });

/** F4：内ラチ・外ラチから離す横の加速度（ばねの分だけ。横の速さを止める項はF5）。 */
export function railPush(x, xMax) {
  let ax = 0;
  if (x < RAIL_MARGIN) ax += K_RAIL * (RAIL_MARGIN - x);
  if (x > xMax - RAIL_MARGIN) ax -= K_RAIL * (x - (xMax - RAIL_MARGIN));
  return ax;
}

/**
 * 横の加速度：F5（狙いの横の位置へ・`AX_MAX`で切る）＋F3（横の馬）＋F4（ラチ）＋F6（コーナーでふくれる）。
 * ⭐縦に重なる馬が横`SIDE_COMFORT`未満にいる側へは、F5の引く力を0にする（2頭が同じ所を狙っても間隔は1.1mで止まる）。
 * 入る先の前の馬の後ろへ下がっている間（`tuckRef`）もF5の引く力を0にする。
 * ⭐割って出る動きの最中（`forcing`・設計書§5-4）は、自分のF3と「並ぶ馬のいる側へは引かない」を切る（体の幅`SIDE_MIN`まで寄る→F8）。
 * @param {object} st @param {number} i @param {object} trait @param {number} xMax @param {boolean} [forcing]
 */
export function lateralAccel(st, i, trait, xMax, forcing = false) {
  const { x, vx, xT, v, kappa, W } = st;
  const side = forcing ? NO_SIDE : sideContext(st, i);
  const gassed = W[i] < GASSED_W * 0.5;
  let pull = (gassed ? K_LAT * 0.5 : K_LAT) * (xT[i] - x[i]);
  if ((pull > 0 && side.blockOut) || (pull < 0 && side.blockIn)) pull = 0;
  // 入る先の前の馬の後ろへ下がっている間は、横へ動かない（下がり切ってから入る。下がりながら寄ると、入る先の馬に横から当たった）。
  if (st.tuckRef[i] >= 0) pull = 0;
  let f5 = pull - C_LAT * vx[i];
  if (f5 > AX_MAX) f5 = AX_MAX;
  else if (f5 < -AX_MAX) f5 = -AX_MAX;
  let ax = f5 + side.push + railPush(x[i], xMax);
  if (kappa[i] > 0) ax += BULGE * v[i] * v[i] * kappa[i] * (1 - trait.handy) * (W[i] < GASSED_W ? 2 : 1);
  return ax;
}

/**
 * F7：風よけ（0〜1）。前の馬ごとの「縦の重み×横の重み」の最大（今の`draftShelter`の形）。
 * 要る力に`1 − DRAFT_GAIN × 風よけ`を掛ける（設計書§3-2）。
 */
export function shelterOf(st, i) {
  const { s, x, ord, rank } = st;
  let best = 0;
  for (let q = rank[i] - 1; q >= 0; q -= 1) {
    const k = ord[q];
    const dd = s[k] - s[i];
    if (dd >= DRAFT_FAR) break;
    if (dd <= 0) continue;
    const sh = draftShelter(dd, x[k] - x[i]);
    if (sh > best) best = sh;
  }
  return best;
}

/** 風の項（要る力に掛ける）。 */
export function windTerm(shelter) {
  return 1 - DRAFT_GAIN * shelter;
}

/**
 * 道中（追い出す前）の風の項：勝負根性のある馬は、風を受けている分の減りが小さい（段7の7-5。全馬同じ式）。
 * @param {number} shelter - 風よけ(0〜1) @param {number} gritWind - 軽くする割合（`state.js`の`gritWind`。0なら`windTerm`と同じ）
 */
export function gritWindTerm(shelter, gritWind) {
  return windTerm(shelter) * (1 - gritWind * DRAFT_GAIN * (1 - shelter));
}

/** 2頭の体の重なりの深さ(m)。重なっていなければ0以下。 */
function overlapDepth(ds, dx) {
  const a = HORSE_LENGTH - Math.abs(ds);
  const b = SIDE_MIN - Math.abs(dx);
  return a < b ? a : b;
}

/** `resolveContacts`の横の戻す量の作業用（頭数の一番多いレースの大きさで1回だけ取る）。 */
let shiftScratch = new Float64Array(32);
/** `anyBodyOverlap`の作業用（`s`の大きい順の並び。頭数の一番多いレースの大きさで1回だけ取る）。 */
let bySScratch = new Int32Array(32);

/**
 * 体が重なっている組（縦の差が`HORSE_LENGTH`未満で、横の差が`SIDE_MIN`未満）が1つでもあるか。
 * ⭐近くの馬だけを見る：今の`s`の大きい順に並べ、後ろの馬との縦の差が`HORSE_LENGTH`以上になったら、それより後ろの馬は見ない
 * （並びの後ろほど縦の差が大きいので、重なる組は残っていない）。
 * ⚠️`st.ord`は歩の頭の並び（進めた後の`s`の順とは限らない）ので、写しを並べ直して使う。`st.ord`は書き換えない。
 */
function anyBodyOverlap(st) {
  const { n, s, x, ord } = st;
  if (bySScratch.length < n) bySScratch = new Int32Array(n);
  const byS = bySScratch;
  for (let p = 0; p < n; p += 1) {
    const i = ord[p];
    let q = p - 1;
    while (q >= 0 && s[byS[q]] < s[i]) {
      byS[q + 1] = byS[q];
      q -= 1;
    }
    byS[q + 1] = i;
  }
  for (let p = 0; p < n - 1; p += 1) {
    const i = byS[p];
    for (let q = p + 1; q < n; q += 1) {
      const j = byS[q];
      if (s[i] - s[j] >= HORSE_LENGTH) break;
      if (Math.abs(x[i] - x[j]) < SIDE_MIN) return true;
    }
  }
  return false;
}

/**
 * F8：接触（設計書§4 F8・§2-4の7）。進めた後の位置で、体が重なった組を解く。
 * ⭐解く向きは重なりの浅いほう（体を長さ`HORSE_LENGTH`×幅`SIDE_MIN`の長方形とみたときの、縦と横の食い込みの小さいほう）。
 * - 前後（縦の食い込みが浅い＝後ろの馬が前の馬の尻に追いついた）：後ろの馬を尻の位置まで戻し、速さを前の馬以下にする（`rearContacts`）。
 *   ⚠️戻すと1歩前の位置より後ろになる組（距離は後ろへ戻さない）は横で解く。
 * - 横（それ以外）：横の重なりを半分ずつ離す（内の馬がラチに当たるなら外の馬だけ）。全部の組の戻す量を足してから1回で動かす（並びの順に依らない）。
 *   寄った側の横の速さが`BUMP_VX`以上なら接触：寄られた馬−`BUMP_DV`・寄った馬−`BUMP_SELF_DV`（`contacts`）。
 * @param {object} st - 状態（`s`・`sOld`・`x`・`vx`・`v`）
 * @param {number} xMax
 * @param {object} stats - `contacts`・`rearContacts`・重なりの計測を足す
 * @param {boolean[]} racing - まだゴールしていない馬（計測はこの馬どうしの組だけ数える）
 * @param {{ cards:object, t:number }} [foul] - 段6：割って出る動き（`cards.forcing`）の押しのけ。渡さなければ今までどおり。
 *   ⭐割って出る側が相手に向かっている組は、割って出る側を動かさず相手だけを離す（押しのける）。速さの損と記録は
 *   1回の動きにつき相手1頭に1回（`cards.js`の`noteForceBump`。`contacts`には数えず`forceContacts`に数える）。
 */
export function resolveContacts(st, xMax, stats, racing, foul) {
  const { n, s, sOld, x, vx, v } = st;
  // ⭐速くする工夫（結果は変わらない）：体が重なっている組が1つも無い歩は、数えるだけで終わる（ほとんどの歩がこれ）。
  // 下の4つの総当たり（解く前の計測・前後の歯止め・横・解いた後の計測）は、どれも「縦の差が`HORSE_LENGTH`未満・横の差が`SIDE_MIN`未満」の組にしか何もしない。
  if (FAST && !anyBodyOverlap(st)) {
    let nr = 0;
    for (let i = 0; i < n; i += 1) if (racing[i]) nr += 1;
    stats.overlapPairSteps += (nr * (nr - 1)) / 2;
    return;
  }
  // 計測：解く前の重なり（0.05m以上）。
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (!racing[i] || !racing[j]) continue;
      stats.overlapPairSteps += 1;
      if (overlapDepth(s[i] - s[j], x[i] - x[j]) >= OVERLAP_COUNT_DEPTH) stats.overlapBefore += 1;
    }
  }
  // 前後の歯止め。この歩の頭の並び（前から）の順に見るので、戻した馬の後ろの馬は戻した位置で確かめる。
  const { ord } = st;
  for (let p = 1; p < n; p += 1) {
    const i = ord[p];
    for (let q = 0; q < n; q += 1) {
      const j = ord[q];
      if (j === i || s[j] < s[i] || (s[j] === s[i] && q > p)) continue; // jが前（同じsなら並びの前を前）
      const longDepth = HORSE_LENGTH - (s[j] - s[i]);
      const latDepth = SIDE_MIN - Math.abs(x[i] - x[j]);
      if (longDepth <= 0 || latDepth <= 0) continue;
      if (longDepth > latDepth) continue; // 横の食い込みのほうが浅い＝横で解く
      if (s[j] - HORSE_LENGTH < sOld[i]) continue; // 戻すと1歩前より後ろになる＝横で解く
      s[i] = s[j] - HORSE_LENGTH - 1e-9;
      if (v[i] > v[j]) v[i] = v[j];
      stats.rearContacts += 1;
    }
  }
  // 横（前後で解かなかった組）。
  if (shiftScratch.length < n) shiftScratch = new Float64Array(n);
  const shift = shiftScratch;
  for (let iter = 0; iter < OVERLAP_ITERATIONS; iter += 1) {
    for (let i = 0; i < n; i += 1) shift[i] = 0;
    let any = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        if (Math.abs(s[i] - s[j]) >= HORSE_LENGTH) continue;
        const dx = x[j] - x[i];
        const adx = Math.abs(dx);
        if (adx >= SIDE_MIN) continue;
        any = true;
        // 内の馬・外の馬（同じ位置なら添字の小さい馬を内）。
        const jOuter = dx > 0 || (dx === 0 && j > i);
        const inner = jOuter ? i : j;
        const outer = jOuter ? j : i;
        // 1mmだけ余分に離す（同時に解くと半分ずつしか縮まず、くり返しが終わらない組があるため）。
        const over = SIDE_MIN + 0.001 - adx;
        // 割って出る側（相手のいる向きへ狙いがある）。両方・どちらでもなければ今までどおり半分ずつ。
        const inForce = !!foul && foul.cards.forcing[inner] === 1 && st.xT[inner] > x[inner];
        const outForce = !!foul && foul.cards.forcing[outer] === 1 && st.xT[outer] < x[outer];
        // ⚠️割って出る側を動かさないのは1回目のくり返しだけ（相手が別の馬やラチに挟まれて動けないと、2回目から後も片側だけでは重なりが残る）。
        const forcer = iter === 0 && inForce !== outForce ? (inForce ? inner : outer) : -1;
        let inMove = forcer === inner ? 0 : forcer === outer ? over : over / 2;
        let outMove = over - inMove;
        if (x[inner] - inMove < 0) {
          inMove = Math.max(0, x[inner]);
          outMove = over - inMove;
        }
        if (x[outer] + outMove > xMax) {
          outMove = Math.max(0, xMax - x[outer]);
          inMove = over - outMove;
        }
        shift[inner] -= inMove;
        shift[outer] += outMove;
        if (iter === 0 && forcer >= 0) {
          const victim = forcer === inner ? outer : inner;
          if (racing[forcer] && racing[victim] && noteForceBump(st, foul.cards, stats, forcer, victim, foul.t)) {
            v[victim] = Math.max(0, v[victim] - BUMP_DV);
            v[forcer] = Math.max(0, v[forcer] - BUMP_SELF_DV);
            stats.forceContacts = (stats.forceContacts ?? 0) + 1;
          }
          // 押しのけられた側は、相手へ向かう横の速さを止める（割って出る側は止めない）。
          if (victim === inner && vx[inner] > 0) vx[inner] = 0;
          if (victim === outer && vx[outer] < 0) vx[outer] = 0;
        } else if (iter === 0) {
          // 寄った側：相手へ向かう横の速さが大きいほう。
          const inToward = vx[inner];
          const outToward = -vx[outer];
          const pusher = inToward >= outToward ? inner : outer;
          const toward = inToward >= outToward ? inToward : outToward;
          if (toward >= BUMP_VX) {
            const victim = pusher === inner ? outer : inner;
            v[victim] = Math.max(0, v[victim] - BUMP_DV);
            v[pusher] = Math.max(0, v[pusher] - BUMP_SELF_DV);
            stats.contacts += 1;
          }
          if (vx[inner] > 0) vx[inner] = 0;
          if (vx[outer] < 0) vx[outer] = 0;
        }
      }
    }
    if (!any) break;
    for (let i = 0; i < n; i += 1) {
      x[i] += shift[i];
      if (x[i] < 0) x[i] = 0;
      if (x[i] > xMax) x[i] = xMax;
    }
  }
  // 計測：解いた後に残った重なり。
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (!racing[i] || !racing[j]) continue;
      if (overlapDepth(s[i] - s[j], x[i] - x[j]) > 1e-6) stats.overlapAfter += 1;
    }
  }
}

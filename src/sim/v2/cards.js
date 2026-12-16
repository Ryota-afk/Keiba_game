// レースの計算v2：判断カード・NPCの択・構え・斜行の記録（`arch/race-sim-v2-judgment.md`§5-3・§5-4・§5-6。段6の前半）。
// ⭐全馬が同じ節目で同じ択から選ぶ。プレイヤーの馬だけの分かれ道は「手で選んだ択（`plan.moves`）があればそれを使う・
// `plan.manualSelf`なら規則で選ばない」の1か所だけ（今の計算と同じ。効き方の式は全馬共通。CLAUDE.md §1）。
// 縦の効き（狙いの位置・追い出す地点）は`riderPace.js`、横の意図は`rider.js`、押しのけは`forces.js`が、ここの状態を読む。

import { streamRandom, RNG_STREAMS } from "../../core/rng.js";
import {
  SITUATION_CHOICES, STRETCH_CARD_BEFORE_METERS, positionBandOf, dreamSituationId,
} from "../../data/judgmentSituations.js";
// ⚠️積極性の式・包まれたかの判定・「早く追う」択の判定は今の計算と同じものを使う（段8で`raceSim.js`を退かすときに`sim/v2/`へ移す）。
import { midAggressionOf, NEUTRAL_MID_AGGRESSION, boxedAmong, isEarlyPush } from "../raceSim.js";
import {
  HORSE_LENGTH, SIDE_COMFORT, FRONT_OVERLAP, CHECK_SECONDS, CHECK_DROP, LATE_BEHIND_LENGTHS, FORCE_BUMP_CHECK_LEAD,
  FOUL_WINDOW_SECONDS, FOUL_DEMOTE_SECONDS, NPC_CARD_NOISE, NPC_MID_LEGS, NPC_MID_PACE, NPC_MID_FRONT_STYLE, NPC_MID_PRIOR,
  NPC_STR_LEGS, NPC_STR_PRIOR, FORCE_BREAK_VC_BY_STRATEGY, FORCE_BREAK_DRAIN_W, NPC_RAIL_WEAR, NPC_OUT_WEAR, NPC_FORCE_BASE, NPC_FORCE_COURAGE, CARD_FEATURE_LOOK, PACE_FLOW_REF,
} from "./constants.js";

/** 横の意図（`data/judgmentSituations.js`の`lane`）。0＝意図なし（`hold`・択なし）。 */
export const LANE = Object.freeze({ hold: 0, rail: 1, tuck: 2, out: 3, out2: 4, wide: 5, inside: 6, force: 7 });
const EPS = 0.05;

/**
 * レースごとに1回用意する、択の状態（馬ごと）。
 * @param {{ seed:string, raceKey:string, distance:number, finalStraightFrom:number, entries:object[], plan:object,
 *   vcMean:number, railWear?:number }} opts - `vcMean`＝出走馬の持続できる速さの平均(m/s)／`railWear`＝柵沿いの芝の傷み（0〜1）
 */
export function createCards({ seed, raceKey, distance, finalStraightFrom, entries, plan, vcMean, railWear = 0 }) {
  const n = entries.length;
  const cards = {
    seed, raceKey, n, distance, finalStraightFrom, vcMean,
    midFrom: distance / 2,
    // ⚠️直線のコース・短い距離で距離の半分より手前になるときは距離の半分（そのときは道中の節目が無い。今の計算と同じ）。
    strFrom: Math.max(finalStraightFrom - STRETCH_CARD_BEFORE_METERS, distance / 2),
    // ⭐択の点数の傷みの項（`NPC_RAIL_WEAR`・`NPC_OUT_WEAR`）が見る傷み＝柵沿いの傷み。見るのは「直線の択」で「荒れた内を避ける構え」の馬だけ
    // （設計書§5-5。`decideCard`）。道中の択は0で見る：傷みを見せると道中の択が傷みで変わり、「道中は傷みで並びが変わらない」（2026-11-30の決定）が崩れる。
    railWear,
    holdUntil: new Float64Array(n).fill(-1), // 直線の択の横の意図が切れる時刻(秒。-1＝まだ定めていない)
    midAt: new Float64Array(n).fill(Infinity), // 道中の択が効き始める時刻(秒)
    midDelta: new Float64Array(n), // 道中の択の積極性−中立値
    midLane: new Uint8Array(n),
    strAt: new Float64Array(n).fill(Infinity),
    strEarly: new Int8Array(n), // 1＝早い択・−1＝待つ択・0＝択なし
    strLane: new Uint8Array(n),
    pullBack: new Uint8Array(n), // 「一度下げて外へ回す」（`wide`で待つ択）
    midDone: new Uint8Array(n),
    strDone: new Uint8Array(n),
    // 横の意図の作業用（`rider.js`が書く）
    floorPhase: new Uint8Array(n), // 外へ出す線を定めた節目（1＝道中・2＝直線）
    laneFloor: new Float64Array(n).fill(-1), // `out`・`out2`・`wide`：これより内の候補を捨てる線(m)
    tuckTo: new Int32Array(n).fill(-1), // `tuck`：真後ろに付く相手の添字（`riderPace.js`が読む）
    forcing: new Uint8Array(n), // 割って出る動きの最中か
    freedAt: new Float64Array(n).fill(Infinity), // 最初に割って出る動きを始めた時刻
    forceFrom: new Float64Array(n), // 今の割って出る動きを始めた時刻
    // 斜行の記録（今の計算と同じ形）。cuts: {off, vic, t, d, cause, bump, checked}
    cuts: [],
    openCut: new Int32Array(n).fill(-1), // 被害馬ごとの、まだ反応を見ている記録の番号
    bumped: new Set(), // 押しのけた組（off*n+vic）。1回の割って出る動きにつき1回
    choices: [], // 規則で選んだ択の記録（`cardChoices`）
  };
  applyManualMoves(cards, entries, plan, null);
  return cards;
}

/**
 * 手で選んだ択（`plan.moves`）を、その馬の状態へ入れる。`onlyPhase`を渡すと、その節目の択だけ（節目の写しから計算し直す時。`fork.js`）。
 * @param {object} cards @param {object[]} entries @param {object} plan @param {"mid"|"stretch"|null} onlyPhase
 */
export function applyManualMoves(cards, entries, plan, onlyPhase) {
  const self = selfIndexOf(entries, plan);
  if (self < 0) return;
  const mid = (plan.moves ?? []).find((m) => m.phase === "mid") ?? null;
  const str = (plan.moves ?? []).find((m) => m.phase === "stretch") ?? null;
  if (mid && onlyPhase !== "stretch") applyChoice(cards, self, "mid", mid, mid.at);
  if (str && onlyPhase !== "mid") applyChoice(cards, self, "stretch", str, str.at);
  if (plan.manualSelf) {
    cards.midDone[self] = 1;
    cards.strDone[self] = 1;
  }
}

/** 手で選ぶ馬（`plan.selfNum`）の添字。いなければ−1。 */
export function selfIndexOf(entries, plan) {
  return entries.findIndex((e) => e.num === plan.selfNum);
}

/** 択を馬の状態に入れる（手で選んだ択も規則で選んだ択も同じ）。`at`から後に効く。 */
function applyChoice(cards, i, phase, choice, at) {
  const lane = LANE[choice.lane ?? "hold"] ?? 0;
  if (phase === "mid") {
    cards.midAt[i] = at;
    cards.midDelta[i] = midAggressionOf(choice) - NEUTRAL_MID_AGGRESSION;
    cards.midLane[i] = lane;
    cards.midDone[i] = 1;
  } else {
    cards.strAt[i] = at;
    cards.strEarly[i] = choice.early ? 1 : -1;
    cards.strLane[i] = lane;
    cards.pullBack[i] = lane === LANE.wide && !choice.early ? 1 : 0;
    cards.strDone[i] = 1;
  }
}

/** 今効いている節目（2＝直線の択・1＝道中の択・0＝まだ）。 */
export function intentPhaseOf(cards, i, t) {
  return t >= cards.strAt[i] ? 2 : t >= cards.midAt[i] ? 1 : 0;
}

/** 直線の択で内の択（`rail`・`inside`）を選んでいるか。選んだ馬は、荒れた内を「突く」構えと同じに扱う（設計書§5-5。直線の間ずっと）。 */
export function tookInside(cards, i, t) {
  return t >= cards.strAt[i] && (cards.strLane[i] === LANE.rail || cards.strLane[i] === LANE.inside);
}

/** 今効いている横の意図（直線の択を選んだ後はそちら。次のカードまで続く）。 */
export function intentOf(cards, i, t) {
  return t >= cards.strAt[i] ? cards.strLane[i] : t >= cards.midAt[i] ? cards.midLane[i] : 0;
}

/** `xNew`の筋（横`SIDE_COMFORT`未満）に、鼻先の差が前`ahead`m・後ろ`behind`mの間に馬がいるか。 */
function laneBusy(st, i, xNew, ahead, behind, racing) {
  const { s, x, n } = st;
  for (let k = 0; k < n; k += 1) {
    if (k === i || !racing[k]) continue;
    const dd = s[k] - s[i];
    if (dd >= ahead || dd <= -behind) continue;
    if (Math.abs(x[k] - xNew) < SIDE_COMFORT - EPS) return true;
  }
  return false;
}

/** NPCの選び方が見るもの（その馬のその時点。今の計算の`cardFeaturesOf`と同じ項目をv2の状態から出す）。 */
function cardFeaturesOf(st, traits, cards, xMax, i, racing) {
  const { s, x, W, n } = st;
  let nearAhead = false;
  for (let k = 0; k < n && !nearAhead; k += 1) {
    if (k === i || !racing[k]) continue;
    const dd = s[k] - s[i];
    if (dd > 0 && dd <= CARD_FEATURE_LOOK && Math.abs(x[k] - x[i]) < SIDE_COMFORT - EPS) nearAhead = true;
  }
  const outFree = x[i] + SIDE_COMFORT <= xMax && !laneBusy(st, i, x[i] + SIDE_COMFORT, CARD_FEATURE_LOOK, LATE_BEHIND_LENGTHS * HORSE_LENGTH, racing);
  const inFree = x[i] >= SIDE_COMFORT - EPS && !laneBusy(st, i, x[i] - SIDE_COMFORT, CARD_FEATURE_LOOK, HORSE_LENGTH, racing);
  const ws = [];
  for (let k = 0; k < n; k += 1) if (racing[k]) ws.push(W[k]);
  ws.sort((p, q) => p - q);
  const med = Math.max(1e-6, ws[Math.floor(ws.length / 2)] ?? 1);
  return {
    nearAhead,
    boxed: nearAhead && !outFree,
    inFree,
    rail: x[i] < 2 * SIDE_COMFORT + EPS,
    energyRel: W[i] / med, // 手応え＝自分の余力÷ゴール前の馬の余力の中央値
    fast: st.vLeadAvg / cards.vcMean - PACE_FLOW_REF, // 流れ
    courage: traits[i].courage,
    strategy: traits[i].strategy,
    band: positionBandOf(st.rank[i] + 1, n),
  };
}

/** NPCの択の点数（今の計算の`cardScore`と同じ式・同じ重み）。 */
function cardScore(phase, c, f, wear) {
  const lane = c.lane ?? "hold";
  let sc = 0;
  if (phase === "mid") {
    const fw = midAggressionOf(c) - NEUTRAL_MID_AGGRESSION;
    const front = f.strategy === "nige" || f.strategy === "senko";
    sc += fw * (NPC_MID_LEGS * (f.energyRel - 1) - NPC_MID_PACE * f.fast + (front ? NPC_MID_FRONT_STYLE : -NPC_MID_FRONT_STYLE));
    sc += NPC_MID_PRIOR[lane] ?? 0;
    if (lane === "rail") sc += (f.rail ? 0.4 : 0) - NPC_RAIL_WEAR * wear + 0.3 * f.courage;
    if (lane === "tuck") sc += f.fast > 0 ? 0.3 : 0;
    if (lane === "out" || lane === "out2") sc += (f.boxed ? 0.8 : 0) + NPC_OUT_WEAR * wear;
  } else {
    sc += (c.early ? 1 : -1) * (NPC_STR_LEGS * (f.energyRel - 1) + (f.band === "lead" || f.band === "front" ? 0.2 : 0));
    if (lane === "rail") sc += 0.3 - NPC_RAIL_WEAR * wear;
    if (lane === "inside") sc += (f.inFree ? 0.6 : -0.4) + 0.4 * f.courage - NPC_RAIL_WEAR * wear;
    if (lane === "out") sc += (f.nearAhead ? 0.6 : -0.2) + NPC_OUT_WEAR * wear;
    if (lane === "wide") sc += (f.boxed ? 0.6 : -0.3) + NPC_OUT_WEAR * wear;
    if (lane === "force") sc += NPC_FORCE_BASE + NPC_FORCE_COURAGE * f.courage;
    sc += NPC_STR_PRIOR[lane] ?? 0;
  }
  return sc;
}

/** その馬が今包まれているか（今の計算と同じ`boxedAmong`。ゴール前の馬だけを見る）。 */
function isBoxedNow(st, i, racing) {
  const others = [];
  for (let k = 0; k < st.n; k += 1) if (k !== i && racing[k]) others.push({ d: st.s[k], x: st.x[k] });
  return boxedAmong(st.s[i], st.x[i], others);
}

/**
 * ⭐その馬がその節目の択から1つ選ぶ（点数＋ガンベル乱数の一番大きい択。今の計算の`decideCard`と同じ作り）。
 * 構え（`entries[i].stance`）は直線の節目だけに効く："force"＝包まれていれば必ず割って出る・いなければ「早く追う」択／
 * "hold"＝割って出る択を外す／無ければ点数で選ぶ。⚠️乱数は択の数だけ必ず引く（外した択の分も）。
 */
function decideCard(st, traits, cards, entries, xMax, i, phase, t, racing) {
  if (phase === "mid") cards.midDone[i] = 1;
  else cards.strDone[i] = 1;
  const sit = phase === "stretch" && isBoxedNow(st, i, racing) ? "boxed" : dreamSituationId(phase, positionBandOf(st.rank[i] + 1, st.n));
  const choices = SITUATION_CHOICES[sit];
  if (!choices) return;
  const f = cardFeaturesOf(st, traits, cards, xMax, i, racing);
  const rnd = streamRandom(cards.seed, RNG_STREAMS.SIM, cards.raceKey, "v2", "npcCard", entries[i].num, phase);
  const stance = phase === "stretch" ? entries[i].stance : undefined;
  const pick = sit === "boxed" ? (c) => c.lane === "force" : isEarlyPush;
  // 択の点数が見る傷み：直線の択で、荒れた内を「避ける」構えの馬だけ（「突く」構えの馬と道中の択は0）。
  const wear = phase === "stretch" && traits[i].railStance === "avoid" ? cards.railWear : 0;
  let best = null;
  let bestScore = -Infinity;
  for (const c of choices) {
    const u = Math.max(1e-12, Math.min(1 - 1e-12, rnd()));
    const g = -Math.log(-Math.log(u));
    if (stance === "hold" && c.lane === "force") continue;
    const sc = stance === "force" ? (pick(c) ? Infinity : -Infinity) : cardScore(phase, c, f, wear) + NPC_CARD_NOISE * g;
    if (best === null || sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  applyChoice(cards, i, phase, best, t);
  cards.choices.push({ num: entries[i].num, phase, situation: sit, id: best.id, d: st.s[i] });
}

/**
 * 毎歩（判断の頭）：節目を通った馬が、その場で択を選ぶ（手で選ぶ馬は選び済み）。
 * @param {object} st @param {object[]} traits @param {object} cards @param {object[]} entries @param {number} xMax
 * @param {number} t - この歩の頭の時刻(秒) @param {boolean[]} racing
 */
export function decideCards(st, traits, cards, entries, xMax, t, racing) {
  for (let i = 0; i < st.n; i += 1) {
    if (!racing[i]) continue;
    const d = st.s[i];
    if (!cards.midDone[i] && d >= cards.midFrom && d < cards.strFrom) decideCard(st, traits, cards, entries, xMax, i, "mid", t, racing);
    if (!cards.strDone[i] && d >= cards.strFrom) decideCard(st, traits, cards, entries, xMax, i, "stretch", t, racing);
  }
}

/** 割って出る動きを始める（`rider.js`）。最初の動きの時刻を残し、押しのけを数え直す。 */
export function startForceMove(cards, i, t, st, trait) {
  cards.forcing[i] = 1;
  cards.forceFrom[i] = t;
  if (cards.freedAt[i] === Infinity) {
    cards.freedAt[i] = t;
    // ⭐割って出た後の得と損（全馬共通・脚質で量が違う。決定Q4の手順で戻した）：最初の動きで脚`W`を引き、持続できる速さを脚質ごとの量だけ上げる。
    if (st && trait) {
      st.W[i] = Math.max(0, st.W[i] - FORCE_BREAK_DRAIN_W);
      trait.vc *= 1 + (FORCE_BREAK_VC_BY_STRATEGY[trait.strategy] ?? 0);
    }
  }
  for (let k = 0; k < cards.n; k += 1) cards.bumped.delete(i * cards.n + k);
}

/**
 * 押しのけ（F8・割って出る側が相手に当たった）。1回の割って出る動きにつき相手1頭に1回だけ、速さの損と記録を付ける。
 * 押しのけた瞬間に鼻先が`FORCE_BUMP_CHECK_LEAD`以上前で、相手が最後の直線にいれば、相手はその場で手綱を引く（引いている最中は引き直さない）。
 * @returns {boolean} この組の最初の押しのけか（速さの損を付けるか）
 */
export function noteForceBump(st, cards, stats, off, vic, t) {
  const key = off * cards.n + vic;
  if (cards.bumped.has(key)) return false;
  cards.bumped.add(key);
  if (st.s[off] >= cards.distance / 2) {
    const cutAcross = st.s[off] - st.s[vic] >= FORCE_BUMP_CHECK_LEAD && st.s[vic] >= cards.finalStraightFrom && t >= st.checkUntil[vic];
    if (cutAcross) {
      st.checkUntil[vic] = t + CHECK_SECONDS;
      st.checkV[vic] = Math.max(0, st.v[vic] - CHECK_DROP);
      if (st.finishTime[vic] == null) stats.stretchChecks[vic] += 1;
    }
    cards.openCut[vic] = cards.cuts.length;
    cards.cuts.push({ off, vic, t, d: st.s[off], cause: "force", bump: true, checked: cutAcross });
  }
  return true;
}

/**
 * 進めた後：割って出る1歩で、後ろ2馬身未満の馬の筋（横`FRONT_OVERLAP`未満）に新しく入ったら記録を開く（押しのけは`noteForceBump`）。
 * ⭐自分の1歩で動いた馬だけが加害馬（押しのけられて動いた馬には付かない）。2馬身の決まりがあるので、割って出る1歩のほかでは起きない。
 */
export function noteLaneEntries(st, cards, t, racing) {
  const { s, x, xOld, n } = st;
  for (let i = 0; i < n; i += 1) {
    if (!cards.forcing[i] || !racing[i] || s[i] < cards.distance / 2) continue;
    for (let k = 0; k < n; k += 1) {
      if (k === i || !racing[k]) continue;
      const gap = s[i] - s[k];
      if (gap <= 0 || gap >= LATE_BEHIND_LENGTHS * HORSE_LENGTH) continue;
      if (Math.abs(x[k] - x[i]) < FRONT_OVERLAP - EPS && Math.abs(x[k] - xOld[i]) >= FRONT_OVERLAP - EPS) {
        cards.openCut[k] = cards.cuts.length;
        cards.cuts.push({ off: i, vic: k, t, d: s[i], cause: "force", bump: false, checked: false });
      }
    }
  }
}

/** F2'（手綱を引く）が起きた時：筋に入られて（押しのけられて）から`FOUL_WINDOW_SECONDS`以内で、前の馬がその加害馬なら「手綱を引かせた」。 */
export function noteCheck(cards, vic, by, t) {
  const c = cards.openCut[vic];
  if (c < 0) return;
  const cut = cards.cuts[c];
  if (cut.off === by && t - cut.t <= FOUL_WINDOW_SECONDS) cut.checked = true;
}

/**
 * 斜行の記録を結果の形にする（今の計算と同じ：加害馬と被害馬の組ごとに一番重い1件。種類・形は`arch/judgment.md`「斜行の記録」）。
 * @param {object} cards @param {object[]} entries @param {number[]} finishTime
 * @returns {{ byPair: Map<number, object>, pairs: {off:number, vic:number}[] }} `byPair`＝組（加害馬の添字×頭数＋被害馬の添字）ごとの記録／`pairs`＝降着の組（`demotedOrder`へ渡す）
 */
export function foulsOf(cards, entries, finishTime) {
  const n = entries.length;
  const RANK = { bumped: 1, checked: 2, demotion: 3 };
  const byPair = new Map();
  for (const c of cards.cuts) {
    let kind = null;
    if (c.checked) {
      const gap = finishTime[c.vic] - finishTime[c.off];
      kind = gap > 0 && gap < FOUL_DEMOTE_SECONDS ? "demotion" : "checked";
    } else if (c.bump) kind = "bumped";
    if (!kind) continue;
    const key = c.off * n + c.vic;
    const prev = byPair.get(key);
    if (prev && RANK[prev.kind] >= RANK[kind]) {
      prev.bump = prev.bump || c.bump;
      continue;
    }
    byPair.set(key, {
      num: entries[c.off].num, victimNum: entries[c.vic].num, kind, cause: c.cause, bump: c.bump || !!prev?.bump, d: c.d, t: c.t,
    });
  }
  const pairs = [];
  for (const [key, f] of byPair) if (f.kind === "demotion") pairs.push({ off: Math.floor(key / n), vic: key % n });
  return { byPair, pairs };
}

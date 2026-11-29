// 夢のダービーの判断カードの1着率を測る（CLAUDE.md §10「機能追加と計測はセット」）。
//
// ⭐何を測るか：道中4択×直線4択＝16通りの選び方それぞれについて、シード（ゲーム開始）を
// 変えながら夢のダービーを走らせ、プレイヤーの馬が1着になった割合を出す。
// ⭐目安は**一番良い選び方7〜8割・一番悪い選び方2〜3割**（`devlog/wave05.md`§57で確定）。
// ここが7割を切ると「うまく選んでも勝てない」、3割を上回ると「適当でも勝てる」になる。
//
// ⭐2026-11-29（段3）から、物差しは**後から見た最善**（16通りを全部試して1着になれる組があった鞍の割合）。
// 目標は後から見た最善5割前後・16通りの一番良い選び方はそれより10ポイント以上低い（`devlog/wave17.md`§4）。
// 「NPCの規則」＝プレイヤーの馬もNPCと同じ規則（`sim/raceSim.js`の`decideCard`・乱数あり）で選んだときの1着率。
// ⚠️simの中身（基準速度・消耗・カードの移動量）を触ったら毎回これを回すこと（種を3組：w 0・w 200・x 0）。
// 使い方： node tools/measure-card-winrate.mjs [シードの数=200] [種の頭文字=w] [開始番号=0]

import {
  generateDreamHorse,
  generateDreamRivals,
  assignPostPositions,
  startDreamDerbySim,
  forkDreamDerbySim,
} from "../src/domain/dreamDerby.js";
import { choicesFor, dreamSituationId } from "../src/domain/judgmentCard.js";
import { positionBandOf, fieldOrder } from "../src/view/dreamDerbyCommentary.js";
import { D_MID_CARD, D_STRETCH_CARD } from "../src/data/dreamDerbyCourse.js";
import { runRaceSim } from "../src/sim/index.js";

const SEEDS = Number(process.argv[2] ?? 200);
const PREFIX = process.argv[3] ?? "w";
const OFFSET = Number(process.argv[4] ?? 0);

/** その馬が距離`d`を通過した時刻(秒)。 */
function timeAt(sim, num, d) {
  return sim.timeAtDistanceOf(num, d) ?? 0;
}

function selfRankAt(sim, entries, t) {
  const order = fieldOrder(entries, (num) => sim.distanceOf(num, t));
  return order.findIndex((e) => e.isSelf) + 1;
}

/** 1鞍の16通り（道中4×直線4）の勝ち負けと、NPCの規則で選んだときの勝ち負け。 */
function runSeed(seed) {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const selfIdx = entries.findIndex((e) => e.isSelf);
  const base = startDreamDerbySim(seed, entries);
  const tMid = timeAt(base, selfNum, D_MID_CARD);
  const midSit = dreamSituationId("mid", positionBandOf(selfRankAt(base, entries, tMid), entries.length));
  const midChoices = choicesFor(midSit);
  const wins = [];
  for (let m = 0; m < 4; m += 1) {
    const sm = forkDreamDerbySim(base, tMid, "mid", midSit, midChoices[m % midChoices.length].id);
    const tStr = timeAt(sm, selfNum, D_STRETCH_CARD);
    const strSit = dreamSituationId("stretch", positionBandOf(selfRankAt(sm, entries, tStr), entries.length));
    const strChoices = choicesFor(strSit);
    for (let s = 0; s < 4; s += 1) {
      const f = forkDreamDerbySim(sm, tStr, "stretch", strSit, strChoices[s % strChoices.length].id);
      wins.push(f.order[0] === selfIdx);
    }
  }
  const auto = runRaceSim({ ...base.input, plan: { ...base.input.plan, manualSelf: false }, timeScale: undefined });
  return { wins, rule: auto.order[0] === selfIdx };
}

const win16 = Array.from({ length: 16 }, () => 0);
let oracle = 0;
let rule = 0;
for (let i = 0; i < SEEDS; i += 1) {
  const r = runSeed(`${PREFIX}${OFFSET + i}`);
  r.wins.forEach((w, k) => (win16[k] += w ? 1 : 0));
  if (r.wins.some((w) => w)) oracle += 1;
  if (r.rule) rule += 1;
}
const rates = win16.map((w, k) => ({ m: Math.floor(k / 4), s: k % 4, rate: (w / SEEDS) * 100 }));
rates.sort((a, b) => b.rate - a.rate);
console.log(`シード${PREFIX}${OFFSET}〜${PREFIX}${OFFSET + SEEDS - 1}（${SEEDS}通り）× 16通りの選び方`);
for (const r of rates) {
  console.log(`  道中${r.m + 1}・直線${r.s + 1}  ${r.rate.toFixed(1)}%`);
}
const avg = rates.reduce((x, r) => x + r.rate, 0) / rates.length;
console.log(
  `\n後から見た最善 ${((oracle / SEEDS) * 100).toFixed(1)}%  ／  一番良い選び方 ${rates[0].rate.toFixed(1)}%  ／  ` +
    `適当に選ぶ ${avg.toFixed(1)}%  ／  一番悪い選び方 ${rates[rates.length - 1].rate.toFixed(1)}%  ／  ` +
    `NPCの規則 ${((rule / SEEDS) * 100).toFixed(1)}%  （目標：後から見た最善5割前後・一番良い選び方はそれより10ポイント以上低い）`
);

// 今の計算（v1）で世界を走らせ、全レースの結果の指紋を出す（`arch/race-sim-v2-tuning.md`§10-3「v1の式と定数には触らない」の確かめ）。
// v2や道具を触る前と後で同じ指紋になることを見る。⚠️`SIM_ENGINE`は読まない（いつも既定の計算＝ゲームが走る計算）。
// 指紋に入れるもの：レースごとの着順・確定の着順・タイム・斜行・カードの択・出走馬と「攻める」の構え、最後の馬の数とプレイヤーの状態。
// 使い方： node tools/measure-v1-fingerprint.mjs [種=s1] [事前の104週の後の週数=26]
//   今の値（2026-12-16）：s1・26週＝3478本 70b151aebc35cf880b846d4c／m3・26週＝3389本 62d1a7d23358fc39a13c3672
import { createHash } from "node:crypto";
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer } from "../src/domain/player.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { setRaceObserver } from "../src/domain/raceRun.js";

const seed = process.argv[2] ?? "s1";
const weeks = Number(process.argv[3] ?? 26);
const h = createHash("sha256");
let n = 0;
setRaceObserver(({ raceKey, sim, entries }) => {
  n += 1;
  h.update(JSON.stringify([raceKey, sim.order, sim.officialOrder, sim.finishTime, sim.fouls, (sim.cardChoices ?? []).map((c) => [c.num, c.id]), entries.map((e) => [e.num, e.horse.id, e.stance])]));
});
let { roster } = bootstrapRoster(seed, 1994);
let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: 1994 });
for (let w = 0; w < weeks; w += 1) {
  const r = advanceWeek(seed, roster, player);
  roster = r.roster;
  player = r.player;
}
setRaceObserver(null);
h.update(JSON.stringify(roster.horses?.length ?? 0));
h.update(JSON.stringify(player));
console.log(`種${seed}・${weeks}週 レース${n}本 指紋 ${h.digest("hex").slice(0, 24)}`);

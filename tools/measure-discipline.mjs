// 斜行の制裁（騎乗停止・過怠金）の計測（`devlog/wave18.md`§4・§6）。制裁なし／ありと、プレイヤーの構え（鞍ごと）を並べる。
// 使い方： node tools/measure-discipline.mjs <開始年=1994> <週数=52> <シード数=3> <on|off> <hold|all|graded>
//   on|off＝制裁あり／なし（`setDisciplineEnabled`）。
//   hold|all|graded＝プレイヤーの構え（鞍ごと）：hold＝攻めない／all＝乗る鞍すべて攻める／graded＝重賞（g1〜g3）の鞍だけ攻める。
//   all・graded は週ごとに1回先に走らせて乗る鞍を調べ（同じ週の計算は同じ結果になる）、`player.forceHorseIdsThisWeek`を決めてもう1回走らせる。
// 1行のJSONで集計を出す（複数の起動の結果を並べて表にする）。
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer } from "../src/domain/player.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { generateWeeklyRequests, horsesDueThisWeek, RIDABLE_SLOTS_PER_WEEK } from "../src/domain/weeklyRequests.js";
import { setDisciplineEnabled, isSuspended, emptyDiscipline } from "../src/domain/discipline.js";
import { setRaceObserver } from "../src/domain/raceRun.js";
import { raceStanceGrade } from "../src/domain/stance.js";
import { isMainMount } from "../src/domain/mainMount.js";
import { setSimEngineForTools } from "../src/sim/index.js";

const YEAR = Number(process.argv[2] ?? 1994);
const WEEKS = Number(process.argv[3] ?? 52);
const SEEDS = Number(process.argv[4] ?? 3);
const ON = (process.argv[5] ?? "on") === "on";
const STANCE = process.argv[6] ?? "hold";
if (STANCE === "force") throw new Error("force は all に変わりました（hold|all|graded）");
setDisciplineEnabled(ON);

function mkG() { return { races: 0, boxed: 0, forceOut: 0, forceStanceBoxed: 0, forceStanceForceOut: 0, holdStanceBoxed: 0, holdStanceForceOut: 0, forceStarts: 0, forceWins: 0, holdStarts: 0, holdWins: 0, npcEntries: 0, npcForceEntries: 0 }; }
let observing = false; // 事前シミュレーション（bootstrap）の間は数えない
const OBS = { byGrade: { graded: mkG(), special: mkG(), other: mkG() } };
setRaceObserver(({ race, entries, sim }) => {
  if (!observing) return;
  const g = OBS.byGrade[raceStanceGrade(race)];
  g.races += 1;
  const winnerNum = entries[(sim.officialOrder ?? sim.order)[0]]?.num;
  const boxedBy = new Map();
  for (const c of sim.cardChoices) if (c.situation === "boxed") boxedBy.set(c.num, c.id === "forceOut");
  for (const e of entries) {
    if (e.isSelf) continue; // 世界のNPCだけ数える（プレイヤーの鞍は別集計）
    const force = e.stance === "force";
    g.npcEntries += 1; if (force) g.npcForceEntries += 1;
    const won = e.num === winnerNum;
    if (force) { g.forceStarts += 1; if (won) g.forceWins += 1; } else { g.holdStarts += 1; if (won) g.holdWins += 1; }
    if (boxedBy.has(e.num)) {
      g.boxed += 1;
      const fo = boxedBy.get(e.num);
      if (fo) g.forceOut += 1;
      if (force) { g.forceStanceBoxed += 1; if (fo) g.forceStanceForceOut += 1; } else { g.holdStanceBoxed += 1; if (fo) g.holdStanceForceOut += 1; }
    }
  }
});

const agg = {
  seeds: SEEDS, weeks: WEEKS, year: YEAR, discipline: ON, stance: STANCE,
  npcSuspensions: 0, npcSuspendedWeeks: 0, npcFines: 0, npcFineTotal: 0, npcEscalated: 0,
  playerSuspensions: 0, playerSuspendedWeeks: 0, playerFines: 0, playerFineTotal: 0, playerEscalated: 0,
  playerStoppedWeeks: 0, lostRides: 0, rides: 0, rideIncome: 0, moneyDelta: 0, wins: 0,
  mainMountDueWhileStopped: 0, mainMountLostWhileStopped: 0, mainMountLostTotal: 0,
  stopWeeksWithBigRace: 0,
  npcJockeysTotal: 0, npcJockeysSuspended: 0, npcJockeysMaxSuspensions: 0, npcJockeysFined: 0,
  byGrade: { graded: mkG(), special: mkG(), other: mkG() },
  playerForcedRides: 0, playerGradedRides: 0,
  weekMs: 0, weekCount: 0, bootstrapMs: 0,
};
const perJockeySusp = [];

for (let k = 1; k <= SEEDS; k += 1) {
  const seed = `m${k}`;
  const t0 = Date.now();
  let { roster } = bootstrapRoster(seed, YEAR);
  agg.bootstrapMs += Date.now() - t0;
  // 環境変数`SIM_ENGINE`（v1｜v2）：事前の104週は既定の計算のまま、遊んでいる週だけをその計算で走らせる（同じ世界から始める）。
  setSimEngineForTools(process.env.SIM_ENGINE || null);
  observing = true;
  let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: YEAR });
  const money0 = player.money;
  const suspByJ = new Map();
  const finedJ = new Set();
  for (let w = 0; w < WEEKS; w += 1) {
    const week = player.currentWeek;
    if (STANCE !== "hold") {
      observing = false; // 先に走らせて乗る鞍を調べる（観測には入れない）
      const probe = advanceWeek(seed, roster, player);
      observing = true;
      const ids = probe.rides.filter((r) => STANCE === "all" || ["g1", "g2", "g3"].includes(r.grade)).map((r) => r.horseId);
      agg.playerForcedRides += ids.length;
      agg.playerGradedRides += probe.rides.filter((r) => ["g1", "g2", "g3"].includes(r.grade)).length;
      player = { ...player, forceHorseIdsThisWeek: ids };
    }
    const stopped = isSuspended(player.jockey, week);
    if (stopped) {
      agg.playerStoppedWeeks += 1;
      // 止まっていなければ来た依頼（自動で乗る形の見込み＝min(6, 件数)）
      const cf = generateWeeklyRequests(seed, week, roster, { ...player, jockey: { ...player.jockey, discipline: emptyDiscipline() } });
      agg.lostRides += Math.min(RIDABLE_SLOTS_PER_WEEK, cf.length);
      const due = horsesDueThisWeek(roster.horses, week).filter((h) => isMainMount(player.mainMounts, h.id));
      agg.mainMountDueWhileStopped += due.length;
      if (cf.some((r) => r.grade === "g1" || r.grade === "g2" || r.grade === "g3")) agg.stopWeeksWithBigRace += 1;
    }
    const mm0 = Object.keys(player.mainMounts).filter((id) => isMainMount(player.mainMounts, id)).length;
    const t = process.hrtime.bigint();
    const res = advanceWeek(seed, roster, player);
    agg.weekMs += Number(process.hrtime.bigint() - t) / 1e6;
    agg.weekCount += 1;
    roster = res.roster; player = res.player;
    const lost = res.notifications.filter((n) => n.type === "lostMainMount" || n.type === "LOST_MAIN_MOUNT" || /lost/i.test(String(n.type))).length;
    agg.mainMountLostTotal += lost;
    if (stopped) agg.mainMountLostWhileStopped += lost;
    for (const r of res.rides) { agg.rides += 1; agg.rideIncome += r.income ?? 0; if (r.won) agg.wins += 1; }
    for (const s of res.npcSanctions) {
      if (s.sanction === "suspend") { agg.npcSuspensions += 1; agg.npcSuspendedWeeks += s.weeks; suspByJ.set(s.jockeyId, (suspByJ.get(s.jockeyId) ?? 0) + 1); }
      else { agg.npcFines += 1; agg.npcFineTotal += s.fine; finedJ.add(s.jockeyId); }
      if (s.escalated) agg.npcEscalated += 1;
    }
    for (const s of res.sanctions) {
      if (s.sanction === "suspend") { agg.playerSuspensions += 1; agg.playerSuspendedWeeks += s.weeks; }
      else { agg.playerFines += 1; agg.playerFineTotal += s.fine; }
      if (s.escalated) agg.playerEscalated += 1;
    }
  }
  setSimEngineForTools(null);
  agg.moneyDelta += player.money - money0;
  const nJ = roster.npcJockeys.filter((j) => j.isActive).length;
  agg.npcJockeysTotal += nJ;
  agg.npcJockeysSuspended += suspByJ.size;
  agg.npcJockeysFined += finedJ.size;
  agg.npcJockeysMaxSuspensions = Math.max(agg.npcJockeysMaxSuspensions, ...suspByJ.values(), 0);
}
const years = (WEEKS * SEEDS) / 52;
const share = (a, b) => (b ? +(a / b).toFixed(3) : null);
const gradeOut = Object.fromEntries(Object.entries(OBS.byGrade).map(([k, g]) => [k, {
  races: g.races, boxedPerRace: share(g.boxed, g.races), forceOutShare: share(g.forceOut, g.boxed),
  npcForceStanceShare: share(g.npcForceEntries, g.npcEntries),
  forceOutShareIfForce: share(g.forceStanceForceOut, g.forceStanceBoxed), forceOutShareIfHold: share(g.holdStanceForceOut, g.holdStanceBoxed),
  winRateForce: share(g.forceWins, g.forceStarts), winRateHold: share(g.holdWins, g.holdStarts),
}]));
const out = {
  ...agg,
  byGrade: gradeOut,
  npcSuspensionsRepeatShare: share(agg.npcEscalated, agg.npcSuspensions),
  years,
  npcSuspensionsPerYear: +(agg.npcSuspensions / years).toFixed(1),
  npcSuspensionsPerJockeyYear: +(agg.npcSuspensions / (agg.npcJockeysTotal || 1) / (WEEKS / 52)).toFixed(3),
  npcFinesPerJockeyYear: +(agg.npcFines / (agg.npcJockeysTotal || 1) / (WEEKS / 52)).toFixed(3),
  npcJockeysSuspendedShare: +(agg.npcJockeysSuspended / (agg.npcJockeysTotal || 1)).toFixed(3),
  playerSuspensionsPerYear: +(agg.playerSuspensions / years).toFixed(2),
  playerFinesPerYear: +(agg.playerFines / years).toFixed(2),
  lostRidesPerYear: +(agg.lostRides / years).toFixed(1),
  ridesPerYear: +(agg.rides / years).toFixed(1),
  winsPerYear: +(agg.wins / years).toFixed(2),
  moneyDeltaPerYear: Math.round(agg.moneyDelta / years),
  fineTotalPerYear: Math.round(agg.playerFineTotal / years),
  weekMsAvg: +(agg.weekMs / (agg.weekCount || 1)).toFixed(0),
  bootstrapMsAvg: Math.round(agg.bootstrapMs / SEEDS),
};
console.log(JSON.stringify(out));

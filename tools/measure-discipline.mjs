// 斜行の制裁（騎乗停止・過怠金）の計測（`devlog/wave18.md`§4）。制裁なし／ありと、プレイヤーの構え（行かない／毎週行く）を並べる。
// 使い方： node tools/measure-discipline.mjs <開始年=1994> <週数=52> <シード数=3> <on|off> <hold|force>
//   on|off＝制裁あり／なし（`setDisciplineEnabled`）。hold|force＝プレイヤーの構え（forceは毎週`stanceThisWeek`を"force"にする）。
// 1行のJSONで集計を出す（複数の起動の結果を並べて表にする）。
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer } from "../src/domain/player.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { generateWeeklyRequests, horsesDueThisWeek, RIDABLE_SLOTS_PER_WEEK } from "../src/domain/weeklyRequests.js";
import { setDisciplineEnabled, isSuspended, emptyDiscipline } from "../src/domain/discipline.js";
import { isMainMount } from "../src/domain/mainMount.js";

const YEAR = Number(process.argv[2] ?? 1994);
const WEEKS = Number(process.argv[3] ?? 52);
const SEEDS = Number(process.argv[4] ?? 3);
const ON = (process.argv[5] ?? "on") === "on";
const STANCE = process.argv[6] ?? "hold";
setDisciplineEnabled(ON);

const agg = {
  seeds: SEEDS, weeks: WEEKS, year: YEAR, discipline: ON, stance: STANCE,
  npcSuspensions: 0, npcSuspendedWeeks: 0, npcFines: 0, npcFineTotal: 0, npcEscalated: 0,
  playerSuspensions: 0, playerSuspendedWeeks: 0, playerFines: 0, playerFineTotal: 0, playerEscalated: 0,
  playerStoppedWeeks: 0, lostRides: 0, rides: 0, rideIncome: 0, moneyDelta: 0, wins: 0,
  mainMountDueWhileStopped: 0, mainMountLostWhileStopped: 0, mainMountLostTotal: 0,
  stopWeeksWithBigRace: 0,
  npcJockeysTotal: 0, npcJockeysSuspended: 0, npcJockeysMaxSuspensions: 0, npcJockeysFined: 0,
  weekMs: 0, weekCount: 0, bootstrapMs: 0,
};
const perJockeySusp = [];

for (let k = 1; k <= SEEDS; k += 1) {
  const seed = `m${k}`;
  const t0 = Date.now();
  let { roster } = bootstrapRoster(seed, YEAR);
  agg.bootstrapMs += Date.now() - t0;
  let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: YEAR });
  const money0 = player.money;
  const suspByJ = new Map();
  const finedJ = new Set();
  for (let w = 0; w < WEEKS; w += 1) {
    const week = player.currentWeek;
    if (STANCE === "force") player = { ...player, stanceThisWeek: "force" };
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
  agg.moneyDelta += player.money - money0;
  const nJ = roster.npcJockeys.filter((j) => j.isActive).length;
  agg.npcJockeysTotal += nJ;
  agg.npcJockeysSuspended += suspByJ.size;
  agg.npcJockeysFined += finedJ.size;
  agg.npcJockeysMaxSuspensions = Math.max(agg.npcJockeysMaxSuspensions, ...suspByJ.values(), 0);
}
const years = (WEEKS * SEEDS) / 52;
const out = {
  ...agg,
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

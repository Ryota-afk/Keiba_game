// 斜行の制裁（騎乗停止・過怠金）のテスト（`domain/discipline.js`・`devlog/wave18.md`§2・§4）。
// 使い方： node --test tools/test-discipline.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SANCTION,
  baseSanction,
  sanctionFor,
  heaviestFoul,
  suspensionStartWeek,
  isSuspended,
  fineAmount,
  FINE_AMOUNTS,
  recordSanction,
  applyWeekSanctions,
  upcomingSuspension,
  emptyDiscipline,
} from "../src/domain/discipline.js";
import { generateJockey, withJockeyDefaults } from "../src/domain/jockey.js";
import { createBookingContext, bookJockeysForWeek } from "../src/domain/jockeyBooking.js";
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer, withPlayerDefaults } from "../src/domain/player.js";
import { generateWeeklyRequests } from "../src/domain/weeklyRequests.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { setRaceObserver } from "../src/domain/raceRun.js";

const jk = (id = "jockey-t1") => ({ ...generateJockey("d", id.replace("jockey-", "")), id });
const foul = (kind, jockeyId, raceId = "R1", extra = {}) => ({ kind, jockeyId, raceId, raceName: null, horseId: `h-${jockeyId}`, victimHorseId: "v1", ...extra });

test("段の決まり：降着に当たる妨害=停止2週・手綱を引かせた=停止1週・押しのけただけ=過怠金", () => {
  const j = jk();
  assert.deepEqual(sanctionFor("demotion", j, 100), { sanction: SANCTION.SUSPEND, weeks: 2, escalated: false });
  assert.deepEqual(sanctionFor("checked", j, 100), { sanction: SANCTION.SUSPEND, weeks: 1, escalated: false });
  assert.deepEqual(sanctionFor("bumped", j, 100), { sanction: SANCTION.FINE, weeks: 0, escalated: false });
  assert.equal(baseSanction("unknown"), null);
});

test("1つのレースで同じ騎手は一番重い1件だけ", () => {
  assert.equal(heaviestFoul([foul("bumped", "a"), foul("demotion", "a"), foul("checked", "a")]).kind, "demotion");
  const r = applyWeekSanctions({
    saveSeed: 1, week: 110, year: 1994,
    fouls: [foul("bumped", "a"), foul("checked", "a"), foul("bumped", "a")],
    jockeys: [jk("a")],
  });
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0].kind, "checked");
});

test("繰り返し：3か月（13週）以内の騎乗停止の前歴で1段重く（過怠金→1週・1週→2週・2週→3週・3週で頭打ち）", () => {
  const prior = (j, week, sanction = SANCTION.SUSPEND) =>
    recordSanction(j, { week, year: 1994, raceId: "R0", raceName: null, horseId: "h", victimHorseId: "v", kind: "checked", sanction, weeks: sanction === SANCTION.SUSPEND ? 1 : 0, fine: sanction === SANCTION.FINE ? 30000 : 0, escalated: false });
  const j = prior(jk(), 100);
  assert.deepEqual(sanctionFor("bumped", j, 110), { sanction: SANCTION.SUSPEND, weeks: 1, escalated: true });
  assert.deepEqual(sanctionFor("checked", j, 110), { sanction: SANCTION.SUSPEND, weeks: 2, escalated: true });
  assert.deepEqual(sanctionFor("demotion", j, 110), { sanction: SANCTION.SUSPEND, weeks: 3, escalated: true });
  // 前歴1回でも1段だけ（何回あっても1段）
  const j2 = prior(prior(j, 105), 108);
  assert.equal(sanctionFor("checked", j2, 112).weeks, 2);
  // 13週ちょうどまで・14週後は対象外
  assert.equal(sanctionFor("checked", j, 113).escalated, true);
  assert.equal(sanctionFor("checked", j, 114).escalated, false);
});

test("前歴に数えるのは騎乗停止だけ（過怠金は数えない）", () => {
  const j = recordSanction(jk(), { week: 100, year: 1994, raceId: "R0", raceName: null, horseId: "h", victimHorseId: "v", kind: "bumped", sanction: SANCTION.FINE, weeks: 0, fine: 50000, escalated: false });
  assert.deepEqual(sanctionFor("bumped", j, 105), { sanction: SANCTION.FINE, weeks: 0, escalated: false });
  assert.equal(sanctionFor("checked", j, 105).weeks, 1);
});

test("停止の始まり：2019年までは翌週から・2020年からは2週後から", () => {
  assert.equal(suspensionStartWeek(200, 1974), 201);
  assert.equal(suspensionStartWeek(200, 1993), 201);
  assert.equal(suspensionStartWeek(200, 1994), 201);
  assert.equal(suspensionStartWeek(200, 2019), 201);
  assert.equal(suspensionStartWeek(200, 2020), 202);
  const old = applyWeekSanctions({ saveSeed: 1, week: 200, year: 2019, fouls: [foul("demotion", "a")], jockeys: [jk("a")] });
  assert.deepEqual(old.records[0].startWeek === 201 && old.records[0].endWeek, 202);
  const modern = applyWeekSanctions({ saveSeed: 1, week: 200, year: 2020, fouls: [foul("demotion", "a")], jockeys: [jk("a")] });
  assert.equal(modern.records[0].startWeek, 202);
  assert.equal(modern.records[0].endWeek, 203);
  const j = modern.jockeys.get("a");
  assert.deepEqual([200, 201, 202, 203, 204].map((w) => isSuspended(j, w)), [false, false, true, true, false]);
  assert.deepEqual(upcomingSuspension(j, 200), { startWeek: 202, endWeek: 203 });
});

test("停止が重なったら前の停止の最後の週の次から（足し算）", () => {
  const a = applyWeekSanctions({ saveSeed: 1, week: 200, year: 2020, fouls: [foul("demotion", "a")], jockeys: [jk("a")] }); // 202-203
  const b = applyWeekSanctions({ saveSeed: 1, week: 201, year: 2020, fouls: [foul("checked", "a", "R2")], jockeys: a.jockeys });
  // 前歴ありで1週→2週。通常の始まりは203だが、前の停止が203まで＝204から
  assert.equal(b.records[0].weeks, 2);
  assert.equal(b.records[0].startWeek, 204);
  assert.equal(b.records[0].endWeek, 205);
});

test("同じ週に2件：先のレースが後のレースの前歴になる", () => {
  const order = { R1: 1, R2: 2 };
  const r = applyWeekSanctions({
    saveSeed: 1, week: 120, year: 1994,
    fouls: [foul("checked", "a", "R2"), foul("checked", "a", "R1")],
    jockeys: [jk("a")],
    orderOf: (id) => order[id],
  });
  assert.deepEqual(r.records.map((x) => [x.raceId, x.weeks, x.escalated]), [["R1", 1, false], ["R2", 2, true]]);
});

test("過怠金は3万・5万・10万円（2：3：4）で週×レース×騎手で固定", () => {
  assert.deepEqual(FINE_AMOUNTS.map((f) => f.amount), [30000, 50000, 100000]);
  const count = { 30000: 0, 50000: 0, 100000: 0 };
  const N = 9000;
  for (let i = 0; i < N; i += 1) count[fineAmount("s", i, "R", "j")] += 1;
  assert.ok(Math.abs(count[30000] / N - 2 / 9) < 0.02, JSON.stringify(count));
  assert.ok(Math.abs(count[50000] / N - 3 / 9) < 0.02, JSON.stringify(count));
  assert.ok(Math.abs(count[100000] / N - 4 / 9) < 0.02, JSON.stringify(count));
  assert.equal(fineAmount("s", 5, "R", "j"), fineAmount("s", 5, "R", "j"));
});

test("NPCもプレイヤーも同じ関数・同じ形の記録（年ごとの記録にも積む）", () => {
  const npc = jk("jockey-9");
  const me = { ...jk("jockey-player") };
  const r = applyWeekSanctions({
    saveSeed: 3, week: 150, year: 1994,
    fouls: [foul("bumped", "jockey-9", "R1"), foul("bumped", "jockey-player", "R2"), foul("demotion", "jockey-player", "R3")],
    jockeys: [npc, me],
  });
  assert.equal(r.records.length, 3);
  assert.deepEqual(Object.keys(r.jockeys.get("jockey-9").discipline).sort(), Object.keys(r.jockeys.get("jockey-player").discipline).sort());
  const y = r.jockeys.get("jockey-9").sanctionsByYear[1994];
  assert.deepEqual([y.suspensions, y.suspendedWeeks, y.fines], [0, 0, 1]);
  assert.ok(y.fineTotal >= 30000);
  const m = r.jockeys.get("jockey-player").sanctionsByYear[1994];
  assert.deepEqual([m.suspensions, m.suspendedWeeks, m.fines], [1, 2, 1]);
  // 騎手idの無い斜行（騎手の乗らない馬）は制裁しない
  assert.equal(applyWeekSanctions({ saveSeed: 1, week: 1, year: 1994, fouls: [foul("demotion", null)], jockeys: [npc] }).records.length, 0);
});

test("停止中の騎手は割り当ての候補から外れ、予備の戻り先にもならない", () => {
  const { roster } = bootstrapRoster("disc-book", 1994);
  const week = 106;
  const target = roster.npcJockeys[0];
  const stopped = recordSanction(target, { week: week - 1, year: 1994, raceId: "R0", raceName: null, horseId: "h", victimHorseId: "v", kind: "demotion", sanction: SANCTION.SUSPEND, weeks: 2, fine: 0, escalated: false });
  assert.ok(isSuspended(stopped, week));
  const jockeys = roster.npcJockeys.map((j) => (j.id === target.id ? stopped : j));
  const ctx = createBookingContext("disc-book", week, jockeys, 1, new Map());
  assert.ok(!ctx.jockeys.some((j) => j.id === target.id));
  assert.ok(ctx.suspendedIds.has(target.id));
  // 実際の週の割り当てでも乗らない
  const fieldsByDay = { sat: [], sun: [] };
  const horses = roster.horses.slice(0, 40);
  fieldsByDay.sat.push({ raceId: "X1", distance: 1600, surface: "turf", horses: horses.slice(0, 20) });
  fieldsByDay.sun.push({ raceId: "X2", distance: 1600, surface: "turf", horses: horses.slice(20) });
  // 停止中の騎手を全員の主戦にしても乗らない
  const stableJockeys = new Map(roster.stables.map((s) => [s.id, target.id]));
  const res = bookJockeysForWeek("disc-book", week, fieldsByDay, jockeys, 1, stableJockeys);
  assert.equal([...res.jockeyByHorseId.values()].filter((id) => id === target.id).length, 0);
  assert.equal(res.jockeyByHorseId.size, 40);
});

test("プレイヤーは停止中の週の依頼が0件・明ければまた来る（古いセーブでも動く）", () => {
  const { roster } = bootstrapRoster("disc-req", 1994);
  let player = createPlayer("disc-req", { stableId: roster.stables[0].id, startYear: 1994 });
  // 依頼が来る週を探す
  let week = player.currentWeek;
  let normal = [];
  for (; week < player.currentWeek + 20; week += 1) {
    normal = generateWeeklyRequests("disc-req", week, roster, { ...player, currentWeek: week });
    if (normal.length > 0) break;
  }
  assert.ok(normal.length > 0);
  const stopped = recordSanction(player.jockey, { week: week - 1, year: 1994, raceId: "R0", raceName: null, horseId: "h", victimHorseId: "v", kind: "checked", sanction: SANCTION.SUSPEND, weeks: 1, fine: 0, escalated: false });
  assert.deepEqual(stopped.discipline.suspendedWeeks, [week]);
  const stoppedPlayer = { ...player, jockey: stopped };
  assert.deepEqual(generateWeeklyRequests("disc-req", week, roster, stoppedPlayer), []);
  assert.equal(generateWeeklyRequests("disc-req", week, roster, { ...stoppedPlayer, jockey: { ...stopped, discipline: emptyDiscipline() } }).length, normal.length);
  // 古いセーブ：欄が無くても依頼は来る・既定値を補える
  const { discipline, sanctionsByYear, ...old } = player.jockey;
  assert.equal(generateWeeklyRequests("disc-req", week, roster, { ...player, jockey: old }).length, normal.length);
  const fixed = withJockeyDefaults(old);
  assert.deepEqual(fixed.discipline, { suspendedWeeks: [], recent: [] });
  assert.deepEqual(fixed.sanctionsByYear, {});
  const { forceHorseIdsThisWeek, ...oldPlayer } = player;
  const fixedP = withPlayerDefaults({ ...oldPlayer, stanceThisWeek: "force", jockey: old });
  assert.deepEqual(fixedP.forceHorseIdsThisWeek, []);
  assert.ok(!("stanceThisWeek" in fixedP)); // 古い週ごとの構えは読み捨てる
});

test("通し：停止中の週は鞍0・週を進めると構えは行かないへ戻る・古いセーブから進められる", () => {
  const SEED = "disc-run";
  const { roster } = bootstrapRoster(SEED, 1994);
  let player = createPlayer(SEED, { stableId: roster.stables[0].id, startYear: 1994 });
  // 古いセーブの形に戻す
  const { discipline, sanctionsByYear, ...oldJockey } = player.jockey;
  const { forceHorseIdsThisWeek, ...oldP } = player;
  player = { ...oldP, jockey: oldJockey };
  let r = roster;
  let stoppedRun = false;
  for (let w = 0; w < 8; w += 1) {
    const res = advanceWeek(SEED, r, player, { previousRequestHorseIds: undefined });
    r = res.roster; player = res.player;
    assert.deepEqual(player.forceHorseIdsThisWeek, []);
    assert.ok(Array.isArray(res.sanctions) && Array.isArray(res.npcSanctions));
    assert.ok(player.jockey.discipline);
    if (w === 2) {
      // この週の次の週から停止にして、進めても鞍0・依頼0
      player = { ...player, jockey: recordSanction(player.jockey, { week: player.currentWeek - 1, year: 1994, raceId: "R0", raceName: null, horseId: "h", victimHorseId: "v", kind: "checked", sanction: SANCTION.SUSPEND, weeks: 1, fine: 0, escalated: false }) };
      assert.ok(isSuspended(player.jockey, player.currentWeek));
      const next = advanceWeek(SEED, r, player);
      assert.equal(next.rides.length, 0);
      assert.equal(next.requestHorseIds.size, 0);
      assert.equal(next.player.currentWeek, player.currentWeek + 1);
      r = next.roster; player = next.player; stoppedRun = true;
    }
  }
  assert.ok(stoppedRun);
});

test("鞍ごとの構え：今週攻める馬のidの馬だけforce・外した馬が残っても害なし・週を進めたら空へ", () => {
  const SEED = "disc-stance";
  const { roster } = bootstrapRoster(SEED, 1994);
  let player = createPlayer(SEED, { stableId: roster.stables[0].id, startYear: 1994 });
  let r = roster;
  let checked = false;
  for (let w = 0; w < 30 && !checked; w += 1) {
    // 乗れる馬を先に調べる（`options.onJockeyBooking`は使わず、観測だけで確かめる）
    const seen = [];
    setRaceObserver(({ entries }) => seen.push(entries));
    try {
      const probe = advanceWeek(SEED, r, player);
      const selfIds = probe.rides.map((x) => x.horseId).filter(Boolean);
      seen.length = 0;
      if (selfIds.length < 2) { r = probe.roster; player = probe.player; continue; }
      const forced = new Set([selfIds[0], "ghost-horse"]);
      const res = advanceWeek(SEED, r, { ...player, forceHorseIdsThisWeek: [...forced] });
      for (const entries of seen) for (const e of entries) if (e.isSelf) assert.equal(e.stance, forced.has(e.horse.id) ? "force" : "hold");
      assert.ok(seen.flat().some((e) => e.isSelf && e.stance === "force"));
      assert.ok(seen.flat().some((e) => e.isSelf && e.stance === "hold"));
      assert.deepEqual(res.player.forceHorseIdsThisWeek, []);
      checked = true;
    } finally {
      setRaceObserver(null);
    }
  }
  assert.ok(checked, "2頭以上乗る週が無かった");
});

// 「攻める」の一覧・制裁の行・騎乗停止の週の並びの文字づくりのテスト（`src/view/disciplineView.js`・`devlog/wave18.md`）。
// 使い方： node --test tools/test-discipline-view.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { forcePickGroups, suspensionStrip, sanctionLine, repeatWindowText } from "../src/view/disciplineView.js";
import { monthWeekLabel } from "../src/view/weekOffersView.js";
import { buildWeekResultSummary } from "../src/domain/weekResultSummary.js";

test("週の表記：絶対週を年をまたいでも月と週に直す", () => {
  assert.equal(monthWeekLabel(1), "1月1週");
  assert.equal(monthWeekLabel(52), "12月5週");
  assert.equal(monthWeekLabel(53), "1月1週");
  assert.equal(repeatWindowText(null), null);
  assert.equal(repeatWindowText(21), "5月4週までは制裁が1段重くなります");
});

test("乗ると決めた馬の一覧：土曜→日曜・レース番号順。乗る馬の無い日は出さない", () => {
  const req = (horseId, day, raceNumber) => ({ horseId, day, raceNumber, courseId: "hanshin", surface: "turf", distance: 2000, classId: "maiden" });
  const groups = forcePickGroups([req("c", "sun", 11), req("a", "sun", 8)], (id) => id.toUpperCase());
  assert.equal(groups.length, 1);
  assert.equal(groups[0].dayLabel, "日曜");
  assert.deepEqual(groups[0].picks.map((p) => [p.raceNo, p.horseName]), [["8R", "A"], ["11R", "C"]]);
  assert.equal(groups[0].picks[0].distanceLabel, "2000m");
  assert.deepEqual(forcePickGroups([], () => ""), []);
});

test("4週の並び：今週に印、止まる週だけ騎乗停止", () => {
  const strip = suspensionStrip(27, (w) => w === 28 || w === 29);
  assert.deepEqual(strip.map((c) => c.isStop), [false, true, true, false]);
  assert.deepEqual(strip.map((c) => c.isNow), [true, false, false, false]);
  assert.equal(strip[1].label, "7月2週");
});

test("制裁の行：騎乗停止は週数と止まる週、過怠金は金額だけ", () => {
  const ride = { day: "sun", courseName: "東京", raceNumber: 11, horseName: "ホムラテンペスト" };
  const one = sanctionLine({ raceId: "r", horseId: "h", kind: "checked", sanction: "suspend", weeks: 1, fine: 0, startWeek: 43, endWeek: 43 }, ride, "セセラギパレード");
  assert.equal(one.label, "日曜東京11R　ホムラテンペスト");
  assert.equal(one.reason, "セセラギパレードの進路を狭めました");
  assert.equal(one.penalty, "騎乗停止 1週");
  assert.equal(one.period, "10月4週");
  const two = sanctionLine({ raceId: "r", horseId: "h", kind: "demotion", sanction: "suspend", weeks: 2, fine: 0, startWeek: 27, endWeek: 28 }, ride, "A");
  assert.equal(two.period, "7月1週〜7月2週");
  const fine = sanctionLine({ raceId: "r", horseId: "h", kind: "bumped", sanction: "fine", weeks: 0, fine: 50000, startWeek: null, endWeek: null }, ride, "セセラギアテナ");
  assert.equal(fine.reason, "セセラギアテナを押しのけました");
  assert.equal(fine.penalty, "過怠金 50,000円");
  assert.equal(fine.period, "");
});

test("週の結果のまとめ：降着の鞍に入線の順位、制裁の行が届く。渡さなければ空", () => {
  const player = { money: 0, mainMounts: {}, trainerTrust: {}, jockey: { name: "自分" } };
  const args = {
    beforePlayer: player,
    afterPlayer: player,
    afterRoster: { horses: [{ id: "v", name: "セセラギアテナ" }], stables: [], npcJockeys: [] },
    rides: [{ horseId: "h", horseName: "アテナコーラル", day: "sat", courseId: "tokyo", raceNumber: 7, raceId: "r", surface: "dirt", distance: 1400, classId: "win1", fell: false, position: 3, fieldSize: 11, popularity: 10, won: false, income: 0 }],
    week: 26,
    year: 1974,
  };
  const plain = buildWeekResultSummary(args);
  assert.deepEqual(plain.sanctions, []);
  assert.equal("arrivalPosition" in plain.rides[0], false);
  const s = buildWeekResultSummary({
    ...args,
    sanctions: [{ raceId: "r", horseId: "h", victimHorseId: "v", kind: "demotion", sanction: "suspend", weeks: 2, fine: 0, startWeek: 27, endWeek: 28 }],
    demotions: [{ raceId: "r", horseId: "h", arrivalPosition: 2, officialPosition: 3 }],
  });
  assert.equal(s.rides[0].arrivalPosition, 2);
  assert.equal(s.rides[0].position, 3);
  assert.equal(s.sanctions[0].label, "土曜東京7R　アテナコーラル");
  assert.equal(s.sanctions[0].reason, "セセラギアテナの進路を狭めました");
});

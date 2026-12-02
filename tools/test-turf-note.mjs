// 開催の回・日目と芝の傷みの添え書き・柵の位置（A〜Dコース）と傷みのテスト（`devlog/wave20.md`§14・§15）。
// 使い方： node --test tools/test-turf-note.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { meetingDayFor, meetingRangesFor } from "../src/data/jraMeetingSchedule.js";
import { railCourseFor, turfGroundFor, wearAtLane, RAIL_OFFSET_M, WEAR_PER_DAY, WEAR_BAND_M } from "../src/data/turfRail.js";
import { turfReportFor } from "../src/domain/turfReport.js";
import { dreamDerbyTurfReport, DREAM_DERBY_WEEK } from "../src/domain/dreamDerby.js";
import { meetingDayLabel, hasWearNote, WEAR_NOTE_MIN, WEAR_NOTE_TEXT } from "../src/view/turfNoteView.js";

test("東京の5回分の開始週で回が1〜5", () => {
  [5, 17, 23, 40, 45].forEach((w, i) => {
    assert.deepEqual(meetingDayFor("tokyo", w, "sat"), { round: i + 1, dayNo: 1 });
  });
  assert.equal(meetingDayFor("tokyo", 9, "sat"), null);
});

test("夢のダービーの日曜は「2回東京 12日目」", () => {
  const r = dreamDerbyTurfReport();
  assert.equal(r.round, 2);
  assert.equal(r.dayNo, 12);
  assert.equal(meetingDayLabel(r), "2回東京 12日目");
  assert.equal(DREAM_DERBY_WEEK, 22);
});

test("絶対週でも暦の週へ直して数え、ダートでも回・日目が出る（wearは0）", () => {
  const r = turfReportFor({ courseId: "tokyo", surface: "dirt", day: "sat" }, 17 + 52);
  assert.equal(r.round, 2);
  assert.equal(r.dayNo, 1);
  assert.equal(r.wear, 0);
  assert.equal(meetingDayLabel(r), "2回東京 1日目");
});

test("開いていない週は空", () => {
  const r = turfReportFor({ courseId: "tokyo", surface: "turf", day: "sat" }, 9);
  assert.equal(r.round, null);
  assert.equal(meetingDayLabel(r), "");
});

test("しきい値の前後", () => {
  const mk = (wear) => ({ courseId: "tokyo", surface: "turf", wear, round: 1, dayNo: 1 });
  assert.equal(hasWearNote(mk(WEAR_NOTE_MIN - 0.01)), false);
  assert.equal(hasWearNote(mk(WEAR_NOTE_MIN)), true);
  assert.equal(hasWearNote(mk(1)), true);
  assert.equal(WEAR_NOTE_TEXT, "内側に傷みがあります");
});

test("ダートでは傷みの文が出ない（wearが大きくても）", () => {
  assert.equal(hasWearNote({ courseId: "tokyo", surface: "dirt", wear: 1 }), false);
  for (let w = 1; w <= 52; w++) {
    assert.equal(hasWearNote(turfReportFor({ courseId: "tokyo", surface: "dirt", day: "sun" }, w)), false);
  }
});

// ===== 柵の位置（A〜Dコース）と傷み（`devlog/wave20.md`§14・§15）=====

const rails = (c, from, to) => {
  let s = "";
  for (let w = from; w <= to; w += 1) s += railCourseFor(c, w, "sat") + railCourseFor(c, w, "sun");
  return s;
};

test("柵：開催の途中は週数の半分（切り上げ）まで最初のコース・残りは1段外（土日は同じ）", () => {
  assert.equal(rails("tokyo", 17, 22), "AAAAAABBBBBB"); // 6週＝3＋3
  assert.equal(rails("niigata", 31, 33), "AAAAB" + "B"); // 3週＝2＋1
  assert.equal(rails("hanshin", 8, 12), "AAAAAABBBB"); // 5週＝3＋2
});

test("柵：2週の開催は動かさない", () => {
  assert.equal(rails("niigata", 43, 44), "AAAA");
  assert.equal(rails("chukyo", 34, 35), "BBBB"); // 前の開催（31〜33週）の最終日がB
});

test("柵：その競馬場に無いコースへは動かさない", () => {
  assert.equal(rails("hanshin", 13, 17), "BBBBBBBBBB"); // 阪神はBまで（続けて開催される2回目もBのまま）
  for (const c of Object.keys(RAIL_OFFSET_M)) {
    for (const [a, b] of meetingRangesFor(c)) {
      for (let w = a; w <= b; w += 1) {
        for (const d of ["sat", "sun"]) assert.ok(RAIL_OFFSET_M[c][railCourseFor(c, w, d)] != null, `${c} ${w} ${d}`);
      }
    }
  }
});

test("柵：翌週から続く開催の初日は前の最終日と同じコース・間があいた開催の初日はA", () => {
  assert.equal(railCourseFor("tokyo", 23, "sat"), railCourseFor("tokyo", 22, "sun"));
  assert.equal(railCourseFor("tokyo", 23, "sat"), "B");
  assert.equal(railCourseFor("nakayama", 1, "sat"), railCourseFor("nakayama", 52, "sun")); // 年をまたいで続く
  assert.equal(railCourseFor("sapporo", 33, "sat"), "B");
  assert.equal(railCourseFor("tokyo", 17, "sat"), "A");
  assert.equal(railCourseFor("nakayama", 9, "sat"), "A");
  assert.equal(railCourseFor("tokyo", 9, "sat"), null); // 開いていない週
});

test("傷み：使った日数でたまり、5週以上あけば0に戻る", () => {
  const g = (c, w, d) => turfGroundFor(c, w, d);
  assert.equal(g("tokyo", 17, "sat").wear, 0);
  assert.ok(Math.abs(g("tokyo", 17, "sun").wear - WEAR_PER_DAY) < 1e-9);
  assert.ok(Math.abs(g("tokyo", 18, "sat").wear - 2 * WEAR_PER_DAY) < 1e-9);
  assert.equal(g("nakayama", 9, "sat").wear, 0); // 4週で終わった1回から5週あけた2回
  assert.equal(g("kyoto", 1, "sat").wear, 0); // 前の年の48週から5週
  assert.ok(g("nakayama", 1, "sat").wear > 0); // 前の年の49〜52週から続く
});

test("傷み：柵を外へ動かすと前の帯の外側を走るので減るが0にならない（東京Bへ+3m：前の内の傷みが約3割残る）", () => {
  const before = turfGroundFor("tokyo", 19, "sun"); // Aの最終日（前の5日ぶん）
  const after = turfGroundFor("tokyo", 20, "sat"); // Bの初日（Aを6日使った後）
  assert.equal(before.railCourse, "A");
  assert.equal(after.railCourse, "B");
  assert.deepEqual(after.bands, [{ from: -3, amount: 6 * WEAR_PER_DAY }]);
  assert.ok(Math.abs(after.wear - 6 * WEAR_PER_DAY * (1 - 3 / WEAR_BAND_M)) < 1e-9);
  assert.ok(after.wear > 0 && after.wear < 0.35 * 6 * WEAR_PER_DAY);
});

test("傷み：帯の中は柵沿いで一番大きく、帯の幅で0・1で頭打ち", () => {
  const bands = [{ from: -3, amount: 0.6 }, { from: 0, amount: 0.5 }];
  assert.ok(Math.abs(wearAtLane(bands, 0) - (0.6 * (1 - 3 / 4.4) + 0.5)) < 1e-9);
  assert.ok(Math.abs(wearAtLane(bands, 2.2) - 0.25) < 1e-9);
  assert.equal(wearAtLane(bands, 4.4), 0);
  assert.equal(wearAtLane([{ from: 0, amount: 1.4 }], 0), 1);
  assert.equal(wearAtLane([], 0), 0);
});

test("夢のダービーも同じ規則（2回東京12日目＝Bコース）で、画面の値とsimに渡す帯が同じ関数から来る", () => {
  const r = dreamDerbyTurfReport();
  const g = turfGroundFor("tokyo", DREAM_DERBY_WEEK, "sun");
  assert.equal(r.railCourse, "B");
  assert.equal(r.wear, g.wear);
  assert.deepEqual(r.wearBands, g.bands);
  assert.equal(r.wear, wearAtLane(r.wearBands, 0));
});

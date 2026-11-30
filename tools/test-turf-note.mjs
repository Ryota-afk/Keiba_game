// 開催の回・日目と芝の傷みの添え書きのテスト（`devlog/wave20.md`§14）。
// 使い方： node --test tools/test-turf-note.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { meetingDayFor } from "../src/data/jraMeetingSchedule.js";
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

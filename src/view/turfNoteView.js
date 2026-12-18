// 開催の「第◯回・◯日目」と、芝の傷みの添え書きの判定・文言（JSX無し）。
// 入力は`domain/turfReport.js`の`turfReportFor`の戻り値だけ（レースの前の画面と同じ値を読む）。
import { findCourse } from "../data/courses.js";

/**
 * ⚠️**仮**：根拠は無い。0.5＝連続開催のちょうど半ば、という切りの良さだけで置いた。
 * 画面に出す頻度を見て決め直すこと。⚠️柵の位置（A〜Dコース）を入れて`wear`は「その日の柵沿いの傷み」になった
 * （`data/turfRail.js`）。0.5以上の開催日は52.1%→54.9%（`devlog/wave20.md`§15）。値は据え置き・見直しは未決定。
 */
export const WEAR_NOTE_MIN = 0.5;
export const WEAR_NOTE_TEXT = "内側に傷みがあります";

/** 「2回東京 12日目」。開いていない週（round無し）は空文字。 */
export function meetingDayLabel(report) {
  if (!report || report.round == null || report.dayNo == null) return "";
  const name = findCourse(report.courseId)?.name ?? "";
  return `${report.round}回${name} ${report.dayNo}日目`;
}

/** 芝で、傷みがしきい値以上のとき真。ダートは常に偽。 */
export function hasWearNote(report) {
  return !!report && report.surface === "turf" && report.wear >= WEAR_NOTE_MIN;
}

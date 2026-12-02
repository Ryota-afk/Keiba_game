// 芝の柵の位置（A〜Dコース）と、地面の場所ごとの内の傷み（`devlog/wave20.md`§14・§15）。
// ⭐規則は全年代・全開催・全レースに同じ（プレイヤーの鞍だけ別の求め方をしない。CLAUDE.md §1）。
// 開催の並びは毎年同じ（`jraMeetingSchedule.js`の`MEETING_BLOCKS`）なので、暦の週と曜日だけで決まる純関数。
// 純データ＋純関数のみ（JSX無し）。simもここの`wearAtLane`を読む（同じ形の傷みを画面とsimが読むため）。

import { meetingRangesFor, WEEKS_PER_YEAR } from "./jraMeetingSchedule.js";

/**
 * 各競馬場の柵の位置（Aコースの柵から外へ何m。`design/jra-courses.md`§5-2・出典J2）。
 * 無いコースは書かない（新潟・中京・阪神はBまで、東京・京都はDまで）。
 * ⚠️京都・阪神は直線部と曲線部で幅が違うが、J2の1つの数字（京都4・7・10／阪神3）を使う。
 */
export const RAIL_OFFSET_M = Object.freeze({
  sapporo: Object.freeze({ A: 0, B: 1.5, C: 3 }),
  hakodate: Object.freeze({ A: 0, B: 4, C: 7 }),
  fukushima: Object.freeze({ A: 0, B: 2, C: 4 }),
  niigata: Object.freeze({ A: 0, B: 4 }),
  tokyo: Object.freeze({ A: 0, B: 3, C: 6, D: 9 }),
  nakayama: Object.freeze({ A: 0, B: 3, C: 6 }),
  chukyo: Object.freeze({ A: 0, B: 3 }),
  kyoto: Object.freeze({ A: 0, B: 4, C: 7, D: 10 }),
  hanshin: Object.freeze({ A: 0, B: 3 }),
  kokura: Object.freeze({ A: 0, B: 3, C: 6 }),
});

const RAIL_ORDER = ["A", "B", "C", "D"];

/** 傷みがたまる帯の幅(m)＝柵から4頭分。帯の中は柵沿いで全部・この幅で0の直線（simの「内ほど進まない」と同じ形）。 */
export const WEAR_BAND_M = 4.4;

/**
 * 1開催日に、その日の柵沿いの帯へたまる傷み（帯の内側の端での値）。
 * ⭐`devlog/wave20.md`§15で測って決めた：世界の芝のレースで、馬が実際に走った所の傷みの平均が柵を入れる前と同じになる値
 * （1974年開始s1・52週・芝2,499→2,475レース・全馬の1秒ごとの位置で 前0.2000→0.2001）。柵沿いの平均は0.509→0.563。
 * ⚠️出典に数字は無い（JRAの馬場情報は「内側に傷みがあります」という言葉だけ）。
 */
export const WEAR_PER_DAY = 0.19;

/** 前の開催の最終週から、次の開催の初週までがこの週数以上あけば、傷みを0に戻す（芝の養生・張替え）。 */
export const WEAR_RESET_GAP_WEEKS = 5;

/** 1か所の傷みの上限（柵沿いの値。simの`WEAR_LOSS`はこの値で内ラチ沿い2%）。 */
const WEAR_MAX = 1;

/** その競馬場にあるコース（A〜D）。知らない競馬場はAだけ。 */
function railsOf(courseId) {
  const off = RAIL_OFFSET_M[courseId];
  return off ? RAIL_ORDER.filter((c) => off[c] != null) : ["A"];
}

/** 1段外のコース（無ければ同じコース）。 */
function nextRailOut(courseId, rail) {
  const rails = railsOf(courseId);
  const i = rails.indexOf(rail);
  return i >= 0 && i + 1 < rails.length ? rails[i + 1] : rail;
}

function offsetOf(courseId, rail) {
  return RAIL_OFFSET_M[courseId]?.[rail] ?? 0;
}

const timelineCache = new Map();

/**
 * その競馬場の1年ぶんの開催日（暦の週×土日）ごとの「使用コース」と「その日の前の日までに各コースを使った日数」。
 * 年をまたいで続く開催（中山の49〜52週→1〜4週）もつなぐ（毎年同じ並びなので、前の年の終わりは今年の終わりと同じ）。
 * @param {string} courseId
 * @returns {Map<string, { railCourse: string, days: Record<string, number> }>} キーは`${週}|${sat|sun}`
 */
function timelineFor(courseId) {
  const key = courseId;
  const cached = timelineCache.get(key);
  if (cached) return cached;
  const ranges = meetingRangesFor(courseId);
  const out = new Map();
  const n = ranges.length;
  if (n === 0) {
    timelineCache.set(key, out);
    return out;
  }
  const gapBefore = (i) => {
    const prevEnd = ranges[(i - 1 + n) % n][1];
    const g = (((ranges[i][0] - prevEnd) % WEEKS_PER_YEAR) + WEEKS_PER_YEAR) % WEEKS_PER_YEAR;
    return g === 0 ? WEEKS_PER_YEAR : g;
  };
  // 傷みが0に戻る回から数え始める（どの競馬場にも1つはある。無ければ最初の回から0で始める）。
  let r0 = ranges.findIndex((_, i) => gapBefore(i) >= WEAR_RESET_GAP_WEEKS);
  if (r0 < 0) r0 = 0;
  let days = {}; // コースごとの、その日までに使った日数（前の開催から続くぶんも含む）
  let lastRail = "A";
  for (let k = 0; k < n; k += 1) {
    const i = (r0 + k) % n;
    const [start, end] = ranges[i];
    const gap = gapBefore(i);
    // 開催の初日：前の開催の翌週から続くときは前の最終日と同じコース、間があいたときはA。
    const firstRail = gap === 1 && k > 0 ? lastRail : "A";
    if (gap >= WEAR_RESET_GAP_WEEKS) days = {};
    const weeks = end - start + 1;
    // 開催の途中：週数の半分（切り上げ）の週までは最初のコース、残りは1段外。2週以下の開催は動かさない。
    const firstWeeks = weeks <= 2 ? weeks : Math.ceil(weeks / 2);
    const laterRail = weeks <= 2 ? firstRail : nextRailOut(courseId, firstRail);
    for (let w = start; w <= end; w += 1) {
      const rail = w - start < firstWeeks ? firstRail : laterRail;
      for (const day of ["sat", "sun"]) {
        out.set(`${w}|${day}`, { railCourse: rail, days: { ...days } });
        days[rail] = (days[rail] ?? 0) + 1;
      }
      lastRail = rail;
    }
  }
  timelineCache.set(key, out);
  return out;
}

/**
 * その日の使用コース（"A"〜"D"）。開いていない週はnull。
 * @param {string} courseId
 * @param {number} week - 暦の週（1〜52）
 * @param {string} [day] - "sat"|"sun"（無ければ土曜）
 */
export function railCourseFor(courseId, week, day) {
  return timelineFor(courseId).get(`${week}|${day === "sun" ? "sun" : "sat"}`)?.railCourse ?? null;
}

/**
 * その日の芝の地面の傷みを、その日の柵から見た形で返す。
 * `bands`＝傷みの帯の一覧。`from`＝帯の内側の端（その日の柵から外へ何m。前に使った内のコースの帯は負）・
 * `amount`＝帯の内側の端での傷み（そこから`WEAR_BAND_M`外で0の直線）。柵から`x`mの傷みは`wearAtLane(bands, x)`。
 * `wear`＝柵沿い（x=0）の傷み＝帯の中で一番大きい値（画面の「内側に傷みがあります」とsimの「荒れた内を避ける」が読む）。
 * @param {string} courseId
 * @param {number} week - 暦の週（1〜52）
 * @param {string} [day] - "sat"|"sun"（無ければ土曜）
 * @param {number} [perDay] - 1日にたまる量（計測のときだけ変える）
 * @returns {{ railCourse: string, wear: number, bands: { from: number, amount: number }[] }|null} 開いていない週はnull
 */
export function turfGroundFor(courseId, week, day, perDay = WEAR_PER_DAY) {
  const t = timelineFor(courseId).get(`${week}|${day === "sun" ? "sun" : "sat"}`);
  if (!t) return null;
  const railOff = offsetOf(courseId, t.railCourse);
  const bands = [];
  for (const rail of railsOf(courseId)) {
    const amount = (t.days[rail] ?? 0) * perDay;
    if (amount <= 0) continue;
    const from = offsetOf(courseId, rail) - railOff;
    if (from <= -WEAR_BAND_M) continue; // 今の柵より内側に隠れた帯（馬は走らない）
    bands.push({ from, amount });
  }
  return { railCourse: t.railCourse, wear: wearAtLane(bands, 0), bands };
}

/**
 * その日の柵から`x`m外の地面の傷み（0〜1）。帯ごとに「内側の端で`amount`・`WEAR_BAND_M`外で0」の直線を足し、1で頭打ち。
 * @param {{ from: number, amount: number }[]} bands
 * @param {number} x
 */
export function wearAtLane(bands, x) {
  let w = 0;
  for (const b of bands) {
    const u = x - b.from;
    if (u >= 0 && u < WEAR_BAND_M) w += b.amount * (1 - u / WEAR_BAND_M);
  }
  return w > WEAR_MAX ? WEAR_MAX : w < 0 ? 0 : w;
}

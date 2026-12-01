// JRA10場の起伏の表と、レースごとの勾配の区間（`arch/race-sim-v2.md`§3-2・§4 F9）。
// 純データ＋自己完結の小さな組み立て関数だけ（JSX無し・Node単体で動く）。
//
// ⭐出どころ：JRA公式のコース紹介の**高低断面図（絵）から読んだ値（2026-12-01）**。数字の表は公表されていないので、
// 絵の目盛りから画素を読んで数字にした（元の表と読み方・照合は`data-src/jra-course-elevation/`。全部の点が「絵から読んだ値」）。
// 精度：高さは1画素0.05〜0.09m・位置は1画素2.4〜4.7m。1周の高低差は25本中22本でJRAの表と0.17m以内（外れは行の注記）。
// ⚠️図の端（ゴール側100mほど）は位置が10〜22mずれうる。⚠️A コース（最内柵）の図。柵を動かした日も同じ表を使う。
// ⚠️**今のコースの起伏で、本作の1970〜80年代の起伏ではない**（阪神のゴール前の坂は1991年から・中京の起伏は2012年から）。
// 全部の年でこの表を使う（2026-12-01のユーザー決定・`devlog/wave21.md`§16）。
//
// 表の形：キー＝`raceCourseShapes.js`の1周の形と同じ（`競馬場:芝ダ:回り`。新潟の芝直線は`straight`）。
//   `points: [{ toGoal, height }]`＝内ラチ沿いに測ったゴール板までの残りの距離(m)と、ゴール板を0とした高さ(m)。
//   `toGoal`の小さい順。点の間は直線でつなぐ。周回のコースは最後の点が`toGoal = lap`・高さ0（同じゴール板）で、
//   1周を超える距離は同じ並びをくり返して読む。表に無いコース（地方・海外・一般形）は平ら。
//   引き込み線（ポケット）の起伏は絵に無い＝本線へ合流する所の高さのまま平らとして読む（仮）。

import { courseShapeFor } from "./raceCourseShapes.js";

/** `[toGoal, height, toGoal, height, …]`の並びを点の配列にする（表を1行で書くため）。 */
function course(lap, flat) {
  const points = [];
  for (let i = 0; i < flat.length; i += 2) points.push(Object.freeze({ toGoal: flat[i], height: flat[i + 1] }));
  return Object.freeze({ lap, points: Object.freeze(points) });
}

export const COURSE_ELEVATION = Object.freeze({
  "sapporo:turf:main": course(1640.9, [0, 0,  268, -0.23,  843, 0.18,  964, -0.28,  1044, -0.09,  1327, -0.09,  1444, -0.36,  1640.9, 0]),
  "sapporo:dirt:main": course(1487, [0, 0,  242, -0.07,  330, -0.3,  488, 0.08,  633, -0.07,  739, 0.41,  754, 0.46,  779, 0.24,  870, 0,  1146, -0.46,  1394, -0.28,  1487, 0]),
  "hakodate:turf:main": course(1626.6, [0, 0,  108, 0,  184, 0.47,  303, 1.12,  458, 1.3,  614, 0.19,  690, -0.06,  806, -0.8,  1038, -1.87,  1170, -2.3,  1392, -1.87,  1574, -0.11,  1626.6, 0]),
  "hakodate:dirt:main": course(1475.8, [0, 0,  89, 0.06,  134, 0.37,  320, 1.29,  416, 1.29,  570, 0.14,  630, -0.05,  708, -0.6,  891, -1.11,  1014, -1.89,  1083, -2.13,  1170, -1.92,  1246, -1.52,  1420, -0.06,  1475.8, 0]),
  "fukushima:turf:main": course(1600, [0, 0,  54, -0.02,  175, -1.11,  413, 0.19,  703, 0.19,  925, -0.09,  1029, -1.47,  1283, -1.94,  1557, -0.09,  1600, 0]), // ⚠️1周の高低差が絵2.13m・JRAの表1.9m
  "fukushima:dirt:main": course(1444.6, [0, 0,  83, -0.13,  266, -1.01,  378, -0.29,  679, -0.49,  770, -0.77,  936, -1.78,  1104, -2.09,  1192, -1.59,  1408, -0.12,  1444.6, 0]),
  "niigata:turf:inner": course(1623, [0, 0,  378, 0.07,  473, -0.05,  672, 0.36,  701, 0.48,  1061, 0.48,  1160, 0.68,  1293, 0.17,  1623, 0]),
  "niigata:turf:outer": course(2223, [0, 0,  327, 0,  422, 0.36,  459, 0.47,  508, 0.18,  563, 0.1,  676, 0.73,  762, 0.55,  997, 2.11,  1074, 1.89,  1355, 0.48,  1659, 0.48,  1758, 0.68,  1894, 0.17,  2223, 0]),
  "niigata:turf:straight": course(1000, [0, 0,  325, 0,  376, 0.19,  457, 0.48,  563, 0.19,  760, 1.17,  1000, 0.29]),
  "niigata:dirt:main": course(1472.5, [0, 0,  594, 0.08,  669, 0.41,  702, 0.52,  897, 0.52,  969, 0.23,  990, 0.41,  1056, 0.55,  1098, 0.22,  1179, -0.01,  1472.5, 0]),
  "tokyo:turf:main": course(2083.1, [0, 0,  299, -0.06,  456, -1.96,  858, -2.47,  884, -2.45,  922, -2.07,  960, -1.89,  1138, -0.26,  1201, -0.26,  1266, -1.45,  1287, -1.68,  1855, -0.05,  2083.1, 0]),
  "tokyo:dirt:main": course(1899, [0, 0,  222, -0.05,  500, -2.48,  809, -2.6,  1024, -1.08,  1107, -1.02,  1224, -1.79,  1899, 0]), // ⚠️図の端のずれ22m
  "nakayama:turf:inner": course(1667.1, [0, 0,  88, -0.21,  155, -1.8,  189, -2.44,  239, -2.7,  306, -2.26,  434, -1.9,  756, -2.01,  911, -1.66,  948, -1.57,  1059, -0.04,  1096, 0.42,  1153, 1.16,  1250, 1.96,  1304, 2.35,  1361, 2.59,  1455, 2.59,  1479, 2.19,  1509, 1.96,  1617, 0.57,  1637, 0.19,  1667.1, 0]),
  "nakayama:turf:outer": course(1839.7, [0, 0,  86, -0.16,  153, -1.8,  187, -2.45,  246, -2.6,  284, -2.26,  381, -1.96,  459, -1.87,  683, -1.96,  762, -1.67,  974, -0.89,  1053, -0.06,  1097, 0.35,  1124, 0.63,  1269, 2.06,  1444, 2.08,  1489, 2.33,  1549, 2.57,  1624, 2.56,  1646, 2.18,  1676, 1.95,  1806, 0.19,  1839.7, 0]), // ⚠️図の端のずれ9.8m
  "nakayama:dirt:main": course(1493, [0, 0,  28, -0.06,  112, -0.93,  167, -1.81,  206, -2.25,  332, -2.34,  435, -2.34,  538, -2.02,  682, -1.68,  842, -1.3,  924, -0.06,  957, 0.4,  1026, 1.44,  1226, 1.98,  1271, 1.98,  1413, 1.21,  1493, 0]),
  "chukyo:turf:main": course(1705.9, [0, 0,  98, -0.11,  237, -0.3,  342, -2.33,  976, 0.89,  1074, 1.18,  1464, 0.18,  1642, 0.19,  1705.9, 0]),
  "chukyo:dirt:main": course(1530, [0, 0,  71, 0.09,  156, -0.05,  226, -0.38,  321, -1.72,  381, -2.13,  980, 1.26,  1100, 0.99,  1160, 0.49,  1271, 0.01,  1340, -0.09,  1530, 0]),
  "kyoto:turf:inner": course(1782.8, [0, 0,  280, -0.24,  609, 0.2,  627, 0.4,  774, 2.94,  892, 2.94,  942, 2.1,  964, 1.9,  1071, 0.1,  1782.8, 0]),
  "kyoto:turf:outer": course(1894.3, [0, 0,  274, -0.26,  376, -0.01,  567, 0.34,  677, 0.52,  738, 1.92,  764, 2.51,  833, 4.02,  1091, 2.07,  1182, 0.11,  1894.3, 0]),
  "kyoto:dirt:main": course(1607.6, [0, 0,  524, 0,  550, 0.3,  687, 1.96,  726, 2.37,  833, 2.74,  879, 2.15,  912, 1.92,  1035, 0.33,  1061, 0.14,  1256, -0.15,  1393, 0.11,  1607.6, 0]),
  "hanshin:turf:inner": course(1689, [0, 0,  77, -0.06,  193, -1.81,  792, -0.27,  1208, 0,  1689, 0]), // ⚠️図の端のずれ11.4m
  "hanshin:turf:outer": course(2089, [0, 0,  70, -0.02,  177, -1.64,  193, -1.78,  547, -0.03,  589, 0.08,  683, 0.21,  1216, 0.37,  1253, 0.1,  1323, -0.16,  1417, -0.02,  2089, 0]), // ⚠️1周の高低差が絵2.15m・JRAの表2.4m／⚠️図の端のずれ10.8m
  "hanshin:dirt:main": course(1517.6, [0, 0,  81, -0.06,  200, -1.35,  542, -1.11,  1007, 0,  1517.6, 0]), // ⚠️1周の高低差が絵1.35m・JRAの表1.6m／⚠️図の端のずれ-17.8m
  "kokura:turf:main": course(1615.1, [0, 0,  393, 0,  475, 0.37,  683, 1.29,  778, 1.06,  977, 1.11,  1097, 1.98,  1166, 2.4,  1276, 3.14,  1364, 2.21,  1417, 1.93,  1615.1, 0]),
  "kokura:dirt:main": course(1445.4, [0, 0,  394, -0.56,  557, 0.37,  654, 0.95,  890, 0.95,  1155, 2.36,  1289, 0.2,  1312, 0,  1445.4, 0]),
});

/** 表の点をつないだ高さ(m)。`toGoal`は0〜`lap`（周回のコースは呼ぶ側で1周の中へ直す）。 */
function heightAt(points, toGoal) {
  let i = 1;
  while (i < points.length - 1 && points[i].toGoal < toGoal) i += 1;
  const a = points[i - 1];
  const b = points[i];
  const f = b.toGoal > a.toGoal ? (toGoal - a.toGoal) / (b.toGoal - a.toGoal) : 0;
  return a.height + (b.height - a.height) * Math.max(0, Math.min(1, f));
}

/**
 * 発走からの距離`s`(m)での高さ(m・ゴール板が0)。表が無ければ0。引き込み線の区間（`s < chuteEnd`）は合流する所の高さ。
 * ⚠️確かめと計測のための関数（レースの計算は`gradeSegmentsFor`の区間を読む）。
 */
export function courseHeightAt(courseId, surface, distance, s) {
  const shape = courseShapeFor(courseId, surface, distance);
  const table = COURSE_ELEVATION[`${courseId}:${surface}:${shape.loop}`];
  if (!table) return 0;
  const toGoal = distance - Math.max(s, shape.chuteEnd ?? 0);
  const inLap = shape.loop === "straight" ? toGoal : ((toGoal % table.lap) + table.lap) % table.lap;
  return heightAt(table.points, inLap);
}

const cache = new Map();

/**
 * そのレースの勾配の区間。発走からの距離`s`(m)の小さい順・すき間なし（0〜`distance`）。
 * `grade`＝高さの差÷長さ（上りが正。1%の上り＝0.01）。表が無ければ空の配列＝平ら。
 * ⭐レースの計算は`courseShapeFor`の`corners`と同じ読み方をする（馬ごとの添字を1つ進めながら読む）。呼ぶのはレースの初めに1回。
 * @param {string} courseId @param {"turf"|"dirt"} surface @param {number} distance - m
 * @returns {{from:number,to:number,grade:number}[]}
 */
export function gradeSegmentsFor(courseId, surface, distance) {
  const key = `${courseId}:${surface}:${distance}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const shape = courseShapeFor(courseId, surface, distance);
  const table = COURSE_ELEVATION[`${courseId}:${surface}:${shape.loop}`];
  const out = [];
  if (table) {
    const chuteEnd = Math.min(distance, shape.chuteEnd ?? 0);
    // 区切り：引き込み線の終わりと、表の点（周回のコースは周ごとにくり返す）。`s = distance − toGoal`。
    const cuts = [chuteEnd];
    const laps = shape.loop === "straight" ? 1 : Math.ceil(distance / table.lap);
    for (let k = 0; k < laps; k += 1) {
      for (const p of table.points) {
        const s = distance - (p.toGoal + k * table.lap);
        if (s > chuteEnd + 1e-6 && s < distance - 1e-6) cuts.push(s);
      }
    }
    cuts.push(distance);
    cuts.sort((a, b) => a - b);
    if (chuteEnd > 0) out.push(Object.freeze({ from: 0, to: chuteEnd, grade: 0 }));
    for (let i = 1; i < cuts.length; i += 1) {
      const from = cuts[i - 1];
      const to = cuts[i];
      if (to - from < 1e-6) continue;
      const rise = courseHeightAt(courseId, surface, distance, to) - courseHeightAt(courseId, surface, distance, from);
      out.push(Object.freeze({ from, to, grade: rise / (to - from) }));
    }
  }
  Object.freeze(out);
  cache.set(key, out);
  return out;
}

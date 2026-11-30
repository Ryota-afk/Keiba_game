// 夢のダービーの縦の位置（内外）の描き方・馬名の出し分け・「ラチから◯頭目」のテスト（段4・`devlog/wave20.md`§13）。
// 使い方： node --test tools/test-dream-lateral.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  lateralScaleTarget,
  stepLateralScale,
  lateralYPx,
  hiddenNameLabels,
  railOrderOf,
  isCurvingAt,
} from "../src/view/dreamDerbyRace.js";
import { railLabelFor, commentaryVars, pickCommentaryLine } from "../src/view/dreamDerbyCommentary.js";
import { LATERAL_TOP_PX, CURVE_SECTIONS, TOTAL_DISTANCE } from "../src/data/dreamDerbyCourse.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";
import { generateDreamHorse, generateDreamRivals, assignPostPositions, startDreamDerbySim } from "../src/domain/dreamDerby.js";

const order = (self, horses) => {
  const m = new Map(horses.map((h) => [h.num, h]));
  return railOrderOf(self, horses.map((h) => h.num), (n) => m.get(n).d, (n) => m.get(n).x);
};

test("ラチから◯頭目：内に馬がいなければ1頭目（先頭でも同じ形）", () => {
  assert.equal(order(1, [{ num: 1, d: 100, x: 0 }]), 1);
  assert.equal(order(1, [{ num: 1, d: 100, x: 3.3 }, { num: 2, d: 90, x: 0 }]), 1); // 内にいるが1馬身より後ろ
  assert.equal(railLabelFor(1), "ラチから1頭目");
});

test("ラチから◯頭目：自分より0.5m以上内で、前後2.4m以内に並ぶ馬だけを数える", () => {
  const horses = [
    { num: 1, d: 100, x: 2.2 }, // 自分
    { num: 2, d: 101, x: 0 }, // 数える
    { num: 3, d: 98, x: 1.1 }, // 数える
    { num: 4, d: 100, x: 1.8 }, // 内だが0.4mしか離れていない
    { num: 5, d: 102.4, x: 0 }, // ちょうど2.4m前は数えない
    { num: 6, d: 100, x: 3.3 }, // 外
  ];
  assert.equal(order(1, horses), 3);
  assert.equal(railLabelFor(3), "ラチから3頭目");
});

test("縮尺：上限は前後と同じ。映っている一番外の馬が収まるまで縮む。自分は下端を越えない", () => {
  assert.equal(lateralScaleTarget(4.4, 12, 126), 12);
  assert.equal(lateralScaleTarget(18.7, 12, 126), 126 / 18.7);
  assert.equal(stepLateralScale(null, 8, 0, 2, 126), 8);
  const k = stepLateralScale(12, 6, 0.5, 2, 126);
  assert.ok(k < 12 && k > 6);
  assert.equal(stepLateralScale(12, 12, 1, 18, 126), 126 / 18); // 自分が外にいれば、その場で収まる縮尺まで
});

test("縦の位置：横0mが上端。外ほど下。コーナーでは画面の中央ほど下がる", () => {
  assert.equal(lateralYPx(0, 12, 0, 0.5), LATERAL_TOP_PX);
  assert.equal(lateralYPx(2.2, 10, 0, 0.5), LATERAL_TOP_PX + 22);
  assert.equal(lateralYPx(0, 12, 16, 0.5), LATERAL_TOP_PX + 16);
  assert.equal(lateralYPx(0, 12, 16, 0), LATERAL_TOP_PX);
});

test("馬名：重なるときは自分に近い馬を残し、自分の馬の絵に重なる名前は出さない", () => {
  const size = { spriteW: 36, spriteH: 33, labelH: 12 };
  const self = { num: 1, isSelf: true, x: 100, y: 100, w: 60 };
  // 2番：自分の外（真下13px）＝名前が自分の絵に重なる
  const outside = { num: 2, isSelf: false, x: 100, y: 113, w: 60 };
  // 3番と4番：離れた所で名前どうしが重なる。自分に近い3番を残す
  const near = { num: 3, isSelf: false, x: 200, y: 100, w: 60 };
  const far = { num: 4, isSelf: false, x: 230, y: 104, w: 60 };
  // 5番：どれとも重ならない
  const alone = { num: 5, isSelf: false, x: 320, y: 180, w: 60 };
  // 6番：名前が出ていない（幅0）
  const off = { num: 6, isSelf: false, x: 100, y: 100, w: 0 };
  assert.deepEqual([...hiddenNameLabels([self, outside, near, far, alone, off], size)].sort(), [2, 4]);
});

test("コーナーの描画の区間はsimのコーナー（東京芝2400m）と同じ", () => {
  const shape = courseShapeFor("tokyo", "turf", TOTAL_DISTANCE);
  const c = shape.corners; // 1〜4コーナー（1・2と3・4がそれぞれ続いている）
  assert.equal(c.length, 4);
  const pairs = [[c[0].from, c[1].to], [c[2].from, c[3].to]];
  assert.equal(CURVE_SECTIONS.length, pairs.length);
  pairs.forEach(([from, to], i) => {
    assert.ok(Math.abs(from - CURVE_SECTIONS[i].from) < 0.1, `from ${from}`);
    assert.ok(Math.abs(to - CURVE_SECTIONS[i].to) < 0.1, `to ${to}`);
  });
  assert.equal(isCurvingAt(300), false); // 以前の区間（220〜580m）では曲がっていた
  assert.equal(isCurvingAt(600), true);
});

test("発走の瞬間は枠順どおり1頭分ずつ外に並ぶ（simの横の位置をそのまま描ける）", () => {
  const seed = "lat0";
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const sim = startDreamDerbySim(seed, entries);
  const xs = entries.map((e) => sim.lateralOf(e.num, 0));
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1]);
  assert.ok(Math.abs(xs[0]) < 1e-6);
});

// ===== 実況の「内」を言う3行（2026-11-30）：横の位置と合うときだけ出る =====
const lineIn = (slot, vars, text) => {
  for (let n = 0; n < 60; n++) if (pickCommentaryLine(slot, vars, n) === text) return true;
  return false;
};
// 距離の降順＝馬番順（1番が先頭）。xは横の位置。
const varsOf = (xs, selfNum = 6) => {
  const entries = xs.map((_, i) => ({ num: i + 1, name: `馬${i + 1}`, isSelf: i + 1 === selfNum, jockeyName: null }));
  const selfEntry = entries[selfNum - 1];
  return commentaryVars(10, {
    entries,
    selfEntry,
    distanceOfNum: (n) => 1000 - n * 0.1, // 全馬が前後2.4m以内に並ぶ
    lateralOfNum: (n) => xs[n - 1],
  });
};

test("実況の内外：2番手が先頭より0.5m以上内のときだけ「内から{second}」", () => {
  const T = "一斉にスタート。馬1が好スタート。内から馬2。";
  assert.equal(varsOf([3, 2.5, 4, 5, 6, 7]).secondInsideLeader, true);
  assert.equal(lineIn("start", varsOf([3, 2.5, 4, 5, 6, 7]), T), true);
  assert.equal(varsOf([3, 2.6, 4, 5, 6, 7]).secondInsideLeader, false); // 0.4m差
  assert.equal(lineIn("start", varsOf([3, 2.6, 4, 5, 6, 7]), T), false);
  assert.equal(varsOf([3, 4, 4, 5, 6, 7]).secondInsideLeader, false); // 2番手が外
});

test("実況の内外：先頭2頭がどちらも全馬の中央値より内のときだけ「内から{leader}、{second}が押して前へ」", () => {
  const T = "内から馬1、馬2が押して前へ。";
  const inside = varsOf([0, 1.1, 3, 4, 5, 6]); // 自分6番は後ろ（mid/rear）
  assert.equal(inside.frontTwoInsideMedian, true);
  assert.equal(lineIn("start", inside, T), true);
  const oneOut = varsOf([0, 5.5, 3, 4, 5, 6]);
  assert.equal(oneOut.frontTwoInsideMedian, false);
  assert.equal(lineIn("start", oneOut, T), false);
});

test("実況の内外：自分がラチから2頭目以内のときだけ「{self}は◯番手の内」（bandInの条件も残る）", () => {
  const T = "馬6は6番手の内。落ち着いてレースを進めています。";
  const near = varsOf([1, 2, 3, 4, 5, 0]); // 自分が一番内＝1頭目
  assert.equal(near.selfRailOrder, 1);
  assert.equal(lineIn("selfMid", near, T), true);
  const second = varsOf([1, 2, 3, 4, 0, 1.1]); // 内に1頭（0m）＝2頭目
  assert.equal(second.selfRailOrder, 2);
  assert.equal(lineIn("selfMid", second, T), true);
  const out = varsOf([1, 2, 3, 0, 0.2, 4]); // 内に5頭＝6頭目
  assert.equal(out.selfRailOrder, 6);
  assert.equal(lineIn("selfMid", out, T), false);
  const front = varsOf([1, 2, 3, 4, 5, 0], 2); // 自分2番手（front）＝bandInを満たさない
  assert.equal(lineIn("selfMid", front, T), false);
});

test("実況の内外：横の位置が渡されないときは「内」の行は出ない", () => {
  const entries = [1, 2, 3, 4].map((n) => ({ num: n, name: `馬${n}`, isSelf: n === 3, jockeyName: null }));
  const v = commentaryVars(0, { entries, selfEntry: entries[2], distanceOfNum: () => 0 });
  assert.equal(v.secondInsideLeader, null);
  assert.equal(lineIn("start", v, "一斉にスタート。馬1が好スタート。内から馬2。"), false);
});

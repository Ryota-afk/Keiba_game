// 判断カードの横の意図・NPCも同じ節目で同じ4択から選ぶ・2馬身の規則のテスト（段3・`arch/judgment.md`・`devlog/wave17.md`§5）。
// 使い方： node --test tools/test-judgment.mjs   （または npm test）
import { test } from "node:test";
import assert from "node:assert/strict";
import { runRaceSim, buildPlan, LANE_WIDTH, demotedOrder } from "../src/sim/index.js";
import {
  npcStanceFor, npcForceProbability, PLAYER_DEFAULT_STANCE, playerStanceFor, raceStanceGrade,
  npcRailStanceFor, npcRailTakeProbability, PLAYER_DEFAULT_RAIL_STANCE, RAIL_TAKE_K,
} from "../src/domain/stance.js";
import { runFieldRace, setRaceObserver } from "../src/domain/raceRun.js";
import { courseShapeFor } from "../src/data/raceCourseShapes.js";
import { STRETCH_CARD_BEFORE_METERS, SITUATION_CHOICES } from "../src/data/judgmentSituations.js";
import { D_FINAL_STRETCH, D_STRETCH_CARD, D_MID_CARD } from "../src/data/dreamDerbyCourse.js";
import { generateHorse } from "../src/domain/horse.js";
import {
  generateDreamHorse,
  generateDreamRivals,
  assignPostPositions,
  startDreamDerbySim,
  forkDreamDerbySim,
  dreamStretchSituationAt,
  dreamDerbyResult,
} from "../src/domain/dreamDerby.js";
import { marginLabelFor } from "../src/data/raceMargins.js";

const STR = ["nige", "senko", "sashi", "oikomi"];
const field = (seed, nums) => nums.map((num) => ({ num, horse: generateHorse(seed, `card-${num}`) }));
const weekly = (k, selfNum = 3) => {
  const entries = field(`card${k}`, Array.from({ length: 14 }, (_, i) => i + 1)).map((e) => ({ ...e, isSelf: e.num === selfNum }));
  const distance = [1600, 2000, 2400][k % 3];
  const courseId = ["tokyo", "nakayama", "hanshin"][k % 3];
  return { seed: `card${k}`, raceKey: "c", distance, surface: "turf", courseId, turfWear: 0.5, entries, plan: buildPlan(entries, (e) => STR[e.num % 4], selfNum) };
};

test("NPCは全馬、距離の半分と直線の入口の250m手前で、その位置の4択から1つずつ選ぶ（週ごとのレースはプレイヤーの馬も）", () => {
  for (let k = 0; k < 3; k += 1) {
    const input = weekly(k);
    const sim = runRaceSim(input);
    const fsFrom = input.distance - sim.course.finalStraight;
    const strFrom = Math.max(fsFrom - STRETCH_CARD_BEFORE_METERS, input.distance / 2);
    for (const e of input.entries) {
      const mine = sim.cardChoices.filter((c) => c.num === e.num);
      assert.equal(mine.filter((c) => c.phase === "mid").length, 1, `k${k} ${e.num} mid`);
      assert.equal(mine.filter((c) => c.phase === "stretch").length, 1, `k${k} ${e.num} stretch`);
      for (const c of mine) {
        // その位置の組の択から選んでいる。
        assert.ok(SITUATION_CHOICES[c.situation].some((x) => x.id === c.id), `${c.situation} ${c.id}`);
        const from = c.phase === "mid" ? input.distance / 2 : strFrom;
        // 節目を通った最初のステップで選ぶ（1ステップ＝0.25秒で進む距離は5m未満）。
        assert.ok(c.d >= from && c.d < from + 5, `k${k} ${e.num} ${c.phase} ${c.d} ${from}`);
      }
    }
  }
});

test("夢のダービーはプレイヤーの馬だけ規則で選ばない（画面のカードを待つ）・直線のカードは4コーナーの中", () => {
  assert.equal(D_STRETCH_CARD, D_FINAL_STRETCH - STRETCH_CARD_BEFORE_METERS);
  assert.ok(D_STRETCH_CARD > D_MID_CARD);
  const seed = "card-dream";
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const sim = startDreamDerbySim(seed, entries);
  const selfNum = entries.find((e) => e.isSelf).num;
  assert.equal(sim.cardChoices.filter((c) => c.num === selfNum).length, 0);
  assert.equal(sim.cardChoices.filter((c) => c.phase === "stretch").length, entries.length - 1);
  // 直線の入口（コースの形）と画面の定数が食い違っていない。
  const fsFrom = 2400 - courseShapeFor("tokyo", "turf", 2400).finalStraight;
  assert.ok(Math.abs(fsFrom - D_FINAL_STRETCH) < 1, `${fsFrom}`);
});

test("横の意図：道中で「まくっていく」を選ぶと「内で待つ」より外を回る（全馬共通の動き）", () => {
  let diff = 0;
  const seeds = ["lane-a", "lane-b", "lane-c", "lane-d", "lane-e", "lane-f"];
  for (const seed of seeds) {
    const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
    const selfNum = entries.find((e) => e.isSelf).num;
    const base = startDreamDerbySim(seed, entries);
    const tMid = base.timeAtDistanceOf(selfNum, D_MID_CARD);
    const out = forkDreamDerbySim(base, tMid, "mid", "dreamMidPack", "makuru");
    const rail = forkDreamDerbySim(base, tMid, "mid", "dreamMidPack", "holdInside");
    // 3〜4コーナーの入口（1450m）を通った時点の横の位置。
    const tOut = out.timeAtDistanceOf(selfNum, 1450);
    const tRail = rail.timeAtDistanceOf(selfNum, 1450);
    diff += out.lateralOf(selfNum, tOut) - rail.lateralOf(selfNum, tRail);
  }
  assert.ok(diff / seeds.length > LANE_WIDTH, `平均の差 ${(diff / seeds.length).toFixed(2)}m`);
});

test("2馬身の規則：後半は、どの馬も横の1歩で後ろ2馬身未満の馬の筋に入らない（JRA施行規程第112条。「強引に割って出る」を選んだ馬を除く）", () => {
  // ⚠️最後の直線で外へ動く1歩は「脚が尽きて外へ流れる」（馬の癖・対象外）と区別できないので見ない。
  let moves = 0;
  for (let k = 0; k < 6; k += 1) {
    const input = weekly(k);
    const sim = runRaceSim(input);
    const nums = input.entries.map((e) => e.num);
    const fsFrom = input.distance - sim.course.finalStraight;
    // 包まれて「強引に割って出る」を選んだ馬は、選んだ地点から先は2馬身の規則を見ない（ここで斜行が起きる）。
    const forceFrom = new Map(sim.cardChoices.filter((c) => c.id === "forceOut").map((c) => [c.num, c.d]));
    for (let s = 1; s <= sim.lastStep; s += 1) {
      const t0 = (s - 1) * sim.dt;
      const t1 = s * sim.dt;
      for (const a of nums) {
        const dA = sim.distanceOf(a, t1);
        if (dA < input.distance / 2 || dA >= input.distance) continue;
        if (forceFrom.has(a) && dA >= forceFrom.get(a)) continue;
        const x0 = sim.lateralOf(a, t0);
        const x1 = sim.lateralOf(a, t1);
        if (Math.abs(x1 - x0) < 1e-4) continue;
        if (x1 > x0 && dA >= fsFrom) continue;
        moves += 1;
        for (const b of nums) {
          if (b === a) continue;
          const gap = dA - sim.distanceOf(b, t1);
          if (gap <= 0.01 || gap >= 4.8 - 0.01 || sim.distanceOf(b, t1) >= input.distance) continue;
          const xb = sim.lateralOf(b, t0);
          const now = Math.abs(xb - x1);
          const before = Math.abs(xb - x0);
          assert.ok(!(now < LANE_WIDTH - 1e-3 && before >= LANE_WIDTH + 1e-3), `k${k} ${a}→${b}の筋 s${s}`);
        }
      }
    }
  }
  assert.ok(moves > 0, "後半に横へ動いた馬が1頭もいない（テストになっていない）");
});

// ===== 包まれたときの3択と斜行の記録（6-1・`arch/judgment.md`「包まれたときの3択」「斜行の記録」・`devlog/wave18.md`§1） =====
const dreamRide = (seed) => {
  const entries = assignPostPositions(seed, generateDreamHorse(seed), generateDreamRivals(seed));
  const selfNum = entries.find((e) => e.isSelf).num;
  const base = startDreamDerbySim(seed, entries);
  const t = base.timeAtDistanceOf(selfNum, D_STRETCH_CARD);
  return { entries, selfNum, base, t, boxed: dreamStretchSituationAt(base, entries, t, "mid") === "boxed" };
};

test("包まれた馬は直線のカードで3択から選ぶ（NPCも週ごとのレースのプレイヤーの馬も同じ）", () => {
  const ids = SITUATION_CHOICES.boxed.map((c) => c.id);
  assert.deepEqual(ids, ["wait", "forceOut", "pullBack"]);
  let boxedPicks = 0;
  for (let k = 0; k < 30; k += 1) {
    const { base } = dreamRide(`box-${k}`);
    for (const c of base.cardChoices.filter((c) => c.situation === "boxed")) {
      assert.equal(c.phase, "stretch");
      assert.ok(ids.includes(c.id), c.id);
      boxedPicks += 1;
    }
  }
  assert.ok(boxedPicks > 0, "包まれたNPCが1頭もいない（テストになっていない）");
});

test("斜行の記録：押しのけられた馬・筋に入られた馬には加害の記録が付かない（記録は割って出ることを選んだ馬だけ）", () => {
  let bumps = 0;
  let rides = 0;
  // ⚠️押しのけが1回出るまで種を回す（2026-11-30・垂れた馬の外への流れを止めた後は、w0〜w119の包まれた12鞍に押しのけが無かった）。
  for (let k = 0; k < 400 && (rides < 12 || bumps === 0); k += 1) {
    const r = dreamRide(`w${k}`);
    if (!r.boxed) continue;
    rides += 1;
    const sims = [r.base, forkDreamDerbySim(r.base, r.t, "stretch", "boxed", "forceOut")];
    for (const [j, sim] of sims.entries()) {
      // 割って出ることを選んだ馬（NPCは規則で選んだ択、プレイヤーの馬は2本目のフォークで選んだ）。
      const forcers = new Set(sim.cardChoices.filter((c) => c.id === "forceOut").map((c) => c.num));
      if (j === 1) forcers.add(r.selfNum);
      for (const f of sim.fouls) {
        assert.ok(forcers.has(f.num), `${r.base.input.seed} ${f.num}は割って出ていないのに記録が付いた（${f.kind}）`);
        assert.equal(f.cause, "force");
        assert.notEqual(f.num, f.victimNum);
        assert.ok(["demotion", "checked", "bumped"].includes(f.kind), f.kind);
        if (f.kind === "bumped") assert.ok(f.bump);
        if (f.kind === "demotion") {
          // 降着に当たる妨害＝手綱を引かせた相手が0.4秒以内の後ろに入線した。⚠️着順は入れ替えない（未決定）。
          const iOff = r.entries.findIndex((e) => e.num === f.num);
          const iVic = r.entries.findIndex((e) => e.num === f.victimNum);
          const gap = sim.finishTime[iVic] - sim.finishTime[iOff];
          assert.ok(gap > 0 && gap < 0.4, `${gap}`);
        }
        if (f.bump) bumps += 1;
      }
    }
  }
  assert.ok(rides >= 12, `包まれた鞍が${rides}しかない`);
  assert.ok(bumps > 0, "押しのけが1回も起きていない（テストになっていない）");
});

// ===== 構えと降着（6-2a・`arch/judgment.md`「構え」「降着」・`devlog/wave18.md`§3） =====
test("構え：包まれたとき、forceは必ず「強引に割って出る」・holdは割って出ない（包まれた馬が出るまで種を回す）", () => {
  let forced = 0;
  let held = 0;
  for (let k = 0; k < 12; k += 1) {
    const input = weekly(k);
    for (const stance of ["force", "hold"]) {
      const sim = runRaceSim({ ...input, entries: input.entries.map((e) => ({ ...e, stance })) });
      for (const c of sim.cardChoices.filter((c) => c.situation === "boxed")) {
        if (stance === "force") {
          assert.equal(c.id, "forceOut", `k${k} ${c.num}`);
          forced += 1;
        } else {
          assert.notEqual(c.id, "forceOut", `k${k} ${c.num}`);
          held += 1;
        }
      }
      for (const c of sim.cardChoices.filter((c) => c.situation !== "boxed")) assert.notEqual(c.id, "forceOut");
    }
  }
  assert.ok(forced > 0 && held > 0, `包まれた馬がいない（force ${forced}・hold ${held}）`);
});

test("構え：包まれていないとき、forceは直線のカードで「早く追う」択（横の動きなし）・holdは今の点数のまま・道中は構えで変わらない", () => {
  const earlyIds = new Set(["pushNow", "drawLevelNow", "goNow", "pushNowRear"]);
  let pushed = 0;
  let heldOther = 0;
  for (let k = 0; k < 6; k += 1) {
    const input = weekly(k);
    const none = runRaceSim(input);
    const hold = runRaceSim({ ...input, entries: input.entries.map((e) => ({ ...e, stance: "hold" })) });
    const force = runRaceSim({ ...input, entries: input.entries.map((e) => ({ ...e, stance: "force" })) });
    // holdは構えが無いときと同じ（包まれた鞍で割って出る択を外すだけ）。包まれた馬がいなければ全く同じレース。
    if (!none.cardChoices.some((c) => c.situation === "boxed")) assert.deepEqual(hold.order, none.order);
    for (const c of force.cardChoices.filter((c) => c.phase === "stretch" && c.situation !== "boxed")) {
      assert.ok(earlyIds.has(c.id), `k${k} ${c.num} ${c.id}`);
      const ch = SITUATION_CHOICES[c.situation].find((q) => q.id === c.id);
      assert.equal(ch.early, true);
      assert.equal(ch.lane ?? "hold", "hold");
      pushed += 1;
    }
    for (const c of hold.cardChoices.filter((c) => c.phase === "stretch" && c.situation !== "boxed")) if (!earlyIds.has(c.id)) heldOther += 1;
    // 道中の択は構えで変わらない（道中の節目は直線より前なので、レースも道中の節目までは同じ）。
    const mid = (sim) => sim.cardChoices.filter((c) => c.phase === "mid").map((c) => `${c.num}:${c.id}`).sort().join(",");
    assert.equal(mid(force), mid(hold));
  }
  assert.ok(pushed > 0 && heldOther > 0, `force ${pushed}・holdで早く追う以外 ${heldOther}`);
});

test("構え：NPCは鞍ごとに決まる・度胸0は行かない・度胸／格／人気が高いほど行く（npcStanceFor）", () => {
  const j = (id, courage) => ({ id, courage });
  const ctx = (o) => ({ horseId: "h1", raceKey: "r1", ...o });
  assert.equal(npcStanceFor(j("a", 70), 10, "s", ctx({})), npcStanceFor(j("a", 70), 10, "s", ctx({})));
  const count = (jockey, o) => {
    let n = 0;
    for (let w = 0; w < 600; w += 1) if (npcStanceFor(jockey, w, "s", ctx(o)) === "force") n += 1;
    return n / 600;
  };
  for (let w = 0; w < 100; w += 1) assert.equal(npcStanceFor(j("z", 0), w, "s", ctx({ race: { grade: "g1" }, popularity: 1 })), "hold");
  const base = count(j("m", 60), {});
  const graded = count(j("m", 60), { race: { grade: "g1" } });
  const popular = count(j("m", 60), { popularity: 2 });
  assert.ok(base < popular && base < graded, `${base} ${popular} ${graded}`);
  assert.ok(Math.abs(base - npcForceProbability(60)) < 0.07 && Math.abs(graded - npcForceProbability(60, "graded")) < 0.07);
  // 格の区分・確率の形
  assert.equal(raceStanceGrade({ source: "graded", grade: null }), "graded");
  assert.equal(raceStanceGrade({ id: "1980-x", grade: null }), "graded");
  assert.equal(raceStanceGrade({ raceId: "a", classId: "open", source: "openStakes" }), "special");
  assert.equal(raceStanceGrade({ raceId: "a", classId: "win1", source: "general" }), "other");
  assert.equal(npcForceProbability(100, "graded", 1), 0.75); // 係数0.25では上限0.95に届かない
  assert.ok(Math.abs(npcForceProbability(80, "special", 5) - 0.3) < 1e-9);
  // 同じ鞍でも馬が違えば独立に引く
  const diff = Array.from({ length: 200 }, (_, w) => npcStanceFor(j("m", 99), w, "s", { horseId: "h1", raceKey: "r", race: { grade: "g1" }, popularity: 1 }) !== npcStanceFor(j("m", 99), w, "s", { horseId: "h2", raceKey: "r", race: { grade: "g1" }, popularity: 1 })).filter(Boolean).length;
  assert.ok(diff > 0);
  assert.equal(PLAYER_DEFAULT_STANCE, "hold");
});

test("構え：プレイヤーは今週攻める馬のid一覧で鞍ごとに決まる（playerStanceFor）", () => {
  assert.equal(playerStanceFor(["a", "b"], "a"), "force");
  assert.equal(playerStanceFor(["a", "b"], "c"), "hold");
  assert.equal(playerStanceFor(undefined, "a"), "hold");
  assert.equal(playerStanceFor([], "a"), "hold");
});

test("構え：runFieldRaceはプレイヤーの馬に既定hold（ridersのstanceがあればそれ）・NPCに週の構えを渡す", () => {
  const horses = Array.from({ length: 10 }, (_, i) => generateHorse("stance-field", `sf-${i}`));
  const horseById = new Map(horses.map((h) => [h.id, h]));
  const jockeys = horses.map((h, i) => ({ id: `jockey-sf${i}`, courage: (i * 11) % 100, aptitudes: {} }));
  const jockeyOfHorse = new Map(horses.map((h, i) => [h.id, jockeys[i]]));
  const seen = [];
  setRaceObserver(({ entries }) => seen.push(entries));
  try {
    for (const stance of [undefined, "force"]) {
      const self = horses[0];
      const player = { id: "jockey-player", courage: 99, aptitudes: {} };
      const run = runFieldRace({
        saveSeed: "stance-field", week: 7, year: 1994, raceKey: "sf", popularityKey: "sf",
        race: { courseId: "tokyo", distance: 1600, surface: "turf" }, field: horses,
        getJockey: (h) => jockeyOfHorse.get(h.id), riders: new Map([[self.id, { jockey: player, ...(stance ? { stance } : {}) }]]),
        horseById, stableStrengthById: new Map(),
      });
      const entries = seen.at(-1);
      const popOf = (id) => run.popularityByHorseId.get(id);
      for (const e of entries) {
        if (e.isSelf) assert.equal(e.stance, stance ?? "hold");
        else assert.equal(e.stance, npcStanceFor(jockeyOfHorse.get(e.horse.id), 7, "stance-field", { horseId: e.horse.id, raceKey: "sf", race: { courseId: "tokyo", distance: 1600, surface: "turf" }, popularity: popOf(e.horse.id) }));
      }
    }
  } finally {
    setRaceObserver(null);
  }
  assert.equal(seen.length, 2, "落馬などでレースが走らなかった");
});

test("降着の着順（JRA競馬施行規程 付録）：加害馬は対象被害馬のすぐ後ろ・間の馬は1つずつ繰り上がる", () => {
  const A = [10, 11, 12, 13, 14, 15, 16]; // 到達順（添字）
  assert.deepEqual(demotedOrder(A, []), A);
  // 2位入線の加害馬（11）・5位入線の被害馬（14）→ 加害馬は5着、3〜5位の馬が繰り上がる（Wikipedia日本語版「降着制度」の例）。
  assert.deepEqual(demotedOrder(A, [{ off: 11, vic: 14 }]), [10, 12, 13, 14, 11, 15, 16]);
  // 被害馬が2頭：一番後ろの被害馬のすぐ後ろ。
  assert.deepEqual(demotedOrder(A, [{ off: 10, vic: 12 }, { off: 10, vic: 14 }]), [11, 12, 13, 14, 10, 15, 16]);
  // 降着馬2頭が別の被害馬：それぞれの被害馬の後ろ。決まらない降着馬どうしは到達順（付録(4)）。
  assert.deepEqual(demotedOrder(A, [{ off: 10, vic: 12 }, { off: 11, vic: 13 }]), [12, 10, 13, 11, 14, 15, 16]);
  // 被害馬も降着馬：降着した被害馬のさらに後ろ。
  assert.deepEqual(demotedOrder(A, [{ off: 10, vic: 11 }, { off: 11, vic: 13 }]), [12, 13, 11, 10, 14, 15, 16]);
  // 被害馬が先に入線した組は降着にしない（第124条1）。
  assert.deepEqual(demotedOrder(A, [{ off: 13, vic: 11 }]), A);
});

test("降着の着順：どんな組でも並べ替え（全馬1回ずつ）・降着馬は対象被害馬の後ろ・非降着馬どうしは到達順", () => {
  let rnd = 12345;
  const r = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 300; k += 1) {
    const n = 5 + Math.floor(r() * 14);
    const arrival = Array.from({ length: n }, (_, i) => i).sort(() => r() - 0.5);
    const pairs = [];
    for (let m = Math.floor(r() * 4); m > 0; m -= 1) {
      const a = Math.floor(r() * (n - 1));
      const b = a + 1 + Math.floor(r() * (n - a - 1));
      pairs.push({ off: arrival[a], vic: arrival[b] });
    }
    const out = demotedOrder(arrival, pairs);
    assert.deepEqual([...out].sort((p, q) => p - q), Array.from({ length: n }, (_, i) => i));
    const pos = new Map(out.map((x, i) => [x, i]));
    for (const p of pairs) assert.ok(pos.get(p.vic) < pos.get(p.off), `k${k}`);
    const dem = new Set(pairs.map((p) => p.off));
    const kept = arrival.filter((x) => !dem.has(x));
    assert.deepEqual(out.filter((x) => !dem.has(x)), kept, `k${k}`);
  }
});

test("降着：simの確定の着順（officialOrder）は降着の記録どおり・到達順（order）は走ったとおり", () => {
  let demotions = 0;
  // ⚠️夢のダービーの降着は約160本に1件（2026-11-29・攻める得と損を入れた後の実測：w0〜w798で5件）。3件見つかるまで最大600本。
  for (let k = 0; k < 600 && demotions < 3; k += 1) {
    const { base } = dreamRide(`w${k}`);
    const byNum = new Map(base.input.entries.map((e, i) => [e.num, i]));
    const dem = base.fouls.filter((f) => f.kind === "demotion");
    for (const f of base.fouls) assert.equal(f.demoted, f.kind === "demotion");
    if (!dem.length) {
      assert.deepEqual(base.officialOrder, base.order);
      continue;
    }
    demotions += 1;
    const off = byNum.get(dem[0].num);
    assert.equal(base.order.indexOf(off) + 1, dem[0].arrivalPosition);
    assert.equal(base.officialOrder.indexOf(off) + 1, dem[0].officialPosition);
    assert.ok(dem[0].officialPosition > dem[0].arrivalPosition);
    for (const f of dem) assert.ok(base.officialOrder.indexOf(byNum.get(f.victimNum)) < base.officialOrder.indexOf(byNum.get(f.num)));
  }
  assert.ok(demotions > 0, "降着が1件も起きなかった（テストになっていない）");
});

// ===== 夢のダービーの結果の表に降着を入れる（6-3b・`devlog/wave19.md`§8） =====
// ⚠️2026-11-30（`devlog/wave20.md`§12・垂れた馬の外への流れを止めた）で、w478の降着後の着順が5着→4着に変わり、
// w615の降着が無くなった（w1394へ移した）。
// ⚠️同日（`devlog/wave20.md`§15・柵の位置と傷み。夢のダービーの傷みが0.56→1.00）で、w478の降着とw1394の降着が無くなった。
// 「自分が入線1着→降着」はw0〜w5999に無かったので、入線3着→降着で5着のw1122へ、自分が被害馬の例はw2436へ移した。
// ⚠️2026-12-01（`devlog/wave21.md`§19・コーナーの位置をJRA公式の高低断面図から読んだ値に直した）で、w1122とw2436の降着が無くなった。
// 「自分が入線1着→降着で2着」のw4153（w0〜w5999で1件）へ、自分が被害馬の例はw13168（w6000〜w13168で最初の1件）へ移した。
test("結果の表：自分が入線1着→降着で2着（w4153・割って出る）。被害馬10番・降着の行は着差の欄が空（降着）", () => {
  const r = dreamRide("w4153");
  assert.equal(r.boxed, true);
  const sim = forkDreamDerbySim(r.base, r.t, "stretch", "boxed", "forceOut");
  const res = dreamDerbyResult(sim, r.entries);
  assert.equal(r.selfNum, 7);
  assert.equal(res.arrivalPosition, 1);
  assert.equal(res.position, 2);
  assert.equal(res.won, false);
  assert.equal(res.selfDemoted, true);
  assert.equal(res.demotions.length, 1);
  assert.deepEqual(
    { num: res.demotions[0].num, victimNum: res.demotions[0].victimNum, a: res.demotions[0].arrivalPosition, o: res.demotions[0].officialPosition },
    { num: 7, victimNum: 10, a: 1, o: 2 },
  );
  assert.equal(res.featuredDemotion, res.demotions[0]);
  const selfRow = res.rows.find((x) => x.isSelf);
  assert.equal(selfRow.pos, 2);
  assert.equal(selfRow.arrivalPos, 1);
  assert.equal(selfRow.demoted, true);
  assert.equal(selfRow.marginMeters, null);
  assert.equal(res.marginMeters, null);
  assert.equal(res.rows[0].pos, 1);
  assert.equal(res.rows[0].arrivalPos, 2);
  assert.equal(res.rows[0].marginMeters, 0); // 確定の1着の着差は無し
  assert.equal(res.rows.filter((x) => x.demoted).length, 1);
});

test("結果の表：6番が3着→4着・自分16番が4着→3着・自分の着差は降着馬ぶんを足して2馬身半（w13168）", () => {
  const r = dreamRide("w13168");
  const res = dreamDerbyResult(r.base, r.entries);
  assert.equal(r.selfNum, 16);
  assert.equal(res.arrivalPosition, 4);
  assert.equal(res.position, 3);
  assert.equal(res.selfDemoted, false);
  assert.equal(res.demotions.length, 1);
  assert.equal(res.demotions[0].num, 6);
  assert.equal(res.demotions[0].victimNum, 16);
  assert.equal(res.demotions[0].arrivalPosition, 3);
  assert.equal(res.demotions[0].officialPosition, 4);
  assert.equal(res.demotions[0].isSelfVictim, true);
  const d = res.rows.find((x) => x.demoted);
  assert.equal(d.pos, 4);
  assert.equal(d.marginMeters, null);
  // 確定の2着（入線2着）との着差＝入線2着→3着（降着馬）4.96m＋入線3着→4着（自分）0.98m。
  const up = res.rows[2];
  assert.equal(up.isSelf, true);
  assert.equal(up.pos, 3);
  assert.equal(up.arrivalPos, 4);
  assert.ok(Math.abs(up.marginMeters - 5.94) < 0.01, `${up.marginMeters}`);
  assert.equal(marginLabelFor(up.marginMeters), "2.1/2");
});

test("結果の表：降着の無い回は従来の表と同じ（並び・着差・自分の順位）で、降着の欄は空", () => {
  let checked = 0;
  for (let k = 0; k < 60; k += 1) {
    const r = dreamRide(`w${k}`);
    if (r.base.fouls.some((f) => f.kind === "demotion")) continue;
    const res = dreamDerbyResult(r.base, r.entries);
    const old = r.base.order.map((idx, i) => ({ pos: i + 1, horseId: r.entries[idx].horse.id, name: r.entries[idx].name, isSelf: r.entries[idx].isSelf, marginMeters: r.base.marginMeters[idx] }));
    assert.deepEqual(res.rows.map(({ pos, horseId, name, isSelf, marginMeters }) => ({ pos, horseId, name, isSelf, marginMeters })), old);
    assert.equal(res.position, old.find((x) => x.isSelf).pos);
    assert.equal(res.arrivalPosition, res.position);
    assert.equal(res.selfDemoted, false);
    assert.deepEqual(res.demotions, []);
    assert.equal(res.featuredDemotion, null);
    assert.ok(res.rows.every((x) => !x.demoted && x.arrivalPos === x.pos));
    checked += 1;
  }
  assert.ok(checked >= 50, `${checked}`);
});

test("荒れた内の構え：NPCは鞍ごとに度胸で決まる・「攻める」の乱数とは別の種（npcRailStanceFor）", () => {
  const j = (id, courage) => ({ id, courage });
  const ctx = { horseId: "h1", raceKey: "r1" };
  assert.equal(npcRailStanceFor(j("a", 70), 10, "s", ctx), npcRailStanceFor(j("a", 70), 10, "s", ctx));
  const share = (jockey) => Array.from({ length: 800 }, (_, w) => npcRailStanceFor(jockey, w, "s", ctx)).filter((x) => x === "take").length / 800;
  for (let w = 0; w < 100; w += 1) assert.equal(npcRailStanceFor(j("z", 0), w, "s", ctx), "avoid");
  const low = share(j("m", 40));
  const high = share(j("m", 90));
  assert.ok(low < high, `${low} ${high}`);
  assert.ok(Math.abs(low - npcRailTakeProbability(40)) < 0.06 && Math.abs(high - npcRailTakeProbability(90)) < 0.06, `${low} ${high}`);
  assert.ok(Math.abs(npcRailTakeProbability(50) - RAIL_TAKE_K * 0.5) < 1e-9);
  // 騎手が渡らなければ度胸50
  assert.ok(Math.abs(share(null) - npcRailTakeProbability(50)) < 0.06);
  // 「攻める／攻めない」と同じ乱数を使っていない（度胸100・係数1なら2つの確率は同じ0.25と0.52で、同じ乱数なら攻める鞍は必ず突く鞍になる）
  const m = j("m", 99);
  let forceOnly = 0;
  for (let w = 0; w < 800; w += 1) {
    if (npcStanceFor(m, w, "s", { ...ctx, race: null }) === "force" && npcRailStanceFor(m, w, "s", ctx) === "avoid") forceOnly += 1;
  }
  assert.ok(forceOnly > 0, "攻める鞍が全部突く鞍になっている（同じ乱数を読んでいる）");
  assert.equal(PLAYER_DEFAULT_RAIL_STANCE, "avoid");
});

test("荒れた内の構え：runFieldRaceはプレイヤーの馬に既定avoid（ridersのrailStanceがあればそれ）・NPCに鞍の構えを渡し、今の計算の結果は変えない", () => {
  const horses = Array.from({ length: 12 }, (_, i) => generateHorse("rail-field", `rf-${i}`));
  const horseById = new Map(horses.map((h) => [h.id, h]));
  const jockeys = horses.map((h, i) => ({ id: `jockey-rf${i}`, courage: 40 + ((i * 13) % 60), aptitudes: {} }));
  const jockeyOfHorse = new Map(horses.map((h, i) => [h.id, jockeys[i]]));
  const seen = [];
  setRaceObserver(({ entries, sim }) => seen.push({ entries, sim }));
  try {
    for (const railStance of [undefined, "take"]) {
      const player = { id: "jockey-player", courage: 99, aptitudes: {} };
      runFieldRace({
        saveSeed: "rail-field", week: 7, year: 1994, raceKey: "rf", popularityKey: "rf",
        race: { courseId: "tokyo", distance: 1600, surface: "turf" }, field: horses,
        getJockey: (h) => jockeyOfHorse.get(h.id), riders: new Map([[horses[0].id, { jockey: player, ...(railStance ? { railStance } : {}) }]]),
        horseById, stableStrengthById: new Map(),
      });
      for (const e of seen.at(-1).entries) {
        if (e.isSelf) assert.equal(e.railStance, railStance ?? "avoid");
        else assert.equal(e.railStance, npcRailStanceFor(jockeyOfHorse.get(e.horse.id), 7, "rail-field", { horseId: e.horse.id, raceKey: "rf" }));
      }
    }
  } finally {
    setRaceObserver(null);
  }
  assert.equal(seen.length, 2, "落馬などでレースが走らなかった");
  // 今の計算（既定）は構えを読まない：プレイヤーの構えを替えても、構えを全部外しても同じ結果
  const [a, b] = seen.map((x) => x.sim);
  assert.deepEqual(a.finishTime, b.finishTime);
  const { timeScale: _t, ...input } = a.input;
  const bare = runRaceSim({ ...input, entries: input.entries.map(({ railStance: _r, ...e }) => e) });
  assert.deepEqual(bare.finishTime, a.finishTime);
  assert.deepEqual(bare.order, a.order);
});

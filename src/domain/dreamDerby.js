// 夢のダービー（ARCHITECTURE.md §11「導入（最初の3分）」）。
// 「夢の中でトップジョッキーとして日本ダービーに騎乗→ゴールすると夢から覚めて
// 競馬学校の卒業式」。勝つ。ただし選択によっては負ける（負けてもすぐ覚めて先へ進む）。
// 純ロジック（JSX無し。`data/`・`core/`・`sim/`・`domain/`の他ファイルだけに依存）。
//
// ⭐2026-09-06にレースsim（`src/sim/`）へ差し替えた。着順・着差・ゴールタイム・上がりは
// すべて`runRaceSim`が返す距離の時系列から出す（それ以前の線形換算の仮定数は削除した）。

import { generateHorse } from "./horse.js";
import { nextGrade } from "../data/grades.js";
import { streamRandom, RNG_STREAMS } from "../core/rng.js";
import { choicesFor, dreamSituationId } from "./judgmentCard.js";
import { deriveFavoredStrategy } from "./strategy.js";
import { horseStrengthScore } from "./raceOutcome.js";
import { TOTAL_DISTANCE, D_STRETCH_CARD, D_MID_CARD } from "../data/dreamDerbyCourse.js";
import { runRaceSim, resumeRaceSim, buildPlan, boxedAmong } from "../sim/index.js";
import { npcStanceFor } from "./stance.js";
import { DERBY_WINNERS, KENSHO_DERBY_WINNERS } from "../data/derbyWinners.js";
import { DERBY_HORSE_LOOKS } from "../data/derbyHorseLooks.js";
import { DERBY_HORSE_MARKINGS } from "../data/derbyHorseMarkings.js";
import { genesForCoat } from "./horseLooks.js";
import { DERBY_HORSE_ABILITIES } from "../data/derbyHorseAbilities.js";
import { displayJockeyName, displayTrainerName } from "../data/derbyPeopleNames.js";
import { FIXED_G1_WEEK } from "../data/jraMeetingSchedule.js";
import { turfReportFor } from "./turfReport.js";

export const DREAM_FIELD_SIZE = 18; // 実態どおり最大18頭（日本ダービー相当）
export const DREAM_HORSE_KEY = "dream-horse";
export const DREAM_RACE_KEY = "dream-derby";
/** 夢のダービーの週（暦の週。日本ダービー＝東京の連続開催の6週目）。芝の傷みは世界のレースと同じ規則で求める。 */
export const DREAM_DERBY_WEEK = FIXED_G1_WEEK["東京優駿"];
/** 夢のダービーの芝の馬場の情報（`domain/turfReport.js`。画面に見せる値とsimに渡す値は同じ）。 */
export function dreamDerbyTurfReport() {
  return turfReportFor({ courseId: "tokyo", surface: "turf", day: "sun" }, DREAM_DERBY_WEEK);
}

// ⭐夢の馬の補正（`devlog/wave04.md`§28-3の勝率の目安に合わせて計測で決めた値）。
// 強くしすぎると判断カードが飾りになり（何を選んでも勝つ）、弱くすると2回とも合わせても
// 勝てなくなる。⚠️変えたら必ず勝率を測り直すこと。
// ⚠️2026-09-07の記号8段→16段化で、元の「3段」を単純に据え置くと引き上げ幅が
// 3/7=42.9%→3/15=20%に半減し、夢の馬が弱くなってしまう。1段の重みが半分になった分だけ
// 段数を約2.14倍（15/7）して同じ引き上げ幅を保つ：3→6段（6/15=40%、元は3/7=42.9%）。
// ⚠️2026-09-08に6→7へ上げた（`devlog/wave05.md`§56）。道中の動きを作り直した結果、
// レースの結果が道中の位置だけで決まらなくなり、⭐**判断カードを型に合わせたときの1着率が
// 72.5%→60.0%に落ちた**（目安は7〜8割）。7段にすると70.8%／外したとき10.0%で目安の内側。
// ⚠️8段にすると記号7軸の62.9%がS+になり、seedごとの違いが消える（7段では49.6%）。
const BOOSTED_GRADE_STEPS = 7; // 記号能力を7段引き上げる（上限S+）
// ⭐2026-09-07：相手17頭の能力値は`data/derbyHorseAbilities.js`の実データに差し替えた
// （ウイニングポストの値を戦績で補正したもの。ユーザー確認済み・CLAUDE.md §17・
// `devlog/wave05.md`§47）。それ以前の`RIVAL_GRADE_STEPS`/`RIVAL_SPEED_MIN`/
// `RIVAL_STAMINA_MIN`（手続き的な底上げ）は不要になったため削除した。
// ⚠️2026-09-07に相手データの実装後に測り直した（`devlog/wave05.md`§48）。旧80は
// 「旧式でのディープインパクトと同値」で決めた値で、実データの相手（65〜92）に対しては
// 弱すぎた。「型に合わせる／外す」（devlog §28-3と同じ方法。持久力が18頭の中央値以上なら
// 前で運んで早く仕掛ける）で測ると、80では両方合わせて69.7%・両方外して14.3%。
// 85にすると74.3%／14.0%——目安（7〜8割／2〜3割）の上側にほぼ届く。
// ⚠️外したときの下限（14%前後）は80〜92のどの値でもほぼ動かず、目安の2〜3割までは
// 上げられなかった（相手が実データの強豪ぞろいになったため。`devlog/wave05.md`§48）。
const BOOSTED_SPEED_MIN = 85; // スピードの下限（0〜100スケール中）
// ⚠️スタミナの下限は低いままにする。ここを70に上げると夢の馬の持久力の幅が消え、
// **直線で早く仕掛けるか待つかの正解が全seedで同じ**になり、判断カードが一択に潰れる（実測）。
const BOOSTED_STAMINA_MIN = 60;

// 画面に出す勝ちタイムの安全網。⚠️**普段は働かない**——タイムを決めるのは
// `sim/raceSim.js`の基準速度のほう。⚠️2026-09-16まで141.0〜148.0秒で、実測すると
// 120通り中35通りが上限に当たっていた（＝2:28.0という同じ値が出ていた）。
// 今のsimの実測は最速2:25.8〜最遅2:28.6（同120通り）なので、その外側に置き直した。
const GOAL_TIME_MIN = 140.0; // 2:20.0
const GOAL_TIME_MAX = 151.0; // 2:31.0

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** 秒数→"2:24.0"表記（結果掲示板のゴールタイム表示用）。 */
function formatGoalTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/**
 * 夢の中の馬を生成する。⭐架空馬で、後にプレイヤーの主戦馬の父になる
 * （配合が実装されるまで意味を持たない。IDだけ残しておけば後の弾で回収できる）。
 * 「トップジョッキーとして乗る」体験に合わせ、能力を強めに補正する。
 * 自己完結の純関数。
 */
export function generateDreamHorse(saveSeed) {
  const base = generateHorse(saveSeed, DREAM_HORSE_KEY);
  const rand01 = streamRandom(saveSeed, RNG_STREAMS.GENERATION, "dream-horse-bias");
  const boostedAbilities = { ...base.abilities };
  boostedAbilities.speed = Math.round(BOOSTED_SPEED_MIN + rand01() * (100 - BOOSTED_SPEED_MIN));
  boostedAbilities.stamina = Math.round(BOOSTED_STAMINA_MIN + rand01() * (100 - BOOSTED_STAMINA_MIN));
  for (const key of ["sharpness", "grit", "flexibility", "wisdom", "health", "power", "mentalStrength"]) {
    let grade = base.abilities[key];
    for (let i = 0; i < BOOSTED_GRADE_STEPS; i += 1) grade = nextGrade(grade);
    boostedAbilities[key] = grade;
  }
  return { ...base, abilities: boostedAbilities };
}

/**
 * 夢の相手馬17頭ぶんの元データ（`data/derbyWinners.js`の行）を決める。自己完結の純関数。
 * ⭐ユーザー決定：JRA顕彰馬9頭は毎回固定＋残り8頭は保存データ（`saveSeed`）ごとに抽選。
 * ⚠️抽選では「騎手が既に選ばれた馬（顕彰馬9頭を含む）と重ならない」ことだけを条件にする
 * （同じ騎手の馬は引かない。騎手の差し替えはしない）。
 * ⚠️武豊のように顕彰馬の騎手と重なる馬（例：スペシャルウィーク等5頭）は、この条件により
 * 原理的に一度も引かれない（devlog計測で確認済み）。
 * @param {number|string} saveSeed
 * @returns {import("../data/derbyWinners.js").DerbyWinnerRecord[]} 17件（顕彰馬9件＋抽選8件）
 */
export function pickDreamRivalRecords(saveSeed) {
  const recordByHorseName = new Map(DERBY_WINNERS.map((r) => [r.horse, r]));
  const kenshoRecords = KENSHO_DERBY_WINNERS.map((horseName) => recordByHorseName.get(horseName));
  const usedJockeys = new Set(kenshoRecords.map((r) => r.jockey));
  const kenshoHorseNames = new Set(KENSHO_DERBY_WINNERS);
  const candidates = DERBY_WINNERS.filter((r) => !kenshoHorseNames.has(r.horse));

  const picked = [];
  const RIVAL_DRAW_COUNT = 8;
  for (let i = 0; i < RIVAL_DRAW_COUNT; i += 1) {
    const available = candidates.filter((r) => !usedJockeys.has(r.jockey) && !picked.includes(r));
    // ⚠️起きないはずだが（候補34頭に対し8頭しか引かないため枯渇しない）、万一available.length===0
    // なら引けた分で止める（設計どおり。17頭に満たない場合が起き得る）。
    if (available.length === 0) break;
    const rand01 = streamRandom(saveSeed, RNG_STREAMS.GENERATION, "dream-rivals-pick", i);
    const chosen = available[Math.floor(rand01() * available.length) % available.length];
    picked.push(chosen);
    usedJockeys.add(chosen.jockey);
  }
  return [...kenshoRecords, ...picked];
}

/**
 * 夢の中の相手馬17頭を生成する。⚠️2026-09-06に手続き的な仮名生成から、史実の日本ダービー
 * 優勝馬（実名）へ差し替えた（顕彰馬9頭固定＋残り8頭抽選、`pickDreamRivalRecords`）。
 * ⭐2026-09-07：能力値は`data/derbyHorseAbilities.js`の実データ（ウイニングポストの値を
 * 戦績で補正したもの）に差し替えた。ユーザー確認済み（CLAUDE.md §17）。
 * 名前は実名、騎手・調教師名は実名の人物なので`derbyPeopleNames.js`のもじり変換を
 * 経由した表示名に差し替える。
 * @param {number|string} saveSeed
 * @returns {object[]} 17頭（`generateHorse`の形＋`jockeyName`/`trainerName`/`derbyYear`）
 */
export function generateDreamRivals(saveSeed) {
  const records = pickDreamRivalRecords(saveSeed);
  return records.map((record, i) => {
    const base = generateHorse(saveSeed, `dream-rival-${i}`);
    const real = DERBY_HORSE_ABILITIES[record.horse];
    // ⚠️`data/derbyHorseAbilities.js`は`data/derbyWinners.js`の51頭全員を必ず含む
    // （名前キーの一致は`tools/check-historical.mjs`の検査対象外。作成時に突き合わせ済み）。
    const abilities = {
      speed: real.speed,
      stamina: real.stamina,
      sharpness: real.sharpness,
      grit: real.grit,
      flexibility: real.flexibility,
      wisdom: real.wisdom,
      health: real.health,
      power: real.power,
      mentalStrength: real.mentalStrength,
    };
    // ⭐毛色は史実どおり（`derbyHorseLooks.js`）。遺伝子はその毛色に合わせる（別の乱数列＝他の値は動かない）。
    // 模様は3頭だけ史実を手で変換した表（`derbyHorseMarkings.js`）。残りは生成のまま。
    const looks = DERBY_HORSE_LOOKS[record.horse];
    const coatGenes = genesForCoat(looks.coat, streamRandom(saveSeed, RNG_STREAMS.GENERATION, "dream-rival-coat", i));
    const realMarkings = DERBY_HORSE_MARKINGS[record.horse];
    return {
      ...base,
      abilities,
      coat: looks.coat,
      coatGenes,
      ...(realMarkings ? { markings: { face: realMarkings.face, legs: [...realMarkings.legs] } } : {}),
      name: record.horse,
      // ⭐実際に使っていた脚質。`startDreamDerbySim`がこれを最優先で読む（2026-09-08・
      // `devlog/wave05.md`§56）。⚠️能力値から導く`deriveFavoredStrategy`は架空馬用で、
      // 実在51頭に当てても的中64.7%にしかならない。持っているデータを使う。
      legStyle: real.legStyle,
      jockeyName: displayJockeyName(record.jockey),
      trainerName: displayTrainerName(record.trainer),
      derbyYear: record.year,
    };
  });
}

/**
 * 18頭に馬番（枠順）を割り当てる。saveSeedから独立したRNGストリームでシャッフルする
 * （実データの生成名をアルファベット順に並べると不自然に見えるため、モックの簡易実装
 * ＝名前のアルファベット順は使わない）。自己完結の純関数。
 * @param {number|string} saveSeed
 * @param {object} dreamHorse - `generateDreamHorse`が返した馬
 * @param {object[]} rivals - `generateDreamRivals`が返した17頭
 * @returns {{ num: number, name: string, isSelf: boolean, horse: object, popularity: number,
 *   jockeyName: string|null, trainerName: string|null }[]} 馬番昇順
 *   ⚠️`jockeyName`/`trainerName`は相手馬（`rivals`）だけが持つ値をそのまま素通しする
 *   （もじり変換済み。実名ではない）。自分の馬（`isSelf: true`）はどちらも`null`。
 */
export function assignPostPositions(saveSeed, dreamHorse, rivals) {
  const rand01 = streamRandom(saveSeed, RNG_STREAMS.GENERATION, DREAM_HORSE_KEY, "post-position");
  const pool = [
    { horse: dreamHorse, isSelf: true },
    ...rivals.map((horse) => ({ horse, isSelf: false })),
  ];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand01() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // 人気：自分の馬を1番人気に固定し、それ以外は馬の強さ（`horseStrengthScore`。判断カード
  // 未選択なので択のボーナスは乗らない）の順で2番人気から並べる（2026-09-09にユーザー決定・
  // `devlog/wave06.md`§65）。
  const popularityByHorse = new Map();
  pool
    .filter((p) => !p.isSelf)
    .slice()
    .sort((a, b) => horseStrengthScore(b.horse) - horseStrengthScore(a.horse))
    .forEach((p, i) => popularityByHorse.set(p.horse, i + 2));

  return pool.map((p, i) => ({
    num: i + 1,
    name: p.horse.name,
    age: 3, // ダービーは3歳限定。絵の芦毛の白さ・体つきに使う（馬に生年が無いので出走表の側で持つ）
    isSelf: p.isSelf,
    horse: p.horse,
    popularity: p.isSelf ? 1 : popularityByHorse.get(p.horse),
    jockeyName: p.horse.jockeyName ?? null,
    trainerName: p.horse.trainerName ?? null,
  }));
}

/**
 * 発走時のレースsimを1本走らせる（既定の作戦＝全馬が自分の得意脚質、プレイヤーはカード未選択）。
 * 判断カードを選んだ瞬間に`forkDreamDerbySim`でその時刻から先を計算し直す。
 * @param {number|string} saveSeed
 * @param {{num:number,horse:object,isSelf:boolean}[]} entries - `assignPostPositions`の出力
 * @param {{ engine?: "v1"|"v2" }} [opts] - レースの計算の種類（`sim/index.js`の切り替え口）。渡さなければ今の既定（`SIM_ENGINE`）。
 *   ⭐試しの版だけが"v2"を渡す（`screens/dreamDerbyEngine.js`・`__PLAYTEST__`。`arch/race-sim-v2-tuning.md`§10-2 段3）。
 * @returns {object} `runRaceSim`の戻り値
 */
export function startDreamDerbySim(saveSeed, entries, opts = {}) {
  const v2 = opts.engine === "v2";
  const selfNum = entries.find((e) => e.isSelf).num;
  // ⭐史実馬は実際に使っていた脚質（`legStyle`）を使い、無い馬（＝夢の馬）だけ能力値から導く。
  const plan = buildPlan(entries, (e) => e.horse.legStyle ?? deriveFavoredStrategy(e.horse), selfNum);
  // ⭐プレイヤーの馬の択は画面のカードで選ぶ（simの規則では選ばない）。NPC17頭は同じ節目で同じ4択から規則で選ぶ
  // （段3・`devlog/wave17.md`§4・§5。夢の馬は今の強さのまま）。
  plan.manualSelf = true;
  return runRaceSim({
    ...(opts.engine ? { engine: opts.engine } : {}),
    seed: saveSeed,
    raceKey: DREAM_RACE_KEY,
    distance: TOTAL_DISTANCE,
    // ⭐東京芝2400m（Aコース）のコーナーと幅員（`data/raceCourseShapes.js`）。柵を外へ動かした日も形はAのまま（`todo/shelf.md`#184）。
    courseId: "tokyo",
    // ⭐芝の傷み（2回東京12日目＝東京の22週の日曜）。世界のレースと同じ規則（柵の位置と傷み。`devlog/wave20.md`§15）。
    // ⚠️v2では傷み0（決定「夢のダービーは傷み0」・`devlog/wave21.md`§3・`arch/race-sim-v2-judgment.md`§5-5）。今の計算は段8で切り替えるまで変えない。
    turfWearBands: v2 ? [] : dreamDerbyTurfReport().wearBands,
    // ⭐相手馬の構え（6-2a）：世界のNPCと同じ`npcStanceFor`（騎手が渡らないので度胸50・馬idで引く）。
    // プレイヤーの馬は構えを持たない（包まれたら画面の3択のカード）。
    entries: entries.map((e) => (e.isSelf ? e : { ...e, stance: npcStanceFor(null, DREAM_RACE_KEY, saveSeed, { horseId: e.horse.id, raceKey: DREAM_RACE_KEY, race: { grade: "g1" }, popularity: e.popularity }) })),
    plan,
    // ⚠️**適性の係数を切っている（一時的）**。史実のダービー馬51頭は芝ダ適性が
    // `generateHorse`のランダム生成のままで、シンボリルドルフが「芝×」になるなど
    // 実際と食い違う（2026-09-16に実測で発見・`devlog/wave08.md`§4）。
    // ⭐史実馬の適性はCLAUDE.md §17によりユーザーの確認を通してから入れる。
    // それまで夢のダービーは、調整済みの1着率（`devlog/wave05.md`§57）を保つために切る。
    aptitudeFactors: false,
    // ⚠️**基準速度の倍率も出走馬から計算させない**（2026-09-16）。
    // 普段のレースは「出走馬の平均能力」で勝ちタイムを決めるが、その式は架空馬の分布
    // （平均0.48・重賞0.52）で較正してある。史実のダービー馬18頭は平均0.75で、
    // そのまま当てると倍率1.10＝2分18秒8になり、実際の日本ダービーの最速記録より
    // 1.8秒速い値が出た（実測）。⭐史実馬の能力値は架空馬と別の物差しなので、
    // ここは1.00＝「史実の重賞の基準タイムで走る」に固定する。`devlog/wave08.md`§6。
    fieldFactor: 1,
  });
}

/**
 * 選んだ択のタグ（`data/judgmentSituations.js`の`forward`/`early`/`effect`）を取り出す。
 * @param {string} situationId
 * @param {string} choiceId
 */
export function choiceTagsOf(situationId, choiceId) {
  const choice = choicesFor(situationId).find((c) => c.id === choiceId);
  return {
    forward: !!choice?.forward,
    early: !!choice?.early,
    effect: choice?.effect ?? 0,
    // ⭐択の横の動き（`sim/raceSim.js`の横の意図。段3）。
    lane: choice?.lane ?? null,
    // ⭐道中の択は`aggression`をそのまま渡す（`sim/raceSim.js`の`midAggressionOf`が読む）。
    ...(typeof choice?.aggression === "number" ? { aggression: choice.aggression } : {}),
  };
}

/**
 * ⭐直線のカードの状況キー（6-1）：自分の馬がその時刻に包まれていれば"boxed"（3択）、そうでなければ位置の4択の組。
 * 包まれたかの判定はsimの中のNPCと同じ`boxedAmong`（`sim/raceSim.js`）。画面と計測の道具が使う。
 * @param {object} sim - `runRaceSim`の戻り値
 * @param {{num:number,isSelf:boolean}[]} entries
 * @param {number} t - 画面の時計の秒数
 * @param {"lead"|"front"|"mid"|"rear"} band - その時刻の位置の区分（`positionBandOf`）
 */
export function dreamStretchSituationAt(sim, entries, t, band) {
  const self = entries.find((e) => e.isSelf);
  const others = entries
    .filter((e) => !e.isSelf)
    .map((e) => ({ d: sim.distanceOf(e.num, t), x: sim.lateralOf(e.num, t) }));
  if (boxedAmong(sim.distanceOf(self.num, t), sim.lateralOf(self.num, t), others)) return "boxed";
  return dreamSituationId("stretch", band);
}

/**
 * 判断カードの選択を反映して`tFork`以降を計算し直す。⚠️`tFork`以前の数値は変わらない
 * （それまでに画面へ見せた隊列と矛盾させないため）。
 * @param {object} sim - `startDreamDerbySim`または前回の`forkDreamDerbySim`の戻り値
 * @param {number} tFork - 選んだ時刻(秒)
 * @param {"mid"|"stretch"} phase
 * @param {string} situationId
 * @param {string} choiceId
 */
export function forkDreamDerbySim(sim, tFork, phase, situationId, choiceId) {
  return resumeRaceSim(sim, tFork, { phase, ...choiceTagsOf(situationId, choiceId) });
}

/**
 * simの結果を結果掲示板が使う形にまとめる。⚠️戻り値の形は差し替え前と同じ＋降着の欄
 * （`screens/dreamDerbyEngine.js`のdoFinishと`screens/DreamDerbyScreen.jsx`が読む）。
 * ⭐6-3b（2026-11-30・`devlog/wave19.md`§8）：表・`position`・`won`は**確定の着順**（`sim.officialOrder`。降着を反映）。
 * 降着が無いレースでは`officialOrder`が`order`と同じ並びなので、既存の値は変わらない。
 * 着差（`marginMeters`）は確定の順で「前の馬との差」：降着した馬の行は`null`（表は「降着」と書く・`demoted: true`）。
 * それ以外の行は、入線の順で自分より前・確定の順でも前にいる馬のうち一番近い馬との差
 * ＝間にいた降着馬ぶんの入線の差を足し合わせたもの（`sim.marginMeters`は入線の順の前の馬との差）。
 * @param {object} sim - `runRaceSim`の戻り値
 * @param {{num:number,horse:object,isSelf:boolean,name:string}[]} entries
 * @returns {{
 *   fieldSize: number, position: number, won: boolean, marginMeters: (number|null),
 *   arrivalPosition: number, selfDemoted: boolean,
 *   demotions: { num: number, name: string, victimNum: number, victimName: string, arrivalPosition: number, officialPosition: number,
 *     isSelfOffender: boolean, isSelfVictim: boolean }[],
 *   featuredDemotion: (object|null),
 *   goalTimeSeconds: number, goalTimeLabel: string, last3F: string, last4F: string,
 *   rows: { pos: number, arrivalPos: number, demoted: boolean, horseId: string, name: string, isSelf: boolean, marginMeters: (number|null) }[]
 * }}
 */
export function dreamDerbyResult(sim, entries) {
  const arrivalPos = new Map(sim.order.map((idx, k) => [idx, k + 1]));
  const officialOrder = sim.officialOrder ?? sim.order;
  const officialPos = new Map(officialOrder.map((idx, k) => [idx, k + 1]));
  const idxOfNum = new Map(entries.map((e, i) => [e.num, i]));
  // 降着（`sim.fouls`のkind:"demotion"）。⚠️被害馬より前に入線した加害馬だけが実際に降着する（`sim/demotion.js`）ので、
  // 確定の着順が入線の順位より後ろになった馬だけを数える。
  const demotions = (sim.fouls ?? [])
    .filter((f) => f.kind === "demotion")
    .map((f) => ({ f, off: idxOfNum.get(f.num), vic: idxOfNum.get(f.victimNum) }))
    .filter(({ off }) => off != null && officialPos.get(off) > arrivalPos.get(off))
    .map(({ f, off, vic }) => ({
      num: f.num,
      name: entries[off].name,
      victimNum: f.victimNum,
      victimName: entries[vic].name,
      arrivalPosition: f.arrivalPosition,
      officialPosition: f.officialPosition,
      isSelfOffender: entries[off].isSelf,
      isSelfVictim: entries[vic].isSelf,
    }));
  const demotedIdx = new Set(demotions.map((d) => idxOfNum.get(d.num)));
  // 入線の順での「前の馬との差」を、確定の順の「前の馬との差」へ直す。
  const marginOf = (idx) => {
    const myArr = arrivalPos.get(idx);
    const myOff = officialPos.get(idx);
    let prevArr = 0;
    for (const [other, arr] of arrivalPos) {
      if (arr < myArr && officialPos.get(other) < myOff && arr > prevArr) prevArr = arr;
    }
    if (prevArr === 0) return 0;
    let sum = 0;
    for (let k = prevArr + 1; k <= myArr; k += 1) sum += sim.marginMeters[sim.order[k - 1]];
    return sum;
  };
  const rows = officialOrder.map((idx, i) => ({
    pos: i + 1,
    arrivalPos: arrivalPos.get(idx),
    demoted: demotedIdx.has(idx),
    horseId: entries[idx].horse.id,
    name: entries[idx].name,
    isSelf: entries[idx].isSelf,
    marginMeters: demotedIdx.has(idx) ? null : marginOf(idx),
  }));
  const selfRow = rows.find((r) => r.isSelf);
  const goalTimeSeconds = clamp(sim.winnerTime, GOAL_TIME_MIN, GOAL_TIME_MAX);
  // ⭐実況で言う降着は1件だけ：自分が降着 → 自分が被害 → それ以外は入線の順位が一番前のもの。
  const featuredDemotion =
    demotions.find((d) => d.isSelfOffender) ??
    demotions.find((d) => d.isSelfVictim) ??
    demotions.slice().sort((a, b) => a.arrivalPosition - b.arrivalPosition)[0] ??
    null;
  return {
    fieldSize: entries.length,
    position: selfRow.pos,
    won: selfRow.pos === 1,
    marginMeters: selfRow.marginMeters,
    arrivalPosition: selfRow.arrivalPos,
    selfDemoted: selfRow.demoted,
    demotions,
    featuredDemotion,
    goalTimeSeconds,
    goalTimeLabel: formatGoalTime(goalTimeSeconds),
    last3F: sim.last3F.toFixed(1),
    last4F: sim.last4F.toFixed(1),
    rows,
  };
}

/**
 * 夢のダービーを頭から最後まで走らせる（画面を通さない一括版。計測とテストで使う）。
 * 画面（`screens/dreamDerbyEngine.js`）は`startDreamDerbySim`→`forkDreamDerbySim`→
 * `dreamDerbyResult`の3段に分けて呼ぶ。
 * @param {number|string} saveSeed
 * @param {object} dreamHorse - `generateDreamHorse`が返した馬
 * @param {object[]} rivals - `generateDreamRivals`が返した17頭
 * @param {{ midRace: string, midSituationId: string, stretch: string, stretchSituationId: string }} choiceIds
 */
export function runDreamDerbyRace(saveSeed, dreamHorse, rivals, choiceIds) {
  const entries = assignPostPositions(saveSeed, dreamHorse, rivals);
  const selfNum = entries.find((e) => e.isSelf).num;
  let sim = startDreamDerbySim(saveSeed, entries);
  if (choiceIds?.midSituationId && choiceIds?.midRace) {
    const tMid = sim.timeAtDistanceOf(selfNum, D_MID_CARD) ?? 0;
    sim = forkDreamDerbySim(sim, tMid, "mid", choiceIds.midSituationId, choiceIds.midRace);
  }
  if (choiceIds?.stretchSituationId && choiceIds?.stretch) {
    const tStr = sim.timeAtDistanceOf(selfNum, D_STRETCH_CARD) ?? 0;
    sim = forkDreamDerbySim(sim, tStr, "stretch", choiceIds.stretchSituationId, choiceIds.stretch);
  }
  return { ...dreamDerbyResult(sim, entries), sim, entries };
}

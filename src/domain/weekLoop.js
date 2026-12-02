// 週の進行の主ループ（ARCHITECTURE.md §2「週の流れ」）。
// 月曜の依頼一覧→（平日行動は呼び出し側/UIが扱う）→金曜の確定→仮sim→結果処理を
// 1回の呼び出しで進める合成レイヤー。純ロジック（JSX無し。`domain/`の他ファイルを
// 組み合わせる）。
//
// ⚠️「仮」の位置づけ：レース文脈・着順は仮sim（`raceOutcome.js`）に依存する。
// コース選択・脚質宣言は本来プレイヤーの判断だが、ここでは`options`で差し込み関数を
// 渡せるようにし、渡されなければ既定の振る舞い（最有力コース・得意脚質どおり）を使う
// ——UIが無くてもヘッドレスに週を進められるようにするため（⑥計測ツールの土台）。

import { generateWeeklyRequests, RIDABLE_SLOTS_PER_WEEK, horsesDueThisWeek } from "./weeklyRequests.js";
import { WEEKS_PER_YEAR, weekOfYear } from "../data/calendar.js";
import { buildYearIndex } from "./weeklyCard.js";
import { replanStaleHorses, ROTATION_SEARCH_WEEKS } from "./rotation.js";
import { courseIdsAvailable, confirmMounts } from "./fridayConfirmation.js";
import { declareStrategy, deriveFavoredStrategy } from "./strategy.js";
import { processMountResult } from "./weekResults.js";
import { applyWeeklyFatigue, crossedDangerThreshold, fatiguePenaltyFactor } from "./fatigue.js";
import { advanceInjuryByWeek, isSidelined } from "./fall.js";
import { runNpcWeeklyRaces } from "./npcWeeklyRace.js";
import { runNpcGradedRaces } from "./npcGradedRace.js";
import { planWeekWithBookings } from "./weekBooking.js";
import { concentrationAlphaForYear } from "../data/jockeyConcentration.js";
import { computeStableStrengthById } from "./popularity.js";
import {
  assignStablePrimaryJockeys,
  assignHorsePrimaryJockeys,
  jockeyIdForHorse,
} from "./jockeyAssignment.js";
import { isMainMount, loseMainMountToRival } from "./mainMount.js";
import { prepareWeek } from "./weekPrepare.js";
import { trustFor, adjustTrust, withPlayerDefaults } from "./player.js";
import { streamRandom, RNG_STREAMS } from "../core/rng.js";
import { DAY } from "../data/weekDays.js";
import {
  fatigueDangerNotification,
  lostMainMountNotification,
  newRequestNotification,
  bigTrustChangeNotification,
} from "./notifications.js";
import { applyRideExperience } from "./aptitudeGrowth.js";
import { applyRideToRecord } from "./playerRecord.js";
import { isCareerOver, lastYearOf } from "./careerEnd.js";
import { checkRankPromotions } from "./jockeyRank.js";
import {
  recordJockeyWins,
  maxNpcWinsInYear,
  countWinnerJockeys,
  countJockeyRideStats,
  recordJockeyRideStats,
} from "./npcJockeyWins.js";
import { buildGradedLogRows, appendGradedLog } from "./yearGradedLog.js";
import { buildWeeklyCard } from "./weeklyCard.js";
import { buildYearEndSummary, buildRetiredHorses } from "./yearEnd.js";
import { buildBanzuke } from "../view/banzukeView.js";
import { processYearBoundary } from "./yearBoundary.js";
import { distanceBandOf } from "../data/aptitudeCategories.js";
import { requestDisplayOrder } from "../view/weekOffersView.js";
import { applyWeekSanctions, suspendedJockeyIds, raceOrderFromCard, SANCTION } from "./discipline.js";
import { playerStanceFor } from "./stance.js";

// 主戦の座を持つが今週乗らなかった馬に、他騎手が勝つ確率（暫定。仮simの平均勝率
// （約1/12＝8.3%）に近い値を置く。ARCHITECTURE.md §15の数値の一つとして実測して調整する）。
export const RIVAL_WIN_PROBABILITY = 0.08;

// ⚠️⚠️**断るコスト**（2026-09-16のユーザー決定・`devlog/wave09.md`§1④）：
// 主戦を張っている馬の依頼を断ったときだけ、その厩舎の信頼が下がる。それ以外の依頼は
// 断っても下がらない——週6件で3件しか乗れず毎週3件は必ず断るので、全件で下げると
// 信頼が一方的に減り続けてしまう（実測`devlog/wave09.md`§3）。
// ⚠️値に根拠は無い（暫定）。`domain/weekResults.js`の`RIDE_TRAINER_TRUST_GAIN`(1)・
// `WIN_TRAINER_TRUST_GAIN`(3)の間に置いた——「乗るだけ」より重く「勝つ」より軽い罰。
export const DECLINE_MAIN_MOUNT_TRUST_LOSS = 2;

/**
 * ⭐既定の競馬場選び（`options.chooseCourse`を渡さないヘッドレス実行での既定動作。
 * `domain/bootstrap.js`のような、プレイヤー無しの実行では使わない——`advanceWeek`
 * 自体を呼ばないため）。土曜・日曜それぞれで、その日の依頼の質の合計が一番高い
 * 競馬場を選ぶ。⚠️「一番有力な場へ行く」という素朴な既定値で、根拠は無い。
 * @param {{ sat: string[], sun: string[] }} coursesByDay
 * @param {{day:string, courseId:string, quality:number}[]} requests
 * @returns {{ sat: string|null, sun: string|null }}
 */
function defaultChooseCourse(coursesByDay, requests) {
  const pickBestCourse = (day, courseIds) => {
    if (courseIds.length === 0) return null;
    let best = null;
    let bestQuality = -Infinity;
    for (const courseId of courseIds) {
      const total = requests
        .filter((r) => r.day === day && r.courseId === courseId)
        .reduce((sum, r) => sum + r.quality, 0);
      if (total > bestQuality) {
        bestQuality = total;
        best = courseId;
      }
    }
    return best;
  };
  return {
    [DAY.SAT]: pickBestCourse(DAY.SAT, coursesByDay[DAY.SAT]),
    [DAY.SUN]: pickBestCourse(DAY.SUN, coursesByDay[DAY.SUN]),
  };
}

/**
 * 週を1つ進める。
 * @param {number|string} saveSeed
 * @param {{ stables: object[], owners: object[], horses: object[], npcJockeys: object[] }} roster
 * @param {object} player
 * @param {{
 *   previousRequestHorseIds?: Set<string>,
 *   chooseCourse?: (coursesByDay: {sat:string[], sun:string[]}, requests: object[]) =>
 *     {sat: string|null, sun: string|null},
 *   chooseMounts?: (candidates: object[], maxSlots: number) => object[],
 *   chooseStrategy?: (mount: object, horse: object) => string,
 *   maxMounts?: number,
 *   jockeyConcentration?: number,
 *   onJockeyBooking?: (info: object) => void,
 * }} [options] - `jockeyConcentration`＝NPC騎手の騎乗が腕に集まる強さα（渡さなければ
 *   `data/jockeyConcentration.js`のその年の値。計測用に外から上書きできる）。
 *   `onJockeyBooking`＝その週の騎乗の割り当てを受け取る計測用の口（画面は使わない）
 * @returns {{ roster: object, player: object, notifications: object[], requestHorseIds: Set<string>,
 *   rides: object[], growth: { aptitudeChanges: {key:string, from:string, to:string}[],
 *   rankChange: {from:string, to:string, week:number}|null } }} `rides`はこの週にプレイヤーが
 *   乗った鞍の結果（`weekResults.js`の`ride`を並べたもの。土日で複数あり得るため配列。
 *   落馬した鞍は`fell: true`で`position`等が`null`）。`growth`は⚠️2026-09-27追加
 *   （ARCHITECTURE.md §4「適性の成長」・§8「騎手ランク」・`devlog/wave12.md`§9）——
 *   画面ではまだ使わない。
 *   ⭐2026-10-12追加（`TODO.md` #122）：`retiredMainMounts`＝この週で年が替わるとき、年の区切りの
 *   処理（`domain/yearBoundary.js`）で引退した、プレイヤーの主戦の馬（`[{horseId, horseName}]`。
 *   それ以外の週は`[]`。データだけで、画面はまだ使わない）。`weekEndHorses`＝年の区切りで馬が
 *   名簿から抜ける**前**の、その週の終わりの馬（年が替わらない週は`roster.horses`と同じ配列）。
 *   週の結果画面が最終週の重賞の勝ち馬を引くために使う（引退で名簿から消えても見せられるように）。
 *   `yearBoundary`＝年の区切りの`stats`（それ以外の週は`null`。計測用）。
 *   ⭐第13弾：`yearEnd`＝年の最終週（`week % 52 === 0`）だけ`{ year, careerEnd, summary, retired }`（`careerEnd`＝最後のキャリア年か）（それ以外は`null`）。
 *   `summary`＝年末のまとめ①（`domain/yearEnd.js`の`buildYearEndSummary`）・`retired`＝引退した馬②
 *   （`buildRetiredHorses`・空なら画面を出さない）。同じ値を`roster.lastYearEnd`にも置く（セーブから見直せる）。
 *   ⭐第13弾：`leftForLocal`＝この週の初めに、未勝利のまま3歳の9月7日を迎えて中央を去った
 *   （地方へ移った扱い）プレイヤーの主戦の馬（`[{horseId, horseName}]`。居なければ`[]`。
 *   データだけで、画面はまだ使わない）
 */
export function advanceWeek(saveSeed, roster, player, options = {}) {
  // ⭐キャリアの最後の年を過ぎたあとは進めない（`domain/careerEnd.js`・ARCHITECTURE.md §1）。
  if (isCareerOver(player)) throw new Error("キャリアは終わっています（最後の年を過ぎて週は進められません）");
  const week = player.currentWeek;
  // ⚠️古いセーブ対策（`record`・騎手の`aptitudeXp`等を持たないまま読み込まれても動くように、
  // 毎週の入口で既定値を補う。CLAUDE.md §4「古いセーブでも動くこと」・`devlog/wave12.md`§9）。
  player = withPlayerDefaults(player);
  // ⭐第13弾：週の初めにクラスを収得賞金・馬齢・時期で決め直し、未勝利のまま3歳の9月7日を
  // 迎えた馬を中央から外す（`domain/weekPrepare.js`。週の画面も同じ関数を呼んで同じ名簿から依頼を作る）。
  // 依頼の一覧より前に行う——外れた馬には依頼が来ない。プレイヤーの主戦だった馬は`leftForLocal`として返す。
  // 年の最後の週に「引退した馬」の画面へ載せるため、その年に地方へ移った主戦の馬は
  // `player.leftForLocalThisYear`へ年の終わりまで貯める（年末に空へ戻す）。
  const prepared = prepareWeek(roster, player);
  roster = prepared.roster;
  player = prepared.player;
  const leftForLocal = prepared.leftForLocal;
  const notifications = [];
  const horsesById = new Map(roster.horses.map((h) => [h.id, h]));
  // ⭐本物のsimは騎手の適性も見る（`devlog/wave08.md`§2）。相手馬にも必ず騎手を乗せる
  // ——プレイヤーの鞍だけ騎手が乗ると、プレイヤーの適性の良し悪しが一方的な下駄になる。
  const jockeyById = new Map(roster.npcJockeys.map((j) => [j.id, j]));
  const stableJockeys = assignStablePrimaryJockeys(roster.stables, roster.npcJockeys);
  const alpha = options.jockeyConcentration ?? concentrationAlphaForYear(player.currentYear);
  // ⭐人気の材料「厩舎の強さ」（`domain/popularity.js`）は、この週の全レース（プレイヤーの
  // 鞍・NPC重賞・NPC一般競走）で共通して使い回す——厩舎×全馬の集計をレースごとに
  // 繰り返さないため、週に1回だけここで作る（2026-09-22のユーザー決定・`TODO.md` #109）。
  const stableById = new Map(roster.stables.map((s) => [s.id, s]));
  const stableStrengthById = computeStableStrengthById(roster.horses, stableById);

  // 月曜：依頼一覧
  const requests = generateWeeklyRequests(saveSeed, week, roster, player);
  const requestHorseIds = new Set(requests.map((r) => r.horseId));
  if (options.previousRequestHorseIds) {
    for (const horseId of requestHorseIds) {
      if (!options.previousRequestHorseIds.has(horseId)) {
        const horse = horsesById.get(horseId);
        notifications.push(newRequestNotification(horseId, horse?.stableId));
      }
    }
  }

  // 金曜：土曜・日曜それぞれの競馬場→鞍→脚質の確定（依頼は既に週の番組表からレースが
  // 結びついている＝競馬場・馬場・距離・クラスは`weeklyRequests.js`が付けた値をそのまま
  // 使う）。⭐**1日1場**（2026-09-16のユーザー決定）——土曜・日曜で別々の競馬場へ行ける。
  const coursesByDay = courseIdsAvailable(requests);
  const courseByDay = options.chooseCourse
    ? options.chooseCourse(coursesByDay, requests)
    : defaultChooseCourse(coursesByDay, requests);
  const maxMounts = options.maxMounts ?? RIDABLE_SLOTS_PER_WEEK;
  const confirmedRaw = confirmMounts(requests, courseByDay, maxMounts, options.chooseMounts);
  const mounts = confirmedRaw
    .filter((m) => !isSidelined(horsesById.get(m.horseId))) // 離脱中は乗れない
    .map((m) => {
      const horse = horsesById.get(m.horseId);
      const strategyId = options.chooseStrategy
        ? options.chooseStrategy(m, horse)
        : deriveFavoredStrategy(horse);
      return declareStrategy(m, strategyId);
    });

  // ⭐騎乗の割り当て（`domain/jockeyBooking.js`・`devlog/wave12.md`§15）：週の最初に、今週の全レースの
  // 出走馬へ日ごとにまとめて騎手を決める。⭐**プレイヤーが乗るレースも他のレースと同じ出走枠**
  // （`domain/weekFields.js`）で、プレイヤーが乗る馬は騎手がプレイヤー自身（`riders`）なので
  // NPC騎手の割り当てから外すだけ。出走枠はここで決めたものをそのまま走らせる側へ渡す。
  const riddenThisWeek = new Set(mounts.map((m) => m.horseId));
  const riders = new Map(
    mounts.map((m) => [
      m.horseId,
      {
        jockey: player.jockey,
        jockeyPenalty: fatiguePenaltyFactor(player.fatigue), // 疲労が奪う「騎手の能力」
        strategy: m.declaredStrategy,
        fatigue: player.fatigue,
        // ⭐この鞍の構え（`player.forceHorseIdsThisWeek`にこの馬のidがあれば"force"。週を進めたら空へ戻る＝下の`nextPlayer`）
        stance: playerStanceFor(player.forceHorseIdsThisWeek, m.horseId),
      },
    ])
  );
  const weekBooking = planWeekWithBookings({
    saveSeed,
    week,
    year: player.currentYear,
    horses: roster.horses,
    playerHorseIds: riddenThisWeek,
    trialResults: roster.trialResults ?? {},
    npcJockeys: roster.npcJockeys,
    alpha,
    stableJockeys,
  });
  // ⭐割り当てに無い馬の予備（厩舎・馬の主戦）も、騎乗停止中の騎手は使わない（`domain/discipline.js`・6-2b）
  const suspendedIds = suspendedJockeyIds(roster.npcJockeys, week);
  const jockeyIdOf = (horse) => {
    const booked = weekBooking.booking.jockeyByHorseId.get(horse.id);
    if (booked) return booked;
    const fallbackId = jockeyIdForHorse(horse, stableJockeys);
    return fallbackId != null && suspendedIds.has(fallbackId) ? null : fallbackId;
  };
  const getJockey = (horse) => jockeyById.get(jockeyIdOf(horse)) ?? undefined;
  options.onJockeyBooking?.({ ...weekBooking.booking, fieldsByDay: weekBooking.fieldsByDay });

  // ⭐今週の全レースを、世界の同じ仕組みで走らせる（プレイヤーが乗るレースも同じ。違いは騎手がプレイヤーなだけ）。
  // ⚠️第10弾（2026-09-17）：どの馬がどのレースに出るかは`horse.plan`（目標レースからの
  // 逆算・`domain/rotation.js`）が事前に決めている（`devlog/wave10.md`）。
  // まず重賞（`domain/npcGradedRace.js`・実データ）を走らせ、その週に重賞へ出た馬を除いてから
  // 一般競走＋オープン特別（`domain/npcWeeklyRace.js`）を走らせる——同じ馬が同じ週に
  // 2つのレースへ出ないようにするため。⭐両方とも`domain/weeklyCard.js`が組んだ同じ週の
  // 番組表を見ている（`arch/race-program.md`§10）。
  const gradedResult = runNpcGradedRaces(
    saveSeed,
    week,
    player.currentYear,
    roster.horses,
    roster.trialResults ?? {},
    getJockey,
    stableStrengthById,
    weekBooking.gradedFields,
    riders
  );
  const npcResult = runNpcWeeklyRaces(
    saveSeed,
    week,
    player.currentYear,
    gradedResult.horses,
    gradedResult.racedHorseIds,
    getJockey,
    stableStrengthById,
    weekBooking.weeklyFields,
    riders
  );
  const npcHorsesById = new Map(npcResult.horses.map((h) => [h.id, h]));
  const riderResults = new Map([...gradedResult.riderResults, ...npcResult.riderResults]);

  // 結果処理（プレイヤーが乗った鞍は、上の世界のレースの結果を読む）
  let nextPlayer = player;
  const fatigueBefore = nextPlayer.fatigue;
  // ⭐この週にプレイヤーが乗った結果（`processMountResult`が返す`ride`）を、画面へ渡すために集める
  // （従来はここで捨てていた。`devlog/`参照）。土日で複数の鞍に乗れるため配列。
  const rides = [];
  // ⭐適性の成長（ARCHITECTURE.md §4「適性の成長」・`devlog/wave12.md`§9）：上がった・
  // 下がった適性の一覧（画面へ渡す。今は画面側では使わない）。
  const aptitudeChanges = [];
  for (const mount of mounts) {
    const horse = horsesById.get(mount.horseId);
    const run = riderResults.get(mount.horseId);
    if (!run) continue; // 出走枠に入らなかった（依頼は出走枠から作るので通常は起きない）
    // ⚠️主戦かどうかは**乗る前**の時点で判定する（`processMountResult`が同じ鞍の結果で
    // `mainMounts`を更新してしまうため、後で読むと「この鞍で主戦になった」瞬間もカウントされる）。
    const wasMainMountBefore = isMainMount(nextPlayer.mainMounts, mount.horseId);
    const res = processMountResult(
      saveSeed,
      week,
      nextPlayer,
      horse,
      mount,
      run
    );
    nextPlayer = res.player;
    horsesById.set(horse.id, res.horse);
    notifications.push(...res.notifications);
    rides.push(res.ride);

    // 経験：落馬していない鞍だけ、その鞍の3つ（走り方・距離帯・馬場）に積む。
    if (!res.ride.fell) {
      const growth = applyRideExperience(nextPlayer.jockey, {
        strategy: mount.declaredStrategy,
        distance: mount.distance,
        surface: mount.surface,
        won: res.ride.won,
        isMainMount: wasMainMountBefore,
        week,
      });
      nextPlayer = { ...nextPlayer, jockey: growth.jockey };
      aptitudeChanges.push(...growth.changes);
    }

    // 通算成績：落馬した鞍も1戦に数える（勝ちではない。`domain/playerRecord.js`）。
    nextPlayer = {
      ...nextPlayer,
      record: applyRideToRecord(nextPlayer.record, {
        won: res.ride.won,
        grade: res.ride.grade,
        raceName: res.ride.raceName,
        year: nextPlayer.currentYear,
        horseId: mount.horseId,
        tier: res.ride.tier ?? null,
        income: res.ride.income,
        prize: res.ride.prize ?? 0,
        detail: {
          week: weekOfYear(week),
          horseName: res.ride.horseName,
          courseId: res.ride.courseId,
          distance: res.ride.distance,
          surface: res.ride.surface,
        },
        aptitudeKeys: [
          `strategy:${mount.declaredStrategy}`,
          `distance:${distanceBandOf(mount.distance)}`,
          `surface:${mount.surface}`,
        ],
      }),
    };
  }

  // ⭐斜行の制裁（騎乗停止・過怠金。`domain/discipline.js`・6-2b）。世界のレース（プレイヤーの鞍も同じ）の斜行の記録から、
  // 全騎手（NPCとプレイヤー）に同じ規則で科す。プレイヤーは`player.money`から過怠金を引く（0円で止めない）。NPCは年ごとの記録に積むだけ。
  const sanctionResult = applyWeekSanctions({
    saveSeed,
    week,
    year: player.currentYear,
    fouls: [...gradedResult.fouls, ...npcResult.fouls],
    jockeys: new Map([...roster.npcJockeys, nextPlayer.jockey].map((j) => [j.id, j])),
    orderOf: raceOrderFromCard(buildWeeklyCard(saveSeed, week, player.currentYear)),
  });
  const playerJockeyId = nextPlayer.jockey.id;
  const sanctions = sanctionResult.records.filter((r) => r.jockeyId === playerJockeyId);
  const npcSanctions = sanctionResult.records.filter((r) => r.jockeyId !== playerJockeyId);
  const npcJockeysSanctioned =
    sanctionResult.jockeys.size === 0
      ? roster.npcJockeys
      : roster.npcJockeys.map((j) => sanctionResult.jockeys.get(j.id) ?? j);
  if (sanctionResult.jockeys.has(playerJockeyId)) {
    const fineTotal = sanctions.reduce((sum, r) => sum + (r.sanction === SANCTION.FINE ? r.fine : 0), 0);
    nextPlayer = { ...nextPlayer, jockey: sanctionResult.jockeys.get(playerJockeyId), money: nextPlayer.money - fineTotal };
  }

  // ⭐降着になったプレイヤーの鞍（週の結果の画面の「2→3着」用）。simの斜行の記録（`runFieldRace`の`fouls`）の
  // 入線の順位・確定の着順をそのまま渡すだけ（ここでは何も決めない）。同じ馬に被害馬が複数あっても1件。
  const demotions = [];
  for (const f of [...gradedResult.fouls, ...npcResult.fouls]) {
    if (!f.demoted || !riddenThisWeek.has(f.horseId) || demotions.some((d) => d.horseId === f.horseId)) continue;
    demotions.push({ raceId: f.raceId, horseId: f.horseId, arrivalPosition: f.arrivalPosition, officialPosition: f.officialPosition });
  }

  // ⭐第13弾：結果の並びは週の画面と同じ（曜日→競馬場→レースの表の順→行の順。
  // `view/weekOffersView.js`の`requestDisplayOrder`）。処理した順（上のループ）は変えず、返す配列だけ並べ替える。
  const displayOrder = requestDisplayOrder(requests);
  rides.sort((a, b) => (displayOrder.get(a.horseId) ?? 0) - (displayOrder.get(b.horseId) ?? 0));

  // ⭐断るコスト（`DECLINE_MAIN_MOUNT_TRUST_LOSS`のコメント参照）：
  // 主戦を張っている馬の依頼が来たのに乗らなかった（＝断った）場合だけ、
  // その厩舎の調教師への信頼を下げる。
  const riddenHorseIds = new Set(mounts.map((m) => m.horseId));
  for (const request of requests) {
    if (riddenHorseIds.has(request.horseId)) continue; // 乗った依頼は対象外
    if (!isMainMount(nextPlayer.mainMounts, request.horseId)) continue; // 主戦以外は下がらない
    const before = trustFor(nextPlayer.trainerTrust, request.stableId);
    const trainerTrust = adjustTrust(nextPlayer.trainerTrust, request.stableId, -DECLINE_MAIN_MOUNT_TRUST_LOSS);
    const after = trustFor(trainerTrust, request.stableId);
    nextPlayer = { ...nextPlayer, trainerTrust };
    // ⚠️他の要因（勝利等）の「大きく動いた」境目は`BIG_TRUST_CHANGE_THRESHOLD`(4)のまま変えない。
    // 断るコストは2しか動かず境目に届かないため、この下がりだけは自分自身の値(2)を
    // 境目として知らせる（2026-09-20のユーザー決定）。
    if (Math.abs(after - before) >= DECLINE_MAIN_MOUNT_TRUST_LOSS) {
      notifications.push(bigTrustChangeNotification("trainer", request.stableId, after - before));
    }
  }

  nextPlayer = { ...nextPlayer, fatigue: applyWeeklyFatigue(fatigueBefore, rides.length, nextPlayer.jockey?.physicalStamina) };
  if (crossedDangerThreshold(fatigueBefore, nextPlayer.fatigue)) {
    notifications.push(fatigueDangerNotification(nextPlayer.fatigue));
  }

  // 主戦の座を持つが今週乗らなかった馬：他騎手が勝てば失う（§6「主戦の座」）。
  const dueHorseIds = new Set(horsesDueThisWeek(roster.horses, week).map((h) => h.id));
  for (const horseId of Object.keys(nextPlayer.mainMounts)) {
    if (!isMainMount(nextPlayer.mainMounts, horseId)) continue;
    if (riddenThisWeek.has(horseId)) continue;
    if (!dueHorseIds.has(horseId)) continue; // 今週走っていなければ奪われようがない
    const rand01 = streamRandom(saveSeed, RNG_STREAMS.RIVAL, week, horseId);
    if (rand01() < RIVAL_WIN_PROBABILITY) {
      nextPlayer = {
        ...nextPlayer,
        mainMounts: loseMainMountToRival(nextPlayer.mainMounts, horseId),
      };
      notifications.push(lostMainMountNotification(horseId));
    }
  }


  // プレイヤーが乗った馬は`processMountResult`の結果（`horsesById`）を使い、
  // それ以外はNPC週次レースの結果（クラス・戦績・計画が更新済み）を使う。
  // ⚠️`horsesById`は全頭ぶんのMapなので、`riddenThisWeek`で明示的に判定する
  // （そうしないと未更新の元の馬がヒットしてしまい、NPC側の結果が反映されない）。
  // ⭐NPCの馬が今週勝った場合は、乗っていた騎手のidを勝った1走の記録（`recentFinishes[0]`）に
  // 添える——週の結果の画面（`domain/weekResultSummary.js`）が重賞の勝ち騎手を、割り当てを
  // 再計算せずに引けるようにする（割り当ては週の最初に決まり、あとからは求められない）。
  const mergedBase = roster.horses.map((h) => {
    const horse = riddenThisWeek.has(h.id) ? horsesById.get(h.id) : npcHorsesById.get(h.id);
    if (!horse || riddenThisWeek.has(h.id)) return horse ?? h;
    const last = horse.record?.recentFinishes?.[0];
    if (!last || last.week !== week || last.position !== 1) return horse;
    const jockeyId = weekBooking.booking.jockeyByHorseId.get(horse.id);
    if (!jockeyId) return horse;
    return {
      ...horse,
      record: { ...horse.record, recentFinishes: [{ ...last, jockeyId }, ...horse.record.recentFinishes.slice(1)] },
    };
  });

  // （プレイヤーが乗って負けた重賞の勝ち馬も、世界の重賞として走っているので、勝ちは自然に積まれている。）
  const mergedHorses = mergedBase;

  // ⭐NPC騎手の年間勝ち数（ARCHITECTURE.md §8「一流＝最多勝利騎手」の判定材料）：
  // 今週勝った馬（プレイヤーが乗った馬は除く＝プレイヤーの勝ちは`player.record`側で数える）を
  // 探し、その馬に乗った騎手を、週の最初の割り当て（`weekBooking`＝実際にレースへ渡した騎手と
  // 同じもの）から引いて積む。⚠️`horse.record.recentFinishes[0]`が今週・1着かどうかで
  // 「今週勝った」を判定する（`npcWeeklyRace.js`/`npcGradedRace.js`の戻り値を直接は使わない
  // ——両ファイルは勝者一覧を返さないため）。
  const npcWinnerJockeyCounts = countWinnerJockeys(mergedHorses, week, riddenThisWeek, jockeyIdOf);
  const npcJockeysWithWinsOnly = recordJockeyWins(npcJockeysSanctioned, npcWinnerJockeyCounts, nextPlayer.currentYear);
  // ⭐年末の賞「最高勝率」「最多獲得賞金」の材料：NPC騎手の年ごとの騎乗数・獲得賞金（`startsByYear`・`prizeByYear`）。
  // プレイヤーが乗った重賞の相手馬も世界の重賞として走っているので、他の重賞と同じに数える（`countJockeyRideStats`）。
  const extraStarterIds = new Set(); // プレイヤーの重賞の相手も世界の重賞として走るので、特別に数える馬は無い
  const npcJockeysWithWins = recordJockeyRideStats(
    npcJockeysWithWinsOnly,
    countJockeyRideStats(roster.horses, mergedHorses, week, riddenThisWeek, extraStarterIds, jockeyIdOf),
    nextPlayer.currentYear
  );

  // ⭐その年の重賞の結果の記録（`roster.yearGradedLog`・年末のG1の一覧の材料）。勝った馬が年の最後の週の後に
  // 引退して名簿から抜けても名前・騎手が引けるよう、週ごとに写しておく（`domain/yearGradedLog.js`）。
  const jockeyNameById = new Map(roster.npcJockeys.map((j) => [j.id, j.name]));
  const gradedLogRows = buildGradedLogRows({
    year: nextPlayer.currentYear,
    week,
    horses: mergedHorses,
    rides,
    riddenHorseIds: riddenThisWeek,
    playerJockeyName: nextPlayer.jockey.name,
    jockeyNameById,
    raceNumberById: new Map(
      buildWeeklyCard(saveSeed, week, nextPlayer.currentYear).map((r) => [r.raceId, r.raceNumber])
    ),
  });
  const gradedLog = appendGradedLog(roster.yearGradedLog, nextPlayer.currentYear, gradedLogRows);

  // ⭐第10弾：計画が今週で期限切れ・またはまだ計画の無い馬に、次の計画を立て直す
  // （`devlog/wave10.md`§3.5「除外された馬は、その週のうちに目標を組み直す」・
  // `domain/rotation.js`の`replanStaleHorses`）。⚠️これが無いと#95（走りたい馬が
  // 積み上がる）が再発する。
  const yearIndex = buildYearIndex(saveSeed, week, nextPlayer.currentYear, ROTATION_SEARCH_WEEKS);
  const replannedHorses = replanStaleHorses(saveSeed, mergedHorses, yearIndex, week, nextPlayer.currentYear);

  // 全馬の離脱期間を1週進める（乗ったかどうかに関わらず）。
  const injuryAdvancedHorses = replannedHorses.map((h) => advanceInjuryByWeek(h));

  // 馬ごとの主戦騎手（質問23＝(ウ)）：オープン以上に上がった時点で、まだ付いていなければ付ける。
  const advancedHorses = assignHorsePrimaryJockeys(
    injuryAdvancedHorses,
    stableJockeys,
    roster.npcJockeys,
    saveSeed,
    alpha
  );

  // ⚠️`currentWeek`は折り返さない絶対値のまま進める（ARCHITECTURE.md §1「1年分を
  // 週×競馬場で固定して30年使い回す」の対象は番組表の中身であって、週カウンタそのもの
  // ではない）。⭐第10弾以降も`horse.plan.targetWeek`等が絶対週のまま比較されるため
  // （`domain/rotation.js`）、年境界で1へ戻すと同様の破綻が起きる（2026-09-04に
  // `lastRaceWeek`方式で実測発見・`isDueForNextRace`は撤去済みだが理由は変わらない）。
  // 年は52週ごとに繰り上げる。週×競馬場の暦を引くときは`weekOfYear`で1〜52へ変換する。
  const wrapsToNextYear = week % WEEKS_PER_YEAR === 0;

  // ⭐騎手ランクの昇格（ARCHITECTURE.md §8「騎手ランク」・`devlog/wave12.md`§9）：
  // 「一流＝最多勝利騎手」だけは年末（この週で年が繰り上がるとき）に、終わったばかりの年の
  // 総数で判定する——それ以外の週は`isTopWinnerThisYear`を`false`にする（実力派より下に
  // 留まっている限り、この値は見られないので実害は無い）。それ以外の条件（初勝利・重賞勝利・
  // G1〈またはそれ以前は八大競走〉勝利）は`player.record`の積み上げなので毎週判定してよい。
  const isTopWinnerThisYear =
    wrapsToNextYear &&
    (nextPlayer.record.byYear[nextPlayer.currentYear]?.wins ?? 0) >=
      maxNpcWinsInYear(npcJockeysWithWins, nextPlayer.currentYear);
  const promotion = checkRankPromotions(nextPlayer.jockey.rank, nextPlayer.record, isTopWinnerThisYear);
  if (promotion.changes.length > 0) {
    nextPlayer = { ...nextPlayer, jockey: { ...nextPlayer.jockey, rank: promotion.rank } };
  }
  const rankChange =
    promotion.changes.length > 0
      ? { from: promotion.changes[0].from, to: promotion.rank, week }
      : null;

  // ⭐番付（`view/banzukeView.js`・`arch/banzuke.md`）：年が替わるこの週の終わりに、終わったばかりの年の
  // 番付を1年分だけ`roster.lastYearBanzuke`へ保存する。⚠️年の区切りの処理（引退・補充）で馬が名簿から
  // 抜ける前の、今の顔ぶれで作る（名前・賞金は保存した番付の中に持つので、後から馬が消えても見られる）。
  const lastYearBanzuke = wrapsToNextYear
    ? buildBanzuke({
        roster: { horses: advancedHorses, npcJockeys: npcJockeysWithWins },
        player: nextPlayer,
        year: nextPlayer.currentYear,
      })
    : roster.lastYearBanzuke;

  // ⭐年の区切りの処理（`arch/race-program.md`§9の①引退→②繁殖入り→③捨てる→④新2歳。
  // 2026-10-12・`TODO.md` #122）。⚠️**順序は番付の保存のあと**——馬が名簿から抜ける前の顔ぶれで
  // 終わった年の番付を作るため（上の`lastYearBanzuke`）。事前シミュレーション
  // （`domain/bootstrap.js`）と同じく、名簿の`horses`と`breedingPool`だけを差し替える。
  // ⚠️⑤調教師・⑥騎手の世代交代と⑦主戦の付け直し（新しい2歳への`primaryJockeyId`は
  // 翌週の`assignHorsePrimaryJockeys`が付ける）は`yearBoundary.js`が未実装。⑧の年次処理
  // （騎手ランクの昇格）は上の`checkRankPromotions`が既に毎週走っている。
  let boundary = null;
  let nextHorses = advancedHorses;
  let breedingPool = roster.breedingPool;
  let yearEnd = null;
  const retiredMainMounts = [];
  if (wrapsToNextYear) {
    boundary = processYearBoundary(
      saveSeed,
      nextPlayer.currentYear + 1,
      { ...roster, horses: advancedHorses, breedingPool: roster.breedingPool },
      nextPlayer,
      { orphanFoals: true } // 繁殖プールが空でも2歳の供給を止めない（本編のみ）
    );
    nextHorses = boundary.roster.horses;
    breedingPool = boundary.roster.breedingPool;
    const retiredIds = new Set(boundary.retiredHorseIds);
    const weekEndHorseById = new Map(advancedHorses.map((h) => [h.id, h]));
    for (const horseId of Object.keys(nextPlayer.mainMounts)) {
      if (!isMainMount(nextPlayer.mainMounts, horseId) || !retiredIds.has(horseId)) continue;
      if (weekEndHorseById.get(horseId)?.leftForLocal) continue; // 地方へ移った馬は週の初めに知らせ済み
      retiredMainMounts.push({ horseId, horseName: weekEndHorseById.get(horseId)?.name ?? horseId });
    }
    // ⭐年末のまとめ（①）と引退した馬（②）の画面に渡すデータ。馬が名簿から抜ける前の顔ぶれ（`advancedHorses`）で組む
    // （`domain/yearEnd.js`）。②に載せる馬が居なければ`retired`は空（画面を出さない）。
    const year = nextPlayer.currentYear;
    yearEnd = {
      year,
      // ⭐最後のキャリア年の年末なら真（年末の画面を閉じたあと終わりの画面へ。`domain/careerEnd.js`）
      careerEnd: lastYearOf(nextPlayer) === year,
      summary: buildYearEndSummary({
        year,
        horses: advancedHorses,
        npcJockeys: npcJockeysWithWins,
        player: nextPlayer,
        gradedLog,
      }),
      retired: buildRetiredHorses({
        year,
        horses: advancedHorses,
        retiredHorseIds: boundary.retiredHorseIds,
        leftForLocal: nextPlayer.leftForLocalThisYear ?? [],
        breedingPool,
        mainMounts: nextPlayer.mainMounts ?? {},
      }),
    };
  }

  nextPlayer = {
    ...nextPlayer,
    forceHorseIdsThisWeek: [], // 毎週すべて「攻めない」に戻る（`devlog/wave18.md`§5）。攻める鞍は毎週選ぶ
    currentWeek: week + 1,
    currentYear: wrapsToNextYear ? nextPlayer.currentYear + 1 : nextPlayer.currentYear,
    ...(wrapsToNextYear ? { leftForLocalThisYear: [] } : {}),
  };

  return {
    roster: {
      ...roster,
      horses: nextHorses,
      ...(breedingPool ? { breedingPool } : {}),
      npcJockeys: npcJockeysWithWins,
      trialResults: gradedResult.trialResults,
      ...(lastYearBanzuke ? { lastYearBanzuke } : {}),
      // 年が替わったら、その年の重賞の記録は捨てる（年末のまとめは`lastYearEnd`へ写し済み）
      yearGradedLog: wrapsToNextYear ? null : gradedLog,
      ...(yearEnd ? { lastYearEnd: yearEnd } : {}),
    },
    player: nextPlayer,
    notifications,
    requestHorseIds,
    rides,
    // ⭐この週に動いた適性・ランク（画面ではまだ使わない。ARCHITECTURE.md §4・§8）。
    growth: { aptitudeChanges, rankChange },
    retiredMainMounts,
    leftForLocal,
    // ⭐6-2b：この週に科された制裁（週の結果の画面の「制裁」の段が読む）。`sanctions`＝プレイヤーの分・`npcSanctions`＝NPC騎手の分。
    // 1件＝`{ jockeyId, week, year, raceId, raceName, horseId, victimHorseId, kind, sanction: "fine"|"suspend", weeks, fine, escalated, startWeek, endWeek }`
    sanctions,
    npcSanctions,
    // ⭐降着になったプレイヤーの鞍：`{ raceId, horseId, arrivalPosition（入線）, officialPosition（確定） }`。無い週は空。
    demotions,
    weekEndHorses: advancedHorses,
    yearBoundary: boundary?.stats ?? null,
    yearEnd,
  };
}

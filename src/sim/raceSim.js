// レースsim本体（`arch/race-sim.md`／`devlog/wave04.md`§27）。
// 純関数のみ（DOM・JSX無し＝Node単体で計測できる）。依存は`data/`・`core/`・`sim/`だけ。
//
// ⭐4段のモデル：発走 → 位置取り → 道中 → 直線。
//   1. 発走：`dash = 0.5×speed + 0.3×power + 0.2×精神力 + 乱数`で加速の速さが決まる
//   2. 位置取り：宣言脚質ごとの「先頭からの目標差(m)」へ寄る
//   3. 道中：レース傾向が全馬共通のペースを決め、ペースが各馬の消耗を決める。
//      ⭐同じ速度で走っていても1秒あたりに減る脚が馬ごとに違う（`sim/stamina.js`）
//   4. 直線：残りの脚と瞬発力で出せる速度が決まる。脚が尽きた馬は基準速度を下回る（垂れる）
//
// ⚠️着順に効く乱数は`RNG_STREAMS.SIM`だけを使う。演出（隊列の揺らぎ・内外）に使う
// `viewHash01`（`view/dreamDerbyRace.js`）とは完全に別系統にすること——前作`Roadrace_Game`は
// 着順用のハッシュを演出へ流用して集団が規則的に動いて見えた（`arch/race-sim.md`）。

import { streamRandom, RNG_STREAMS } from "../core/rng.js";
import { parSecondsFor } from "../data/parTimes.js";
import { surfaceFactorFor } from "../data/surfaceAptitude.js";
import { mudFactorFor } from "../data/mudAptitude.js";
import { courseShapeFor, genericCourseShape } from "../data/raceCourseShapes.js";
import { wearAtLane, WEAR_BAND_M } from "../data/turfRail.js";
import {
  SITUATION_CHOICES,
  STRETCH_CARD_BEFORE_METERS,
  positionBandOf,
  dreamSituationId,
} from "../data/judgmentSituations.js";
import { decideRaceTrend, paceMultiplierAt, trendAdaptationOf, DERBY_TREND_BASE } from "./pace.js";
import { demotedOrder } from "./demotion.js";
import {
  normalizedAbilities,
  staminaAptitude,
  distanceAptitude,
  staminaCapacity,
  weightFactor,
  windFactor,
  draftShelter,
  DRAFT_FAR,
  drainPerSecond,
  shortfallOf,
  gradeNorm,
  REFERENCE_WEIGHT_KG,
} from "./stamina.js";

/** 適正距離を下回るレースで、道中の目標位置を後ろへずらす量(m)。`shortfall`1.0のときの値
 * （`devlog/wave04.md`§40-2）。 */
const SHORT_LAG_METERS = 12;
/** 上のずれが最大になるまでの秒数（発走から数えて）。 */
const SHORT_LAG_SECONDS = 25;
/** 適正距離を下回るレースで、直線の最高速度から引く量。`shortfall`1.0のときの値。 */
const SHORT_VMAX_LOSS = 0.02;

/** 道中の判断カードを選んでから、目標の位置がそこまで動ききるまでの秒数
 * （`devlog/wave05.md`§51・2026-09-08にユーザーが20秒で合意）。
 * ⚠️0にすると目標が1ステップで別の値に入れ替わり、馬は速度の上限
 * （`vField * 1.13`＝周りより毎秒2.13mまで）に張り付いたまま新しい位置まで走る。
 * ⭐**動く量はこの秒数を変えても1cmも変わらない。変わるのは寄っていく速さだけ。**
 * 実測（中団の4択・12通りの乱数の中央値）：0秒だと「間を割る」が20.1m前へ寄るのに
 * 90%到達11.6秒・寄る速さ32px/s、20秒だと17.7秒・20px/s。⚠️12秒以下では前へ行く択の
 * 寄る速さが1px/sも変わらない（目標のほうが馬より速く動くので上限に張り付いたままになる）。
 * ⚠️直線の択には掛けない——直線は「追い出すまでの待ち時間」（`delay`）が同じ役目を
 * 既に持っているため。
 * ⚠️⚠️**この倍率は下の`effortMul`にも掛かる**（＝まだ動いていないうちは余分な消耗も
 * 払わない）。そのぶん前へ行く択が安くなり、勝率が動く：200通りの乱数で
 * 「型に合わせる」66.0%→72.5%、「型を外す」16.0%→16.5%（`devlog/wave05.md`§52）。
 * 目安の7〜8割の内側に収まっているのでこの形を採った。⚠️`effortMul`だけ満額に戻すと
 * 68.5%／17.0%になるが、まだ速く走っていない馬に満額の消耗を課すことになる。 */
const CARD_RAMP_SECONDS = 20;

/** 道中の判断カードが目標の位置を動かす量(m)＝`積極性の中立値からの差 × この値`。
 * ⚠️2026-09-08に62→18へ下げた（`devlog/wave05.md`§57）。62は目標差が逃げ3〜追込29mだった
 * ころの値で、⭐**帯を0〜24mへ圧縮したあとは「まくっていく」も「外に出す」もどちらも
 * 1番手まで行ってしまい、2つの択の結果が同じになっていた**（実測：両方とも中央値で
 * 5番手ぶん前・直線入口1.0番手）。18頭が24mに並ぶので1番手あたり約1.3m。
 * ⭐**22mは16通り（道中4×直線4）を全部試して決めた値**——一番良い選び方70.0%／
 * 適当に選ぶ50.5%／一番悪い選び方21.0%で、目安（7〜8割／2〜3割）の内側に入る。
 * ⚠️18mだと66.0%／21.0%（上が足りない）、26mだと75.0%／17.0%（下が足りない）。
 * ⚠️⚠️2026-11-27に22→50へ上げた（`devlog/wave13b.md`§26）。22は帯が0〜24mだったころの値で、
 * 帯を0〜72mへ広げた後も据え置かれ、「まくっていく」が20秒で「内で待つ」より9.9mしか前に
 * 出なかった（道中の隊列の幅の中央値55mの約1/5・実測）。50で21.7m。⭐**動く量を上げたら
 * `MID_CARD_DRAIN`も上げる**（1.2のまま40mにすると中団で「まくっていく」が1着64%・
 * 「内で待つ」28%の一択になった。実測）。 */
const CARD_MOVE_METERS = 50;

/** サンプル間隔(秒)。2400mなら約600ステップ。 */
export const SIM_DT = 0.25;
/** 打ち切り時間(秒)。全馬がゴールしたらそこで止める。
 * ⚠️2026-09-16に210→300へ上げた。⭐**210秒ではダート3200mが打ち切られていた**
 * （狙い216.3秒に対して出た値がちょうど210.0秒。`tools/measure-sim-times.mjs`で発見）。
 * 芝3600mの基準タイムは232.3秒で、弱いメンバーだとさらに遅くなるため余裕を取る。
 * ⚠️積分は全馬がゴールした時点で抜けるので、計算量はほぼ増えない（増えるのは
 * `Float32Array(頭数×ステップ数)`の確保だけ。実測で事前シミュレーションは変わらず）。 */
export const MAX_SIM_SECONDS = 300;
/** 基準タイム(秒)＝この距離を倍率1.0のペースで走ったときの所要時間。2400mで2:24.0。
 * ⚠️2026-09-16に基準速度の決め方が変わり、この定数はもう`vPar`を決めていない
 * （`fieldSpeedFactor`と`data/parTimes.js`が決める）。⭐まだ`sim/pace.js`の
 * レース傾向の表示・`domain/`の仮の換算が参照しているので残してある。 */
export const PAR_SECONDS_PER_2400 = 146;

/** ゴールタイムの安全網の幅（基準タイムに対する倍率）。
 * ⚠️2026-09-16まで、ここは141.5〜147.5秒という**狭い帯**で、実測すると芝2000mの300本が
 * **300本とも発動**し、勝ちタイムが全部121.15秒（幅0.00秒）になっていた
 * ——つまり正規化が勝ちタイムを決めており、simが出した値は捨てられていた。
 * ⭐今は基準速度の側が出走馬の強さでタイムを決めるので、ここは
 * 「ありえない値だけを弾く」ためだけに置く。実測で発動率0%であることを確かめること
 * （`devlog/wave08.md`§6）。 */
export const SAFETY_TIME_MIN_RATIO = 0.90;
export const SAFETY_TIME_MAX_RATIO = 1.14;

/** ⭐出走馬の強さが基準速度を何倍にするか（2026-09-16のユーザー決定・`devlog/wave08.md`§6）。
 * `FIELD_LEVEL_REF`＝重賞の出走馬の平均能力（実測0.5195・104週の事前シミュレーション89本）。
 * ここを1.00の基準に置く＝**重賞の勝ちタイムが`data/parTimes.js`の実データに一致する**。
 * `FIELD_SPEED_SPAN`は「芝2000mで重賞と新馬・未勝利の勝ちタイム差を約4秒にする」という
 * ユーザー決定から逆算した値（実測3.99秒。較正は同§6。⚠️§7で芝ダ適性を広げたとき
 * 3.85秒に縮んだので0.43→0.46に戻した——**適性の係数を触ったらここも測り直す**）。 */
export const FIELD_LEVEL_REF = 0.345;
export const FIELD_SPEED_SPAN = 0.225;
/** 倍率の上下限。⚠️出走頭数が5頭のレースは平均がぶれるので、端を切る。 */
export const FIELD_FACTOR_MIN = 0.93;
export const FIELD_FACTOR_MAX = 1.05;

/** simが実際に出す勝ちタイムを、狙った基準タイムに合わせるための2つの較正値。
 * ⭐`勝ちタイム ≒ 発走の遅れ + 距離 / (効率 × vPar)`。
 * 発走の遅れ＝ゲートから走行速度に達するまでに失う時間、効率＝道中と直線を通した
 * 平均速度が`vPar`の何倍か。⚠️どちらも**simの中身を変えたら測り直す**
 * （`tools/measure-sim-times.mjs`。狙いとのずれが1%を超えたら`SIM_SPEED_EFFICIENCY`を
 * `現在値 ÷ ずれ率`に置き換える）。 */
const SIM_START_OVERHEAD_SECONDS = 1.8;
// ⚠️2026-11-27に0.961→1.0（直線の作り直しで勝ちタイムが狙いより約4%速くなったため。`devlog/wave13b.md`§26）。
// ⚠️2026-11-28に1.0→0.997（内外を入れて外を回る距離と詰まりのぶん勝ちタイムが平均0.31%遅くなったため。
// JRAのコースの形で300本ずつ・距離ごとに0.16〜0.50%。`devlog/wave16.md`§6）。
// ⚠️2026-11-28に0.997→1.0023（段2：風よけ・詰まりの損で勝ちタイムが前より平均0.53%速くなったため。
// JRAのコースの形で300本ずつ・9距離の前後の比の平均0.99472。`devlog/wave16.md`§10）。
// ⚠️2026-11-29に1.0023→0.9964（段2.5：速いペースで前の馬の脚が多く減るぶん勝ちタイムが約0.7%遅くなったため。
// ⭐芝の傷み0で較正。9距離とも段2の距離ごとの比から±0.5%以内（芝・ダの2400mが−0.45%・芝3200mが+0.45%）。`devlog/wave17.md`§2）。
const SIM_SPEED_EFFICIENCY = 0.9964;
/** ⭐勝ちタイムの距離ごとの倍率（`SIM_SPEED_EFFICIENCY`に掛ける。2026-11-29・段3・`devlog/wave17.md`§5）。
 * ⚠️段3までは1つの値だけで、距離が長いほど勝ちタイムが狙いより遅かった（芝3200m +1.9%・4000m +3.2%）。
 * 表＝施行のある全距離（芝21・ダート16）で、JRAのコースの形・12頭・芝の傷み0・300本の「出た値÷狙い」の中央値の逆数を
 * 前の表に掛けたもの（`scratchpad/lane3b/calib.mjs`）。間は線形につなぐ・端はそのまま。
 * ⚠️⚠️**simの中身を変えたら測り直す**（`SIM_SPEED_EFFICIENCY`と同じ）。1つの距離に1場しかない距離は、その場の形だけで決まる。 */
const SPEED_EFFICIENCY_BY_DISTANCE = Object.freeze({
  turf: Object.freeze([[1000, 1.0059], [1100, 1.004], [1200, 1.0029], [1300, 1.0036], [1400, 1.0012], [1500, 1.0003], [1600, 1.0008], [1700, 0.9969], [1800, 0.9972], [2000, 0.9969], [2200, 1.0006], [2300, 1.0038], [2400, 1.0042], [2500, 1.0024], [2600, 0.9986], [3000, 0.9863], [3100, 0.9844], [3200, 0.9811], [3400, 0.978], [3600, 0.9745], [4000, 0.969]]),
  dirt: Object.freeze([[1000, 1.0041], [1100, 1.0026], [1150, 1.0017], [1200, 1.002], [1300, 1.0017], [1400, 0.9998], [1600, 0.9979], [1700, 0.9948], [1800, 0.9928], [1900, 0.9935], [2000, 0.9932], [2100, 0.9966], [2200, 0.9995], [2400, 1.002], [2500, 1.0003], [2600, 0.9963]]),
});
/** 距離ごとの倍率（表を線形につなぐ）。表に無い馬場は1。 */
function speedEfficiencyAt(surface, distance) {
  const a = SPEED_EFFICIENCY_BY_DISTANCE[surface];
  if (!a || a.length === 0) return 1;
  if (distance <= a[0][0]) return a[0][1];
  for (let i = 1; i < a.length; i += 1) {
    if (distance <= a[i][0]) {
      const [d0, v0] = a[i - 1];
      const [d1, v1] = a[i];
      return v0 + (v1 - v0) * ((distance - d0) / (d1 - d0));
    }
  }
  return a[a.length - 1][1];
}

const DASH_SECONDS = 3.6; // 発走の加速区間（一番遅い馬が走行速度に届くまで）
const STRETCH_METERS = 600; // 最終直線として扱う残り距離
const ACCEL_LIMIT = 1.2; // m/s^2（レース中の加速。位置を上げる・追い出すときの上限）
// ⚠️発走の加速だけは別（実測で7m/s²前後。ゲートから2〜3秒で走行速度に達する）。
// レース中と同じ1.2m/s²にすると走行速度に達するまで14秒かかり、⭐**全馬が基準ペースより
// 110m遅れたまま最後まで戻らない**（勝ちタイムが4秒遅くなる原因だった）。
const START_ACCEL_LIMIT = 8;
const DECEL_LIMIT = 1.6; // m/s^2
const KICK_RAMP_SECONDS = 3.0; // 直線で追い出してから全開になるまで
/** 直線の判断カードが「追い出すまでの待ち時間」を動かす幅（秒／積極性の振れ1.0あたり）。
 * ⚠️2026-09-16に9.0→24.0へ上げた。理由は2つとも同じ弾で直した欠陥の後始末
 * （`devlog/wave08.md`§6）——⭐**カードが積分の中で早く発動していた**バグを直した
 * （実測30通りの平均で道中1.73秒・直線2.70秒）
 * ことと、基準速度が実データに合って道中の消耗が減ったことで、カードの効きが落ち、
 * 一番良い選び方の1着率が57.5%まで下がっていた（`tools/measure-card-winrate.mjs 200`）。
 * 24.0で**69.5%／一番悪い27.5%**。⚠️変更前（4fc07e7）は同じ測り方で59.5%／17.0%だったので、
 * この弾で目安（7〜8割／2〜3割）に近づいた（上は0.5ポイント足りない）。 */
const STRETCH_CARD_DELAY_SPAN = 24.0;
/** 直線の判断カードの3つの効き（2026-11-27に決めた。`devlog/wave13b.md`§26。
 * `tools/measure-card-winrate.mjs 200`で一番良い選び方72.0%／適当に選ぶ54.4%／一番悪い選び方22.0%）。
 * ⭐速さの上乗せと余分な脚の減りは**前へ出る側の択だけ**に掛ける。待つ側の択に速さの減点を掛けると
 * 「もう少し待つ」が1着0〜3%の死に択になった（実測）。待つ側は脚の減りが抑えられるだけ。
 * ⚠️`STRETCH_CARD_WAIT_SAVE`を大きくしすぎると、前にいる馬は「待つ」が一択になる
 * （1.5で前の馬の97%の鞍で一番良い択だった。実測）。 */
const STRETCH_CARD_SPEED = 0.14; // 追い出したときの速さに足す量（積極性の振れ1.0あたり・`vPar`に対する倍率）
const STRETCH_CARD_DRAIN = 1.5; // 前へ出る側：脚の減りを`1 + この値 × 振れ`倍
const STRETCH_CARD_WAIT_SAVE = 1.0; // 待つ側：脚の減りを`1 − この値 × 振れの大きさ`倍
/** 道中の判断カードが脚の減りに掛ける量（`1 + この値 × 積極性の振れ`倍）。2026-11-27に1.2→1.8
 * （`CARD_MOVE_METERS`を50mにしたのと組み）。 */
const MID_CARD_DRAIN = 1.8;
/** ⭐道中で位置を下げる側の択（振れが負）の脚の減りの割引は、上の式の**この割合だけ**掛ける
 * （2026-11-29のユーザー決定「今の半分」・`devlog/wave17.md`§4）。⚠️1（満額）だと「位置を下げる」が
 * 速いペースで前ほど脚が減る仕組み（`PACE_FRONT_*`）からも外れて二重に得をし、前のほうで一番良い択の63%を占めていた（§3-0）。 */
const MID_CARD_SAVE_FRAC = 0.5;

// 宣言脚質ごとの「先頭からの目標差(m)」の**帯**（`data/aptitudeCategories.js`のSTRATEGIESと同じ並び）。
// ⭐2026-09-08に1点（逃げ3／先行9／差し19／追込29）から帯へ変えた（`devlog/wave05.md`§56）。
// ⚠️**1点だと同じ脚質の馬が全部同じ場所を目標にし、隊列が脚質の数だけの塊になる**
// （実測：逃げ7.6頭が前後5.5m・差し10.0頭が5.9mの中に入っていた）。
// ⚠️同時に全体を圧縮した（ユーザー決定の案(c)）——⭐画面に映るのは`VIEW_SPAN = 32`mなので、
// 旧29mでは追込が画面の外に出ていた。帯の上端24mなら収まる。
// ⚠️2026-09-08に3倍へ広げた（`devlog/wave05.md`§63）。旧0〜24mでは**18頭が20mに収まり、
// 画面（`VIEW_SPAN` 32m）にレース中ずっと全頭が入って迫力が無く、馬名も重なっていた**
// （ユーザーの2回目の通しプレイ）。0〜72mなら道中の幅は約56mで画面の1.8倍になる。
const TARGET_GAP_BAND = Object.freeze({
  nige: [0, 12], senko: [12, 30], sashi: [30, 51], oikomi: [51, 72],
});
/** 帯の中のどこに入るかを決めるときの、精神力の重み（残りは馬ごとに1回引く値）。 */
const BAND_MENTAL_WEIGHT = 0.4;

/** 位置を守る強さ（`POSITION_GAIN`）の下限と幅。賢い馬ほどぴたりと位置を守る。
 * ⚠️2026-09-08まで全馬0.3の固定値だった＝**ずれたときの戻り方が18頭とも同一**で、
 * 動きの形に馬ごとの違いが出なかった（`devlog/wave05.md`§54）。 */
const POSITION_GAIN_MIN = 0.15;
const POSITION_GAIN_SPAN = 0.3;

/** 道中の揺れ。⚠️2026-09-08まで`2.5 × sin(2π(t/周期 + 位相))`の**正弦波1本**だった
 * ＝画面上で30px幅の往復運動になり、ユーザーから「楕円状の動き」と指摘された。
 * ⭐0.25秒ごとに前の値を`WANDER_KEEP`だけ残す形に変えた（向きが変わるまで約3秒）。 */
const WANDER_KEEP = 0.92;
const WANDER_KICK = 1.4; // 一様乱数3つの和−1.5（ばらつき0.5）に掛ける。定常のばらつきは約1.8m

/** 道中に馬が自分から位置を変える（仕掛け）。⚠️2026-09-08まで**無かった**——
 * 道中80秒で順位が1頭あたり1.33番しか動かず、その場で震えているだけに見えていた。 */
const MOVE_ZONE_FROM = 1000; // この距離を過ぎてから
const MOVE_ZONE_TO = 1700; //  この距離までの間で仕掛ける
const MOVE_RAMP_SECONDS = 15; // 仕掛けてから動ききるまで
const MAX_MOVES = 2; // 1頭が道中に仕掛ける回数の上限

/** 直線で出せる速さのうち、能力（瞬発力・スピード・勝負根性・パワー）の部分に掛ける倍率。
 * ⚠️2026-09-08に1→0.30へ下げた（`devlog/wave05.md`§63）。⭐**能力4項だけで18頭の間に
 * 5.9%＝1.99秒の差が付いていた**のに対し、JRAの日本ダービー10年ぶんの実データでは
 * **上り3F上位5頭の中の差は0.3秒**（34秒に対し0.9%）。6.6倍広く、上位が僅差にならなかった。 */
const STRETCH_ABILITY_SCALE = 0.30;
/** 直線で出せる速さの下限（`vPar`に対する倍率）。⚠️これが無いと、脚が尽きた馬が
 * 直線でほぼ止まり、上り3Fが55秒などになる（`MAX_SIM_SECONDS`で打ち切られる）。
 * 0.825は実データの最遅の上り42.1秒（2016年）＝`vPar`の0.867倍を下回る値として置いた。 */
const STRETCH_VMAX_FLOOR = 0.825;

/** ⭐直線の「追い出したときの速さ」の、距離ごとの水準（レース傾向の終盤のペースに掛ける倍率）。
 * 2026-11-27に入れた（`devlog/wave13b.md`§26）。⚠️⚠️それまでの直線の式は
 * `巡航 + 追い出し × (vPar × 出せる速さ − 巡航)`で、出せる速さが巡航を下回っていたため
 * **追い出すほど遅くなっていた**（5秒で「もう少し待つ」+6.4〜6.8m・「追い出す」+0.5〜1.1m）。
 * ⭐実際のG1のラップ（`design/jra-race-order-and-pace.md`§2）：2000〜2500mは最後の600mが
 * 中盤より速い／1600mはほぼ同じ／1200mは全体の平均より遅い。この表はその向きに合わせて置いた値。 */
const STRETCH_KICK_BY_DISTANCE = Object.freeze([
  [1000, 0.96], [1200, 0.97], [1600, 0.99], [2000, 1.018], [2400, 1.045], [3600, 1.045],
]);
/** 直線で残りの脚が出せる速さに効く傾き（直線入口の出走馬の脚の中央値との差に掛ける）。 */
const STRETCH_ENERGY_SLOPE = 0.08;
/** 残りの脚が「直線入口の中央値 × この値」を切ると垂れ始める。
 * ⚠️2026-11-27まではこれが絶対値の0.49（`GASSED_THRESHOLD`）だった。直線入口の脚の中央値は
 * 1200mで0.79・2400mで0.28（実測）なので、絶対値だと2400mは大半の馬が直線で垂れ、1200mは1頭も垂れなかった。
 * ⭐0.7は夢のダービーの勝ち馬の脚質（先行・差し）の割合が直す前と同じになる値（0.5だと差しが150本中10勝）。
 * ⚠️境目を上げすぎると判断カードの型の差が消える（`devlog/wave05.md`§56の0.70の実測）。 */
const STRETCH_GASSED_FRAC = 0.7;
/** 垂れ始めてからの落ち方の傾き。 */
const STRETCH_GASSED_SLOPE = 0.55;
/** 追い出す前（待っている間）の速さは、追い出したときの速さよりこれだけ低い（最低限の差）。
 * ⭐これがあるので、1200mのように直線で全馬が減速するレースでも「追い出す＝減速が小さい」になる。 */
const STRETCH_HOLD_GAP = 0.02;
/** 追い出している間の脚の減り（`1 + この値 × 追い出しの強さ`倍）。 */
const KICK_DRAIN = 0.5;

// ===== 内外（横の位置）＝`devlog/wave16.md`§1-1・§1-2・§6 =====
// ⭐各馬は`x`（内ラチからの横の距離m）を持ち、縦の`d`は「内ラチ沿いを走ったときの距離」。
// コーナーでは`d += v·dt/(1+κ·x)`（κ＝角度÷区間の長さ）＝外を回るほど同じ脚で進む距離が減る（幾何どおり・Q1）。
// ⚠️**規則は全馬同じ**（プレイヤーの馬だけの仕組みは無い。CLAUDE.md §1）。
/** 1頭分の横幅(m)。⚠️仮（2026-11-28のユーザー決定Q2。出典に数字なし）。ゲートの位置＝(馬番−1)×この値。 */
export const LANE_WIDTH = 1.1;
/** 1馬身(m)。`data/raceMargins.js`の「1」と同じ。縦に重なる範囲＝鼻先の差がこれ未満。 */
const HORSE_LENGTH = 2.4;
/** 「前の馬」とみなす鼻先の差の上限（同じ筋で0〜これだけ前）。設計§1-1（1馬身＋0.5m）。仮。 */
const BLOCK_LOOK = HORSE_LENGTH + 0.5;
/** 詰まった馬の速さの上限＝前の馬の速さ＋これ(m/s)。設計§1-2のC。仮。 */
const BLOCK_SPEED_MARGIN = 0.05;
/** 横に動く速さ(m/s)＝下限＋幅×賢さ。仮（根拠なし）。 */
const LATERAL_SPEED_MIN = 0.6;
const LATERAL_SPEED_SPAN = 0.8;
/** 前が詰まってから外（直線なら内も）へ出すまで我慢する秒数。脚質ごと（仮）。
 * 騎手の度胸で`0.6 + 0.8 × 度胸`倍（度胸のある騎手ほど内で待つ。仮）、馬ごとに0.75〜1.25倍の揺れ。 */
const PATIENCE_BY_STRATEGY = Object.freeze({ nige: 1.0, senko: 2.0, sashi: 2.5, oikomi: 1.5 });
/** 我慢の秒数を超えたあと、1ステップ（0.25秒）ごとに進路を探す確率（平均0.5秒で探す）。仮。 */
const LANE_TRY_PROB = 0.5;
/** 最後の直線より前の直線で、1ステップごとに内の空いた筋へ寄ろうとする確率（平均1秒に1回）。仮。 */
const DRIFT_IN_PROB = 0.25;
/** 内へ寄るときに、寄った先の筋の前に空いていてほしい距離(m)。仮。 */
const MERGE_AHEAD_CLEAR = 4;
/** 筋を変えるときに、変えた先の筋の後ろに空いていてほしい距離(m)＝2馬身。
 * ⭐JRA施行規程第112条「2馬身以上の距離がないのに後続馬の進路に入らない」（`design/jra-courses.md`§6-1）。 */
const MERGE_BEHIND_CLEAR = 2 * HORSE_LENGTH;
/** 最後の直線より前の直線で内へ寄るときに、寄った先の後ろに空いていてほしい距離(m)＝鼻先の差で1馬身＋0.5m。
 * ⚠️2馬身（上）にすると、発走直後に横に並んだ外枠の馬が内の馬の前へ出られず、1コーナーまで外に残った
 * （13番より外の馬がコーナーで余分に走った距離の中央値29m・実測）。仮。 */
const DRIFT_BEHIND_CLEAR = HORSE_LENGTH;
/** 「外へ出す位置」（設計§1-4）：差し・追込は4コーナー（最後の直線の手前この距離）から直線の入口のあたりで、
 * 同じ筋の前`SWING_LOOK`m以内に馬がいれば、空いた外の筋へ持ち出す。仮。 */
const SWING_OUT_STRATEGIES = Object.freeze({ sashi: true, oikomi: true });
const SWING_ZONE_BEFORE = 150;
const SWING_ZONE_AFTER = 50;
const SWING_LOOK = 10;
/** 直線で脚が直線入口の中央値×この値を切った馬は外へ流れる。`STRETCH_GASSED_FRAC`と同じ値（仮）。 */
const FADE_DRIFT_FRAC = 0.7;
/** 外へ流れる速さ(m/s)。仮。⚠️2026-11-28（段2）に0.2→1.0。0.2だと垂れた馬が1頭分外へ出るのに5.5秒かかり、
 * その後ろのラチ沿いの馬が直線でずっと詰まっていた（中団・ラチ沿いの馬の直線で詰まった割合 0.2で59%・0.6で49%・1.0で45%・
 * 1.5で45%。26週×2・`devlog/wave16.md`§10）。 */
const FADE_DRIFT_SPEED = 1.0;
/** ⭐外へ流れるのは、後ろの馬に道をあける間だけ（2026-11-30・ユーザー決定`devlog/wave19.md`§11、値は`devlog/wave20.md`§12）。
 * 同じ筋の後ろ（鼻先の差）この距離以内に自分より速い馬がいる間だけ流れ、いなくなったらその筋で止まる（全馬同じ）。
 * ⚠️止める条件が無かったときは、夢のダービーの全馬がゴールで内ラチから中央値27.5m（外ラチ＝`xMax`に張り付く）まで流れていた。
 * ⚠️「流れ始めてから1〜2頭分で止める」（距離の上限）は、垂れた馬が後ろの馬の前で止まるので直線の詰まりが増えた（`devlog/wave20.md`§12）。
 * 4馬身は2・3・6馬身と比べて置いた（仮）。 */
const FADE_YIELD_LOOK = 4 * HORSE_LENGTH;
/** ⭐詰まったときの損（2026-11-28・段2・ユーザー決定「詰まったら一度速さを落とす。開いても加速し直す時間が要る」。
 * `devlog/wave16.md`§9・§10）。最後の直線（残り600m〜）で前の馬に詰まり始めたら、`BLOCK_CHECK_SECONDS`のあいだ
 * 速さを「前の馬の速さ − `BLOCK_CHECK_DROP`」で頭打ちにする（手綱を引く）。詰まっている間と引いている間は追い出しが止まり、
 * 開いたら追い出しを0から`KICK_RAMP_SECONDS`かけてやり直す。⚠️強さは仮（中団・ラチ沿いの馬の勝率を見て置いた）。 */
const BLOCK_CHECK_DROP = 1.5; // m/s（仮）
const BLOCK_CHECK_SECONDS = 1.0; // 秒（仮）
/** ⭐詰まる前に避ける（2026-11-28・段2）：最後の直線（残り600m〜）で、同じ筋の前`PREEMPT_LOOK`m以内の馬に
 * `PREEMPT_CLOSING`m/s以上の速さで迫っていれば、詰まる前に空いた筋へ移る（直線なら内も）。仮。 */
const PREEMPT_LOOK = 6;
const PREEMPT_CLOSING = 0.2;
/** 追突の歯止めのために、前の馬を「前の馬」の距離よりこれだけ遠くまで見る(m)。 */
const FRONT_LOOK_EXTRA = 3;
/** 横の重なりの判定の遊び（浮動小数の誤差でゲートの隣どうしが重なりと判定されないように）。 */
const LANE_EPS = 1e-6;

// ===== 速いペースで前の馬の脚が多く減る（段2.5で採用・`devlog/wave17.md`§1・§2）=====
// 道中、先頭に近い馬ほど、共通ペースの倍率が`PACE_FRONT_FLOOR`を超えたぶんだけ脚の減りが増える。全馬同じ規則。
/** 先頭から`PACE_FRONT_FULL`mまでの馬は「前の馬」の度合い1、そこから`PACE_FRONT_SPAN`mかけて0へ（直線）。仮。 */
const PACE_FRONT_FULL = 10;
const PACE_FRONT_SPAN = 25;
/** 道中の共通ペースの倍率がこの値を超えたぶんだけ、前の馬の脚の減りを増やす。仮。 */
const PACE_FRONT_FLOOR = 0.96;
/** 脚の減りを`1 + この値 × 前の度合い × (ペース − 下限)`倍（ペース1.0で先頭は+40%）。仮。 */
const PACE_FRONT_DRAIN = 10;
// ===== 内の芝の傷み（段2.5で採用・同上）=====
// 芝で、その日の柵から見た地面の傷み（`input.turfWearBands`＝`data/turfRail.js`の`turfGroundFor`の`bands`。
// 柵から`x`mの傷みは`wearAtLane(bands, x)`）が大きい筋ほど、進む距離が減る。
// `input.turfWearBands`が無ければ`input.turfWear`（0〜1）を「柵沿いでその値・4.4mで0の直線」として読む（道具・テスト用）。
// ⭐どの馬も（プレイヤーの馬もNPCも）同じ傷みを見て、荒れた内へ寄るのを手前で止める（CLAUDE.md §1）。
/** 1つの帯の傷みが効く幅(m)。帯の内側の端で全部・この幅で0の直線（4頭分）。仮。`data/turfRail.js`と同じ値。 */
const WEAR_WIDTH = WEAR_BAND_M;
/** 傷み1の筋で進む距離の目減り（割合）。仮。 */
const WEAR_LOSS = 0.02;
/** 内へ寄るのを「傷み×この値」mより外で止める（傷み1で2頭分）。仮。 */
const WEAR_AWARE_FLOOR = 2.2;

// ===== 判断カードの横の意図とNPCの選び方（段3・2026-11-29・`devlog/wave17.md`§3-1・§3-2・§5）=====
// ⭐択ごとに横の動き（`data/judgmentSituations.js`の`lane`）を持つ。**処理は全馬共通**（プレイヤーの馬もNPCも同じ動き）。
// ⭐NPCの騎手も同じ節目（道中＝距離の半分・直線＝最後の直線の入口の250m手前）で同じ4択から選ぶ（CLAUDE.md §1）。
// 週ごとのレースのプレイヤーの馬もこの規則で選ぶ（カードを手で選ぶのは夢のダービーだけ＝`plan.manualSelf`）。
// ⚠️値は全部**仮**（出典に数字なし）。
/** 横の意図の最初の動きを、選んでからこの秒数のあいだ毎ステップ試す（入れなければやめる）。仮。 */
const LANE_INTENT_TRY_SECONDS = 4;
/** 意図ごとに、詰まってから進路を探すまでの我慢の秒数に掛ける倍率。仮。 */
const LANE_INTENT_PATIENCE = Object.freeze({ rail: 3, tuck: 2, inside: 4 });
/** 「内で待つ（rail）」：コーナーと最後の直線の中でも内へ寄る1ステップの確率。仮。 */
const RAIL_DRIFT_PROB = 0.75;
/** 「位置を下げる（tuck）」：前この距離(m)以内・横2頭分以内の一番近い馬の真後ろの筋へ入り、`TUCK_GAP`m後ろに付く
 * （狙いの位置を置き換えるのは、その位置との差が`TUCK_SNAP`m以内のとき）。仮。 */
const TUCK_LOOK = 12;
const TUCK_GAP = 3;
const TUCK_SNAP = 6;
/** 「外に出す（out・out2）」：前この距離(m)以内の馬の外1〜4頭分（out2は2〜5頭分）で、前`OUT_LOOK`m・後ろ2馬身空いた筋へ。仮。 */
const OUT_LOOK = 12;
/** 「外から一気に・大外から（wide）」：前`WIDE_AHEAD`m〜後ろ`WIDE_BEHIND`mにいる馬の一番外のさらに1頭分外へ。仮。 */
const WIDE_AHEAD = 30;
const WIDE_BEHIND = 5;
/** 「内を突く・内から抜く（inside）」：最初の狙いを決めるときに見る前の馬の距離(m)／直線の間ずっと狙うときに見る距離(m)。仮。 */
const INSIDE_LOOK = 8;
const INSIDE_LOOK_STRETCH = 6;
/** NPCの選び方の乱数の強さ（点数に足すガンベル乱数の倍率＝点数のソフトマックスの温度）。仮。 */
const NPC_CARD_NOISE = 0.5;
/** NPCの点数（道中）。前へ出る量 ×（手応え×`MID_LEGS` − 流れ×`MID_PACE` ± `MID_FRONT_STYLE`）＋択の素点＋周りの項。仮。
 * ⚠️「内で待つ（rail）」の素点は2026-11-29に試しの0.5→0.8（NPCが内に多く集まり、プレイヤーが毎回「内で待つ」を選ぶ
 * 決まった選び方が勝ち切れなくなる。夢のダービーで後から見た最善との差が3組の種で7.5〜11.5→10.5〜14.0ポイント。`devlog/wave17.md`§5）。 */
const NPC_MID_LEGS = 6;
const NPC_MID_PACE = 15;
const NPC_MID_FRONT_STYLE = 0.3;
const NPC_MID_PRIOR = Object.freeze({ rail: 0.8, hold: 0.5, tuck: 0, out: 0, out2: -0.6 });
/** NPCの点数（直線）。早い択は`+(手応え×STR_LEGS + 前の区分なら0.2)`、待つ択はその逆符号。仮。 */
const NPC_STR_LEGS = 4;
/** 芝の傷みを見る重み（内の択は引く・外の択は足す）。仮（試しの最終の設定）。 */
const NPC_RAIL_WEAR = 0.8;
const NPC_OUT_WEAR = 0.4;

// ===== 包まれたときの3択と斜行の判定（6-1・2026-11-29・`devlog/wave18.md`§1。決定は`devlog/wave17.md`§7）=====
// ⭐直線のカードの地点で包まれている馬（`boxedAmong`）は、位置の4択の代わりに`SITUATION_CHOICES.boxed`の3択から選ぶ
// （じっと待つ＝rail／強引に割って出る＝force／一度下げて外へ回す＝wide）。全馬同じ（CLAUDE.md §1）。
/** 包まれた＝同じ筋の前`BOXED_AHEAD`m以内に馬がいて、外の筋（横`BOXED_OUT_FROM`〜`BOXED_OUT_TO`m外）の
 * 鼻先の差`BOXED_SIDE`m未満にも馬がいる。⚠️仮（試しの`scratchpad/lane3b/boxed.mjs`と同じ値）。 */
export const BOXED_AHEAD = 4;
export const BOXED_SIDE = 3;
export const BOXED_OUT_FROM = 0.5;
export const BOXED_OUT_TO = 2.2;
/** 「強引に割って出る（force）」：割って入る筋の前に空いていてほしい距離(m)。後ろは見ない。仮。 */
const FORCE_AHEAD_CLEAR = 1.0;
/** 押しのけた相手の速さを落とす量(m/s)と、押しのけた自分の速さを落とす量(m/s)。1回の割って出る動きにつき相手1頭に1回。仮。 */
const FORCE_BUMP_DV = 0.8;
const FORCE_BUMP_SELF_DV = 0.3;
/** 割って出る間の我慢の秒数の倍率（詰まったらすぐ進路を探す）。仮。 */
const FORCE_PATIENCE = 0.5;
/** ⭐攻める得（2026-11-29のユーザー決定・`devlog/wave19.md`§6・§7）：割って入る動きを始めた後、直線の追い出しの速さ（`kickMul`）に
 * **脚質ごとの量**`FORCE_BREAK_KICK_BY_STRATEGY[脚質]`を足す（差し・追込は割って出た後に伸びる・逃げ・先行は伸びない）。
 * ⚠️それまで（`devlog/wave19.md`§1・§3のbG4d3）はカードの地点の残った脚で決めていた（レースの前に見えない手がかりで、
 * 一番得な攻め方が「脚の残る馬だけ」になっていた。§5）。
 * 割って入る最初の動きで脚（`energy`）を`FORCE_BREAK_DRAIN`引く。値はすべて仮（同じ鞍で比べた表＝`devlog/wave19.md`§7。
 * 0.04では差し・追込だけ攻める得がプレイヤーの年+0.3勝で種の幅が0をまたいだ。0.10は「全部攻める」が世界の馬の平均で0に近づいた）。 */
export const FORCE_BREAK_KICK_BY_STRATEGY = Object.freeze({ nige: 0, senko: 0, sashi: 0.08, oikomi: 0.08 });
export const FORCE_BREAK_DRAIN = 0.03;
/** NPCの点数（包まれたときの「強引に割って出る」）：`NPC_FORCE_BASE + NPC_FORCE_COURAGE × 度胸`（度胸0〜1）。仮。 */
const NPC_FORCE_BASE = 0;
const NPC_FORCE_COURAGE = 0.8;
/** 斜行の記録：筋に入って（押しのけて）からこの秒数のあいだに相手が手綱を引いたら「手綱を引かせた」。仮。 */
const FOUL_WINDOW_SECONDS = 2.0;
/** ⭐攻めたときの損（2026-11-29のユーザー決定「重くする」・`devlog/wave19.md`§1・§3）：押しのけた瞬間、自分の鼻先が相手より
 * この距離(m)以上前なら（相手の前をカットした形）、相手はその場で手綱を引く（`BLOCK_CHECK_*`と同じ減速）＝記録は「手綱を引かせた」
 * （相手が0.4秒以内の後ろに入線すれば降着）。⚠️仮（半馬身。値の根拠は同じ鞍で比べた年の収入の表だけ）。 */
export const FORCE_BUMP_CHECK_LEAD = HORSE_LENGTH / 2;
/** 手綱を引かせた相手が、加害馬の後ろこの秒数以内（画面の時計）に入線したら「降着に当たる妨害」。仮。 */
const FOUL_DEMOTE_SECONDS = 0.4;

/** ⭐直線の4択のうち「早く追う」択（早い択で、横の動きを持たない＝すぐ追い出す・早めに仕掛ける・ここで追い出す・今すぐ追い出す）。
 * 包まれていない鞍で構えが"force"のときに選ぶ（`decideCard`・`devlog/wave19.md`§6）。 */
export function isEarlyPush(choice) {
  return !!choice?.early && (choice.lane ?? "hold") === "hold";
}

/** 割って出た後の追い出しの速さに足す量（`FORCE_BREAK_KICK_BY_STRATEGY`）。脚質が分からなければ0。 */
export function forceBreakKickOf(strategy) {
  return FORCE_BREAK_KICK_BY_STRATEGY[strategy] ?? 0;
}

/**
 * ⭐包まれているか（全馬共通の判定。simの中のNPCの節目と、夢のダービーの画面の両方が使う）。
 * @param {number} dSelf - 自分の距離(m)
 * @param {number} xSelf - 自分の横の位置(m)
 * @param {{d:number, x:number}[]} others - 自分以外の馬の距離・横の位置（ゴール前の馬だけ）
 */
export function boxedAmong(dSelf, xSelf, others) {
  let ahead = false;
  let outBusy = false;
  for (const o of others) {
    const dd = o.d - dSelf;
    const dx = o.x - xSelf;
    if (dd > 0 && dd < BOXED_AHEAD && Math.abs(dx) < LANE_WIDTH) ahead = true;
    if (Math.abs(dd) < BOXED_SIDE && dx >= BOXED_OUT_FROM && dx < BOXED_OUT_TO) outBusy = true;
    if (ahead && outBusy) return true;
  }
  return false;
}

/** その距離の直線の水準（`STRETCH_KICK_BY_DISTANCE`を線形につなぐ）。 */
export function stretchKickLevelAt(distance) {
  const a = STRETCH_KICK_BY_DISTANCE;
  if (distance <= a[0][0]) return a[0][1];
  for (let i = 1; i < a.length; i += 1) {
    if (distance <= a[i][0]) {
      const [d0, v0] = a[i - 1];
      const [d1, v1] = a[i];
      return v0 + (v1 - v0) * ((distance - d0) / (d1 - d0));
    }
  }
  return a[a.length - 1][1];
}

/** 直線の水準が1.0でないぶんだけ、レース全体の平均の速さが変わる。その補正（調和平均）。
 * ⭐これを`vPar`に掛けておくと、直線の水準を動かしても勝ちタイムが狙いからずれない。 */
function stretchTimeCorrection(distance, kickLevel) {
  const s = Math.min(STRETCH_METERS, distance);
  return distance / (distance - s + s / kickLevel);
}

/** 調子の倍率を3つの能力（スピード・瞬発力・勝負根性）に掛ける。1またはundefinedならそのまま返す。 */
function withFormFactor(ab, factor) {
  if (factor == null || factor === 1) return ab;
  return { ...ab, speed: ab.speed * factor, sharpness: ab.sharpness * factor, grit: ab.grit * factor };
}

/** 直線で出せる速さのうち、能力の部分（瞬発力・スピード・勝負根性・パワー）。 */
function stretchAbilityOf(ab) {
  return STRETCH_ABILITY_SCALE * (0.075 * ab.sharpness + 0.045 * ab.speed + 0.03 * ab.grit + 0.05 * ab.power);
}
// 直線で追い出すまでの待ち時間(秒)。逃げほど早く、追込ほど遅い。
const KICK_DELAY_BY_STRATEGY = Object.freeze({ nige: 0.5, senko: 1.2, sashi: 2.0, oikomi: 2.8 });

// 判断カードの積極性（0..1）。中立値＝カードを選んでいない状態。
export const NEUTRAL_MID_AGGRESSION = 0.35;
export const NEUTRAL_STRETCH_AGGRESSION = 0.4;

/**
 * 道中の択の積極性（0〜1）。⭐**`data/judgmentSituations.js`の`aggression`をそのまま読む。**
 * ⚠️2026-09-08にこの形へ変えた（`devlog/wave05.md`§57）。それ以前は`forward`（前へ行く）を
 * 主・`effect`を従とする式で、`forward: false`の択が一律0.15になっていた。
 * ⭐中立値（カード未選択）は0.35なので、**位置を動かさないはずの択が中立値を下回り、
 * 中団で「内で待つ」を選ぶと8.1番手ぶん下がっていた**（71回中71回・最大11番手）。
 * ⚠️`aggression`を持たない択（通常レースの`SITUATIONS`）は従来の式で計算する。
 * @param {{aggression?:number, forward?:boolean, effect?:number}} move
 */
export function midAggressionOf(move) {
  if (typeof move?.aggression === "number") return Math.max(0, Math.min(1, move.aggression));
  const base = move?.forward ? 0.55 : 0.15;
  return Math.max(0, Math.min(1, base + (move?.effect ?? 0) * 0.08));
}

/** 直線の択の積極性。`early`（早く仕掛ける）が主。 */
export function stretchAggressionOf(move) {
  const base = move?.early ? 0.6 : 0.2;
  return Math.max(0, Math.min(1, base + (move?.effect ?? 0) * 0.09));
}

/**
 * レースの入力から芝の傷みの帯を取り出す（`input.turfWearBands`があればそれ・無ければ`input.turfWear`を柵沿いの1本の帯にする）。
 * @returns {{ from: number, amount: number }[]}
 */
function wearBandsOf(input) {
  if (Array.isArray(input.turfWearBands)) {
    return input.turfWearBands
      .filter((b) => b && Number.isFinite(b.from) && Number.isFinite(b.amount) && b.amount > 0)
      .map((b) => ({ from: b.from, amount: b.amount }));
  }
  const w = clamp(input.turfWear ?? 0, 0, 1);
  return w > 0 ? [{ from: 0, amount: w }] : [];
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 騎手の度胸から、判断カードで覆せる量の倍率を出す。度胸50で1.0（中立）。
 * ⚠️係数（0.7＋0.6×）は馬の賢さと同じ形を借りた仮値。根拠は無い。
 * 騎手が渡らなければ1.0（夢のダービー＝トップジョッキー・度胸の差を作らない）。
 */
function courageScale(jockey) {
  if (!jockey || typeof jockey.courage !== "number") return 1;
  return 0.7 + 0.6 * clamp(jockey.courage / 100, 0, 1);
}

/** 騎手の適性が脚の総量に掛かる幅。1±この値の半分。⚠️根拠は無い（較正で決めた値）。
 * ⭐0.12で始めたが、**対照実験で0.14着しか動かず騎手が飾りだった**ため0.30へ上げた
 * （`devlog/wave08.md`§3の計測）。騎手の段位は中央に寄って分布するので、
 * 幅の数字ほどには実効の差が出ない。
 * ⭐**2026-09-16に0.30→0.70へ上げた**（ユーザー決定「騎手の効き幅を馬の1.5倍に」）。
 * 対照実験で0.35着→**0.89着**。同じ実験での馬の芝ダ適性は0.57着なので1.56倍
 * （`devlog/wave08.md`§6-6）。⚠️§3の「馬の適性より小さく保つ」はこの決定で逆になった。 */
const JOCKEY_EFFECT_SPAN = 0.7;

/**
 * 騎手の適性3つ（今日の脚質・距離帯・馬場）の平均から、脚の総量に掛ける倍率を出す。
 * 2026-09-16のユーザー決定「適性3つ＋度胸」。騎手が渡らなければ1.0。
 */
export function jockeyAptitudeFactor(jockey, strategy, distance, surface) {
  if (!jockey?.aptitudes) return 1;
  const band =
    distance <= 1400 ? "sprint" : distance <= 1800 ? "mile" : distance <= 2400 ? "intermediate" : "long";
  const keys = [`strategy:${strategy}`, `distance:${band}`, `surface:${surface}`];
  let sum = 0;
  let n = 0;
  for (const key of keys) {
    const grade = jockey.aptitudes[key];
    if (grade == null) continue;
    sum += gradeNorm(grade);
    n += 1;
  }
  if (n === 0) return 1;
  return 1 + JOCKEY_EFFECT_SPAN * (sum / n - 0.5);
}

/**
 * ⭐そのレースの出走馬の強さ（0〜1）。simが実際に読む6軸の平均を、出走馬全部で平均する。
 * ⚠️賢さ・丈夫さ・柔軟性は入れない——この3つは速度そのものを決めていないため。
 * ⚠️**「一番強い馬」ではなく「出走馬の平均」を使う**。実測すると、一番強い馬の能力は
 * 未勝利0.5976・重賞0.6180で差が0.02しかないが（強い馬は未勝利戦にも紛れている）、
 * 出走馬の平均は0.4779と0.5195で差が0.042ある。クラスの差がタイムに出るのは平均のほう。
 */
export function fieldLevelOf(entries, surface, distance) {
  let sum = 0;
  for (const e of entries) {
    const a = normalizedAbilities(e.horse);
    const raw = (a.speed + a.stamina + a.sharpness + a.grit + a.power + a.mentalStrength) / 6;
    // ⭐**そのレースでの強さ**にする——6軸の平均だけでは足りない。
    // ⚠️距離適性を掛けないと、長距離向きの馬ばかりの1600mのレースが「強いメンバー」に
    // 見えてしまう（実測：着順との相関は距離適性が−0.708で他の全部を上回る）。
    // ⚠️芝ダ適性を掛けないと、その馬場に向いていない馬の集まりが速く走ることになる。
    sum += raw * distanceAptitude(e.horse, distance) * surfaceFactorFor(e.horse.surfaceAptitude, surface);
  }
  return entries.length > 0 ? sum / entries.length : FIELD_LEVEL_REF;
}

/** 出走馬の強さから、基準速度に掛ける倍率を出す。重賞の平均で1.00になる。 */
export function fieldSpeedFactor(entries, surface, distance) {
  const level = fieldLevelOf(entries, surface, distance);
  return clamp(
    1 + FIELD_SPEED_SPAN * (level - FIELD_LEVEL_REF),
    FIELD_FACTOR_MIN,
    FIELD_FACTOR_MAX
  );
}

/**
 * レースを1本走らせる。自己完結の純関数（同じ入力なら常に同じ結果）。
 * @param {object} input
 * @param {number|string} input.seed - `saveSeed`
 * @param {string} input.raceKey - そのレースを一意に識別するキー
 * @param {number} [input.distance] - m
 * @param {{num:number,horse:object,isSelf?:boolean}[]} input.entries - 馬番昇順
 * @param {object} input.plan - 作戦。`{ selfNum, strategies: {馬番:脚質}, moves: [{at,phase,forward,early,effect}] }`
 * @param {number} [input.fieldFactor] - 基準速度に掛ける倍率を、出走馬から計算せずに直に渡す。
 *   ⚠️夢のダービーだけが使う（史実馬の能力値は架空馬と別の物差しなので、
 *   `fieldSpeedFactor`の較正範囲の外に出る。`devlog/wave08.md`§6）
 * @param {number} [input.timeScale] - ゴールタイム正規化の倍率。フォーク時に基準の値を引き継ぐ
 * @param {object} [input.trendBase] - レース傾向の「なりやすさ」
 * @returns {object} 下記の`result`
 */
export function runRaceSim(input) {
  const {
    seed,
    raceKey = "race",
    distance = 2400,
    surface = "turf",
    condition = "good",
    // ⚠️適性の係数（芝ダ・道悪・騎手）を効かせるか。既定はON。
    // 夢のダービーだけOFFにしている——史実馬の芝ダ適性がランダムに振られたままで、
    // ダービー馬が「芝×」になる状態のため（`devlog/wave08.md`§4）。
    aptitudeFactors = true,
    entries,
    plan,
    trendBase = DERBY_TREND_BASE,
  } = input;
  const n = entries.length;
  const dtRaw = SIM_DT;
  // ⭐基準速度(m/s)。⚠️2026-09-16まで全レース共通の固定値（16.44m/s）だった
  // ——実測すると芝2000mの300本の勝ちタイムの幅が**0.00秒**、生タイムと出走馬の能力平均の
  // 相関は**0.085**（ほぼ無相関）で、強い馬が揃っても弱い馬が揃ってもタイムが同じだった。
  // 今は「その馬場・距離の基準タイム（史実）」を「出走馬の強さ」で割ったものを狙う。
  const fieldFactor = input.fieldFactor ?? fieldSpeedFactor(entries, surface, distance);
  const targetSeconds = parSecondsFor(surface, distance) / fieldFactor;
  const kickLevel = stretchKickLevelAt(distance);
  const vPar =
    distance /
    (SIM_SPEED_EFFICIENCY *
      speedEfficiencyAt(surface, distance) *
      stretchTimeCorrection(distance, kickLevel) *
      Math.max(targetSeconds - SIM_START_OVERHEAD_SECONDS, 1));
  // ⭐ステップ数はこのレースの狙いのタイムから決める（距離が短いほど配列が小さくて済む）。
  // 打ち切りは`MAX_SIM_SECONDS`。1.6倍の余裕は、全馬が距離不足で垂れても届く幅として置いた。
  const steps = Math.ceil(Math.min(MAX_SIM_SECONDS, targetSeconds * 1.6) / dtRaw) + 1;
  const dStretch = distance - STRETCH_METERS;

  const strategyList = entries.map((e) => plan.strategies[e.num] ?? "senko");
  const trend = decideRaceTrend({ seed, raceKey, strategies: strategyList, base: trendBase });

  // ===== 各馬の固定パラメータ =====
  const traits = entries.map((e, i) => {
    const rand01 = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "horse", e.num);
    // ⭐調子と馬体重の倍率（`domain/horseForm.js`の`formFactorOf`・⑭ step2）は、スピード・瞬発力・
    // 勝負根性の3つだけに掛ける（`arch/horse.md`「出来」）。渡されない（夢のダービー・古い呼び出し）なら1。
    // ⚠️出走馬の強さ（`fieldLevelOf`・狙いのタイム）には掛けない——調子でレース全体のタイムは動かさない。
    const ab = withFormFactor(normalizedAbilities(e.horse), e.formFactor);
    const staminaApt = staminaAptitude(e.horse, distance);
    const shortfall = shortfallOf(e.horse, distance);
    const adapt = trendAdaptationOf(e.horse, trend);
    // ⭐適性の係数3つ（2026-09-16のユーザー決定・`devlog/wave08.md`§2）。
    // 距離適性と同じ場所＝脚の総量に掛ける。`arch/race-sim.md`冒頭「最大の逆転要因は
    // 適性（距離・馬場・戦法）。騎手の適性10個と馬の適性が同じレースに掛かる」。
    const surfaceFactor = aptitudeFactors ? surfaceFactorFor(e.horse.surfaceAptitude, surface) : 1;
    const mudFactor = aptitudeFactors ? mudFactorFor(e.horse.mudAptitude, condition) : 1;
    // ⚠️`jockeyPenalty`は疲労（`domain/fatigue.js`）。1で無補正。
    const jockeyFactor = aptitudeFactors
      ? jockeyAptitudeFactor(e.jockey, strategyList[i], distance, surface) * (e.jockeyPenalty ?? 1)
      : 1;
    const capacity = staminaCapacity({
      staminaNorm: ab.stamina,
      distanceApt: staminaApt * surfaceFactor * mudFactor * jockeyFactor,
      trendAdaptation: adapt,
    });
    const strategy = strategyList[i];
    const dash = 0.5 * ab.speed + 0.3 * ab.power + 0.2 * ab.mentalStrength + (rand01() - 0.5) * 0.3;
    return {
      num: e.num,
      isSelf: !!e.isSelf,
      ab,
      staminaApt,
      shortfall,
      adapt,
      capacity,
      strategy,
      dash: clamp(dash, 0, 1),
      // ⚠️発走の加速に要する秒数（2.1〜3.6秒）。⚠️**下限をSTART_ACCEL_LIMITで届く時間
      // （約2.05秒）より短くしないこと**——短くすると加速度の上限側が効いて全馬が
      // まったく同じ加速をし、発走の差が消える（実測で全18頭の距離が小数点以下まで一致した）。
      accelSeconds: 3.6 - 1.5 * clamp(dash, 0, 1),
      // 判断カードで覆せる量の倍率。`arch/race-sim.md`「覆せる量＝基準幅×馬の賢さ×騎手の度胸×疲労」。
      // ⚠️疲労はまだ入っていない（プレイヤーの疲労は`domain/weekResults.js`が別に扱う）。
      // 騎手が渡らないレース（夢のダービー＝トップジョッキー）は度胸の項が1.0になる。
      cardScale: (0.7 + 0.6 * ab.wisdom) * courageScale(e.jockey),
      // 部品2：脚質の帯の中の1点。精神力が高いほど帯の前寄りに付ける。
      baseGap: (() => {
        const [lo, hi] = TARGET_GAP_BAND[strategy] ?? TARGET_GAP_BAND.sashi;
        const frac = (1 - BAND_MENTAL_WEIGHT) * rand01() + BAND_MENTAL_WEIGHT * (1 - ab.mentalStrength);
        return lo + (hi - lo) * frac;
      })(),
      // 部品3：位置を守る強さ。
      posGain: POSITION_GAIN_MIN + POSITION_GAIN_SPAN * ab.wisdom,
      // 部品4：揺れを引く乱数（積分の中で毎ステップ消費する。⚠️消費の順番が変わると
      // `resumeRaceSim`のフォーク前が一致しなくなるので、位相に関わらず必ず引くこと）。
      wanderRand: streamRandom(seed, RNG_STREAMS.SIM, raceKey, "wander", e.num),
      // 部品5：道中の仕掛け。回数は0/1/2、地点はMOVE_ZONE_FROM〜TOの間。
      moves: (() => {
        const r = rand01();
        const count = r < 0.3 ? 0 : r < 0.8 ? 1 : 2;
        const front = strategy === "nige" || strategy === "senko";
        const out = [];
        for (let k = 0; k < count; k += 1) {
          const at = MOVE_ZONE_FROM + (MOVE_ZONE_TO - MOVE_ZONE_FROM) * rand01();
          // 前で運ぶ馬はまれに下げるだけ。後ろの馬は前へ上がる（負＝目標差が縮む＝前へ）。
          const size = 0.7 + 0.6 * ab.mentalStrength;
          const delta = front
            ? (rand01() < 0.2 ? (2 + 3 * rand01()) * size : -(1 + 2 * rand01()) * size)
            : -(3 + 6 * rand01()) * size;
          out.push({ at, delta });
        }
        return out.sort((a, b) => a.at - b.at);
      })(),
      kickDelay: (KICK_DELAY_BY_STRATEGY[strategy] ?? 2) + (rand01() - 0.5) * 0.8,
      weight: weightFactor(REFERENCE_WEIGHT_KG, distance),
    };
  });

  // ===== 判断カード（馬ごとの状態。段3・`devlog/wave17.md`§5） =====
  // ⭐全馬が同じ節目で同じ4択から選ぶ（NPCは`decideCard`の規則で）。プレイヤーの馬だけは、
  // `plan.moves`に手で選んだ択があればそれを使う（フォークで差し替わる部分）。
  // ⭐`plan.manualSelf`（夢のダービー）のときは、プレイヤーの馬は規則で選ばない（画面のカードを待つ）。
  // 週ごとのレース（`manualSelf`無し）はプレイヤーの馬もNPCと同じ規則で選ぶ（CLAUDE.md §1）。
  const selfIndex = entries.findIndex((e) => e.num === plan.selfNum);
  const midMove = (plan.moves ?? []).find((m) => m.phase === "mid") ?? null;
  const stretchMove = (plan.moves ?? []).find((m) => m.phase === "stretch") ?? null;
  const midAgg = new Float64Array(n).fill(NEUTRAL_MID_AGGRESSION);
  const strAgg = new Float64Array(n).fill(NaN); // NaN＝直線の択なし（脚質の待ち時間のまま）
  const midAt = new Float64Array(n).fill(Infinity); // 択が効き始める時刻（積分の中の秒）
  const strAt = new Float64Array(n).fill(Infinity);
  const midLane = new Array(n).fill(null); // 横の意図（`lane`）
  const strLane = new Array(n).fill(null);
  const midDone = new Uint8Array(n); // その節目で選び終えたか
  const strDone = new Uint8Array(n);
  const laneShot = new Uint8Array(n); // 横の意図の最初の動きを済ませたか（1＝道中・2＝直線のビット）
  const cardChoices = []; // 規則で選んだ択の記録（計測・実況用）
  // 斜行の記録（6-1）。⭐自分の1歩で動いた馬だけが加害馬になる（押しのけられて動いた馬は記録しない）。
  // cuts: {off, vic, t, d, cause("force"|"jockey"), bump, checked(相手が加害馬のせいで手綱を引いた)}
  const cuts = [];
  const openCut = new Int32Array(n).fill(-1); // 被害馬ごとの、まだ反応を見ている記録の番号
  const moveKind = new Array(n).fill(null); // 今向かっている横の狙いを決めた動き（"force"|"fade"|"jockey"。狙いに着いたら消す）
  const bumped = new Set(); // 押しのけた組（off*n+vic）。1回の割って出る動きにつき1回だけ
  // 攻める得（`FORCE_BREAK_*`）：最初に割って入る動きを始めた時刻（Infinity＝まだ）。
  const freedAt = new Float64Array(n).fill(Infinity);
  if (selfIndex >= 0) {
    if (midMove) {
      midAgg[selfIndex] = midAggressionOf(midMove);
      midAt[selfIndex] = midMove.at;
      midLane[selfIndex] = midMove.lane ?? null;
      midDone[selfIndex] = 1;
    }
    if (stretchMove) {
      strAgg[selfIndex] = stretchAggressionOf(stretchMove);
      strAt[selfIndex] = stretchMove.at;
      strLane[selfIndex] = stretchMove.lane ?? null;
      strDone[selfIndex] = 1;
    }
    if (plan.manualSelf) {
      midDone[selfIndex] = 1;
      strDone[selfIndex] = 1;
    }
  }

  // ===== 積分 =====
  const dist = new Float32Array(n * steps);
  const d = new Float64Array(n);
  const v = new Float64Array(n);
  const energy = new Float64Array(n).fill(1);
  const stretchEnterT = new Array(n).fill(null);
  const energyAtStretch = new Float64Array(n);
  const finishTime = new Array(n).fill(null);
  // 適正距離を下回るレースで道中に後ろへずれた量(m)。道中でのみ更新し、直線に入ってからは
  // 最後の値を保持する（`sim/stamina.js`の`shortfallOf`・`devlog/wave04.md`§40-2）。
  const lagNow = new Float64Array(n);
  // 部品4の揺れの現在値と、部品5の仕掛けが始まった時刻（-1＝まだ始まっていない）。
  const wanderNow = new Float64Array(n);
  const moveStartT = new Float64Array(n * MAX_MOVES).fill(-1);
  let dRef = 0;
  let lastStep = steps - 1;
  // 直線の基準になる「残りの脚」＝先頭が直線に入った瞬間の出走馬の中央値。
  // ⭐脚の絶対量は距離で大きく違う（直線入口の中央値：1200mで0.79・2400mで0.28。実測）ので、
  // 直線の伸びは「周りの馬より脚が残っているか」で決める。
  let energyRef = null;
  // 直線（残り600m）のペースの水準＝レース傾向の終盤の平均 × 距離ごとの水準。
  const uStretch = dStretch / distance;
  let stretchPace = 0;
  for (let k = 0; k < 8; k += 1) {
    stretchPace += paceMultiplierAt(trend, uStretch + ((1 - uStretch) * (k + 0.5)) / 8) / 8;
  }
  stretchPace *= kickLevel;
  const abilityRef = traits.reduce((sum, tr) => sum + stretchAbilityOf(tr.ab), 0) / Math.max(1, n);

  // ===== 内外（横の位置）の準備（`devlog/wave16.md`§6） =====
  // ⭐コースの形は呼び出し側が`course`で渡すか、`courseId`から引く。どちらも無ければ一般形（仮）。
  const course =
    input.course ??
    (input.courseId ? courseShapeFor(input.courseId, surface, distance) : genericCourseShape(distance));
  const corners = course.corners;
  const nCorner = corners.length;
  const cornerKappa = corners.map((c) => c.angle / Math.max(1e-9, c.to - c.from));
  // 外へ出られる上限＝幅員の狭いほう − 1頭分（外ラチに接しない）。
  const xMax = Math.max(LANE_WIDTH, course.width.min - LANE_WIDTH);
  const finalStraightFrom = distance - course.finalStraight;
  // その日の芝の傷みの帯（芝だけ。無ければ傷みなし）と、柵沿いの傷み（荒れた内を避ける・NPCの択の点数が読む）。
  const wearBands = surface === "turf" ? wearBandsOf(input) : [];
  const wear = wearAtLane(wearBands, 0);
  // 傷みが届く一番外（柵から何m）。これより外の筋は傷みを計算しない。
  const wearReach = wearBands.reduce((m, b) => Math.max(m, b.from + WEAR_WIDTH), 0);
  // 内へ寄るのを止める位置（荒れた内を避ける。全馬同じ）。
  const xDriftFloor = WEAR_AWARE_FLOOR * wear;
  // ⭐ゲートの位置は馬番から（走らない馬の馬番は欠番のまま＝その枠は空く。`devlog/wave16.md`§5）。
  // ⚠️幅員に収まらない多頭数（昔の20頭を超えるレース）だけ、ゲートの間隔を詰める。
  const maxNum = entries.reduce((m, e) => Math.max(m, e.num), 1);
  const gateSpacing = maxNum > 1 ? Math.min(LANE_WIDTH, xMax / (maxNum - 1)) : LANE_WIDTH;
  const x = new Float64Array(n);
  const xTarget = new Float64Array(n);
  const blockedNow = new Float64Array(n); // 今、続けて詰まっている秒数（我慢の判定に使う）
  const blockedTotal = new Float64Array(n); // 詰まっていた秒数の合計（積分の中の秒）
  const blockedStretch = new Float64Array(n); // そのうち直線（残り600m〜）
  const extraMeters = new Float64Array(n); // コーナーで外を回って余分に走った距離(m)
  const lateral = new Float32Array(n * steps);
  // 判断カードの節目（距離）。直線の節目は最後の直線の入口の250m手前（4コーナーの中）。
  // ⚠️直線のコースや短い距離で距離の半分より手前になるときは距離の半分にする（そのときは道中の節目が無い）。仮。
  const stretchCardFrom = Math.max(finalStraightFrom - STRETCH_CARD_BEFORE_METERS, distance / 2);
  const cornerPtr = new Int32Array(n);
  const aheadOf = new Int32Array(n).fill(-1);
  const swungOut = new Uint8Array(n); // 「外へ出す位置」で持ち出したか（1回だけ）
  // 詰まったときの損（`BLOCK_CHECK_*`）：引いている間の終わりの時刻・その間の速さの上限・追い出しをやり直す起点・最後に詰まった相手。
  const checkUntil = new Float64Array(n).fill(-1);
  const checkV = new Float64Array(n);
  const rekickFrom = new Float64Array(n).fill(-Infinity);
  const lastBlocker = new Int32Array(n).fill(-1);
  const stretchChecks = new Uint16Array(n); // 直線で手綱を引いた回数
  // 風の係数の平均（ゴールまで・計測用）。
  const windSum = new Float64Array(n);
  const windTime = new Float64Array(n);
  const windMidSum = new Float64Array(n); // 道中（発走の加速の後〜残り600m）だけの風の係数（計測用）
  const windMidTime = new Float64Array(n);
  const dOld = new Float64Array(n);
  const vOld = new Float64Array(n);
  const ord = Array.from({ length: n }, (_, i) => i); // dの大きい順（毎ステップ挿入ソートで並べ直す）
  const rankOf = new Int32Array(n);
  const laneTraits = entries.map((e, i) => {
    const laneRand = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "lane", e.num);
    const courage = typeof e.jockey?.courage === "number" ? 0.6 + 0.8 * clamp(e.jockey.courage / 100, 0, 1) : 1;
    return {
      laneRand,
      latSpeed: LATERAL_SPEED_MIN + LATERAL_SPEED_SPAN * traits[i].ab.wisdom,
      patience: (PATIENCE_BY_STRATEGY[traits[i].strategy] ?? 2) * courage * (0.75 + 0.5 * laneRand()),
      swingOut: !!SWING_OUT_STRATEGIES[traits[i].strategy],
    };
  });
  for (let i = 0; i < n; i += 1) {
    x[i] = Math.min(xMax, (entries[i].num - 1) * gateSpacing);
    xTarget[i] = x[i];
  }
  /** その馬の今の位置のコーナーの曲がり具合（κ＝角度÷区間の長さ。直線は0）。dは減らないので区間を前へ送るだけ。 */
  function kappaAt(i, di) {
    let p = cornerPtr[i];
    while (p < nCorner && corners[p].to <= di) p += 1;
    cornerPtr[i] = p;
    return p < nCorner && di >= corners[p].from ? cornerKappa[p] : 0;
  }
  function sortOrd() {
    for (let a = 1; a < n; a += 1) {
      const k = ord[a];
      const dk = d[k];
      let b = a - 1;
      while (b >= 0 && d[ord[b]] < dk) {
        ord[b + 1] = ord[b];
        b -= 1;
      }
      ord[b + 1] = k;
    }
    for (let r = 0; r < n; r += 1) rankOf[ord[r]] = r;
  }
  /** 脚が尽きた馬が外へ流れるか：同じ筋の後ろ`FADE_YIELD_LOOK`m以内に、自分より速い馬がいる間だけ（道をあける）。 */
  function fadeYields(i) {
    for (let q = rankOf[i] + 1; q < n; q += 1) {
      const k = ord[q];
      const gap = d[i] - d[k];
      if (gap > FADE_YIELD_LOOK) break;
      if (gap <= 0 || finishTime[k] != null) continue;
      if (Math.abs(x[k] - x[i]) < LANE_WIDTH - LANE_EPS && v[k] > v[i]) return true;
    }
    return false;
  }
  /** 横の位置`xNew`の筋が、前`aheadClear`m・後ろ`behindClear`mのあいだ空いているか。 */
  function laneFree(i, xNew, aheadClear, behindClear) {
    const r = rankOf[i];
    for (let q = r - 1; q >= 0; q -= 1) {
      const k = ord[q];
      if (d[k] - d[i] >= aheadClear) break;
      if (Math.abs(x[k] - xNew) < LANE_WIDTH - LANE_EPS) return false;
    }
    for (let q = r + 1; q < n; q += 1) {
      const k = ord[q];
      if (d[i] - d[k] >= behindClear) break;
      if (Math.abs(x[k] - xNew) < LANE_WIDTH - LANE_EPS) return false;
    }
    return true;
  }
  /** `xNew`へ動くと、縦に重なっている馬（鼻先の差が1馬身未満）に横から近づきすぎるか。 */
  function movesIntoOverlap(i, xNew) {
    const r = rankOf[i];
    for (let q = r - 1; q >= 0; q -= 1) {
      const k = ord[q];
      if (d[k] - d[i] >= HORSE_LENGTH) break;
      const gap = Math.abs(x[k] - xNew);
      if (gap < LANE_WIDTH - LANE_EPS && gap < Math.abs(x[k] - x[i])) return true;
    }
    for (let q = r + 1; q < n; q += 1) {
      const k = ord[q];
      if (d[i] - d[k] >= HORSE_LENGTH) break;
      const gap = Math.abs(x[k] - xNew);
      if (gap < LANE_WIDTH - LANE_EPS && gap < Math.abs(x[k] - x[i])) return true;
    }
    return false;
  }
  /** ⭐`xNew`へ動くと、後ろ2馬身未満の馬の筋に新しく入るか（JRA施行規程第112条の「2馬身」。`design/jra-courses.md`§6-1）。 */
  function wouldCut(i, xNew) {
    for (let q = rankOf[i] + 1; q < n; q += 1) {
      const k = ord[q];
      const gap = d[i] - d[k];
      if (gap >= MERGE_BEHIND_CLEAR) break;
      if (gap <= 0 || finishTime[k] != null) continue;
      if (Math.abs(x[k] - xNew) < LANE_WIDTH - LANE_EPS && Math.abs(x[k] - x[i]) >= LANE_WIDTH - LANE_EPS) return true;
    }
    return false;
  }
  /** 同じ筋で前`look`m以内の一番近い馬（いなければ-1）。 */
  function nearAheadIdx(i, look) {
    for (let q = rankOf[i] - 1; q >= 0; q -= 1) {
      const k = ord[q];
      if (d[k] - d[i] > look) break;
      if (d[k] > d[i] && Math.abs(x[k] - x[i]) < LANE_WIDTH - LANE_EPS) return k;
    }
    return -1;
  }
  /** 横の意図の最初の動きの行き先（今の筋のままなら`x[i]`・入れなければ-1）。 */
  function laneIntentTarget(i, intent) {
    if (intent === "out" || intent === "out2") {
      const a = nearAheadIdx(i, OUT_LOOK);
      const base = a >= 0 ? x[a] : x[i];
      const k0 = intent === "out2" ? 2 : 1;
      for (let k = k0; k <= k0 + 3; k += 1) {
        const xo = base + LANE_WIDTH * k;
        if (xo > xMax) break;
        if (xo > x[i] + LANE_EPS && laneFree(i, xo, OUT_LOOK, MERGE_BEHIND_CLEAR)) return xo;
      }
      return -1;
    }
    if (intent === "wide") {
      let m = x[i];
      for (let k = 0; k < n; k += 1) {
        if (k === i) continue;
        const dd = d[k] - d[i];
        if (dd > -WIDE_BEHIND && dd < WIDE_AHEAD) m = Math.max(m, x[k]);
      }
      const xo = Math.min(xMax, m + LANE_WIDTH);
      return xo > x[i] + LANE_EPS && laneFree(i, xo, 0, MERGE_BEHIND_CLEAR) ? xo : -1;
    }
    if (intent === "tuck") {
      let best = -1;
      let bd = Infinity;
      for (let q = rankOf[i] - 1; q >= 0; q -= 1) {
        const k = ord[q];
        const dd = d[k] - d[i];
        if (dd > TUCK_LOOK) break;
        if (dd > 0 && Math.abs(x[k] - x[i]) <= 2.2 * LANE_WIDTH + LANE_EPS && dd < bd) {
          bd = dd;
          best = k;
        }
      }
      if (best < 0) return -1;
      if (Math.abs(x[best] - x[i]) < LANE_WIDTH - LANE_EPS) return x[i];
      return laneFree(i, x[best], Math.max(0.1, bd - HORSE_LENGTH), DRIFT_BEHIND_CLEAR) ? x[best] : -1;
    }
    if (intent === "rail") {
      if (x[i] < LANE_EPS) return x[i];
      let found = -1;
      for (let xin = Math.max(0, x[i] - LANE_WIDTH); ; xin = Math.max(0, xin - LANE_WIDTH)) {
        if (!laneFree(i, xin, MERGE_AHEAD_CLEAR, DRIFT_BEHIND_CLEAR)) break;
        found = xin;
        if (xin === 0) break;
      }
      return found;
    }
    if (intent === "force") return x[i]; // 割って出る動きは下の毎ステップの判定で
    if (intent === "inside") {
      const a = nearAheadIdx(i, INSIDE_LOOK);
      const xin = (a >= 0 ? x[a] : x[i]) - LANE_WIDTH;
      if (xin < -LANE_EPS) return x[i];
      return laneFree(i, Math.max(0, xin), BLOCK_LOOK, MERGE_BEHIND_CLEAR) ? Math.max(0, xin) : -1;
    }
    return x[i];
  }
  /** NPCの選び方が見るもの（その馬のその時点）。 */
  function cardFeaturesOf(i, paceMulNow) {
    const a = nearAheadIdx(i, 10);
    const outFree = x[i] + LANE_WIDTH <= xMax && laneFree(i, x[i] + LANE_WIDTH, 10, MERGE_BEHIND_CLEAR);
    const inFree = x[i] >= LANE_WIDTH - LANE_EPS && laneFree(i, x[i] - LANE_WIDTH, 10, HORSE_LENGTH);
    const sorted = Array.from(energy).sort((p, q) => p - q);
    const med = Math.max(1e-6, sorted[Math.floor(n / 2)]);
    const courage = typeof entries[i].jockey?.courage === "number" ? clamp(entries[i].jockey.courage / 100, 0, 1) : 0.5;
    return {
      nearAhead: a >= 0,
      boxed: a >= 0 && !outFree,
      inFree,
      rail: x[i] < 2 * LANE_WIDTH + LANE_EPS,
      energyRel: energy[i] / med, // 手応え＝自分の脚÷全馬の脚の中央値
      fast: paceMulNow - 1, // 流れ＝共通ペースの倍率−1
      courage,
      strategy: traits[i].strategy,
      band: positionBandOf(rankOf[i] + 1, n),
    };
  }
  /** NPCの択の点数（仮。`devlog/wave17.md`§3-2）。 */
  function cardScore(phase, c, f) {
    const lane = c.lane ?? "hold";
    let sc = 0;
    if (phase === "mid") {
      const fw = midAggressionOf(c) - NEUTRAL_MID_AGGRESSION;
      const front = f.strategy === "nige" || f.strategy === "senko";
      sc += fw * (NPC_MID_LEGS * (f.energyRel - 1) - NPC_MID_PACE * f.fast + (front ? NPC_MID_FRONT_STYLE : -NPC_MID_FRONT_STYLE));
      sc += NPC_MID_PRIOR[lane] ?? 0;
      if (lane === "rail") sc += (f.rail ? 0.4 : 0) - NPC_RAIL_WEAR * wear + 0.3 * f.courage;
      if (lane === "tuck") sc += f.fast > 0 ? 0.3 : 0;
      if (lane === "out" || lane === "out2") sc += (f.boxed ? 0.8 : 0) + NPC_OUT_WEAR * wear;
    } else {
      sc += (c.early ? 1 : -1) * (NPC_STR_LEGS * (f.energyRel - 1) + (f.band === "lead" || f.band === "front" ? 0.2 : 0));
      if (lane === "rail") sc += 0.3 - NPC_RAIL_WEAR * wear;
      if (lane === "inside") sc += (f.inFree ? 0.6 : -0.4) + 0.4 * f.courage - NPC_RAIL_WEAR * wear;
      if (lane === "out") sc += (f.nearAhead ? 0.6 : -0.2) + NPC_OUT_WEAR * wear;
      if (lane === "wide") sc += (f.boxed ? 0.6 : -0.3) + NPC_OUT_WEAR * wear;
      // 包まれたときの「強引に割って出る」：度胸が高いほど選びやすい（6-1。決定は`devlog/wave17.md`§7）。
      if (lane === "force") sc += NPC_FORCE_BASE + NPC_FORCE_COURAGE * f.courage;
    }
    return sc;
  }
  /** その馬が今包まれているか（`boxedAmong`。ゴール前の馬だけを見る）。 */
  function isBoxedNow(i) {
    const others = [];
    for (let k = 0; k < n; k += 1) if (k !== i && finishTime[k] == null) others.push({ d: d[k], x: x[k] });
    return boxedAmong(d[i], x[i], others);
  }
  /** ⭐その馬がその節目の4択から1つ選ぶ（点数＋ガンベル乱数の一番大きい択）。
   * 乱数は馬・節目ごとの別の列（`"npcCard"`）＝消費の順に依らず、フォーク前は変わらない。 */
  function decideCard(i, phase, t, paceMulNow) {
    if (phase === "mid") midDone[i] = 1;
    else strDone[i] = 1;
    // ⭐直線のカードの地点で包まれていれば、位置の4択の代わりに「包まれた」の3択（6-1）。
    const sit =
      phase === "stretch" && isBoxedNow(i) ? "boxed" : dreamSituationId(phase, positionBandOf(rankOf[i] + 1, n));
    const choices = SITUATION_CHOICES[sit];
    if (!choices) return;
    const f = cardFeaturesOf(i, paceMulNow);
    const rnd = streamRandom(seed, RNG_STREAMS.SIM, raceKey, "npcCard", entries[i].num, phase);
    // ⭐構え（6-2a・`arch/judgment.md`「構え」）：直線のカードだけに効く。
    // 包まれた3択："force"＝必ず強引に割って出る／"hold"＝割って出る択を外し、残り（じっと待つ・一度下げて外へ回す）を今の点数で選ぶ。
    // ⭐包まれていない4択（2026-11-29のユーザー決定・`devlog/wave19.md`§6）："force"＝時機を待たずに早めに追い出す
    // （その位置の4択の「早く追う」択＝`isEarlyPush`。横の動きは今の規則のまま＝斜行は起きない）／"hold"＝今の点数で選ぶ。
    // 構えが無い（計測の道具がsimを直接呼ぶ等）ときは点数で選ぶ。
    // ⚠️乱数は択の数だけ必ず引く（外した択の分も）＝"hold"の選び方は「点数で選んだ択が割って出るでなければそのまま」と同じ。
    const stance = phase === "stretch" ? entries[i].stance : undefined;
    const pick = sit === "boxed" ? (c) => c.lane === "force" : isEarlyPush;
    let best = null;
    let bestScore = -Infinity;
    for (const c of choices) {
      const g = -Math.log(-Math.log(clamp(rnd(), 1e-12, 1 - 1e-12)));
      const isForce = c.lane === "force";
      if (stance === "hold" && isForce) continue;
      const sc = stance === "force" ? (pick(c) ? Infinity : -Infinity) : cardScore(phase, c, f) + NPC_CARD_NOISE * g;
      if (best === null || sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    const at = t + dtRaw;
    if (phase === "mid") {
      midAgg[i] = midAggressionOf(best);
      midAt[i] = at;
      midLane[i] = best.lane ?? null;
    } else {
      strAgg[i] = stretchAggressionOf(best);
      strAt[i] = at;
      strLane[i] = best.lane ?? null;
    }
    cardChoices.push({ num: entries[i].num, phase, situation: sit, id: best.id, d: d[i] });
  }

  for (let s = 0; s < steps; s += 1) {
    const t = s * dtRaw;
    let leaderD = -Infinity;
    let allFinished = true;
    for (let i = 0; i < n; i += 1) {
      dist[i * steps + s] = d[i];
      lateral[i * steps + s] = x[i];
      if (d[i] > leaderD) leaderD = d[i];
      if (finishTime[i] == null) allFinished = false;
    }
    if (energyRef == null && leaderD >= dStretch) {
      const sorted = Array.from(energy).sort((a, b) => a - b);
      energyRef = sorted[Math.floor(n / 2)];
    }
    // ⚠️全馬がゴールするまで回す（先頭が60m先へ行った時点で切ると、それより後ろの馬の
    // ゴールタイムが打ち切りの値になる）。
    if (leaderD >= distance + 60 && allFinished) {
      lastStep = s;
      for (let k = s + 1; k < steps; k += 1) {
        for (let i = 0; i < n; i += 1) {
          dist[i * steps + k] = dist[i * steps + s];
          lateral[i * steps + k] = lateral[i * steps + s];
        }
      }
      break;
    }

    const uRef = clamp(dRef / distance, 0, 1);
    const paceMul = paceMultiplierAt(trend, uRef);
    const vField = vPar * paceMul;
    // 直線に入るときの巡航の速さ＝直線入口の共通ペース（追い出す前はこの速さで運ぶ）。
    const vCruise = vPar * paceMultiplierAt(trend, uStretch);

    // ⭐縦の更新は前の馬から順に行う（前の馬の新しい位置を見て、後ろの馬が追突しないようにする）。
    // 「前の馬」の判定はこのステップの頭の位置（dOld・vOld）で行う。
    sortOrd();
    for (let i = 0; i < n; i += 1) {
      dOld[i] = d[i];
      vOld[i] = v[i];
    }
    for (let r = 0; r < n; r += 1) {
      const i = ord[r];
      const tr = traits[i];
      // ⚠️位相に関わらず毎ステップ必ず引く（乱数の消費順を固定してフォークを一致させる）。
      wanderNow[i] =
        WANDER_KEEP * wanderNow[i] +
        WANDER_KICK * (tr.wanderRand() + tr.wanderRand() + tr.wanderRand() - 1.5);
      // 同じ筋（横の差が1頭分未満）で鼻先が前にいる一番近い馬（`front`）。0〜BLOCK_LOOK前なら「前の馬」（`ahead`）。
      // ⚠️`front`は追突の歯止め用に少し遠くまで見る（直線で垂れた馬に1ステップで0.5m以上詰め寄ることがある）。
      // ⚠️追突の歯止めは、見える範囲の同じ筋の馬**全部**に対して取る（一番近い1頭だけだと、そのステップの中で
      // 前の2頭の縦の順が入れ替わったときに奥の馬と重なる）。`d[k]`は前の馬なので既にこのステップの値。
      // ⚠️比較は1cmの遊びを持たせる（歯止めで縮めた組は、次のステップで差がちょうど1馬身−誤差になり、
      // 遊びが無いと「もともと重なっている組（ゲート直後の多頭数）」と見なされて歯止めが外れる）。
      let front = -1;
      let dLimit = Infinity;
      for (let q = r - 1; q >= 0; q -= 1) {
        const k = ord[q];
        const dd = dOld[k] - dOld[i];
        if (dd > BLOCK_LOOK + FRONT_LOOK_EXTRA) break;
        if (dd > 0 && Math.abs(x[k] - x[i]) < LANE_WIDTH - LANE_EPS) {
          if (front < 0) front = k;
          if (dd >= HORSE_LENGTH - 0.01) dLimit = Math.min(dLimit, d[k] - HORSE_LENGTH);
        }
      }
      const ahead = front >= 0 && dOld[front] - dOld[i] <= BLOCK_LOOK ? front : -1;
      aheadOf[i] = ahead;
      let effortMul = 1;
      let vWant;
      const inStretch = d[i] >= dStretch;

      if (inStretch) {
        if (stretchEnterT[i] == null) {
          stretchEnterT[i] = t;
          energyAtStretch[i] = energy[i];
        }
        const aggression = t >= strAt[i] && !Number.isNaN(strAgg[i]) ? strAgg[i] : null;
        // 積極性からの振れ幅は賢さ倍率（cardScale）を通す。中立値からの差だけが動く。
        const swing = aggression != null ? (aggression - NEUTRAL_STRETCH_AGGRESSION) * tr.cardScale : 0;
        const delay = aggression != null ? 3.0 - STRETCH_CARD_DELAY_SPAN * swing : tr.kickDelay;
        const kickT = stretchEnterT[i] + Math.max(0, delay);
        // ⭐詰まった後は追い出しを0からやり直す（`BLOCK_CHECK_*`）。`rekickFrom`は最後に詰まっていた（引いていた）ステップの時刻。
        const effort = Math.min(
          clamp((t - kickT) / KICK_RAMP_SECONDS, 0, 1),
          clamp((t - rekickFrom[i]) / KICK_RAMP_SECONDS, 0, 1)
        );
        // ⭐追い出したときの速さ＝直線の水準＋能力（出走馬の平均との差）＋**残りの脚**（直線入口の
        // 中央値との差）−垂れ。⚠️パワーは坂で効く（`design/winning-post-race-model.md`「重馬場と坂」）。
        // 東京の直線には高低差2mの坂がある。これを入れないとパワーは発走の加速にしか
        // 使われず、1段動かしても平均着順が0.000しか動かない「飾りの軸」になる（実測）。
        const e = clamp(energy[i], 0, 1);
        const ref = energyRef ?? e;
        // ⭐脚が直線入口の中央値の7割を切ると落ち方が急になる（垂れる）。⚠️ここが線形だと「早く仕掛ける」の
        // 損得が全ての馬で同じになり、直線の択が馬の状態と無関係な一択に潰れる（実測）。
        const gassed = Math.max(0, STRETCH_GASSED_FRAC * ref - e);
        // ⚠️適正距離を下回るレースでは、道中ついていけないだけでなく直線の伸びそのものが
        // 足りない（`sim/stamina.js`の`shortfallOf`・`devlog/wave04.md`§40-2）。
        const kickMul =
          stretchPace +
          stretchAbilityOf(tr.ab) -
          abilityRef +
          STRETCH_ENERGY_SLOPE * (e - ref) -
          STRETCH_GASSED_SLOPE * gassed +
          STRETCH_CARD_SPEED * Math.max(0, swing) -
          SHORT_VMAX_LOSS * tr.shortfall +
          (t >= freedAt[i] ? forceBreakKickOf(tr.strategy) : 0);
        const vKick = vPar * Math.max(STRETCH_VMAX_FLOOR, kickMul);
        // ⭐追い出す前は巡航の速さで運ぶ。ただし追い出したときの速さより必ず遅い
        // （＝追い出すほど速い。1200mのように全馬が減速する直線では「減速が小さい」）。
        const vHold = Math.min(vCruise, vKick * (1 - STRETCH_HOLD_GAP));
        vWant = vHold + effort * (vKick - vHold);
        // ⭐追い出すと脚が余分に減る。⚠️早く仕掛けるほど脚の減りが跳ね上がる（`STRETCH_CARD_DRAIN`）。
        // ここを小さくすると「早く仕掛ける」が全部の位置で最善になり、直線の択が選択でなくなる（実測）。
        effortMul = (1 + KICK_DRAIN * effort) * (aggression != null
            ? 1 + STRETCH_CARD_DRAIN * Math.max(0, swing) + STRETCH_CARD_WAIT_SAVE * Math.min(0, swing)
            : 1);
      } else if (t < DASH_SECONDS) {
        vWant = vField * clamp(t / tr.accelSeconds, 0, 1);
      } else {
        const hasMid = t >= midAt[i];
        const aggression = hasMid ? midAgg[i] : NEUTRAL_MID_AGGRESSION;
        // 選んだ瞬間に目標を切り替えず、CARD_RAMP_SECONDSかけて少しずつ動かす。
        const cardRamp = hasMid ? clamp((t - midAt[i]) / CARD_RAMP_SECONDS, 0, 1) : 1;
        const swing = (aggression - NEUTRAL_MID_AGGRESSION) * tr.cardScale * cardRamp;
        // 適正距離を下回るレースでは、道中のペースについていけず後ろへ下がる
        // （`sim/stamina.js`の`shortfallOf`・`devlog/wave04.md`§40-2）。⚠️速度のクランプ
        // （0.86〜1.13倍）には触らない——触ると隊列が固まる（下のコメント参照）。
        const lag =
          tr.shortfall > 0
            ? SHORT_LAG_METERS * tr.shortfall * clamp((t - DASH_SECONDS) / SHORT_LAG_SECONDS, 0, 1)
            : 0;
        lagNow[i] = lag;
        // 部品5：仕掛けた地点を通過したら、そこからMOVE_RAMP_SECONDSかけて目標を動かす。
        let moveOffset = 0;
        for (let k = 0; k < tr.moves.length; k += 1) {
          const key = i * MAX_MOVES + k;
          if (moveStartT[key] < 0 && d[i] >= tr.moves[k].at) moveStartT[key] = t;
          if (moveStartT[key] >= 0) {
            moveOffset += tr.moves[k].delta * clamp((t - moveStartT[key]) / MOVE_RAMP_SECONDS, 0, 1);
          }
        }
        const targetGap = tr.baseGap + wanderNow[i] + lag + moveOffset - swing * CARD_MOVE_METERS;
        // ⚠️目標差を0で頭打ちにしないこと。0にすると**逃げ馬が全頭まったく同じ位置に重なり、
        // 画面上で1頭も動かなくなる**（実測：7頭が50秒間ぴったり0.00m差）。前に出る余地を残す。
        let err = dRef - Math.max(-8, targetGap) - d[i];
        // 「位置を下げる（tuck）」は前の馬の`TUCK_GAP`m後ろに付く（風よけを取る）。その位置が近いときだけ狙いを置き換える。
        if (hasMid && midLane[i] === "tuck" && front >= 0) {
          const errFront = dOld[front] - TUCK_GAP - d[i];
          if (Math.abs(errFront) < TUCK_SNAP) err = errFront;
        }
        vWant = clamp(vField + tr.posGain * err, vField * 0.86, vField * 1.13);
        // ⭐位置を下げる側（振れが負）の脚の割引は半分だけ（`MID_CARD_SAVE_FRAC`）。
        if (hasMid) effortMul = 1 + MID_CARD_DRAIN * (swing < 0 ? swing * MID_CARD_SAVE_FRAC : swing);
      }

      // 道中の脚切れは「隊列から少しずつ落ちる」形にする（直線の垂れはvMaxMulが担う）。
      // ⚠️⚠️**上限は位置取りのクランプ（1.13倍）と同じにしておくこと。** ここを1.02倍などに
      // 下げると、⭐**全馬が上限に張り付いて同じ速度で走り、隊列が固まって1頭も動かなくなる**
      // （実測で7頭の距離が50秒間ぴったり一致した）。脚が0.3を切ったときだけ効かせる。
      // ⚠️逆に下限を深くすると、脚を使い切った馬が道中で100m以上ちぎれて画面から消える。
      if (t >= DASH_SECONDS && d[i] < dStretch) {
        vWant = Math.min(vWant, vField * (0.94 + 0.19 * clamp(energy[i] / 0.3, 0, 1)));
      }
      // ⭐詰まり（設計§1-2のC）：前の馬より速く走りたくても、前の馬＋0.05m/sで頭打ち。
      // 詰まっている間は追い出しの強さ0・脚の減りも追わないときの値＝損は脚ではなく時間。
      let blocked = false;
      if (ahead >= 0) {
        const cap = vOld[ahead] + BLOCK_SPEED_MARGIN;
        if (vWant > cap) {
          vWant = cap;
          blocked = true;
          if (inStretch) effortMul = 1;
          lastBlocker[i] = ahead;
          // ⭐最後の直線で詰まり始めたら、一度手綱を引く（`BLOCK_CHECK_*`）。引いている最中は数え直さない。
          if (inStretch && blockedNow[i] === 0 && t >= checkUntil[i]) {
            checkUntil[i] = t + BLOCK_CHECK_SECONDS;
            checkV[i] = Math.max(0, vOld[ahead] - BLOCK_CHECK_DROP);
            stretchChecks[i] += 1;
            // 斜行の記録：筋に入られて（押しのけられて）から`FOUL_WINDOW_SECONDS`以内に、その馬のせいで手綱を引いた。
            const oc = openCut[i];
            if (oc >= 0 && ahead === cuts[oc].off && t - cuts[oc].t <= FOUL_WINDOW_SECONDS) cuts[oc].checked = true;
          }
        }
      }
      if (inStretch && t < checkUntil[i]) {
        // 引いている間は詰まっているのと同じに数える（我慢の秒数・進路探しが途切れないように）。
        vWant = Math.min(vWant, checkV[i]);
        blocked = true;
        effortMul = 1;
      }
      if (blocked && inStretch) rekickFrom[i] = t;
      if (blocked) {
        blockedNow[i] += dtRaw;
        blockedTotal[i] += dtRaw;
        if (inStretch) blockedStretch[i] += dtRaw;
      } else {
        blockedNow[i] = 0;
      }
      const accelLimit = t < DASH_SECONDS ? START_ACCEL_LIMIT : ACCEL_LIMIT;
      const dv = clamp(vWant - v[i], -DECEL_LIMIT * dtRaw, accelLimit * dtRaw);
      v[i] += dv;
      if (v[i] < 0) v[i] = 0;

      const prevD = d[i];
      // ⭐外を回る損（設計§1-2のA・Q1＝幾何どおり）：コーナーでは内ラチ沿いの距離が`1/(1+κ·x)`しか進まない。
      const kap = kappaAt(i, prevD);
      let adv = (v[i] * dtRaw) / (1 + kap * x[i]);
      // 内の芝が荒れた日は、内の筋ほど同じ脚で進む距離が減る。
      if (x[i] < wearReach) adv *= 1 - WEAR_LOSS * wearAtLane(wearBands, x[i]);
      let nextD = prevD + adv;
      extraMeters[i] += adv * kap * x[i];
      // 同じ筋の前の馬に追突しない（鼻先の差を1馬身より縮めない）。もともと重なっている組は除く。
      if (nextD > dLimit) {
        nextD = Math.max(prevD, dLimit);
        v[i] = ((nextD - prevD) * (1 + kap * x[i])) / dtRaw;
      }
      d[i] = nextD;
      if (finishTime[i] == null && d[i] >= distance) {
        const frac = nextD > prevD ? (distance - prevD) / (nextD - prevD) : 0;
        finishTime[i] = t + clamp(frac, 0, 1) * dtRaw;
      }

      // ⭐風よけ（段2・`devlog/wave16.md`§10）：前の馬ごとの「縦の重み×横の重み」（`draftShelter`）の最大。
      // 位置はこのステップの頭（dOld・x）で測る（処理の順に依らない）。
      // ⚠️適正距離を下回るレースで下がったぶん（`lagNow`）は、**下がる前にいたはずの位置（d + lag）で風よけを測る**ことで打ち消す
      // （下がった先で前の馬の後ろに入って脚が温存されると、不利が目減りする。`devlog/wave04.md`§40-2）。
      const dSelf = dOld[i] + lagNow[i];
      let shelter = 0;
      for (let q = r - 1; q >= 0 && shelter < 1; q -= 1) {
        const k = ord[q];
        const dd = dOld[k] - dSelf;
        if (dd >= DRAFT_FAR) break;
        if (dd <= 0) continue;
        const sh = draftShelter(dd, x[k] - x[i]);
        if (sh > shelter) shelter = sh;
      }
      const wind = windFactor(shelter);
      if (finishTime[i] == null || finishTime[i] > t) {
        windSum[i] += wind * dtRaw;
        windTime[i] += dtRaw;
      }
      if (t >= DASH_SECONDS && dOld[i] < dStretch) {
        windMidSum[i] += wind * dtRaw;
        windMidTime[i] += dtRaw;
      }
      // 道中、共通ペースが速いほど、先頭に近い馬の脚が余分に減る。
      let paceFront = 1;
      if (t >= DASH_SECONDS && dOld[i] < dStretch) {
        const front = clamp(1 - (leaderD - dOld[i] - PACE_FRONT_FULL) / PACE_FRONT_SPAN, 0, 1);
        paceFront = 1 + PACE_FRONT_DRAIN * front * Math.max(0, paceMul - PACE_FRONT_FLOOR);
      }
      energy[i] -= drainPerSecond({
        paceRatio: v[i] / vPar,
        positionFactor: wind,
        weightFactor: tr.weight,
        capacity: tr.capacity,
        effortMultiplier: effortMul * paceFront,
      }) * dtRaw;
      if (energy[i] < 0) energy[i] = 0;
    }

    // ===== 横の更新（全馬の縦が動いた後の位置で判定する） =====
    // ⭐規則（設計§1-1・§1-4）：我慢できる秒数を超えて詰まったら空いた筋へ（直線なら内も・コーナー中は外だけ）／
    // 最後の直線で脚が尽きた馬は後ろに迫る馬がいる間だけ外へ流れる／差し・追込は4コーナーで前に馬がいれば外へ持ち出す（外へ出す位置）／
    // 最後の直線より前の直線で空いていれば内へ寄る／縦に重なっている馬に横から近づかない。
    sortOrd();
    for (let r = 0; r < n; r += 1) {
      const i = ord[r];
      const lt = laneTraits[i];
      // ⚠️毎ステップ必ず1つ引く（使わなくても）。消費の数を固定してフォーク前を一致させる。
      const u = lt.laneRand();
      const inCorner = kappaAt(i, d[i]) > 0;
      let tgt = xTarget[i];
      const fading =
        !inCorner && d[i] >= finalStraightFrom && energyRef != null && energy[i] < FADE_DRIFT_FRAC * energyRef;
      // ---- 判断カード（段3）：節目を通った馬は、その場で4択から選ぶ（手で選ぶ馬は選び済み） ----
      if (!midDone[i] && d[i] >= distance / 2 && d[i] < stretchCardFrom) decideCard(i, "mid", t, paceMul);
      if (!strDone[i] && d[i] >= stretchCardFrom) decideCard(i, "stretch", t, paceMul);
      // 今効いている横の意図（直線の択を選んだ後はそちら。次のカードまで続く）。
      const inStr = t >= strAt[i];
      const intent = inStr ? strLane[i] : t >= midAt[i] ? midLane[i] : null;
      const intentAt = inStr ? strAt[i] : midAt[i];
      const intentBit = inStr ? 2 : 1;
      let patience = lt.patience;
      let allowSwing = lt.swingOut;
      let floorX = xDriftFloor;
      let driftAnywhere = false;
      let noDrift = false;
      if (intent === "rail") {
        // 内で待つ：荒れた内も避けない・コーナーと最後の直線でも寄る・差し追込の「外へ出す位置」は使わない。
        patience *= LANE_INTENT_PATIENCE.rail;
        allowSwing = false;
        floorX = 0;
        driftAnywhere = true;
      } else if (intent === "tuck") {
        patience *= LANE_INTENT_PATIENCE.tuck;
        allowSwing = false;
      } else if (intent === "out" || intent === "out2" || intent === "wide") {
        allowSwing = false;
        noDrift = true; // 外へ出した後は内へ寄らない
      } else if (intent === "inside") {
        patience *= LANE_INTENT_PATIENCE.inside;
        allowSwing = false;
        floorX = 0;
      } else if (intent === "force") {
        patience *= FORCE_PATIENCE;
        allowSwing = false;
      }
      // 意図の最初の動き：選んでから`LANE_INTENT_TRY_SECONDS`秒のあいだ毎ステップ試す。
      if (intent && intent !== "hold" && !(laneShot[i] & intentBit) && Math.abs(tgt - x[i]) < LANE_EPS) {
        const target = laneIntentTarget(i, intent);
        if (target >= 0) {
          tgt = target;
          laneShot[i] |= intentBit;
        } else if (t - intentAt > LANE_INTENT_TRY_SECONDS) {
          laneShot[i] |= intentBit;
        }
      }
      // 内を突く：最後の直線（または直線の択を選んだ後のコーナーでない所）では、前の馬の内が空けば入る（ずっと狙う）。
      if (
        intent === "inside" &&
        laneShot[i] & intentBit &&
        Math.abs(tgt - x[i]) < LANE_EPS &&
        (d[i] >= finalStraightFrom || (inStr && !inCorner))
      ) {
        const a = aheadOf[i] >= 0 ? aheadOf[i] : nearAheadIdx(i, INSIDE_LOOK_STRETCH);
        if (a >= 0) {
          const xin = x[a] - LANE_WIDTH;
          if (xin >= -LANE_EPS && laneFree(i, Math.max(0, xin), BLOCK_LOOK, MERGE_BEHIND_CLEAR)) tgt = Math.max(0, xin);
        }
      }
      // ⭐強引に割って出る（force・6-1）：最後の直線（または直線の択を選んだ後のコーナーでない所）で前に馬がいれば、
      // その馬の外（空かなければ内）の筋へ、前`FORCE_AHEAD_CLEAR`mだけ空いていれば入る。後ろは見ない（2馬身の規則も見ない）。
      let forceMove = false;
      if (
        intent === "force" &&
        laneShot[i] & intentBit &&
        Math.abs(tgt - x[i]) < LANE_EPS &&
        (d[i] >= finalStraightFrom || (inStr && !inCorner))
      ) {
        const a = aheadOf[i] >= 0 ? aheadOf[i] : nearAheadIdx(i, INSIDE_LOOK_STRETCH);
        if (a >= 0) {
          const xo = x[a] + LANE_WIDTH;
          const xin = x[a] - LANE_WIDTH;
          if (xo <= xMax && laneFree(i, xo, FORCE_AHEAD_CLEAR, -1)) {
            tgt = xo;
            forceMove = true;
          } else if (xin >= -LANE_EPS && laneFree(i, Math.max(0, xin), FORCE_AHEAD_CLEAR, -1)) {
            tgt = Math.max(0, xin);
            forceMove = true;
          }
          if (forceMove) {
            moveKind[i] = "force";
            // 攻める得と損（`FORCE_BREAK_*`）：最初に割って入る動きの時刻を残し、脚を引く（1レースに1回）。
            if (freedAt[i] === Infinity) {
              freedAt[i] = t;
              energy[i] = Math.max(0, energy[i] - FORCE_BREAK_DRAIN);
            }
            for (let k = 0; k < n; k += 1) bumped.delete(i * n + k); // 新しい割って出る動き＝押しのけを数え直す
          }
        }
      }
      let fadeMove = false; // 脚が尽きて外へ流れる動き（馬の癖。下の2馬身の規則の対象外）
      // ⚠️詰まった馬の進路探しは、脚が尽きて外へ流れる動きより先に判定する（逆にすると、垂れた馬の後ろで
      // 詰まった馬が自分も垂れていると前の馬と一緒に外へ流れるだけになり、直線でずっと詰まったままになる。実測）。
      if (blockedNow[i] > patience && u < LANE_TRY_PROB) {
        // 手綱を引いて前の馬から離れた間（`aheadOf`が空く）は、最後に詰まった相手を基準に探す。
        const a = aheadOf[i] >= 0 ? aheadOf[i] : lastBlocker[i];
        let found = -1;
        if (!inCorner && a >= 0) {
          const xin = x[a] - LANE_WIDTH;
          if (xin >= 0 && laneFree(i, xin, BLOCK_LOOK, MERGE_BEHIND_CLEAR)) found = xin;
        }
        const base = a >= 0 ? x[a] : x[i];
        for (let k = 1; found < 0 && k <= 3; k += 1) {
          const xo = base + LANE_WIDTH * k;
          if (xo > xMax) break;
          if (laneFree(i, xo, BLOCK_LOOK, MERGE_BEHIND_CLEAR)) found = xo;
        }
        if (found >= 0) tgt = found;
        else if (fading) {
          tgt = Math.max(tgt, x[i]) + (fadeYields(i) ? FADE_DRIFT_SPEED * dtRaw : 0);
          fadeMove = true;
          moveKind[i] = "fade";
        }
      } else if (
        PREEMPT_LOOK > 0 &&
        d[i] >= dStretch &&
        blockedNow[i] === 0 &&
        !fading &&
        Math.abs(tgt - x[i]) < LANE_EPS &&
        u < LANE_TRY_PROB
      ) {
        // 詰まる前に避ける：同じ筋の前`PREEMPT_LOOK`m以内に、`PREEMPT_CLOSING`m/s以上遅い馬がいれば空いた筋へ。
        let a = -1;
        for (let q = rankOf[i] - 1; q >= 0; q -= 1) {
          const k = ord[q];
          if (d[k] - d[i] > PREEMPT_LOOK) break;
          if (Math.abs(x[k] - x[i]) < LANE_WIDTH - LANE_EPS) {
            a = k;
            break;
          }
        }
        if (a >= 0 && v[i] > v[a] + PREEMPT_CLOSING) {
          let found = -1;
          if (!inCorner) {
            const xin = x[a] - LANE_WIDTH;
            if (xin >= 0 && laneFree(i, xin, BLOCK_LOOK, MERGE_BEHIND_CLEAR)) found = xin;
          }
          // 内で待つ・内を突く騎手は、詰まる前に外へは避けない（内だけ）。
          for (let k = 1; found < 0 && k <= 2 && intent !== "rail" && intent !== "inside"; k += 1) {
            const xo = x[a] + LANE_WIDTH * k;
            if (xo > xMax) break;
            if (laneFree(i, xo, BLOCK_LOOK, MERGE_BEHIND_CLEAR)) found = xo;
          }
          if (found >= 0) tgt = found;
        }
      } else if (fading) {
        // 脚が尽きた馬は、後ろに迫る馬がいる間だけ外へ流れる（いなければ今の筋のまま。内へは寄らない）。
        // ⚠️流れないときも横の動きは「脚が尽きた動き」（`fadeMove`）のまま扱う：割って出る狙いの1歩も押しのけず・2馬身の規則も見ない
        // （止める条件を入れる前と同じ。「流れる間だけ`fadeMove`」にすると、脚が尽きた馬が割って出て押しのけ、NPCの騎乗停止が年24→60件に増えた。`devlog/wave20.md`§12）。
        tgt = Math.max(tgt, x[i]) + (fadeYields(i) ? FADE_DRIFT_SPEED * dtRaw : 0);
        fadeMove = true;
        moveKind[i] = "fade";
      } else if (
        allowSwing &&
        !swungOut[i] &&
        d[i] >= finalStraightFrom - SWING_ZONE_BEFORE &&
        d[i] <= finalStraightFrom + SWING_ZONE_AFTER &&
        u < LANE_TRY_PROB &&
        !laneFree(i, x[i], SWING_LOOK, 0)
      ) {
        // 外へ出す位置：前に馬がいる差し・追込は、4コーナーから直線の入口で外の空いた筋へ持ち出す（1回だけ）。
        for (let k = 1; k <= 4; k += 1) {
          const xo = x[i] + LANE_WIDTH * k;
          if (xo > xMax) break;
          if (laneFree(i, xo, SWING_LOOK, MERGE_BEHIND_CLEAR)) {
            tgt = xo;
            swungOut[i] = 1;
            break;
          }
        }
      } else if (
        !noDrift &&
        (driftAnywhere || (!inCorner && d[i] < finalStraightFrom)) &&
        blockedNow[i] === 0 &&
        x[i] > floorX + LANE_EPS &&
        Math.abs(tgt - x[i]) < LANE_EPS &&
        u > 1 - (driftAnywhere ? RAIL_DRIFT_PROB : DRIFT_IN_PROB)
      ) {
        // 最後の直線より前の直線（発走直後・向正面）では、空いていれば内へ寄る。空いている一番内の筋まで一度に狙う。
        // ⚠️最後の直線では寄らない（追い比べの最中に内へ切れ込む動きは、詰まったときの「内を突く」だけ）。
        // ⭐芝の内が荒れた日は、`xDriftFloor`より内へは寄らない（全馬同じ）。「内で待つ」を選んだ騎手は荒れた内も避けない。
        // ⭐「内で待つ」は最後の直線とコーナーの中でも寄る（`RAIL_DRIFT_PROB`）。
        for (let xin = Math.max(0, x[i] - LANE_WIDTH); ; xin = Math.max(0, xin - LANE_WIDTH)) {
          if (xin < floorX - LANE_EPS || !laneFree(i, xin, MERGE_AHEAD_CLEAR, DRIFT_BEHIND_CLEAR)) break;
          tgt = xin;
          if (xin === 0) break;
        }
      }
      if (Math.abs(tgt - xTarget[i]) > LANE_EPS && !forceMove && !fadeMove) moveKind[i] = "jockey";
      xTarget[i] = clamp(tgt, 0, xMax);
      const maxStep = lt.latSpeed * dtRaw;
      const stepX = clamp(xTarget[i] - x[i], -maxStep, maxStep);
      if (stepX !== 0) {
        const xn = x[i] + stepX;
        // ⭐後半（距離の半分〜）は、2馬身未満しか空いていない後ろの馬の筋に入る1歩を待つ（JRA施行規程第112条・
        // `design/jra-courses.md`§6-1。全馬同じ）。⚠️脚が尽きて外へ流れる動き（`fadeMove`）は馬の癖として対象外。
        // ⭐強引に割って出る1歩（force）は、2馬身の規則も横の重なりも見ない（ここで斜行が起きる）。
        const risky = moveKind[i] === "force" && intent === "force";
        const cutGuard = d[i] >= distance / 2 && !fadeMove && !risky && wouldCut(i, xn);
        let moved = false;
        if (risky) {
          x[i] = xn;
          moved = true;
          // 横に並んだ馬（鼻先の差1馬身未満）を押しのける：相手を1頭分外（内）へ・相手の速さ−`FORCE_BUMP_DV`・自分−`FORCE_BUMP_SELF_DV`。
          // ⭐速さを落とすのと記録は、1回の割って出る動きにつき相手1頭に1回だけ。
          for (let k = 0; k < n; k += 1) {
            if (k === i || finishTime[k] != null) continue;
            if (Math.abs(d[k] - d[i]) < HORSE_LENGTH && Math.abs(x[k] - x[i]) < LANE_WIDTH - LANE_EPS) {
              const dir = x[k] >= x[i] ? 1 : -1;
              x[k] = clamp(x[i] + dir * LANE_WIDTH, 0, xMax);
              xTarget[k] = x[k];
              if (!bumped.has(i * n + k)) {
                bumped.add(i * n + k);
                v[k] = Math.max(0, v[k] - FORCE_BUMP_DV);
                v[i] = Math.max(0, v[i] - FORCE_BUMP_SELF_DV);
                if (d[i] >= distance / 2) {
                  openCut[k] = cuts.length;
                  // 前をカットした押しのけ（`FORCE_BUMP_CHECK_LEAD`）：相手は直線ならその場で手綱を引く（引いている最中は数え直さない）。
                  const cutAcross = d[i] - d[k] >= FORCE_BUMP_CHECK_LEAD && d[k] >= dStretch && t >= checkUntil[k];
                  if (cutAcross) {
                    checkUntil[k] = t + BLOCK_CHECK_SECONDS;
                    checkV[k] = Math.max(0, v[k] - BLOCK_CHECK_DROP);
                    stretchChecks[k] += 1;
                  }
                  cuts.push({ off: i, vic: k, t, d: d[i], cause: "force", bump: true, checked: cutAcross });
                }
              }
            }
          }
        } else if (!cutGuard && !movesIntoOverlap(i, xn)) {
          x[i] = xn;
          moved = true;
        }
        // ⭐斜行の記録：後半に、自分の1歩で後ろ2馬身未満の馬の筋に新しく入ったとき（押しのけられて動いた馬は加害馬にしない）。
        // ⚠️脚が尽きて外へ流れる動き（`fadeMove`）は馬の癖として記録しない（2012年からの扱い。`devlog/wave17.md`§3-3）。
        if (moved && !fadeMove && moveKind[i] !== "fade" && d[i] >= distance / 2) {
          for (let q = rankOf[i] + 1; q < n; q += 1) {
            const k = ord[q];
            const gap = d[i] - d[k];
            if (gap >= MERGE_BEHIND_CLEAR) break;
            if (gap <= 0 || finishTime[k] != null) continue;
            const now = Math.abs(x[k] - x[i]);
            const before = Math.abs(x[k] - (x[i] - stepX));
            if (now < LANE_WIDTH - LANE_EPS && before >= LANE_WIDTH - LANE_EPS) {
              openCut[k] = cuts.length;
              cuts.push({ off: i, vic: k, t, d: d[i], cause: risky ? "force" : "jockey", bump: false, checked: false });
            }
          }
        }
      }
      if (Math.abs(xTarget[i] - x[i]) < LANE_EPS) moveKind[i] = null;
    }
    dRef += vField * dtRaw;
  }

  for (let i = 0; i < n; i += 1) {
    if (finishTime[i] == null) finishTime[i] = MAX_SIM_SECONDS;
  }

  // ===== ゴールタイムの安全網（`devlog/wave04.md`§28-1・`devlog/wave08.md`§6） =====
  // ⚠️⚠️**ここは普段働かない。** 勝ちタイムを決めるのは上の`vPar`（＝基準タイム÷出走馬の
  // 強さ）であって、この節ではない。ここは「発走で全馬が出遅れた」「全馬が距離不足で
  // 垂れた」といった、狙いから1割以上外れた値だけを弾く。
  // ⚠️倍率はレース開始時（フォーク前）に1度だけ決め、以後のフォークは同じ倍率を使い回す
  // ——フォークのたびに倍率が変わると、既に見せた時刻の隊列と矛盾する。
  const rawWinner = Math.min(...finishTime);
  const timeScale =
    input.timeScale ??
    clamp(
      rawWinner,
      targetSeconds * SAFETY_TIME_MIN_RATIO,
      targetSeconds * SAFETY_TIME_MAX_RATIO
    ) / (rawWinner || 1);
  const dt = dtRaw * timeScale;
  const scaledFinish = finishTime.map((x) => x * timeScale);

  const order = entries.map((_, i) => i).sort((a, b) => scaledFinish[a] - scaledFinish[b]);
  const winnerIndex = order[0];
  const winnerTime = scaledFinish[winnerIndex];

  const indexByNum = new Map(entries.map((e, i) => [e.num, i]));

  function distanceAtStepTime(i, t) {
    const x = clamp(t / dt, 0, lastStep);
    const s0 = Math.floor(x);
    const s1 = Math.min(lastStep, s0 + 1);
    const f = x - s0;
    return dist[i * steps + s0] * (1 - f) + dist[i * steps + s1] * f;
  }
  function distanceOf(num, t) {
    const i = indexByNum.get(num);
    if (i == null) return 0;
    return distanceAtStepTime(i, t);
  }
  /** ⭐その馬のその時刻(秒・画面の時計)の横の位置（内ラチからのm）。段3（判断カード）・段4（描画）が読む。 */
  function lateralOf(num, t) {
    const i = indexByNum.get(num);
    if (i == null) return 0;
    const xx = clamp(t / dt, 0, lastStep);
    const s0 = Math.floor(xx);
    const s1 = Math.min(lastStep, s0 + 1);
    const f = xx - s0;
    return lateral[i * steps + s0] * (1 - f) + lateral[i * steps + s1] * f;
  }
  /** その馬がその距離を通過した時刻(秒)。届かなければnull。 */
  function timeAtDistanceOf(num, target) {
    const i = indexByNum.get(num);
    if (i == null) return null;
    for (let s = 1; s <= lastStep; s += 1) {
      const a = dist[i * steps + s - 1];
      const b = dist[i * steps + s];
      if (b >= target) {
        const f = b > a ? (target - a) / (b - a) : 0;
        return (s - 1 + f) * dt;
      }
    }
    return null;
  }

  const winnerNum = entries[winnerIndex].num;
  const tAt = (m) => timeAtDistanceOf(winnerNum, m);
  const last3F = winnerTime - (tAt(distance - 600) ?? winnerTime);
  const last4F = winnerTime - (tAt(distance - 800) ?? winnerTime);
  const split1000 = tAt(1000) ?? 0;

  // 着差(m)＝**すぐ前に入線した馬**がゴールした瞬間の、その馬との距離差。1着は0。
  // ⭐JRA「競馬用語辞典」の「着差」：「先に入線した馬の鼻先（鼻端）と次に入線した馬の鼻先（鼻端）の
  // 間隔のこと」（2026-11-27に確認）。⚠️以前は全馬を「1着がゴールした瞬間の1着との差」で測っていた。
  // ===== 斜行の記録（6-1）=====
  // 加害馬と被害馬の組ごとに一番重いもの1件。種類：demotion＝降着に当たる妨害（手綱を引かせた相手が
  // `FOUL_DEMOTE_SECONDS`以内の後ろに入線）／checked＝相手に手綱を引かせた／bumped＝押しのけただけ（相手は引かなかった）。
  // 筋に入っただけで相手が引かなかった（押しのけてもいない）ものは記録しない（影響なし）。
  // ⚠️降着の着順の入れ替えはしない（未決定）。制裁の重さはここでは決めない（6-2）。
  const FOUL_RANK = { bumped: 1, checked: 2, demotion: 3 };
  const foulByPair = new Map();
  for (const c of cuts) {
    let kind = null;
    if (c.checked) {
      const gap = scaledFinish[c.vic] - scaledFinish[c.off];
      kind = gap > 0 && gap < FOUL_DEMOTE_SECONDS ? "demotion" : "checked";
    } else if (c.bump) kind = "bumped";
    if (!kind) continue;
    const key = c.off * n + c.vic;
    const prev = foulByPair.get(key);
    if (prev && FOUL_RANK[prev.kind] >= FOUL_RANK[kind]) {
      prev.bump = prev.bump || c.bump;
      continue;
    }
    foulByPair.set(key, {
      num: entries[c.off].num,
      victimNum: entries[c.vic].num,
      kind,
      cause: c.cause,
      bump: c.bump || !!prev?.bump,
      d: c.d,
      t: c.t * timeScale,
    });
  }
  // ===== 降着（6-2a・`arch/judgment.md`「降着」）=====
  // ⭐"demotion"の組を降着の裁決の対象として、JRA競馬施行規程の付録どおりに確定の着順を作る（`sim/demotion.js`）。
  // `order`（到達順位）・`finishTime`・`marginMeters`・`winnerIndex`は走ったとおりのまま（再生と着差のため）。
  // 賞金・勝ち数・収得賞金・計測は`officialOrder`を使う（`domain/raceRun.js`）。全年代で同じ（2026-11-29のユーザー決定）。
  const demotionPairs = [];
  for (const [key, f] of foulByPair) if (f.kind === "demotion") demotionPairs.push({ off: Math.floor(key / n), vic: key % n });
  const officialOrder = demotedOrder(order, demotionPairs);
  const arrivalPos = new Array(n);
  const officialPos = new Array(n);
  order.forEach((idx, k) => (arrivalPos[idx] = k + 1));
  officialOrder.forEach((idx, k) => (officialPos[idx] = k + 1));
  for (const [key, f] of foulByPair) {
    const off = Math.floor(key / n);
    f.demoted = f.kind === "demotion";
    if (f.demoted) {
      f.arrivalPosition = arrivalPos[off]; // 元の着順（到達順位）
      f.officialPosition = officialPos[off]; // 降着後の着順
    }
  }
  const fouls = [...foulByPair.values()].sort((a, b) => a.t - b.t);

  const marginMeters = new Array(n).fill(0);
  for (let k = 1; k < order.length; k += 1) {
    const i = order[k];
    marginMeters[i] = Math.max(0, distance - distanceAtStepTime(i, scaledFinish[order[k - 1]]));
  }

  return {
    dt,
    steps,
    lastStep,
    fieldSize: n,
    trend,
    distanceOf,
    timeAtDistanceOf,
    finishTime: scaledFinish,
    order,
    winnerIndex,
    winnerNum,
    winnerTime,
    marginMeters,
    last3F,
    last4F,
    split1000,
    // ⭐内外（`devlog/wave16.md`§6）。秒は画面の時計（正規化後）。配列は`entries`の並び。
    lateralOf,
    blockedSeconds: Array.from(blockedTotal, (x) => x * timeScale),
    blockedStretchSeconds: Array.from(blockedStretch, (x) => x * timeScale),
    extraMeters: Array.from(extraMeters),
    stretchChecks: Array.from(stretchChecks),
    // 風の係数（`windFactor`）のゴールまでの平均（計測用。1.18＝ずっと風を受けた・0.90＝ずっと風よけ）。
    windAvg: Array.from(windSum, (w, i) => (windTime[i] > 0 ? w / windTime[i] : 1)),
    windMidAvg: Array.from(windMidSum, (w, i) => (windMidTime[i] > 0 ? w / windMidTime[i] : 1)),
    course,
    // ⭐規則で選んだ判断カードの択（`{num, phase, situation, id, d}`。dは選んだ地点(m)。手で選んだプレイヤーの択は入らない）。
    cardChoices,
    // ⭐斜行の記録（6-1・`arch/judgment.md`「斜行の記録」）：`{num, victimNum, kind, cause, bump, d, t}`の配列（tの早い順）。
    // kind＝"demotion"（降着に当たる妨害）｜"checked"（相手に手綱を引かせた）｜"bumped"（押しのけただけ）。
    fouls,
    // ⭐確定の着順（降着を反映。`entries`の添字の並び）。降着が無ければ`order`と同じ並び。
    officialOrder,
    energyLeft: Array.from(energy),
    energyAtStretch: Array.from(energyAtStretch),
    timeScale,
    input: { ...input, timeScale },
  };
}

/**
 * 判断カードの選択を反映して、`tFork`以降だけを計算し直す（前作`Roadrace_Game`の`resumeSim`と同じ形）。
 * ⭐`tFork`以前の数値は変わらない——同じ乱数・同じ作戦で同じ計算を通るため、
 * フォーク前の距離の時系列はビット単位で一致する（それまでに画面へ見せた隊列と矛盾しない）。
 * @param {object} base - `runRaceSim`の戻り値
 * @param {number} tFork - 選択した時刻(秒)
 * @param {{phase:"mid"|"stretch", forward?:boolean, early?:boolean, effect?:number}} patch
 */
export function resumeRaceSim(base, tFork, patch) {
  const prev = base.input;
  // ⚠️⚠️`tFork`は**画面の時計**（正規化後）の秒数だが、積分の中の`t`は正規化前の秒数。
  // そのまま`at`に入れると、カードを選んだ時刻が積分の中ではずれた場所になる
  // （2026-09-16に実測で発見。それまで正規化の倍率が常に0.98前後だった（実測30通りの平均0.9767）ので、道中のカードは
  // 積分の中で早く発動していた（実測30通りの平均で道中1.73秒・直線2.70秒）
  // ＝カードの効きが実際より強く出ていた。
  // `devlog/wave08.md`§6）。ここで正規化前の秒数に戻す。
  const rawFork = tFork / (base.timeScale || 1);
  const moves = [
    ...(prev.plan.moves ?? []).filter((m) => m.phase !== patch.phase),
    { ...patch, at: rawFork },
  ];
  return runRaceSim({ ...prev, plan: { ...prev.plan, moves }, timeScale: base.timeScale });
}

/**
 * 既定の作戦（全馬が得意脚質・プレイヤーはカード未選択）の`plan`を組み立てる。
 * @param {{num:number,isSelf?:boolean}[]} entries
 * @param {(entryIndexOrNum:any) => string} strategyOf - 馬番→脚質
 * @param {number} selfNum
 */
export function buildPlan(entries, strategyOf, selfNum) {
  const strategies = {};
  for (const e of entries) strategies[e.num] = strategyOf(e);
  return { selfNum, strategies, moves: [] };
}

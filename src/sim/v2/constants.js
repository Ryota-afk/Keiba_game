// レースの計算v2の定数（`arch/race-sim-v2.md`§2〜§4・`arch/race-sim-v2-judgment.md`§5-2）。⚠️段3（力の層と横の判断）までで使うものだけを置く。
// 根拠の種類（実データ／物理／決定／今の値／仮）は設計書の表のとおり。段が進むごとにここへ足す。

/** 計算の刻み(秒)。⚠️粗くしない（決定・設計書§11 Q2）。 */
export const DT = 0.1;
/** 位置の記録は何歩ごとか（0.2秒ごと）。 */
export const REC_EVERY = 2;
/** 記録の刻み(秒)。結果の`dt`。 */
export const REC_DT = DT * REC_EVERY;
/** 計算の打ち切り(秒・今の値)。 */
export const MAX_SIM_SECONDS = 300;
/** 配列の大きさ＝狙いのタイムのこの倍まで（今の値。全馬が大きく遅れても届く幅）。 */
export const STEP_MARGIN = 1.6;

/** 楽な横の間隔(m)＝1頭分（決定Q2）。`sim/index.js`が出す`LANE_WIDTH`と同じ値。 */
export const SIDE_COMFORT = 1.1;

/** 持続できる速さの基準(m/s)。芝＝実データ（`parTimes.js`の直線の傾き）・ダート＝今の値（芝×0.978）。 */
export const VC_REF = Object.freeze({ turf: 14.96, dirt: 14.63 });
/** 強さの差が持続できる速さに効く幅（仮）。 */
export const VC_SPAN = 0.04;
/** その日の出来の幅（±・仮）。 */
export const DAY_FORM = 0.003;

/** 余力の大きさの基準(秒)。実データ（設計書§3-1。指数3・`VC_REF` 14.96・発走の損1.0秒のときの値）。`VC_REF`・`PACE_EXP`と組で使う。 */
export const TW_REF = 41.5;
/** `staminaCapacity`（0.4〜1.0・今の式）のこの値の馬が、余力の大きさ`TW_REF`になる（設計書§3-3）。 */
export const TW_CAPACITY_REF = 0.7;
/** 要る力が速さの何乗で増えるか（今の値＝今の消耗式が3乗）。 */
export const PACE_EXP = 3;
/** 出せる一番の速さ＝持続できる速さ×(1+これ)（実データ：芝1200mの2本目の平均）。 */
export const PEAK = 0.25;
/** 出せる一番の速さに能力の差が効く幅（仮）。 */
export const PEAK_SPAN = 0.06;
/** 適正距離より短いレースの不利：出せる一番の速さから`これ × shortfall`を引く（設計書§3-3）。 */
export const SHORTFALL_PEAK = 0.02;
/** 余力がここまで減ると出せる速さが落ち始める＝`KNEE_MAX − KNEE_SPAN × 勝負根性`（仮）。 */
export const KNEE_MAX = 0.3;
export const KNEE_SPAN = 0.1;
/** 加速の速さ(秒)＝`TAU_A_MAX − TAU_A_SPAN × 瞬発力`（仮）。 */
export const TAU_A_MAX = 2.2;
export const TAU_A_SPAN = 1.0;
/** 要る力が1より小さいときに余力が戻る割合（仮）。 */
export const RECOVER = 0.3;
/** 曲がりの項の係数（物理）。 */
export const BEND_COST = 0.5;
/** 坂の項：勾配1（＝100%）あたりの要る力の増え（勾配1%で+12%・仮）と、下りの得の割合（仮）。 */
export const SLOPE_COST = 12;
export const SLOPE_DOWN_GAIN = 0.5;
/** 坂・道悪・荒れた芝の係数＝`POWER_COEF_MAX − パワー`（0.5〜1.5）。 */
export const POWER_COEF_MAX = 1.5;
/** 騎手が「走り切れる一定の速さ」を決めるときにゴールで残すつもりの余力（仮。設計書§5-1の1）。 */
export const W_END = 0.05;

/**
 * 発走の加速(m/s²)と、その区間の長さ(秒・今の値)。
 * ⚠️段2で6→9.5に動かした（A1：最初の200m÷平均1Fを1.03〜1.07に入れる。`devlog/wave21.md`§19）。
 * 発走の区間は、狙いの速さに届くまでこの加速をそのまま使う（F1の「寄る時間」を掛けない。`index.js`）。
 */
export const START_ACCEL = 9.5;
export const START_SECONDS = 3.6;

/** F1：狙いの速さへ寄る時間(秒・仮)と、楽に落とせる減速(m/s²・仮)。 */
export const TAU_V = 1.2;
export const B_COMFORT = 2.5;

/** 馬の体の長さ(m)＝1馬身（今の値）。 */
export const HORSE_LENGTH = 2.4;
/** これ以上寄れない横の間隔(m・仮)。体の幅。F8はこれより近い組を離す。 */
export const SIDE_MIN = 0.8;

/** F2：前の馬にぶつからない（設計書§4 F2の表。すべて仮）。
 * 要る間＝`GAP_MIN + T_HEAD × v`（前の馬の尻から自分の鼻先まで）。要る間＋`FRONT_LOOK_EXTRA`より遠い前の馬は見ない。 */
export const GAP_MIN = 0.3;
export const T_HEAD = 0.02;
export const GAP_STOP = 0.1;
export const K_GAP = 1.0;
export const K_DV = 1.5;
export const B_HARD = 5;
export const FRONT_LOOK_EXTRA = 6;
/** F2の横の重なりの重み＝`clamp((FRONT_OVERLAP − 横の差) / FRONT_OVERLAP_FADE, 0, 1)`。 */
export const FRONT_OVERLAP = 1.1;
export const FRONT_OVERLAP_FADE = 0.3;
/** F2'：手綱を引く。迫る速さ²÷(2×間) がこれを超えたら引く(m/s²・仮)。引く秒数と、前の馬の速さから落とす分（今の値）。 */
export const CHECK_DECEL = 3;
export const CHECK_SECONDS = 1.0;
export const CHECK_DROP = 1.5;
/** 「詰まった」と数える、F2で縦の加速度が削られた量(m/s²・設計書§5-6)。 */
export const BLOCK_CUT = 0.3;

/** F3：横の馬と間を空ける強さ(/s²・仮。F5より強くする)。 */
export const K_SIDE = 12;
/** F5：狙いの横の位置へ引く強さ(/s²・仮)。脚が尽きた馬（余力が`knee`の半分未満）は半分。 */
export const K_LAT = 4;
/** F6：コーナーで外へふくれる強さ（仮）。 */
export const BULGE = 0.15;
/** F7：風よけで要る力が減る割合（真後ろで7%・仮）。 */
export const DRAFT_GAIN = 0.07;
/** F8：接触とみなす寄った側の横の速さ(m/s・仮)と、寄られた馬・寄った馬が失う速さ(m/s・今の値)。
 * 重なりを解く回数の上限（重なりが無くなるまでくり返す。設計書の「2回」では、ラチ沿いに3頭が押し込まれた組で重なりが残った）。 */
export const BUMP_VX = 0.3;
export const BUMP_DV = 0.8;
export const BUMP_SELF_DV = 0.3;
export const OVERLAP_ITERATIONS = 20;
/** 計測：重なりとして数える深さ(m・設計書§10-2 段3の終わりの条件①)。 */
export const OVERLAP_COUNT_DEPTH = 0.05;

// ===== 横の判断（`arch/race-sim-v2-judgment.md`§5-2。すべて仮） =====
/** 横の判断は何歩ごとか（0.5秒ごと。馬ごとにずらす）。 */
export const THINK_STEPS = 5;
/** 見通す距離(m)。この先で何m損するかを候補ごとに足す（設計書の値。段3で一度400にしたが、外を回る原因は縦の位置の損の仮の形だったので戻した。`devlog/wave22.md`§5）。 */
export const LOOK_AHEAD = 300;
/** 今の位置よりこれ以上(m)得でなければ動かない。 */
export const SWITCH_MIN = 0.5;
/** 横に1m動く手間(m)。 */
export const SWITCH_COST = 0.6;
/** 前がふさがる損を見る距離(m・前の馬の尻から)と重み（道中）。 */
export const BLOCK_LOOK = 25;
export const BLOCK_WEIGHT = 2.5;
/** 候補ごとの揺れ(m)＝±これ×(1.5−賢さ)。 */
export const THINK_NOISE = 0.5;
/** 候補を作る「近くの馬」の範囲(m・鼻先の差。前・後ろ)。 */
export const NEAR_AHEAD = 30;
export const NEAR_BEHIND = 12;
/** 入る先の前に要る空き＝`GAP_MIN`＋これ(m)。 */
export const ENTER_AHEAD_EXTRA = 1;
/** 距離の半分から後は、後ろ2馬身未満の馬の前に入らない（JRA競馬施行規程第112条・今の「2馬身の規則」）。 */
export const LATE_BEHIND_LENGTHS = 2;
/** 入る先の前の馬の後ろへ下がるときに、その馬より落とす速さ(m/s)。手綱を引いて落とす分（`CHECK_DROP`・今の値）と同じ。下がる間は横へ動かない（F5）。 */
export const TUCK_DV = 1.5;
/** 脚質の帯：先頭から何m後ろを狙うか（今の値＝今の計算の`TARGET_GAP_BAND`）。帯の中の位置は精神力（重み0.4）と馬ごとの乱数。 */
export const TARGET_GAP_BAND = Object.freeze({ nige: [0, 12], senko: [12, 30], sashi: [30, 51], oikomi: [51, 72] });
export const BAND_MENTAL_WEIGHT = 0.4;
/** 最後の直線で「避ける」馬が捨てる候補の傷み（設計書§5-5・仮）。 */
export const WEAR_SEEN = 0.3;

/** F4：ラチから離す幅(m)と強さ(/s²)（仮）。 */
export const RAIL_MARGIN = 0.2;
export const K_RAIL = 8;
/** F5のうち横の速さを止める項(/s)と、F5の横の加速の上限(m/s²)（仮）。 */
export const C_LAT = 4;
export const AX_MAX = 2.5;
/** 横に動く速さ＝`LAT_SPEED_MIN + LAT_SPEED_SPAN × 賢さ`（今の値）。 */
export const LAT_SPEED_MIN = 0.6;
export const LAT_SPEED_SPAN = 0.8;

/** ハロンの棒の間隔(m)。ゴールから手前へこの間隔で立つ。 */
export const POLE_METERS = 200;

// ===== 判断の層が入るまでの仮の値（段6で消す） =====
/** 仮：手で選んだ択が狙いの速さを動かす量(m/s・積極性の振れ1.0あたり)。
 * 計算し直しの「選んだ時刻より前が変わらない」を確かめるためだけの効き。段6で設計書§5-1の4・5に置き換える。 */
export const STAGE1_CARD_DV = 1.0;

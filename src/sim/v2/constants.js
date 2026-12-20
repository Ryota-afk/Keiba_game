// レースの計算v2の定数（`arch/race-sim-v2.md`§2〜§4・`arch/race-sim-v2-judgment.md`§5-1・§5-2）。⚠️段6の前半（判断カード・構え・斜行の記録。`devlog/wave25.md`§1）までで使うものだけを置く。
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
/** 持続できる速さの基準に掛ける補正（設計書§3-3の`DIST_TUNE`）。段7の7-2で芝・ダートの2つの数を入れた（距離ごとの表にするのは7-7）。
 * 下の`FIELD_VC_BACK` 0.5と組で、世界の1年に100本以上走る12距離の勝ちタイム÷狙いの、一番速い距離と一番遅い距離の真ん中が1.000になる値（`devlog/wave28.md`§2）。 */
export const DIST_TUNE = Object.freeze({ turf: 1.0084, dirt: 1.0057 });
/** 出走馬の強さの倍率（`fieldFactor`）が1から離れている分のうち、持続できる速さから戻す割合（段7の7-2）。
 * 持続できる速さに掛ける倍率＝`fieldFactor × (1 + これ × (1 − fieldFactor))`。0＝`fieldFactor`をそのまま掛ける（7-1まで）。
 * ⚠️0のままだと、弱い馬のレースほど狙い（基準÷`fieldFactor`）より遅かった（新馬・未勝利2.6%・重賞0.4%）。元は余力の側：出走馬の余力の大きさの平均が
 * `fieldFactor`とほぼ一緒に動き（世界の約1.4万本で相関0.90。未勝利は基準の75%・重賞は98%）、強さの差が速さと余力で2回数えられていた。
 * 余力の平均を固定すると傾きは−0.61→−0.04になる（`devlog/wave28.md`§2-1）。直す場所は速さの側にした：余力の側で戻すと、段4〜段5で合わせたラップの形と通過順位
 * （見本の出走表は`fieldFactor`の中央値0.96〜0.99＝弱い馬のレースが多い）が動き、線の内から外へ出る項目があった（同§2-2）。0.5で傾き−0.04・0.6で+0.07。
 * ⚠️狙いのタイムと`FIELD_SPEED_SPAN`は変えない。`fieldFactor`を直に渡すレース（夢のダービーは1）は戻す分が0。 */
export const FIELD_VC_BACK = 0.5;
/** 強さの差が持続できる速さに効く幅。⭐段7の7-3で0.04→0.01（`devlog/wave28.md`§6）：9軸の線（`arch/horse.md`の表・ユーザー決定⑭）に合わせた。
 * 0.04・重み0.6/0.2/0.2のときは、1頭の1軸だけを最低から最高へ上げると、12頭立てでスピード9.0着・パワー4.2着・勝負根性3.8着ぶん動いた（線は3〜4・0・1〜3）。
 * ⚠️`STRENGTH_WEIGHTS`・`DAY_FORM`と組で使う：着順が何着動くかは「その軸が速さを動かす幅÷出走馬どうしのタイムのばらつき」で決まる。1つだけ動かすと3つの軸の数が全部動く。 */
export const VC_SPAN = 0.01;
/** 「強さ」＝持続できる速さに効く能力の重み（合計1）。⭐段7の7-3で、スピード0.6・パワー0.2・勝負根性0.2から変えた（同）。
 * パワーは0：坂と重馬場の担当なので、坂の無い良馬場の速さには入れない（`arch/horse.md`の9軸の表）。
 * ⚠️スピードと勝負根性の重みが近いのは、馬ごとのスピードの散らばりが小さいため（出走馬の中の標準偏差：スピード0.11・勝負根性0.18。能力は0〜1に直した値）。 */
export const STRENGTH_WEIGHTS = Object.freeze({ speed: 0.55, power: 0, grit: 0.45 });
/** 出せる一番の速さに効く能力の重み（設計書§3-3。今の値のまま）。⚠️追い出した後の速さは「残りを走り切れる一定の速さ」で決まり、出せる一番の速さに当たる馬はほとんどいないので、
 * この重みと`PEAK_SPAN`を動かしても着順はほぼ動かない（`PEAK_SPAN` 0.06→1.0で瞬発力0.07→0.09着。`devlog/wave28.md`§6）。 */
export const PEAK_WEIGHTS = Object.freeze({ sharpness: 0.5, speed: 0.3, grit: 0.2 });
/** その日の出来の幅（±）。⭐段7の7-3で0.003→0.006（同）。能力の差が速さを動かす幅を縮めた分、出走馬どうしの速さの散らばりをここで残す
 * （0.003のままだと、見本の出走表でT9の芝3200mとダ1600mの上がりのばらつきが線の内から外へ出た）。 */
export const DAY_FORM = 0.006;

/** 追い出した時に、持続できる速さ`vc`に掛ける倍率の幅（段7の7-3b・ユーザー決定⑮。`devlog/wave28.md`§10）。
 * 倍率＝`1 + これ × (瞬発力 − 出走馬の瞬発力の平均)`。追い出した歩に1回だけ掛ける（`riderPace.js`）。プレイヤーの馬にも世界の馬にも同じ式。
 * ⚠️瞬発力が着順に効く道はこれだけ（`peak`・`tauA`を動かしても着順は動かない。同§6-2）。出走馬の平均との差なので、勝ちタイムはほぼ動かない。 */
export const KICK_SHARP_SPAN = 0.026;
/** 道悪で、パワーの低い馬ほど要る力が増える幅（段7の7-3b・同）。要る力の項＝`1 + これ × MUD_LEVEL[馬場状態] × (出走馬のパワーの平均 − パワー)`。
 * 良は`MUD_LEVEL` 0＝項がちょうど1（良馬場の計算は変わらない）。⚠️芝だけに当てる（段7の7-4でダートを外した。理由は`physiology.js`の`mudPowerFactor`）。 */
export const MUD_POWER_COST = 0.01;
/** 道悪の度合い（0〜1）。今の道悪適性の表（`data/mudAptitude.js`の`MUD_FACTOR`）の「×」の割引 0・0.05・0.09・0.13 の比。
 * 芝1800m・12頭で1頭のパワーを最低→最高にした時の着順の上がり（400本・段7の7-4で測った）：良0.48・稍重0.95・重1.33・不良1.84（度合いの順に並ぶ）。 */
export const MUD_LEVEL = Object.freeze({ good: 0, yielding: 0.4, soft: 0.7, heavy: 1 });

/** 余力の大きさの基準(秒)。実データ（設計書§3-1。指数3・`VC_REF` 14.96・発走の損1.0秒のときの値）。`VC_REF`・`PACE_EXP`と組で使う。 */
export const TW_REF = 41.5;
/** `staminaCapacity`（0.4〜1.0・今の式）のこの値の馬が、余力の大きさ`TW_REF`になる（設計書§3-3）。 */
export const TW_CAPACITY_REF = 0.7;
/** 余力の大きさの、出走馬の平均との差に掛ける倍率（段5・仮）。1＝今の`staminaCapacity`の差をそのまま余力の大きさにする。
 * ⚠️1のままだと、1頭で走るタイムの見込みの差（一番速い馬−真ん中の馬）が芝1200〜2400mで2.1〜3.6秒あった（見本の表80個ずつ）。
 * 実際の1着と真ん中の着順の馬の差は0.73〜1.14秒（T7）。0.35で0.9〜1.6秒（`devlog/wave23.md`§1）。 */
export const TW_SPAN = 0.35;
/** 要る力が速さの何乗で増えるか（今の値＝今の消耗式が3乗）。 */
export const PACE_EXP = 3;
/** 出せる一番の速さ＝持続できる速さ×(1+これ)（実データ：芝1200mの2本目の平均）。 */
export const PEAK = 0.25;
/** 出せる一番の速さに能力の差が効く幅（仮）。 */
export const PEAK_SPAN = 0.06;
/** 距離の合い方が1（損なし）になる距離適性（段7の7-4・決定⑰の2）。0.9＝画面に出る適距離の帯の端（`sim/stamina.js`の`aptitudeBand`と同じ数）。
 * 合い方＝`min(1, 距離適性 ÷ これ)`。帯の内は長い側も短い側も損なし。1にすると7-3bまでの形（帯の内でも適距離から離れるほど少しずつ損）。 */
export const FIT_FULL_APT = 0.9;
/** 馬どうしの余力の差を出す時に置くスタミナ（0〜1・段7の7-4）。0.5＝スタミナ50（決定⑱の数を測った時の値。`devlog/wave29.md`§6）。
 * 7-3bまではその馬のスタミナ。⚠️距離が合わない損・芝ダ適性・道悪適性・騎手の適性・疲労が余力に効く幅は、全部これに比例する（`staminaCapacity`の式が掛け算のため）。 */
export const FIT_STAMINA = 0.5;
/** 適距離の帯より短いレースの不利（段7の7-4・決定⑰の3・⑱）：持続できる速さ`vc`に`1 − これ × 足りなさ`を掛ける（足りなさ＝1−合い方。0〜1未満）。 */
export const SHORT_VC = 0.009;
/** コーナーの器用さ`handy`＝`HANDY_BASE + HANDY_WISDOM × 賢さ + HANDY_JOCKEY × 騎手のランク`（段7の7-4・決定⑰の1）。
 * 7-3bまでは`0.5×柔軟性 + 0.3×賢さ + 0.2×騎手のランク`。柔軟性の分を真ん中の値（0.5×0.5＝0.25）に置き換えた：賢さと騎手の効きの大きさと、
 * 出走馬の`handy`の平均（＝コーナーでふくれる量の平均。段3〜段6で外を回る馬の割合を合わせた前提）を変えないため。 */
export const HANDY_BASE = 0.25;
export const HANDY_WISDOM = 0.3;
export const HANDY_JOCKEY = 0.2;
/** 余力がここまで減ると出せる速さが落ち始める＝`KNEE_MAX − KNEE_SPAN × 勝負根性`（仮）。
 * ⚠️段4で0.3→1.0にし、段5で0.3に戻した。段4は「追い出したら出せる一番の速さで走る」作りだったので、0.3だと最後の2ハロンが実データより
 * 2〜7%速かった。1.0だと余力が多く残った後ろの馬も先頭とほぼ同じ速さでしか走れず（余力0.37と0.28で1.8%の差）、4コーナーの先頭が49%勝った。
 * 段5で追い出した後の速さを「残りを走り切れる一定の速さ」にしたので、0.3でも最後のハロンは速くなりすぎない（`devlog/wave23.md`§1）。 */
export const KNEE_MAX = 0.3;
export const KNEE_SPAN = 0.1;
/** 脚が尽きた（コーナーで外へふくれやすい・まっすぐ走れない）とみなす余力（F6・設計書§5-2の最後の行）。
 * 段3までは`knee`（約0.25）とその半分を使っていた。段4で`knee`と分けた（段5で`knee`は0.2〜0.3に戻ったが、分けたままにする）。 */
export const GASSED_W = 0.25;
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
/** F2の②（止まり切る）と③（合わせて引く）を掛ける範囲＝要る間＋これ(m)。③は設計書の値。②は段4でこの範囲に限った（`forces.js`）。 */
export const STOP_BAND = 1;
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
/** F5：狙いの横の位置へ引く強さ(/s²・仮)。脚が尽きた馬（余力が`GASSED_W`の半分未満）は半分。 */
export const K_LAT = 4;
/** F6：コーナーで外へふくれる強さ（仮）。 */
export const BULGE = 0.15;
/** F7：風よけで要る力が減る割合（真後ろで5%・仮）。段5の4回り目で0.07→0.05（`devlog/wave23.md`§3）。
 * 0.07のまま最後の直線で群れが開く形にすると、4コーナーの先頭の馬の勝率が3.9%（実際10.9%）まで下がった（表120個×1回の目安）。
 * 先頭の馬とすぐ後ろの馬の余力の差は風よけだけで決まり、1本の中の余力のばらつき（sd 0.07〜0.10）も道中の風の項との相関が−0.7だった。
 * 0.04では先頭が16.7%・6〜9番手が4.1%（同）。段5で0.11も試した（T3・T4が外れた）。 */
export const DRAFT_GAIN = 0.05;
/** 騎手が横の位置を選ぶ時に見込む風よけの得（要る力の減りの割合。`rider.js`の「風よけの得」＝この先300m×これ÷3×風よけ＝真後ろで7m）。
 * 段5の4回り目で`DRAFT_GAIN`と分けた（段4までの値のまま）。`DRAFT_GAIN`と一緒に0.05へ下げると、馬の後ろに入る得が7m→5mになって横に広がり、
 * コーナーで4頭目より外が夢10.76%・世界10.26%、世界の向正面が11.29%（線10%以下）になった（`devlog/wave23.md`§3）。 */
export const DRAFT_SEEN = 0.07;
/** 先頭に立っていない逃げの馬が、道中（追い出す前）に横の位置を選ぶ時、風よけの得をこの倍で見込む（段5の6回り目・仮。`rider.js`）。
 * 1（ほかの脚質と同じ）だと、先頭に立てなかった逃げの馬が先頭の真後ろに入り、4コーナーで先頭に1馬身未満で並ぶ馬がいる本が32%だった
 * （実際＝JRA公式のG1の通過順の記号・14頭以上761本で42%。simは表120個×1回・実データの本数で重み）。この定数だけなら0.5で40%・0で44%、下の決まりと組にした今の形では33%。
 * 組にして入れた決まり：逃げの馬は、脚の予算の見込みでこの先の風よけを見込まない（`riderPace.js`。今受けている分だけ）。
 * T6（全部・1番手／2番手／3番手。線は7.9以上／12.4以下／12.1以下・距離ごと360本）：1で8.1／14.9／13.5。脚の予算の決まり無しでは0.75で8.0／13.0／13.5・
 * 0.5で8.0／11.4／14.1（勝ち馬の分布の3番手16.7%＝線16%の外）・0.25で8.3／10.4／12.5・0で8.2／9.7／13.2。脚の予算の決まりを入れて0.3で9.0／11.3／12.3・0.25で9.0／10.3／12.0・0.2で8.9／10.0／12.0。
 * ⚠️3番手は線の際：この定数・`LEAD_PACE`・`KICK_FRONT`・`MOVE_SCALE`を少しずつ変えた20通りで11.7〜12.7%（真ん中12.3。線の内は8通り）。0.22は`LEAD_PACE` 1.0075・`KICK_FRONT` 1.053との組で12.0%。
 * ⚠️小さくするほど逃げの勝率÷期待が下がる（芝2400mで1のとき0.93・0.2で0.54）。0だと世界の向正面で4頭目より外が9.65%（線10%。80本の目安）。`devlog/wave24.md`§3。 */
export const NIGE_DRAFT_RATIO = 0.22;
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
/** 道中の「前がふさがる損」のうち、狙いの位置より後ろにいる馬が詰められない分（`rider.js`・仮）。
 * 損＝`BLOCK_BEHIND_WEIGHT × max(0, min(狙いの位置までの差, 迫る速さ×見通す秒数, MOVE_UP_LOOK) − その筋で前へ詰められる空き)`。
 * `MOVE_UP_LOOK`(m)＝詰めたい距離として数える上限（1列と少し）。これより先の空きは数えないので、前が大きく空いた外の筋の得は重み×`MOVE_UP_LOOK`まで。
 * ⚠️段5の5回り目で形を変えた（`devlog/wave23.md`§5）。前の形は`min(狙いの位置までの差, 迫る速さ×見通す秒数) × 0.35 × (1 − 間/25)`で、
 * 候補の筋の前25m以内に馬がいれば空きが2〜3mあっても今の筋とほぼ同じ損になり、隊列の最後が柵沿いの1列になっていた（その重みを1.0にすると外を回る馬が14〜17%）。 */
export const BLOCK_BEHIND_WEIGHT = 1.85;
export const MOVE_UP_LOOK = 4;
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
/** 脚質の帯（今の値＝今の計算の`TARGET_GAP_BAND`）。帯の中の位置は精神力（重み0.4）と馬ごとの乱数。
 * ⚠️段4から、この値は「出走馬の中で前を狙う順番」を決めるだけに使う（狙いの位置そのものは`PACK_ROW_*`から。`state.js`の`buildTraits`）。 */
export const TARGET_GAP_BAND = Object.freeze({ nige: [0, 12], senko: [12, 30], sashi: [30, 51], oikomi: [51, 72] });
/** 狙いの位置（先頭から何m後ろ）＝自分より前を狙う馬の数 × `PACK_ROW_METERS` ÷ `PACK_ROW_HORSES`（段4で決めた）。
 * `PACK_ROW_METERS`＝縦に並んだ2頭の鼻先どうしの間（物理：1馬身＋F2の要る間＝2.4＋0.3＋0.02×16m/s）。
 * `PACK_ROW_HORSES`＝横に並ぶ1列の頭数（実データ：JRA G1・芝のコーナー通過順位で、並びの一番内の馬が1〜2コーナー64.8%・
 * 3〜4コーナー55.0%＝平均59.9% → 1列あたり1÷0.599＝1.67頭。`tools/measure-abreast.mjs`）。
 * ⚠️設計書の初めの形は「脚質の帯の中の1点（m）をそのまま狙う」。帯は0〜72mで、隊列の長さが実データ（10〜36m）に入らない。
 * 帯を3分の1に縮めると、同じ脚質の馬が同じ数mに集まって3〜4頭が横に並んだ（夢のダービーで差し約8頭が7mの中。`devlog/wave22.md`§6）。 */
export const PACK_ROW_METERS = 3.0;
export const PACK_ROW_HORSES = 1.67;
export const BAND_MENTAL_WEIGHT = 0.4;
/** 最後の直線で「避ける」馬が捨てる候補の傷み（設計書§5-5・仮）。 */
export const WEAR_SEEN = 0.3;
/** ⭐馬場の項（設計書§3-2・§5-5。段6の後半）：要る力に`1 + WEAR_COST × 通っている所の傷み × 荒れた芝の係数（1.5−パワー） × その日の当たり外れ`を掛ける。
 * `WEAR_COST`＝傷み1.0の所を、係数1の馬が、当たり外れ1の日に走るときの要る力の増え方（速さの損は約÷`PACE_EXP`）。値の決め方は`devlog/wave25.md`§3。
 * `WEAR_DAY_MIN`〜`WEAR_DAY_MIN + WEAR_DAY_SPAN`＝レースごとの当たり外れ（0.5〜1.5倍・仮。全馬共通・レースの前には分からない。決定Q7）。 */
export const WEAR_COST = 0.04;
export const WEAR_DAY_MIN = 0.5;
export const WEAR_DAY_SPAN = 1.0;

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
/** 1本目のラップのうち発走の加速で遅くなる分（平均1Fに対する比）。段2のA1（1頭が一定の速さで走ったとき、最初の200m÷平均1Fが1.057〜1.063）から。
 * 実データの形から先頭のペースを作るとき、1本目はこの分を引いてから速さにする（加速を二重に数えない）。 */
export const START_LAP_LOSS = 0.06;

// ===== 縦の判断（`arch/race-sim-v2-judgment.md`§5-1。段4） =====
/** 位置取りの終わり(m)：最初のコーナーの入口か`POS_END_MAX`の早いほう。ただし`POS_END_MIN`より手前にはしない
 * （発走の9〜82m先がコーナーのコースがある＝阪神芝3200m・東京芝3200mほか。段4で決めた・仮）。 */
export const POS_END_MAX = 400;
export const POS_END_MIN = 200;
/** 位置取りの間に出す一番の速さ＝自分の「走り切れる一定の速さ」のこの倍まで（実データ：G1の2本目の速さ÷平均の速さが芝1200〜2400mとダ1600mで1.07〜1.09。
 * 芝3200mだけ1.02）。⚠️段5の5回り目から、これは上限：使う倍率は「その距離の形の、発走から`POS_END_MAX`mまででいちばん速い所」（`riderPace.js`の`ctx.surge`。
 * 芝3200mで約1.03・芝1600・2000mで約1.07・ほかはこの上限）。全距離1.08だと芝3200mの後半−前半（T3）が−0.02（実際−0.72。表120個×1回の目安）だった（`devlog/wave23.md`§5）。⚠️設計書の初めの形は「要る力が`D_POSITION`（1.6）を超えない」。1.6は芝2400mの2本目から出した値で、
 * 同じ形を芝1200mに当てると要る力1.9・芝3200mでは1.3になり、1つの値では距離をまたいで合わない（`devlog/wave22.md`§6）。 */
export const POS_SURGE = 1.08;
/** 先頭を狙う馬（逃げ）は、他の馬よりこれだけ前に出ようとする(m・仮)。 */
export const LEAD_MARGIN = 1.5;
/** 道中の先頭の馬は、自分の「走り切れる一定の速さ×形」のこの倍で行く（段5・仮）。1より大きいと前半が速くなり、先頭の馬は最後に脚が鈍る。
 * 1.0だと後ろの馬が風よけで浮かせた余力の分だけ後半が速く、T3（後半−前半）が芝1600〜3200mで実データより0.6〜1.1秒小さかった。
 * 段5は1.015。段5の4回り目で`DRAFT_GAIN`を0.05にしたら後半が遅くなったので1.010（1.015のままだと芝3200mのT3が+0.41・実際−0.72。1.008では芝2200m −0.63・芝2400m −1.06で幅の外）。
 * 段5の5回り目で1.008（隊列を詰めて、先頭の馬が下がるための減速をやめたら後半が遅くなった。1.010で芝3200mのT3が−0.15、1.009で−0.21＝線−0.22の外。
 * 1.008で芝3200m −0.32・芝2400m −0.86・芝2200m −0.45＝どれも線の内。距離ごと360本。`devlog/wave23.md`§5）。
 * 段5の6回り目で1.0075（逃げの馬の決まりを入れたら、1.008では芝3200mのT3が−0.24〈線−0.22以下〉・最後の200mが1つ前より0.001速くなって形の線に当たった。
 * 1.007は芝3200m −0.33で形も内だが、T6の3番手が12.4〜12.6%〈線12.1〉。1.0075と`KICK_FRONT` 1.053の組で芝3200m −0.27・形は全距離内。`devlog/wave24.md`§3）。 */
export const LEAD_PACE = 1.0075;
/** 先頭のペースの形の「傾向の振れ」を何乗にするか（`paceShape.js`・段5の5回り目・仮）。1だと後半−前半（T3）のレースごとのばらつきが
 * 実際の0.56〜0.68倍（芝1600〜2400m。線0.6〜1.4）で、芝2200mは段5の4回り目から線の外だった。1.2で0.62〜0.71倍、1.3は芝3200mの最後の1本が形の線に当たった（`devlog/wave23.md`§5）。 */
export const TREND_SWING = 1.2;
/** 後ろの馬が見る先頭の速さは、直近この秒数の平均（仮）。 */
export const LEAD_SMOOTH = 2;
/** 後ろの馬の狙いの速さの上下＝先頭の速さのこの倍（仮）。上は段5で1.12→1.06（狙いの位置より後ろの馬が、前が空いた時に1.12倍で走って余力を捨てていた）。 */
export const FOLLOW_MIN = 0.9;
export const FOLLOW_MAX = 1.06;
/** 道中の択で前へ動かしている馬の、狙いの速さの上（先頭の速さのこの倍・段4までの`FOLLOW_MAX`の値）。⚠️択を選ぶのは段5までプレイヤーの馬だけ（NPCの択は段6）。 */
export const FOLLOW_MAX_CARD = 1.12;
/** 位置を守る強さ(/s)＝`POSITION_GAIN_MIN + POSITION_GAIN_SPAN × 賢さ`（今の値）。 */
export const POSITION_GAIN_MIN = 0.15;
export const POSITION_GAIN_SPAN = 0.3;
/** 脚の予算：先頭のペースではゴールまで持たないと見込んだ後ろの馬は、狙いの位置を毎秒`GAP_GIVE`mずつ後ろへずらす（仮）。
 * 「持たない」＝先頭のペース（先頭の馬の狙いの速さ÷その地点の形÷`LEAD_PACE`×この先の形）にゴールまで付いていくと余力が`W_END`を切る（`riderPace.js`）。
 * ⚠️設計書の初めの形は「直線の入口で余力が0.35を切る」、段4は「今の先頭の速さのままゴールまで」だった（`devlog/wave22.md`§6・`devlog/wave23.md`§1）。 */
export const GAP_GIVE = 0.5;
/** 脚の予算の見込みで、後ろの馬が「この先受けられる」と見込む風よけの下限（0〜1・段5・仮）。今の風よけがこれより小さくても、この値で見込む。 */
export const GIVE_SHELTER = 0.8;
/** 脚の予算で後ろへずらす量の上限(m・段5・仮)。上限が無いと、先頭より弱い馬が道中ずっと下がり続けて壁になり、その後ろの馬が詰まった（3コーナーで24〜42m）。 */
export const GIVE_MAX = 6;
/** 追い出す地点：残りの距離 ≤ clamp(追い出して走り切れる距離, max(KICK_MIN, 最後の直線の長さ), KICK_MAX) ＋ カードの足し引き（すべて仮）。
 * 追い出して走り切れる距離＝`(W − W_END) × Tw × vc × KICK_R / (KICK_R³ − 1)`＝持続できる速さの`KICK_R`倍をゴールまで保てる距離。
 * ⇒遅くとも最後の直線の入口で全馬が追い出す（段5の4回り目。直線が`KICK_MIN`より短いコースは`KICK_MIN`）。脚質ごとの足し引きは無くした（`riderPace.js`の`kickPointOf`）。
 * 追い出した後の狙いの速さ＝残りを走り切れる一定の速さ（§5-1の1）×`KICK_FRONT`（少し前がかり＝最後の200mが1つ前より遅くなる）。
 * `KICK_FRONT`は段5の4回り目で1.06→1.05（全馬が直線の入口までに追い出す形にしたら、1.06ではダ1600mの終わりから3本目が実データより0.032〜0.037速かった）。
 * 段5の6回り目で1.053（芝3200mの最後の200mが1つ前より遅い形を保つ。1.05では0.969→0.968で形の線に当たった。1.053で0.968→0.970。
 * 1.056はダ1600mの終わりから3本目が実データより0.020速く、線の際。1.053で0.019。`devlog/wave24.md`§3）。 */
export const KICK_MIN = 300;
export const KICK_MAX = 700;
export const KICK_R = 1.12;
export const KICK_FRONT = 1.053;
/** 直線のカード：早い択は追い出す地点を手前へ、待つ択は先へ(m・×`cardScale`・仮)。段5までは120・80。段6で全馬が択を選ぶようになり、
 * 4コーナー1番手の勝率が上がったので半分にした（`devlog/wave25.md`§1-3）。 */
export const KICK_CARD_EARLY = 60;
export const KICK_CARD_WAIT = 40;
/** 道中のカード：狙いの位置を動かす幅(m・積極性の振れ1.0あたり・仮。段5までは50)と、動ききるまでの秒数（今の値）。 */
export const CARD_MOVE_METERS = 30;
export const CARD_RAMP_SECONDS = 20;
/** 追い出した後の「前がふさがる損」の重み＝`BLOCK_PUSH_WEIGHT × (BLOCK_PUSH_BASE − BLOCK_PUSH_COURAGE × 度胸)`（設計書§5-2・仮）。 */
export const BLOCK_PUSH_WEIGHT = 12;
export const BLOCK_PUSH_BASE = 1.3;
export const BLOCK_PUSH_COURAGE = 0.6;
/** 最後の直線の手前で追い出した馬の、直線に入るまでの重みの倍率（段5・仮）。1.0だと世界のコーナーで4頭目より外が10.8%（線10%以下）、0だと芝2000・2200・3200mの最後の1本が実データより0.023〜0.042速かった。 */
export const BLOCK_PUSH_CORNER = 0.5;
/**
 * 最後の直線の進路（段5の4回り目・`arch/race-sim-v2-judgment.md`§5-2・仮）。直線に入った時に進路を1つ定める：
 * `xFan = 入った時のx + STRETCH_FAN × 入った時の先頭との差(m)`（後ろの馬ほど外。外ラチの1頭分内まで）。
 * 候補ごとの損に`STRETCH_FAN_WEIGHT × |候補のx − xFan|`(m)を足す。
 * ⚠️これが無いと群れは直線でも横2〜4頭・縦36〜40mのままで、追い出した馬が狙いの速さに足りない分が1頭1本あたり19m（芝2400m）あった（`devlog/wave23.md`§3）。
 */
export const STRETCH_FAN = 0.25;
export const STRETCH_FAN_WEIGHT = 3;
/**
 * 荒れた内を「突く」構えの馬の、最後の直線の進路の外の端（決定⑦・`arch/race-sim-v2-judgment.md`§5-5・仮）：
 * 傷みのある日、進路`xFan`は「荒れた所を外した一番内（`xClear`）−これ」より外に定めない（入った時にそれより外にいた馬は、入った時の位置のまま）。
 * 測った値（世界の芝・柵沿いの傷み0.5以上・3,349鞍。直線の中の差〈突く−避ける〉／着順の散らばりの差）：広がらない−0.78m／+0.073・
 * 1頭分（1.1）−0.51m／+0.061・0.8 −0.47m／+0.057・**半頭分（0.55）−0.39m／+0.051**・0.05 −0.21m／+0.003・決まり無し（前）+0.21m／−0.017（`devlog/wave26.md`§1-2）。
 */
export const TAKE_FAN_INSIDE = SIDE_COMFORT / 2;
/** 道中の仕掛け（今の作り）：各馬0〜2回、レースのこの割合の区間（今の1000〜1700m÷2400m）で狙いの位置を動かす。 */
export const MOVE_ZONE_FROM = 1000 / 2400;
export const MOVE_ZONE_TO = 1700 / 2400;
export const MOVE_RAMP_SECONDS = 15;
/** 仕掛けで狙いの位置を動かす量の倍率（今の式の量に掛ける。段5・仮）。1だと最初のコーナー→4コーナーの入れ替わりが芝2000〜2400mで5.2〜5.5%（実データの0.6倍＝6.1〜6.8%に届かない）。
 * 段5は2。段5の4回り目で`DRAFT_GAIN`を0.05にしたら、2のままでは芝2000mが5.7%に下がったので2.6（2.7だと世界の前後の歯止めが0.088回/本＝線0.1に近い。表238本の目安）。
 * 段5の5回り目の後、芝3200mが12.4%（線12.6%以上）で外。2.9にすると芝3200mは13.4%で入るが、芝1200mが2.8%（線2.7%以下）で外に出る（360本の目安。`devlog/wave23.md`§5）。 */
export const MOVE_SCALE = 2.6;
export const MAX_MOVES = 2;

// ===== 判断カード・構え・斜行の記録（`arch/race-sim-v2-judgment.md`§5-3・§5-4・§5-6。段6の前半。すべて仮） =====
/** 横の意図の距離(m・今の計算の値)：`tuck`（前の一番近い馬を探す・その馬の鼻先から何m後ろに付くか・狙いの位置を置き換える差の上限）・
 * `out`（同じ筋の前の馬を見る）・`wide`（前〜後ろの馬の一番外）・`inside`（同じ筋の前の馬を見る）。 */
export const TUCK_LOOK = 12;
export const TUCK_GAP = 3;
export const TUCK_SNAP = 6;
export const OUT_LOOK = 12;
export const WIDE_AHEAD = 30;
export const WIDE_BEHIND = 5;
export const INSIDE_LOOK = 8;
/** `rail`・`inside`：「前がふさがる損」の重みの倍率。`rail`：外向きに動く手間の倍率（設計書§5-3・仮）。 */
export const INTENT_BLOCK_K = 0.3;
export const INTENT_OUT_COST_K = 3;
/** 「一度下げて外へ回す」（`wide`で待つ択）：狙いの位置を後ろへ動かす量(m・仮。設計書の初めの値は6)と、動ききるまでの秒数（仮）。 */
export const PULL_BACK_GAP = 3;
export const PULL_BACK_RAMP = 3;
/** 先頭の馬の道中の択：先頭にいる間、自分のペースを`1 + LEAD_CARD_PACE × 積極性の振れ × cardScale`倍にする（段6・仮）。
 * 先頭は狙いの位置を見ずに走るので、これが無いと先頭の4択のどれを選んでも同じ結果になる（`devlog/wave25.md`§1-0）。 */
export const LEAD_CARD_PACE = 0.025;
/** `force`（強引に割って出る）：同じ筋の前この距離(m・鼻先の差。今の`INSIDE_LOOK_STRETCH`)以内に馬がいれば割って出る／
 * 割って入る筋の前の馬の尻まで空いていてほしい距離(m・今の値)。後ろと横は見ない。 */
export const FORCE_LOOK = 6;
export const FORCE_AHEAD_CLEAR = 1.0;
/** 割って出る1回の動きを続ける上限(秒・今の計算の`LANE_INTENT_TRY_SECONDS`の値・仮)。 */
export const FORCE_MOVE_SECONDS = 4;
/** 押しのけた瞬間、割って出た馬の鼻先が相手よりこの距離(m・仮)以上前なら、相手は最後の直線ではその場で手綱を引く。
 * 今の計算は半馬身（1.2m）。v2は包まれる馬が今の約2.5倍いて割って出る回数も増えるので、1.2のままだと降着に当たる記録が今の約5倍（1000本あたり7.3と1.5）。
 * 2.0で「手綱を引かせた」が今の0.6倍・「降着に当たる」が2.3倍（世界2,045本・`devlog/wave25.md`§1-3）。
 * 4回り目で1.8（割って出る時の脚の損を0.08にした後は、1.8で「手綱を引かせた」1000本あたり7.8・「降着に当たる」年3件。同§2）。 */
export const FORCE_BUMP_CHECK_LEAD = 1.8;
/** 斜行の記録：筋に入られて（押しのけられて）からこの秒数のあいだに相手が手綱を引いたら「手綱を引かせた」／
 * 引かせた相手が加害馬の後ろこの秒数以内に入線したら「降着に当たる妨害」（今の値）。 */
export const FOUL_WINDOW_SECONDS = 2.0;
export const FOUL_DEMOTE_SECONDS = 0.4;
/** NPCの択の点数（今の計算の`cardScore`の重みをそのまま写した。`arch/judgment.md`「NPCも同じ節目で同じ4択から選ぶ」）。 */
export const NPC_CARD_NOISE = 0.5;
export const NPC_MID_LEGS = 6;
export const NPC_MID_PACE = 15;
export const NPC_MID_FRONT_STYLE = 0.3;
// ⚠️`out`・`out2`の素点だけ今の計算（0・−0.6）より低い（仮）：v2は外へ出すと詰まりが解けて位置を上げられるので、今の割合で選ばせると
// 最初のコーナー→4コーナーの入れ替わり（T9）が実データの幅を超える（芝1600mで8.3%・幅は5.6%まで。`devlog/wave25.md`§1-3）。
export const NPC_MID_PRIOR = Object.freeze({ rail: 0.8, hold: 0.5, tuck: 0, out: -1, out2: -1.6 });
/** 直線の択の横の意図ごとの素点（今の計算には無い。試したが4コーナー1番手の勝率は動かなかったので全部0のまま）。 */
export const NPC_STR_PRIOR = Object.freeze({ wide: 0, out: 0, inside: 0, rail: 0 });
export const NPC_STR_LEGS = 4;
export const NPC_RAIL_WEAR = 0.8;
export const NPC_OUT_WEAR = 0.4;
export const NPC_FORCE_BASE = 0;
export const NPC_FORCE_COURAGE = 0.8;
/** NPCの択が見る範囲(m・今の値)：同じ筋・内外の筋の前。 */
export const CARD_FEATURE_LOOK = 10;
/** 流れ＝先頭の速さの直近の平均÷出走馬の持続できる速さの平均−これ（仮）。道中の節目での真ん中を0に置く：世界のレース293本で、先頭が距離の半分を通る時の比の中央値1.068（4分の1 1.049・4分の3 1.104。段6の実測）。 */
export const PACE_FLOW_REF = 1.07;
/** 直線の択の横の意図（`rail`・`inside`・`wide`・`out`）が続く秒数（最後の直線に入ってから・仮）。その後はふつうの横の判断に戻る。 */
export const INTENT_HOLD_SECONDS = 3;
/** ⭐割って出た後の得と損（段6・決定Q4の手順で戻した。`devlog/wave25.md`§1）：割って出る最初の動きで、脚`W`を`FORCE_BREAK_DRAIN_W`引き、
 * 持続できる速さ`vc`を脚質ごとの割合だけ上げる（差し・追込は伸びる・逃げ・先行は伸びない＝2026-11-29のユーザー決定と同じ向き）。すべて仮。
 * 脚の損は3回り目0.03→4回り目0.08（「いつも攻める」を損にするため。0.05で年+2.67勝・0.07で−0.08・0.09で−1.00＝停止を引く前・12種）。
 * ⚠️Q4の決定は「`peak`への上乗せ」だったが、追い出した後の速さは脚の残りで決まり`peak`は効かなかった（実測：0.05でも0.12でも同じ）。 */
export const FORCE_BREAK_VC_BY_STRATEGY = Object.freeze({ nige: 0, senko: 0, sashi: 0.03, oikomi: 0.03 });
export const FORCE_BREAK_DRAIN_W = 0.08;
// ⚠️「早い択で手前から追い出すと脚を使う」（3回り目の`KICK_EARLY_DRAIN_W` 0.02）は4回り目で無くした：0.01でも、手前から追い出した距離に比例させる形でも、
// 夢のダービーの中団で「もう少し待つ」が最善の6割を超えた（`devlog/wave25.md`§2）。攻める損は割って出る時の脚の損だけで作る。


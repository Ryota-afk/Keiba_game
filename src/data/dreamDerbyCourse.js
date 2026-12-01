// 夢のダービー：東京芝2400mの距離・時刻・描画座標の定数群。
// dream-derby-mock2.html（合意済みモック）の値をそのまま転記。

import { STRETCH_CARD_BEFORE_METERS } from "./judgmentSituations.js";

export const TOTAL_DISTANCE = 2400;

// 競馬場の事実（実況の出し分けに使う。`design/jra-course-geometry.md`の東京芝2400mより）。
// ⚠️今は東京しかレースが無いので値は固定。競馬場が増えたらレースごとに渡す形に変える
// （2026-09-09にユーザー承認・`devlog/wave06.md`§65）。
export const TRACK_NAME = "東京";
export const STRAIGHT_LENGTH = 525.9; // 最後の直線の長さ(m)
export const STRAIGHT_HAS_HILL = true; // 直線に高低差2.1mの上り坂（残り約300mから）
export const THIRD_CORNER_HAS_HILL = false; // 3〜4コーナーは下り

// 局面の節目は距離で持つ（時刻はレースsimが返す通過距離から都度求める）。
// ⚠️2026-09-06にレースsimへ差し替えた際、時刻→距離の対応表（DIST_CHECKPOINTS）と
// 隊列演出の節目（GAP_T）を削除した。simのペースはレースごとに変わるので、
// 「典型的なレースペース」を仮定した対応表はもう使えない。
export const D_FINAL_STRETCH = 1874; // 4コーナーを回り最後の直線に入る地点
export const D_MID_CARD = 1200; // 道中の判断カード（残り1200m＝レースのちょうど半分）
// ⭐直線の判断カード（4コーナーの中＝最後の直線の入口の250m手前）。2026-11-29のユーザー決定（`devlog/wave17.md`§4）。
// ⚠️「直線」の表示（`enterFinalStretch`）は今までどおり`D_FINAL_STRETCH`で出す。カードだけが早くなった。
export const D_STRETCH_CARD = D_FINAL_STRETCH - STRETCH_CARD_BEFORE_METERS;

// チュートリアル発火の時刻定数（レース時計に対する秒）。
// ⚠️発火そのものは`beginRace`からの連鎖（`screens/dreamDerbyEngine.js`）で、この定数は
// 「何秒あたりに出す想定か」の記録として残している。消すと想定値が失われる。
// ⚠️`T_TUT_DISPLAY`は目安に過ぎない：実際の発火はカメラの説明が終わった後、隊列が
// `CROWDED_SPREAD_M`まで広がるのを待ってから1.5秒後（`dreamDerbyEngine.js`の
// `pendingSpreadWait`）。隊列が広がる前に出すと馬名/馬番のラベルが1つも見えない状態で
// 「3回押してみてください」が表示される不具合になる（2026-09-25の通しプレイ②⑥で発覚）。
export const T_TUT_CAMERA = 10;
export const T_TUT_DISPLAY = 26;
export const T_TUT_SPEED = 40;

// 発走直後、隊列（先頭〜最後方）の幅がこのm未満のとき`.world-zoom`に`is-crowded`が付き、
// 表示モードに関わらず馬名/馬番のラベルを消す（`DreamDerbyScreen.css`の
// `.world-zoom.is-crowded .hs-name, .hs-numlabel`／`dreamDerbyEngine.js`の`renderWorld`）。
// 根拠は理屈ではなく実見：この値でスクリーンショットを撮り、ラベルが重ならずに読めることを
// 確かめた（`TODO.md` #66）。表示モードのチュートリアルは、この値を上回ってラベルが
// 実際に見えるようになってから出す（`dreamDerbyEngine.js`の`pendingSpreadWait`）。
export const CROWDED_SPREAD_M = 15;

// カメラ・世界座標
export const VIEW_SPAN = 32;
export const ANCHOR_SELF = 0.34;
export const ANCHOR_LEADER = 0.78;
export const PRESTART_GATE_X = 0.08;
// 1着がゴールした後、カメラはゴール板に固定する（2026-11-27にユーザーが決定・`devlog/wave13b.md`§31）。
// `FINISH_CAM_ANCHOR`＝ゴールの距離（2400m）を置く画面上の横位置（0..1）。0.6だと手前に19.2m・
// 奥に12.8mが映る（`VIEW_SPAN`=32m）。馬は約1.1秒かけて画面左端からゴールへ入ってくる。
// ⚠️ゴール板の絵（`.goal-post`）は左端をこの位置に合わせて描くので、黒い柱は23px右（画面の約0.66）に立つ。
// ⚠️根拠は理屈ではなく実見：iPhone 13の画面で、入ってくる馬と板の両方が見えることを
// スクリーンショットで確かめた値。
// `FINISH_CAM_OMEGA`＝固定位置へ寄せるばねの強さ(1/秒・レース内時計)。6だと約1秒で止まる。
export const FINISH_CAM_ANCHOR = 0.6;
export const FINISH_CAM_OMEGA = 6;

// SVG境界（茶の地・柵・生垣・芝・芝の縞）の描画座標定数。
// 全レイヤーが同じ湾曲 dy(u) を共有する1枚のSVG座標系。
export const TRACK_W = 390;
export const TRACK_H = 270;
export const DRAW_X0 = -160;
export const DRAW_X1 = 550;
export const DRAW_Y0 = -120;
export const DRAW_Y1 = 390; // SVGの描画範囲（表示枠より広い）
export const BROWN_TOP = DRAW_Y0;
export const RAIL1_Y = 34;
export const HEDGE_TOP = 41;
export const RAIL2_Y = 60;
export const TURF_TOP = 62;
export const STRIPE_H = 14;
export const TURF_BOTTOM_MARGIN = DRAW_Y1;
export const AMP_MAX = 16; // 湾曲の最大沈み込み(px)
export const N_SEG = 44; // カーブの折れ線分割数
export const POST_SPACING_M = 2.5; // 支柱の間隔（コース上の距離）
export const BUMP_SPACING_M = 1.6; // 生垣の房の間隔（コース上の距離）

// コースが湾曲する区間（1〜2コーナー・3〜4コーナー）。
// ⭐レースsimのコーナー（`data/raceCourseShapes.js`の東京芝2400m）と同じ値（2026-11-30・段4・`devlog/wave20.md`§13。2026-12-01にコーナーの位置を図の値に直したのに合わせた）。
// ⚠️simの形を変えたらここも変える（描画だけが先に曲がり始めると、横の位置の動きと絵がずれる）。
export const CURVE_SECTIONS = [
  { from: 400.6, to: 922.3 },
  { from: 1365.5, to: 1874.1 },
];

// ===== 馬の縦の位置（内外）＝simの横の位置から描く（段4・`devlog/wave20.md`§13・`ARCHITECTURE.md`§5） =====
// 画面の上が内ラチ。横0m（ラチ沿い）の馬の中心を`LATERAL_TOP_PX`に置き、外の馬ほど下に描く。
// 縮尺（px/m）は「画面に映っている馬の一番外」が下端に収まる値まで縮め、上限は前後（横）と同じ縮尺
// （走路の幅px÷`VIEW_SPAN`。iPhone 13で約12.2px/m）。⚠️上限を前後より大きくしない（2026-11-30のユーザー決定：
// 内外だけ引き伸ばすと、コーナーで外を回る馬が実際より外に見える）。
// ⚠️根拠は理屈ではなく実見：iPhone 13と幅320pxで、ラチ沿いの馬の脚が芝の上端のすぐ下に来ることを見て決めた値。
export const LATERAL_TOP_PX = 78; // 横0mの馬の中心（走路の上端からのpx）
export const LATERAL_BOTTOM_MARGIN_PX = 64; // 馬の中心の下限＝走路の高さ−これ（左下のボタンと右下の「残り◯m」の上）
export const LATERAL_SCALE_TAU = 1.2; // 縮尺を寄せる時定数（秒・レース内時計）
export const LATERAL_VIEW_MARGIN = 0.08; // 「画面に映っている」とみなす左右の余白（画面の幅に対する割合）

// 判断カードの「ラチから◯頭目」の数え方（2026-11-30のユーザー決定・`devlog/wave19.md`§10）：
// 自分より内側（横の位置が`RAIL_ORDER_INSIDE_M`以上小さい）で、前後`RAIL_ORDER_ALONGSIDE_M`（1馬身）以内に並ぶ馬の数＋1。
export const RAIL_ORDER_INSIDE_M = 0.5;
export const RAIL_ORDER_ALONGSIDE_M = 2.4;
// 実況の「内」を言う行の条件（2026-11-30）：「ラチから◯頭目」がこの値以下のときだけ「（自分は）内」と言う。
export const SELF_INSIDE_MAX_ORDER = 2;

// 夢のダービー：レース描画に使う純粋計算のみ（JSX・DOM無し。Node単体テスト可能）。
// dream-derby-mock2.html（合意済みモック）の対応関数を移植。
//
// ⚠️2026-09-06に`distanceAtTime`・`timeAtDistance`・`gapMetersAt`を削除した。
// 各馬の通過距離はレースsim（`src/sim/raceSim.js`）が返す時系列がただ1つの出どころになり、
// 「典型的なレースペース＋演出の揺らぎ」という代役は要らなくなった
// （`gapMetersAt`は80秒以降が横ばいで、馬が所定の位置に止まって見える原因だった）。
// ⭐ここに残るのは座標変換・カメラ・カーブ・縦の位置（内外）だけで、着順に触れるものは無い。
// ⭐内外はsimの横の位置（`sim.lateralOf`）から描く（2026-11-30・段4。それまでの`laneY`・`gateY`＝演出の乱数は消した）。
// `viewHash01`は演出専用のハッシュで、着順を決める`core/rng.js`のストリームとは別系統
// （前作`Roadrace_Game`は両者を共有して集団が規則的に動いて見えた）。

import {
  VIEW_SPAN,
  ANCHOR_SELF,
  ANCHOR_LEADER,
  PRESTART_GATE_X,
  DRAW_X0,
  DRAW_X1,
  TRACK_W,
  N_SEG,
  CURVE_SECTIONS,
  FINISH_CAM_ANCHOR,
  FINISH_CAM_OMEGA,
  LATERAL_TOP_PX,
  LATERAL_SCALE_TAU,
  RAIL_ORDER_INSIDE_M,
  RAIL_ORDER_ALONGSIDE_M,
} from "../data/dreamDerbyCourse.js";

/** 演出専用の疑似乱数ハッシュ（結果RNGとは別ストリーム。0以上1未満）。 */
export function viewHash01(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function clamp01(v) {
  return Math.max(0.03, Math.min(0.97, v));
}

// ===== 縦の位置（内外）：simの横の位置（内ラチからの距離m）から描く =====

/**
 * 縮尺（px/m）の目標。画面に映っている馬の一番外（`maxLateral` m）が`spanPx`に収まる値で、上限は`maxScale`。
 * @param {number} maxLateral - 映っている馬（自分を含む）の横の位置の最大(m)
 * @param {number} maxScale - 上限＝前後（横）と同じ縮尺(px/m)
 * @param {number} spanPx - 縦に使える幅(px)
 */
export function lateralScaleTarget(maxLateral, maxScale, spanPx) {
  return Math.min(maxScale, spanPx / Math.max(maxLateral, 0.1));
}

/**
 * 縮尺を目標へ寄せる（一次遅れ・レース内時計）。前の値が無ければ目標そのもの。
 * ⭐自分の馬は必ず下端より上に置く（`selfLateral`が`spanPx`を超えない値で頭打ち）。
 */
export function stepLateralScale(prev, target, dtSeconds, selfLateral, spanPx) {
  const k = prev == null ? target : prev + (target - prev) * (1 - Math.exp(-Math.abs(dtSeconds) / LATERAL_SCALE_TAU));
  return Math.min(k, spanPx / Math.max(selfLateral, 0.1));
}

/**
 * 馬の中心の縦の位置(px)。コーナーでは柵と同じ湾曲（`curveY`）に沿って下げる。
 * @param {number} lateral - 内ラチからの距離(m)
 * @param {number} scale - 縮尺(px/m)
 * @param {number} amp - 湾曲の沈み込み(px)
 * @param {number} ratio - 走路のSVG座標での横位置(0..1。`x px / TRACK_W`)
 */
export function lateralYPx(lateral, scale, amp, ratio) {
  return curveY(LATERAL_TOP_PX + lateral * scale, amp, ratio);
}

/**
 * 馬名の出し分け：名前どうしが重なるときは自分に近い馬の名前を残し、自分の馬の絵に重なる他馬の名前は出さない。
 * 座標はpx。名前は馬の絵の真上（中央揃え）に出る前提。
 * @param {{num:number,isSelf:boolean,x:number,y:number,w:number}[]} items - 馬の中心(x,y)と名前の幅w（0＝出ていない）
 * @param {{spriteW:number,spriteH:number,labelH:number}} size
 * @returns {Set<number>} 名前を消す馬番
 */
export function hiddenNameLabels(items, { spriteW, spriteH, labelH }) {
  const hidden = new Set();
  const self = items.find((it) => it.isSelf);
  if (!self) return hidden;
  const labelRect = (it) => {
    const bottom = it.y - spriteH / 2 - 1;
    return { l: it.x - it.w / 2, r: it.x + it.w / 2, t: bottom - labelH, b: bottom };
  };
  const hit = (a, b) => a.l < b.r - 2 && a.r > b.l + 2 && a.t < b.b - 2 && a.b > b.t + 2;
  const placed = [{ l: self.x - spriteW / 2, r: self.x + spriteW / 2, t: self.y - spriteH / 2, b: self.y + spriteH / 2 }];
  if (self.w > 0) placed.push(labelRect(self));
  const dist = (it) => Math.hypot(it.x - self.x, it.y - self.y);
  const others = items.filter((it) => !it.isSelf && it.w > 0).sort((a, b) => dist(a) - dist(b) || a.num - b.num);
  for (const it of others) {
    const r = labelRect(it);
    if (placed.some((q) => hit(r, q))) hidden.add(it.num);
    else placed.push(r);
  }
  return hidden;
}

/**
 * 判断カードの「ラチから◯頭目」：自分より内側で、前後1馬身以内に並ぶ馬の数＋1（`RAIL_ORDER_*`）。
 * @param {number} selfNum
 * @param {number[]} nums - 全馬の馬番
 * @param {(num:number)=>number} distanceOfNum - 通過距離(m)
 * @param {(num:number)=>number} lateralOfNum - 内ラチからの距離(m)
 */
export function railOrderOf(selfNum, nums, distanceOfNum, lateralOfNum) {
  const d = distanceOfNum(selfNum);
  const x = lateralOfNum(selfNum);
  let n = 1;
  for (const num of nums) {
    if (num === selfNum) continue;
    if (Math.abs(distanceOfNum(num) - d) < RAIL_ORDER_ALONGSIDE_M && lateralOfNum(num) < x - RAIL_ORDER_INSIDE_M) n += 1;
  }
  return n;
}

/** その距離地点がコーナー（湾曲区間）かどうか。 */
export function isCurvingAt(d) {
  return CURVE_SECTIONS.some((s) => d >= s.from && d <= s.to);
}

/**
 * カメラの目標（追う対象の距離・画面上のアンカー・基準となるレース進行の距離）。
 * ⚠️`base`は「レース進行そのもの」を表す共通の物差しで、先頭馬の距離を使う
 * （2026-09-06にレースsimへ差し替えるまでは全馬共通の仮ペース`distanceAtTime(t)`だった）。
 * 追う対象を切り替えたときだけ`distance`が跳び`base`が跳ばないので、`stepCamera`が
 * その差を「跳び」として拾って減衰させられる。
 * @param {"self"|"leader"} mode
 * @param {object} state
 * @param {boolean} state.raceStarted
 * @param {number} state.selfDistance - 自分の馬の現在距離(m)
 * @param {number} state.leaderDistance - 先頭馬の現在距離(m)
 */
export function cameraTargetFor(mode, { raceStarted, selfDistance, leaderDistance }) {
  const anchor = mode === "leader" ? ANCHOR_LEADER : ANCHOR_SELF;
  if (!raceStarted) {
    return { distance: (anchor - PRESTART_GATE_X) * VIEW_SPAN, anchor, base: 0 };
  }
  const distance = mode === "leader" ? leaderDistance : selfDistance;
  return { distance, anchor, base: leaderDistance };
}

/**
 * カメラの一次遅れ（時定数0.45秒）の1フレームぶんの計算。前状態が無ければ即座に目標へ合わせる。
 * レース進行（`target.base`の変化）で説明できる分は遅れなく追い、それ以外の「跳び」だけを
 * 減衰オフセットで吸収する（速度に依らず定常誤差ゼロにするための設計。ARCHITECTURE.md§5）。
 * @param {null|{distance:number,anchor:number,base:number,offset:number,anchorOffset:number}} prevState
 * @param {{distance:number,anchor:number,base:number}} target
 * @param {number} dtSeconds
 */
export function stepCamera(prevState, target, dtSeconds) {
  if (!prevState) {
    return {
      rendered: { distance: target.distance, anchor: target.anchor },
      next: { ...target, offset: 0, anchorOffset: 0 },
    };
  }
  const dt = Math.min(0.1, dtSeconds);
  const jump = (target.distance - prevState.distance) - (target.base - prevState.base);
  let offset = prevState.offset - jump;
  let anchorOffset = prevState.anchorOffset - (target.anchor - prevState.anchor);
  const decay = Math.exp(-dt / 0.45);
  offset *= decay;
  anchorOffset *= decay;
  return {
    rendered: { distance: target.distance + offset, anchor: target.anchor + anchorOffset },
    next: { distance: target.distance, anchor: target.anchor, base: target.base, offset, anchorOffset },
  };
}

/**
 * 1着がゴールした後のカメラ：それまで追っていた位置から、ゴール板に固定した構図へ寄せる。
 * ⭐追っていた馬の速度（約17m/秒）のまま動いていたカメラを急に止めると、画面全体が1フレームで
 * 流れ出して跳んで見える。**初速を引き継いだ臨界減衰のばね**で減速させる（行き過ぎて揺れない）。
 * 画面左端が指すコース上の位置`p = distance - anchor * VIEW_SPAN`をばねで動かし、
 * `anchor`は別に初速0で寄せる（`distance`は上部の隊列表示の中心にも使うので、両方を滑らかに動かす）。
 * @param {{distance:number,anchor:number,velocity:number}} from - 切り替えた瞬間のカメラ
 *   （`velocity`＝追っていた馬の速度 m/秒）
 * @param {number} elapsed - 切り替えてからの秒（レース内時計）
 * @param {number} goalDistance - ゴール板の距離(m)
 * @returns {{distance:number,anchor:number}}
 */
export function finishCameraAt(from, elapsed, goalDistance) {
  const t = Math.max(0, elapsed);
  const w = FINISH_CAM_OMEGA;
  const decay = Math.exp(-w * t);
  const p1 = goalDistance - FINISH_CAM_ANCHOR * VIEW_SPAN;
  const c1 = from.distance - from.anchor * VIEW_SPAN - p1;
  const p = p1 + (c1 + (from.velocity + w * c1) * t) * decay;
  const anchor = FINISH_CAM_ANCHOR + (from.anchor - FINISH_CAM_ANCHOR) * (1 + w * t) * decay;
  return { distance: p + anchor * VIEW_SPAN, anchor };
}

/** コース上に固定された物（ゲート・距離標識・ゴール標識）の画面上の位置（0..1）。範囲外はnull。 */
export function worldFixedFraction(distance, cameraDistance, anchor) {
  const frac = anchor + (distance - cameraDistance) / VIEW_SPAN;
  if (frac < -0.4 || frac > 1.4) return null;
  return frac;
}

// ===== 走路の湾曲（茶の地・柵・生垣・芝・芝の縞が共有する座標系） =====

/** 湾曲した1点のy座標。ratio: 画面内の横位置(0..1)。両端が高く中央が沈む放物線。 */
export function curveY(baseY, amp, ratio) {
  const v = 2 * ratio - 1;
  return baseY + amp * (1 - v * v);
}

/** 湾曲した横一列の折れ線（[x,y]の配列）。 */
export function curveRow(baseY, amp) {
  const pts = [];
  for (let i = 0; i <= N_SEG; i++) {
    const x = DRAW_X0 + ((DRAW_X1 - DRAW_X0) * i) / N_SEG;
    pts.push([x, curveY(baseY, amp, x / TRACK_W)]);
  }
  return pts;
}

/** 1点[x,y]をSVG path座標の"x,y"表記にする。 */
export function formatPoint(p) {
  return `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
}

/** 上端の折れ線と下端の折れ線から、帯（塗りつぶし面）のSVG path dを組み立てる。 */
export function bandPath(topRow, botRow) {
  return `M${topRow.map(formatPoint).join(" L")} L${botRow.slice().reverse().map(formatPoint).join(" L")} Z`;
}

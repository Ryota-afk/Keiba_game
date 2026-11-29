// 判断カードの状況5類型（ARCHITECTURE.md §5「判断カード」「状況の5類型」）。
// ⚠️択の効果量（基準幅×賢さ×度胸×疲労、上限=適性1段ぶん）はレースsim本実装
// （⑦・`claude-opus-5`）で消耗式・レース傾向と一緒に確定する。ここでは第2弾（Sonnet）の
// 範囲として、5類型それぞれに3つの択と「仮の効果量」だけを置く。⑦で正式な計算式に
// 差し替える（`domain/raceOutcome.js`と同じ「仮」の位置づけ）。

export const SITUATIONS = Object.freeze([
  "boxed", // 包まれた
  "gapAhead", // 前が開いた
  "gapFar", // 前が遠い
  "horsePulling", // 馬が引っ張る
  "settled", // 隊列が落ち着いた
]);

// 各状況2〜4択（ARCHITECTURE.md §5「択の数｜状況で2〜4」）。
// choiceの`effect`は仮のボーナス値（`domain/raceOutcome.js`のスコアに加算する）。
// 道中の共通4択（前・中団・後方）。「どれだけ前へ動くか」の1本の並び。
// ⚠️`aggression`の中立値0.35＝カードを選ばなかったとき。「内で待つ」はここちょうど。
const DREAM_MID_CHOICES = Object.freeze([
  { id: "makuru", lane: "out2", label: "まくっていく", aggression: 0.75, forward: true },
  { id: "moveOutside", lane: "out", label: "外に出す", aggression: 0.5, forward: true },
  { id: "holdInside", lane: "rail", label: "内で待つ", aggression: 0.35, forward: false },
  { id: "dropBack", lane: "tuck", label: "位置を下げる", aggression: 0.15, forward: false },
]);

export const SITUATION_CHOICES = Object.freeze({
  // ⭐包まれた（6-1・2026-11-29のユーザー決定・`devlog/wave17.md`§7）：直線のカードの地点で包まれている馬
  // （`sim/raceSim.js`の`boxedAmong`）は、位置の4択の代わりにこの3択から選ぶ。プレイヤーの馬もNPCも同じ。
  // `lane`：wait＝rail（内で待つと同じ）／forceOut＝force（前の馬の外か内へ割って入る。押しのけ・斜行が起きる）／
  // pullBack＝wide（外から一気にと同じ）。`effect`・`early`は直線の4択と同じ揃え方（早い択1・待つ択0）。
  boxed: [
    { id: "wait", lane: "rail", label: "じっと待つ", effect: 0, early: false },
    { id: "forceOut", lane: "force", label: "強引に割って出る", effect: 1, early: true },
    { id: "pullBack", lane: "wide", label: "一度下げて外へ回す", effect: 0, early: false },
  ],
  gapAhead: [
    { id: "goNow", label: "すぐ突く", effect: 4 },
    { id: "holdPosition", label: "位置を守ったまま様子を見る", effect: 0 },
  ],
  gapFar: [
    { id: "chase", label: "早めに動いて追いかける", effect: 2 },
    { id: "stayPatient", label: "直線まで我慢する", effect: 0 },
    { id: "switchOut", label: "外に出して前を空ける", effect: 1 },
  ],
  horsePulling: [
    { id: "letGo", label: "行きたがるまま行かせる", effect: 2 },
    { id: "holdBack", label: "なだめて抑える", effect: -1 },
  ],
  settled: [
    { id: "keepRhythm", label: "そのままの流れに乗る", effect: 1 },
    { id: "pickUpPace", label: "早めにペースを上げる", effect: 2 },
    { id: "saveForLater", label: "直線に脚を残す", effect: 0 },
  ],
  // ⚠️夢のダービー専用の固定演出（`SITUATIONS`には追加しない＝将来の通常レースの
  // ランダム抽選には混ざらない）。残り1200m地点（"dreamMid*"）／最終直線入り
  // （"dreamStretch*"）の2箇所に必ず出るが、そのとき自分の馬がどこを走っているか
  // （`view/dreamDerbyCommentary.js`の`positionBandOf`）で択の組が変わる
  // （ARCHITECTURE.md §12「判断カードは位置で分ける」。2026-09-06にユーザー合意）。
  // `effect`は他の状況と同じ「仮」の位置づけ。
  // ⚠️`forward`（道中）／`early`（直線）はプレイヤーの択から戦法（脚質）を導く2軸タグ
  // （`domain/graduation.js`の`strategyFromDreamChoices`が使う）。持たせないと、
  // どの状況のカードが出たかに関わらず脚質を決められない。
  // ⭐2026-09-08に作り直した（ユーザー決定「案A」・`devlog/wave05.md`§57）。
  // **前・中団・後方は同じ4択**（`DREAM_MID_CHOICES`）、**先頭だけ別**。
  // ⚠️先頭で「まくっていく」は前に馬がいないので成り立たない、が分ける理由。
  // ⚠️`aggression`は`sim/raceSim.js`の`midAggressionOf`が直接読む値（0〜1）。
  // ⭐**中立値は0.35**（カードを選ばなかった状態）。位置を動かさない択はこの値ちょうどにする
  // ——⚠️それ以前は`forward: false`の択が一律0.15で、**「内で待つ」を選ぶと中団から
  // 8.1番手ぶん下がっていた**（71回中71回・最大11番手。`devlog/wave05.md`§54）。
  // ⚠️`forward`は卒業式の戦法4分類（`domain/graduation.js`）が読むタグで、simは読まない。
  // ⭐2026-11-29（段3・`devlog/wave17.md`§5）：
  // ・`lane`＝択の横の動き（`sim/raceSim.js`の「横の意図」。rail＝内で待つ／tuck＝前の馬の真後ろに付く／
  //   out・out2＝前の馬の外の空いた筋へ（out2はさらに1頭分外）／wide＝周りの一番外のさらに外／
  //   inside＝前の馬の内が空いたら入る／hold＝今の規則のまま）。選んだ時点から次のカードまで続く。
  // ・⭐**NPCの騎手も同じ節目で同じ択から選ぶ**（週ごとのレースのプレイヤーの馬も同じ規則で選ぶ。CLAUDE.md §1）。
  //   そのため、ここの組は夢のダービー専用ではなく全レースの位置の4択として読まれる（名前は`dream`のまま）。
  // ・直線の`effect`は早い択1・待つ択0に揃えた（それまで内の択だけ3〜4で、内の択が一択になっていた。§3-0）。
  dreamMidLead: [
    { id: "pushPace", lane: "hold", label: "後続を離す", aggression: 0.75, forward: true },
    { id: "keepGoing", lane: "rail", label: "このまま行く", aggression: 0.35, forward: false },
    { id: "easeOff", lane: "rail", label: "息を入れる", aggression: 0.25, forward: false },
    { id: "sitBack", lane: "tuck", label: "控える", aggression: 0.1, forward: false },
  ],
  dreamMidFront: DREAM_MID_CHOICES,
  dreamMidPack: DREAM_MID_CHOICES,
  dreamMidRear: DREAM_MID_CHOICES,
  dreamStretchLead: [
    // 先頭のまま直線へ。
    { id: "pushNow", lane: "hold", label: "すぐ追い出す", effect: 1, early: true },
    { id: "holdABit", lane: "hold", label: "もう少し持つ", effect: 0, early: false },
    { id: "moveToRail", lane: "rail", label: "内に寄せる", effect: 0, early: false },
    { id: "driftOut", lane: "out", label: "外に出す", effect: 0, early: false },
  ],
  dreamStretchFront: [
    { id: "drawLevelNow", lane: "hold", label: "早めに仕掛ける", effect: 1, early: true },
    { id: "swingOutside", lane: "out", label: "外へ出す", effect: 0, early: false },
    { id: "passInside", lane: "inside", label: "内から抜く", effect: 1, early: true },
    { id: "waitMore", lane: "hold", label: "もう少し待つ", effect: 0, early: false },
  ],
  dreamStretchPack: [
    // ⚠️中団はIDも元の`dreamStretch`と同じ4つを再利用（理由は上のdreamMidPackと同じ）。
    { id: "goNow", lane: "hold", label: "ここで追い出す", effect: 1, early: true },
    { id: "waitFurlong", lane: "hold", label: "もう少し待つ", effect: 0, early: false },
    { id: "sweepOutside", lane: "wide", label: "外から一気に", effect: 1, early: true },
    { id: "railRun", lane: "inside", label: "内を突く", effect: 1, early: true },
  ],
  dreamStretchRear: [
    { id: "wideSweepRear", lane: "wide", label: "大外から", effect: 1, early: true },
    { id: "splitRailRear", lane: "inside", label: "内を突く", effect: 1, early: true },
    { id: "pushNowRear", lane: "hold", label: "今すぐ追い出す", effect: 1, early: true },
    { id: "saveToEnd", lane: "hold", label: "最後まで脚を残す", effect: 0, early: false },
  ],
});

/** ⭐直線の判断カードを出す地点＝最後の直線の入口のこれだけ手前(m)（4コーナーの中）。
 * 2026-11-29のユーザー決定（`devlog/wave17.md`§4。2026-09-03の「4コーナーの出口」を変えた）。
 * simのNPCの節目（`sim/raceSim.js`）と夢のダービーの画面（`data/dreamDerbyCourse.js`の`D_STRETCH_CARD`）の両方が読む。 */
export const STRETCH_CARD_BEFORE_METERS = 250;

/**
 * 現在順位から判断カードの位置区分を決める（ARCHITECTURE.md §12「判断カードは位置で分ける」）。
 * 頭数固定（18頭）にせず、そのレースの頭数に対する相対順位で区切る。10頭未満は区切りを狭める。
 * ⭐2026-11-29に`view/dreamDerbyCommentary.js`から移した（simのNPCの選び方も同じ式を使うため。viewは再exportする）。
 * @param {number} rank - 1始まりの現在順位
 * @param {number} fieldSize - 出走頭数
 * @returns {"lead"|"front"|"mid"|"rear"}
 */
export function positionBandOf(rank, fieldSize) {
  if (rank <= 1) return "lead";
  if (fieldSize < 10) {
    if (rank <= 3) return "front";
    if (rank > fieldSize - 2) return "rear";
    return "mid";
  }
  if (rank <= 4) return "front";
  if (rank > fieldSize - 4) return "rear";
  return "mid";
}

// 位置区分のキーを状況キーの語尾に変換する。⚠️中団だけ"Mid"にすると"dreamMidMid"のように語が重なって
// 紛らわしいため、状況キー側では中団を"Pack"と書く。
const DREAM_BAND_SUFFIX = Object.freeze({ lead: "Lead", front: "Front", mid: "Pack", rear: "Rear" });

/**
 * 判断カードの状況キーを組み立てる（2026-11-29に`domain/judgmentCard.js`から移した。domainは再exportする）。
 * @param {"mid"|"stretch"} phase - "mid"＝道中（距離の半分）、"stretch"＝4コーナーの中（直線の入口の250m手前）
 * @param {"lead"|"front"|"mid"|"rear"} band - `positionBandOf`の返り値
 * @returns {string} 例："dreamMidRear"「後方・道中」
 */
export function dreamSituationId(phase, band) {
  const phaseLabel = phase === "mid" ? "Mid" : "Stretch";
  return `dream${phaseLabel}${DREAM_BAND_SUFFIX[band]}`;
}

// レースごとのコースの形（コーナーの区間と幅員）。`devlog/wave16.md`§6・正本は`design/jra-courses.md`。
// 純データ＋自己完結の小さな組み立て関数だけ（JSX無し・Node単体で動く）。
//
// ⭐レースの距離の座標（発走地点＝0・ゴール＝距離。内ラチ沿いの距離）で、コーナーの区間
// `[{ from, to, angle, corner }]`（1つ90度。途中から発走するときは走るぶんだけの角度）と幅員を返す。
// ⚠️コーナーの半径は持たない——外を回る損は「角度 × 内ラチからの横の距離」で決まり、半径に依らない
// （`sim/raceSim.js`の`d += v·dt/(1+κ·x)`、κ＝角度÷区間の長さ）。
//
// ⭐1周の形（A＝最内柵のコース）を7つの区間で持つ：
//   ゴール →(F)→ 1コーナー(C1) → 2コーナー(C2) → 向正面(B) → 3コーナー(C3) → 4コーナー(C4) → 最後の直線(S) → ゴール
//   lap ＝ F + C1 + C2 + B + C3 + C4 + S。コーナーは1つ90度（長さは場ごとに違う）。C12＝C1+C2・C34＝C3+C4。
// レースの形は、ゴールから距離ぶん逆に辿って作る（ゴールの地点は全距離で同じ。発走地点が距離で変わる）。
//
// 値の出どころ：
//   ・lap（周長）・S（最後の直線）・幅員＝JRA公式のコースデータ表（J1）。
//   ・コーナーの境目（1コーナーの入口＝F・1と2の境目・2コーナーの出口・3コーナーの入口・3と4の境目）＝
//     **JRA公式の高低断面図から読んだ値（2026-12-01）**。図の下の区間の矢印を画素で読んだもの
//     （`data-src/jra-course-elevation/elevation.json`の`sections_image`。横の1画素は2.4〜4.7m）。
//     4コーナーの出口は図ではなく表のS（lap − S）。図のSとの差（−10.8〜+9.1m）はC4に入っている。
//   ・`fromText`に名前のある境目だけは図ではなく、数字の記述から逆算した値を残した（図との差は各行の注記）：
//     "F"＝「1コーナーまで○m」（J4・J5・J6）／"C3"＝「3コーナーまで○m」から出した3コーナーの入口。
//   ⚠️図の端（ゴール側100mほど）は位置が10〜22mずれうる（Fが図の値の場に効く）。1と2・3と4の境目は確かめる出典が無い。
// ⚠️**これは今のJRAのコースで、本作の1970〜80年代のコースではない**（阪神の外回りは2006年・新潟の外回りは
// 2001年・中京の今の形は2012年から）。当時の形は承認済みの出典から取れていない。全部の年でこの形を使う（決定）。

/** 1コーナー＝90度（JRA用語辞典「コーナー」・Wikipedia「競馬場」）。 */
const QUARTER = Math.PI / 2;

/**
 * 1周の形が分からないコースに使う一般形（仮）。地方・海外・未知のid。
 * ⚠️**コーナーを持たない**（幅員と最後の直線だけ）。2026-12-01に分かったこと：これまでも一般形はコーナーの長さを
 * 持っておらず、組み立てた区間の位置が数にならず（NaN）、レースの計算では「コーナー無し」として走っていた。
 * その動きをそのまま残してある（一般形にコーナーを入れると、一般形で合わせた勝ちタイムの較正が動くため。入れるなら測り直す）。
 */
const GENERIC_LAYOUT = Object.freeze({
  lap: 1600, S: 300, F: 60, width: [20, 20], provisional: ["lap", "S", "F", "corners", "width"],
});

/**
 * 1周の形。キー＝`${courseId}:${surface}:${loop}`（loop＝inner／outer／main）。
 * `fromText`＝図ではなく数字の記述から決めた境目（冒頭の説明）。突き合わせは`tools/check-course-shapes.mjs`。
 */
const LAYOUTS = (() => {
  const L = {};
  const put = (key, o) => {
    const total = o.F + o.C1 + o.C2 + o.B + o.C3 + o.C4 + o.S;
    L[key] = Object.freeze({
      ...o, C12: o.C1 + o.C2, C34: o.C3 + o.C4, provisional: [], closes: Math.abs(total - o.lap) < 0.5,
    });
  };
  // ===== 芝 =====
  // 札幌：F＝2000mの「1コーナーまで約380m」（J5札幌記念）−（2000−1640.9）。図のFは43.5m（差+22.6m）。
  put("sapporo:turf:main", { lap: 1640.9, S: 266.1, F: 20.9, C1: 269.7, C2: 262.3, B: 292.5, C3: 269, C4: 260.4, width: [25, 27], fromText: ["F"] });
  // 函館：F＝2000mの「1コーナーまで約470m」（J5函館記念）から。図のFは109.3m（差+12.7m）。
  put("hakodate:turf:main", { lap: 1626.6, S: 262.1, F: 96.6, C1: 241, C2: 221.7, B: 364, C3: 231.6, C4: 209.6, width: [29, 29], fromText: ["F"] });
  // 福島：F＝2000mの「1コーナーまでA505.3m」（J6福島記念）から。図のFは105.1m。
  put("fukushima:turf:main", { lap: 1600, S: 292, F: 105.3, C1: 218.2, C2: 206.9, B: 291.7, C3: 296.6, C4: 189.3, width: [25, 27], fromText: ["F"] });
  // 新潟：Fの記述なし＝図の値。内回りと外回りは1・2コーナーが同じ所（図の読みは1m違う）。
  put("niigata:turf:inner", { lap: 1623, S: 358.7, F: 56.1, C1: 204.9, C2: 189.9, B: 418, C3: 204.8, C4: 190.6, width: [25, 25], fromText: [] });
  put("niigata:turf:outer", { lap: 2223, S: 658.7, F: 57, C1: 203.8, C2: 190.2, B: 720.1, C3: 203.8, C4: 189.4, width: [25, 25], fromText: [] });
  // 東京：Fの記述なし＝図の値。
  put("tokyo:turf:main", { lap: 2083.1, S: 525.9, F: 83.7, C1: 262.9, C2: 258.8, B: 443.2, C3: 265.1, C4: 243.5, width: [31, 41], fromText: [] });
  // 中山内回り：F＝2000mの「1コーナーまでA404.9m」（J4皐月賞）から。図のFは79.0m（差+7.0m）。
  put("nakayama:turf:inner", { lap: 1667.1, S: 310, F: 72, C1: 254, C2: 225.1, B: 336, C3: 257, C4: 213, width: [20, 32], fromText: ["F"] });
  // 中山外回り：3コーナーの入口＝1200mの「3コーナーまでA275.1m」（J4スプリンターズS）から（図との差2.9m）。
  put("nakayama:turf:outer", { lap: 1839.7, S: 310, F: 72, C1: 241.1, C2: 401.2, B: 200.5, C3: 398.5, C4: 216.4, width: [24, 32], fromText: ["F", "C3"] });
  // 中京：3コーナーの入口＝1200mの「3コーナーまでA315.5m」（J4高松宮記念）から（図との差0.8m）。
  // ⚠️Fは図の値にした（前の69.9mは「1・2コーナー＝3・4コーナー」という仮定から出した値で、数字の記述ではなかった。
  // 1600mの「約200mで本線に合流し2コーナーへ」〈J5中京記念〉は図の値でも合う：発走から200mの地点は2コーナーの中）。
  put("chukyo:turf:main", { lap: 1705.9, S: 412.5, F: 19.1, C1: 202.1, C2: 200.3, B: 399.9, C3: 234.3, C4: 237.7, width: [28, 30], fromText: ["C3"] });
  // 京都内回り：F＝2000mの「1コーナーまでA308.7m」（J4秋華賞）、3コーナーの入口＝1200mの「最初のコーナーまでA316.2m」（J6京阪杯）から（図との差+7.4m・+4.2m）。
  put("kyoto:turf:inner", { lap: 1782.8, S: 328.4, F: 91.5, C1: 204.4, C2: 207.8, B: 395.3, C3: 285.4, C4: 270, width: [27, 38], fromText: ["F", "C3"] });
  // 京都外回り：Fは内回りと同じ。3コーナーの入口＝1600mの「3コーナーまで約700m」（J4マイルCS）から（図との差+14.1m）。
  put("kyoto:turf:outer", { lap: 1894.3, S: 403.7, F: 91.5, C1: 202.2, C2: 197.7, B: 502.9, C3: 257.4, C4: 238.9, width: [24, 38], fromText: ["F", "C3"] });
  // 阪神内回り：F＝2200mの「1コーナーまでA530.5m」（J4宝塚記念）から。図のFは18.9m。
  put("hanshin:turf:inner", { lap: 1689, S: 356.5, F: 19.5, C1: 167.8, C2: 200.6, B: 348.2, C3: 302.8, C4: 293.6, width: [24, 28], fromText: ["F"] });
  // 阪神外回り：Fは内回りと同じ（図のFは28.9m。図の端のずれ10.8m）。
  put("hanshin:turf:outer", { lap: 2089, S: 473.6, F: 19.5, C1: 191.9, C2: 198.7, B: 542.6, C3: 346.1, C4: 316.6, width: [24, 29], fromText: ["F"] });
  // 小倉：F＝2000mの「1コーナーまで約470m」（J5）から。図のFは82.7m。
  put("kokura:turf:main", { lap: 1615.1, S: 293, F: 85.1, C1: 227.4, C2: 200.4, B: 374.8, C3: 223.3, C4: 211.1, width: [30, 30], fromText: ["F"] });

  // ===== ダート =====（Fの記述があるのは中京・京都だけ。他は図の値）
  put("sapporo:dirt:main", { lap: 1487, S: 264.3, F: 41.5, C1: 218.2, C2: 227.3, B: 297, C3: 221.2, C4: 217.5, width: [20, 20], fromText: [] });
  put("hakodate:dirt:main", { lap: 1475.8, S: 260.3, F: 116.1, C1: 189.3, C2: 177.3, B: 365, C3: 192.3, C4: 175.5, width: [20, 20], fromText: [] });
  put("fukushima:dirt:main", { lap: 1444.6, S: 295.7, F: 82.5, C1: 187.4, C2: 180, B: 334.9, C3: 221.3, C4: 142.8, width: [20, 25], fromText: [] });
  put("niigata:dirt:main", { lap: 1472.5, S: 353.9, F: 62.6, C1: 164.9, C2: 156, B: 413.7, C3: 167.9, C4: 153.5, width: [20, 20], fromText: [] });
  // 東京ダート：3コーナーの入口＝1600mの「3コーナーまで約640m」（J4フェブラリーS）から（図との差+4.2m）。⚠️図の端のずれが22mあり、Fの36.7mは弱い。
  put("tokyo:dirt:main", { lap: 1899, S: 501.6, F: 36.7, C1: 227.1, C2: 233, B: 442.2, C3: 243.1, C4: 215.3, width: [25, 25], fromText: ["C3"] });
  put("nakayama:dirt:main", { lap: 1493, S: 308, F: 69.9, C1: 193.1, C2: 190, B: 345.5, C3: 193.1, C4: 193.4, width: [20, 25], fromText: [] });
  // 中京ダート：F＝1800mの「1コーナーまで291.8m」（J4チャンピオンズC）から。図のFは20.9m。
  put("chukyo:dirt:main", { lap: 1530, S: 410.7, F: 21.8, C1: 156.9, C2: 157.8, B: 400.9, C3: 189.4, C4: 192.5, width: [25, 25], fromText: ["F"] });
  // 京都ダート：F＝1800mの「1コーナーまで285.8m」（J6みやこS）から。図のFは90.9m。
  put("kyoto:dirt:main", { lap: 1607.6, S: 329.1, F: 93.4, C1: 153.6, C2: 157.9, B: 401.8, C3: 244, C4: 227.8, width: [25, 25], fromText: ["F"] });
  // 阪神ダート：⚠️図の端に区切りが2本あり、1コーナーの入口を手前のほう（F≒44.5m）と読んだ値（`data-src/jra-course-elevation/README-reading.md`）。
  put("hanshin:dirt:main", { lap: 1517.6, S: 352.7, F: 44.5, C1: 123.7, C2: 150.4, B: 349.2, C3: 249, C4: 248.1, width: [22, 25], fromText: [] });
  put("kokura:dirt:main", { lap: 1445.4, S: 291.3, F: 98.2, C1: 182.2, C2: 153, B: 380.3, C3: 188, C4: 152.4, width: [24, 24], fromText: [] });
  return Object.freeze(L);
})();

/**
 * 内回り・外回りのある場の、距離→どちらを使うか（J1の発走距離一覧の「内」「外」）。
 * 一覧に無い距離（史実の距離）と「内外」両方の距離は仮に決めた（`provisional`に"loop"が付く）。
 */
const LOOP_BY_DISTANCE = Object.freeze({
  "nakayama:turf": { outer: [1200, 1600, 2200, 2600, 4000], inner: [1800, 2000, 2500, 3600], guess: { 3200: "outer" } },
  "kyoto:turf": { inner: [1100, 1200, 2000], outer: [1600, 1800, 2200, 2400, 3000, 3200], guess: { 1400: "outer" } },
  "hanshin:turf": { inner: [1200, 2000, 2200, 3000, 3200], outer: [1600, 1800, 2400, 2600], guess: { 1400: "inner" } },
  "niigata:turf": { inner: [1200, 2200, 2400], outer: [1600, 1800, 3000, 3200], guess: { 1400: "inner", 2000: "outer" } },
});

/**
 * 発走地点の記述（距離ごと）。`pocket`＝引き込み線（ポケット）からの発走で、発走地点に掛かる
 * コーナーの切れ端は走らない（直線として扱う）。`firstCorner`＝最初に走るコーナーの番号（引き込み線が
 * 本線に合流するまでのコーナーは走らない）。
 * `firstCornerAt`＝出典の「最初のコーナーまで」（突き合わせ用。`atLeast`＝「○m以上」の記述）。
 * ⚠️`firstCorner`をポケット以外にも付けたもの（中山2000・中京1200・阪神2200）は、1周の形から辿ると発走地点が
 * コーナーの出口に数十m掛かるが、出典は「直線入口付近」「向正面」「4コーナー付近」と書いているので、その切れ端を走らないことにした（仮）。
 */
const START_FACTS = Object.freeze({
  "sapporo:turf:1200": { pocket: true, firstCorner: 3, firstCornerAt: 400, src: "J5キーンランドC（2コーナー奥のポケット・3コーナーまで約400m）" },
  "sapporo:turf:2000": { pocket: true, firstCorner: 1, firstCornerAt: 380, src: "J5札幌記念（4コーナー奥のポケット・約380m）" },
  "hakodate:turf:1200": { pocket: true, firstCorner: 3, firstCornerAt: 490, src: "J5函館スプリントS（2コーナー奥のポケット・約490m）" },
  "hakodate:turf:2000": { pocket: true, firstCorner: 1, firstCornerAt: 470, src: "J5函館記念（4コーナー奥のポケット・約470m）" },
  "fukushima:turf:1200": { pocket: true, firstCorner: 3, src: "W競（2コーナーのポケット）" },
  "fukushima:turf:1800": { firstCornerAt: 300, src: "J5福島牝馬S（スタンド前・約300m）" },
  "fukushima:turf:2000": { pocket: true, firstCorner: 1, firstCornerAt: 505.3, src: "J6福島記念（4コーナー奥のポケット・A505.3m）" },
  "niigata:turf:1600": { firstCornerAt: 500, atLeast: true, src: "J5関屋記念（3コーナーまで500m以上）" },
  "niigata:turf:2000": { pocket: true, firstCorner: 3, src: "W競（2コーナーのポケット）" },
  "tokyo:turf:1600": { pocket: true, firstCorner: 3, src: "J4安田記念（2コーナー付近）" },
  // ⭐東京芝1800m・2000mは最初のカーブの位置と角度を出典の記述で上書きする（`design/jra-courses.md`「東京芝2000m・1800mの発走地点」）。
  // 1周の形から辿ると2000mの最初のコーナーが225m・1800mが25mになり、Wikipediaの「2000mは内枠有利・1800mは枠の差が少ない」と
  // 逆の結果が出ていた（`devlog/wave16.md`§6-3）。⚠️角度はどの出典にも数字が無い＝**仮**（`provisional`に"startCurve"）。
  // 1800m：ポケットから「ほどなく本線に合流し、緩やかに向きを変えて向正面に入る。曲がる角度は大きくない」（JRA東スポ杯）。
  //   最初のカーブまで約160m（W天皇賞秋の注釈）と200〜300m直線（W競）が食い違うので間の200m（仮）。角度45度（仮）。
  "tokyo:turf:1800": {
    pocket: true, firstCorner: 2, firstCurve: { from: 200, angle: Math.PI / 4, minLength: 100 },
    src: "J6東スポ杯（1〜2コーナーの中間のポケット・緩やかに向きを変える）・W天皇賞秋（約160m）・W競（200〜300m直線）",
  },
  // 2000m：1コーナー奥の引き込み線から発走し2コーナーで合流。「スタートから120mほどで第2コーナーにかかり」（W天皇賞秋）。
  //   角度は2コーナーぶんの90度のまま（仮）。
  "tokyo:turf:2000": {
    pocket: true, firstCorner: 2, firstCurve: { from: 120, angle: Math.PI / 2 },
    src: "J4天皇賞秋（1コーナー奥・2コーナーで合流）・W天皇賞秋（約120mで2コーナー）",
  },
  "nakayama:turf:1200": { firstCornerAt: 275.1, src: "J4スプリンターズS（A275.1m）" },
  "nakayama:turf:1600": { pocket: true, firstCorner: 2, src: "W競（1コーナーの外・2コーナーで合流）" },
  "nakayama:turf:1800": { firstCornerAt: 200, src: "J5中山記念（約200m）" },
  "nakayama:turf:2000": { firstCorner: 1, firstCornerAt: 404.9, src: "J4皐月賞（A404.9m）" },
  "chukyo:turf:1200": { firstCorner: 3, firstCornerAt: 315.5, src: "J4高松宮記念（A315.5m）" },
  "chukyo:turf:1600": { pocket: true, firstCorner: 2, src: "J5中京記念（1〜2コーナーの間の引き込み線・約200mで合流）" },
  "kyoto:turf:1200": { firstCornerAt: 316.2, src: "J6京阪杯（A316.2m）" },
  "kyoto:turf:1600": { pocket: true, firstCorner: 3, firstCornerAt: 700, src: "J4マイルCS（2コーナー奥の引き込み線・約700m）" },
  "kyoto:turf:2000": { firstCornerAt: 308.7, src: "J4秋華賞（A308.7m）" },
  "kyoto:turf:2400": { pocket: true, firstCorner: 1, src: "W競（4コーナーのポケット）" },
  "hanshin:turf:1600": { firstCornerAt: 400, atLeast: true, src: "J4桜花賞（3コーナーまで400m以上）" },
  "hanshin:turf:1800": { pocket: true, firstCorner: 3, src: "W競（2コーナーのポケット）" },
  "hanshin:turf:2200": { firstCorner: 1, firstCornerAt: 530.5, src: "J4宝塚記念（A530.5m）" },
  "kokura:turf:1200": { pocket: true, firstCorner: 3, src: "J1小（2コーナー奥のポケット）" },
  "kokura:turf:2000": { pocket: true, firstCorner: 1, firstCornerAt: 470, src: "J5（4コーナー奥のポケット・約470m）" },
  "tokyo:dirt:1600": { pocket: true, firstCorner: 3, firstCornerAt: 640, src: "J4フェブラリーS（2コーナー奥・3コーナーまで約640m）" },
  "chukyo:dirt:1800": { firstCornerAt: 291.8, src: "J4チャンピオンズC（291.8m）" },
  "kyoto:dirt:1800": { firstCornerAt: 285.8, src: "J6みやこS（285.8m）" },
});

function loopFor(courseId, surface, distance) {
  const table = LOOP_BY_DISTANCE[`${courseId}:${surface}`];
  if (!table) return { loop: "main", guessed: false };
  if (table.inner.includes(distance)) return { loop: "inner", guessed: false };
  if (table.outer.includes(distance)) return { loop: "outer", guessed: false };
  return { loop: table.guess?.[distance] ?? "inner", guessed: true };
}

/**
 * 1周の形をゴールから`distance`ぶん逆に辿り、レースの距離の座標でコーナーの区間を返す。
 * @returns {{from:number,to:number,angle:number,corner:number}[]} 発走地点に近い順
 */
function walkCorners(layout, distance) {
  // ゴールから逆向きに並べた区間（[長さ, コーナー番号の組 or null]）。1周ぶんを繰り返す。
  const backward = [
    [layout.S, null],
    [layout.C4, 4],
    [layout.C3, 3],
    [layout.B, null],
    [layout.C2, 2],
    [layout.C1, 1],
    [layout.F, null],
  ];
  const out = [];
  let end = distance; // 今見ている区間の終わり（レースの座標）
  for (let guard = 0; end > 0 && guard < 70; guard += 1) {
    const [len, corner] = backward[guard % backward.length];
    const start = end - len;
    if (corner) {
      const from = Math.max(0, start);
      out.push({ from, to: end, angle: QUARTER * ((end - from) / len), corner, partial: start < 0 });
    }
    end = start;
  }
  return out.sort((a, b) => a.from - b.from);
}

const cache = new Map();

/**
 * そのレースのコースの形。
 * @param {string} courseId - `data/courses.js`のid（JRA10場以外は一般形の仮）
 * @param {"turf"|"dirt"} surface
 * @param {number} distance - m
 * @returns {{ key:string, loop:string, distance:number, corners:{from:number,to:number,angle:number,corner:number}[],
 *   width:{min:number,max:number}, finalStraight:number, chuteEnd:number, provisional:string[], startFact:object|null }}
 */
export function courseShapeFor(courseId, surface, distance) {
  const key = `${courseId}:${surface}:${distance}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let shape;
  if (courseId === "niigata" && surface === "turf" && distance <= 1000) {
    // 新潟の芝直線1000m（J1新「国内初となる直線コース」）。コーナー無し。
    shape = {
      key, loop: "straight", distance, corners: [], width: { min: 25, max: 25 }, finalStraight: distance, chuteEnd: 0,
      provisional: [], startFact: null,
    };
  } else {
    const { loop, guessed } = loopFor(courseId, surface, distance);
    const layout = LAYOUTS[`${courseId}:${surface}:${loop}`] ?? GENERIC_LAYOUT;
    const fact = START_FACTS[key] ?? null;
    let corners = layout === GENERIC_LAYOUT ? [] : walkCorners(layout, distance);
    // ⭐発走地点がコーナーの途中に来るときは、引き込み線（ポケット）からの発走とみなし、その切れ端は走らない。
    // 出典に発走地点の記述がある距離は記述どおり（ポケットと書かれている）。記述の無い距離は仮（"startChute"）。
    // ⚠️JRAの発走地点はほぼ直線かポケットに置かれている（`design/jra-courses.md`§4。コーナーの途中からの発走と
    // 書かれているのは中山芝2500mの「外回りの3コーナー付近」と阪神芝2200mの「外回りの4コーナー付近」だけ）。
    // 1周の形から辿ったコーナーの切れ端を残すと、外枠の馬だけが発走直後に大きく外を回る（中山ダ1200mで
    // 69度・16番で20m。実測）。
    const startPartial = corners.some((c) => c.partial);
    // 引き込み線の終わり（発走からのm）＝走らないことにしたコーナーの出口。起伏の表はここまでを平らとして読む（`data/courseElevation.js`）。
    let chuteEnd = 0;
    if (fact?.pocket || (startPartial && !fact?.startsInCorner)) {
      for (const c of corners) if (c.partial) chuteEnd = Math.max(chuteEnd, c.to);
      corners = corners.filter((c) => !c.partial);
    }
    if (fact?.firstCorner) {
      // 引き込み線が本線に合流するまでのコーナーは走らない。最初に走るコーナーの番号（出典の記述）から先だけ残す。
      const at = corners.findIndex((c) => c.corner === fact.firstCorner);
      if (at > 0) {
        chuteEnd = Math.max(chuteEnd, corners[at - 1].to);
        corners = corners.slice(at);
      }
    }
    if (fact?.firstCurve && corners.length > 0) {
      // 最初のカーブの始まり（と角度）を出典の記述で上書きする。終わりは1周の形のまま（短すぎるときは`minLength`まで延ばす）。
      const fc = fact.firstCurve;
      const c0 = corners[0];
      const to = Math.max(c0.to, fc.from + (fc.minLength ?? 0));
      corners = [{ ...c0, from: fc.from, to, angle: fc.angle ?? c0.angle }, ...corners.slice(1)];
      chuteEnd = Math.min(chuteEnd, fc.from);
    }
    shape = {
      key,
      loop,
      distance,
      corners: corners.map(({ from, to, angle, corner }) => Object.freeze({ from, to, angle, corner })),
      width: { min: layout.width[0], max: layout.width[1] },
      finalStraight: Math.min(layout.S, distance),
      chuteEnd,
      provisional: [
        ...(layout.provisional ?? []),
        ...(guessed ? ["loop"] : []),
        ...(layout === GENERIC_LAYOUT ? ["generic"] : []),
        ...(startPartial && !fact ? ["startChute"] : []),
        ...(fact?.firstCurve ? ["startCurve"] : []),
      ],
      startFact: fact,
    };
  }
  Object.freeze(shape.corners);
  Object.freeze(shape);
  cache.set(key, shape);
  return shape;
}

/** 競馬場の分からないレース（計測の道具・地方・海外）に使う一般形（仮）。 */
export function genericCourseShape(distance) {
  return courseShapeFor("generic", "turf", distance);
}

/** 突き合わせの道具用（`tools/check-course-shapes.mjs`）。 */
export const COURSE_LAYOUTS = LAYOUTS;
export const COURSE_START_FACTS = START_FACTS;

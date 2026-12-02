// 降着の着順（6-2a・2026-11-29・`devlog/wave18.md`§3）。純関数（JSX無し・依存なし）。
// ⭐JRA競馬施行規程（J7。最終改正 令和8年9月2日）の第124条第2項・第125条第2項と「付録（第124条、第125条関係）」の文言どおりに組む：
//   第124条2：降着馬は、その対象被害馬より後の着順とする。
//   第125条2：各馬の着順は、付録の定めでその馬より前の着順とされる馬（上位馬）の頭数＋1。
//   付録(1) 非降着馬2頭の間では、到達順位がより前のものをより前の着順とする。
//   付録(2) 降着馬は、その対象被害馬より後の着順とする。
//   付録(3) (1)(2)で前後が決まらない降着馬と非降着馬の間では、降着馬をより前の着順とする。
//   付録(4) (1)〜(3)で前後が決まらない降着馬2頭の間では、到達順位がより前のものをより前の着順とする。
// ⭐(1)(2)で「決まる」は、(1)(2)の関係をつないだもの（推移閉包）として読む（例：2位入線の加害馬・5位入線の被害馬なら、
//   3・4位入線の馬は(1)で被害馬より前＝(2)とつないで加害馬より前。Wikipedia日本語版「降着制度」の例「加害馬が2位・被害馬が5位なら
//   加害馬は5着、3〜5位の馬が1つずつ繰り上がる」と一致する）。
// ⚠️規程では上位馬の数が同じ馬は同着になる（第125条2の後段）。simには同着が無いので、上位馬の数が同じになったときは
//   (1)(2)の向きを守ったうえで到達順位で並べる（降着馬2頭以上が絡む稀な場合だけ起きる。規程どおりなら同着）。

/**
 * 到達順位から、降着を反映した確定の着順を作る。
 * @param {number[]} arrival - 到達順（馬の添字の並び。`runRaceSim`の`order`）
 * @param {{off: number, vic: number}[]} pairs - 降着の裁決の対象になった加害馬と被害馬の組（添字）。
 *   ⚠️被害馬は加害馬より後に入線していること（第124条1「加害馬が被害馬より前又は同時に到達」。simの`"demotion"`はこれを満たす）。
 * @returns {number[]} 確定の着順（添字の並び）。降着が無ければ`arrival`の複製
 */
export function demotedOrder(arrival, pairs) {
  if (!pairs || pairs.length === 0) return arrival.slice();
  const n = arrival.length;
  const posOf = new Map(arrival.map((idx, k) => [idx, k]));
  const demoted = new Uint8Array(n);
  const valid = [];
  for (const p of pairs) {
    const a = posOf.get(p.off);
    const b = posOf.get(p.vic);
    if (a == null || b == null || b <= a) continue; // 被害馬が先に入線していれば降着にしない（第124条1）
    demoted[a] = 1;
    valid.push([a, b]);
  }
  if (valid.length === 0) return arrival.slice();
  // before[a*n+b]＝(1)(2)とその推移閉包で、到達順位aの馬がbの馬より前の着順と決まる。
  const before = new Uint8Array(n * n);
  for (let a = 0; a < n; a += 1) {
    if (demoted[a]) continue;
    for (let b = a + 1; b < n; b += 1) if (!demoted[b]) before[a * n + b] = 1;
  }
  for (const [off, vic] of valid) before[vic * n + off] = 1;
  for (let k = 0; k < n; k += 1)
    for (let a = 0; a < n; a += 1) {
      if (!before[a * n + k]) continue;
      for (let b = 0; b < n; b += 1) if (before[k * n + b]) before[a * n + b] = 1;
    }
  const ahead = (a, b) => {
    if (before[a * n + b]) return true;
    if (before[b * n + a]) return false;
    if (demoted[a] !== demoted[b]) return demoted[a] === 1; // 付録(3)
    return a < b; // 付録(4)（非降着馬どうしは(1)で決まっている）
  };
  const uppers = new Array(n).fill(0);
  for (let a = 0; a < n; a += 1)
    for (let b = 0; b < n; b += 1) if (a !== b && ahead(b, a)) uppers[a] += 1;
  // 上位馬の数の少ない順に並べる。⚠️(3)(4)が(1)(2)とかみ合わず輪になる稀な組（例：降着馬2頭とそれぞれの被害馬）では
  // 上位馬の数が同じ馬が出る（規程では同着）。そのときも(1)(2)を破らないよう、(1)(2)の関係の向きを守って並べる
  // （(1)(2)で前と決まった馬が全部並んだ馬のうち、上位馬の数・到達順位の小さいものから。関係は輪にならない＝被害馬は加害馬より後の入線）。
  const out = [];
  const placed = new Uint8Array(n);
  for (let step = 0; step < n; step += 1) {
    let pick = -1;
    for (let a = 0; a < n; a += 1) {
      if (placed[a]) continue;
      let ready = true;
      for (let b = 0; b < n && ready; b += 1) if (!placed[b] && b !== a && before[b * n + a]) ready = false;
      if (!ready) continue;
      if (pick < 0 || uppers[a] < uppers[pick] || (uppers[a] === uppers[pick] && a < pick)) pick = a;
    }
    placed[pick] = 1;
    out.push(arrival[pick]);
  }
  return out;
}

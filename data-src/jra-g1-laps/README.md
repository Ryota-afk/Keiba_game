# JRA公式「過去GⅠ成績」から抜き出した、平地GⅠのラップ・上がり・通過順（2026-11-30）

レースの計算の作り直し（`devlog/wave21.md`§8のR1）で、新しい計算を実際のレースに合わせるための実データ。
- 出典：JRA公式（jra.go.jp）「過去GⅠ成績」の各年の結果ページだけ（承認済みの出典・`design/rights-check.md`）。生のページはリポジトリに入れない（数字だけを抜き出した表を置く）。
- 範囲：平地GⅠ 24レース・1986〜2026年（2026年は11月29日のジャパンカップまで）・838本・13,995頭。ハロンタイム・上り4F/3F・コーナーの通過順は831本（7本はページに無い）。各馬の推定上りは2006年から（466本）。1985年以前はラップも通過順もページに無い。
- 取得：2026-11-30。名乗りは`research-script/1.0`だけ。1ページごとに1.2秒以上あけた。今回338ページ取得（失敗0）＋2026-11-27の調査で取った526ページを再利用。
- ファイル：
  - `races.csv.gz`：1行1レース（838行）。項目は`key, race, year, date, venue, raceNo, surface, distance, turn, weather, going, runners, finishers, winTime, winTimeSec, up4f, up3f, leadTimeSec, laps(「-」区切り), lapsOk, src(元のページのURL), firstHalf, secondHalf, halfDiff, front3F, last3F_laps, avgF, corners, nCorners, swapsFirstTo4C, pairsFirstTo4C, meanAbsMoveFirstTo4C, swaps4CToFinish, pairs4CToFinish, winner4C, winnerLast3F, medianLast3F, meanLast3F, sdLast3F, minLast3F, first1000, last1000, diff1000`。
  - `horses.csv.gz`：1行1頭（13,995行）。`key, year, race, surface, distance, place, num, name, jockey, time, timeSec, margin, pop, last3f, firstCorner, lastCorner, c1〜c4`。
  - `summary.txt`：距離・芝ダごとの要約（前半と後半の配分・1ハロンごとの形・上がり3F・4コーナーの順位と着順・順位の入れ替わり）。
  - `parse.py`・`analyze.py`・`check_ah.py`：抜き出しと集計と照合のスクリプト（生のページの置き場は取得時の作業場所を前提にしている）。
- 確かめたこと：ラップの合計が先頭でゴールした馬のタイムと831本すべてで0.15秒以内。2024年東京優駿がWikipedia「第91回東京優駿」の値と一致。通過順から出した各馬の順位が、2018年12月以降のページの各馬の欄と9,074件すべて一致。優駿達の蹄跡と786本で勝ちタイム・距離・馬場が一致（食い違い5本は`devlog/wave21.md`§10）。本体が宝塚記念2005・チャンピオンズC 2003・エリザベス女王杯2019のラップ・上がり3F・通過順を元のページと突き合わせて一致。
- ⚠️確かめていないこと：通過順の`*`の意味（各馬の欄と合う決まりを見つけただけ）／皐月賞2006の上り3F（ページ35.0秒・ラップの合計35.7秒）／開催場が変わった年を分けていない。

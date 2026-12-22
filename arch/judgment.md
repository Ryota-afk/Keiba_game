# 判断カード（ARCHITECTURE §5・レースsimの一部）

⚠️**このファイルは`arch/race-sim.md`の一部**（2026-11-29に切り出した。`arch/race-sim.md`が58,287バイトで、段3の仕様を足すと
CLAUDE.md §4の60,000バイトを超えるため）。⚠️**ここも仕様の正本である。** 仕様を変えたら同じコミットで更新する。履歴は書かない
（経緯は`devlog/waveNN.md`。段3は`devlog/wave17.md`§3〜§5）。

---
### 判断カード

| 項目 | 仕様 |
|---|---|
| 回数 | **1鞍に2回**（道中の位置取り・直線の仕掛けどころ） |
| 択の数 | **状況で2〜4**。状況の類型は**5種類**（下記）。⚠️これ以上増やさない（非支配性を測りきるため） |
| 動かすもの | **適性の不利を部分的に覆せる** |
| 覆せる量 | **基準幅 × 馬の「賢さ」× 騎手の「度胸」× 疲労** |
| 上限 | ⚠️**適性1段ぶんの差を超えないこと**（超えるとM1の「適性が主役」が崩れる） |

⚠️スタートはプレイヤーの判断にせず、馬の能力と運で決まる。

**出す時期は距離で決める**：道中のカードは**レースのちょうど半分の地点**（2400mなら残り1200m）、
⭐直線のカードは**4コーナーの中＝最後の直線の入口の250m手前**（`data/judgmentSituations.js`の`STRETCH_CARD_BEFORE_METERS`。
2026-11-29のユーザー決定・`devlog/wave17.md`§4。⚠️それまでは2026-09-03の決定の「最終直線に入った瞬間（4コーナー出口）」）。
夢のダービー（東京芝2400m）は`data/dreamDerbyCourse.js`の`D_MID_CARD`（1200m）・`D_STRETCH_CARD`（`D_FINAL_STRETCH` 1874m − 250m＝1624m）。
⚠️「直線」の表示（`screens/dreamDerbyEngine.js`の`enterFinalStretch`）は今までどおり`D_FINAL_STRETCH`で出す。カードだけが早い。
時間ではなく距離で節目を取る（`timeAtDistance`）。択には「何を得て何を失うか」を1行添える。実況が選択を見て反応する。

**実況**（2026-09-03・ユーザー指示）：レース中のテキストはテレビ実況のようなアナウンサーの声にする。局面ごとの定型文を
その時点の実際の隊列（先頭〜5番手・自分の順位・1000m通過・着差）で穴埋めする。⚠️実在の実況の有名な文句は一言一句使わない。

---
### 判断カードの反映＝フォーク

`resumeRaceSim(base, tFork, patch)`は**同じ乱数・同じ作戦で頭から計算し直し、
patchを`tFork`以降にだけ効かせる**。⭐**フォーク前の距離・横の位置は1つも変わらない**（`tools/test-lane.mjs`）。
⚠️スナップショットを持たないので、選択のたびに全体を再計算する（夢のダービー1本4.5〜5.4ms。段3の前は3.7〜4.3ms）。
patchは`domain/dreamDerby.js`の`choiceTagsOf`が択から作る（`forward`・`early`・`effect`・`lane`・`aggression`）。
⚠️⚠️`tFork`は画面の時計（正規化後）の秒数なので、`base.timeScale`で割って積分の中の秒数へ戻してから`move.at`に入れる（`arch/race-sim.md`「勝ちタイムの決め方」）。

| 局面 | 効くもの |
|---|---|
| 道中 | 目標差を`積極性の振れ × CARD_MOVE_METERS(50m)`ぶん前へ／後ろへ（`CARD_RAMP_SECONDS` 20秒かけて）。消耗は前へ出る側`1 + MID_CARD_DRAIN(1.8) × 振れ`倍、⭐**下げる側は`1 + 1.8 × 振れ × MID_CARD_SAVE_FRAC(0.5)`倍**（割引は半分。2026-11-29のユーザー決定）。積極性は`data/judgmentSituations.js`の`aggression`をそのまま読む（中立値0.35） |
| 直線 | 追い出しを`3.0 − STRETCH_CARD_DELAY_SPAN(24.0) × 振れ`秒後にする（0秒未満は0）。前へ出る側だけ：追い出したときの速さに`STRETCH_CARD_SPEED(0.14) × 振れ`、消耗は`1 + STRETCH_CARD_DRAIN(1.5) × 振れ`倍。待つ側：消耗は`1 − STRETCH_CARD_WAIT_SAVE(1.0) × |振れ|`倍だけ。⭐直線の効きは最後の600m（`STRETCH_METERS`）に入ってから。カードを4コーナーで選んでも、追い出しの待ち時間は残り600mから数える |

「積極性」は直線では`early ? 0.6 : 0.2 + effect × 0.09`（`stretchAggressionOf`）。⭐**夢のダービーの直線の択の`effect`は早い択1・待つ択0に揃えた**
（2026-11-29。それまで内の択だけ3〜4で、内の択がどの状況でも一番良い択になっていた。`devlog/wave17.md`§3-0）。
振れ＝中立値（道中0.35・直線0.40）からの差 × `cardScale`（`(0.7 + 0.6 × 賢さ) × 度胸の倍率`。騎手が渡らないレース＝夢のダービーは度胸の項が1）。
⭐**`cardScale`は全馬に掛ける**（段3まではプレイヤーの馬だけ。NPCは択を持たなかった）。

---
### ⭐横の意図（段3・2026-11-29・`devlog/wave17.md`§3-1・§5）

択ごとに横の動きを1つ持つ（`data/judgmentSituations.js`の`lane`）。**意図は選んだ時点から次のカードまで（直線のカードが無ければゴールまで）続く。**
⭐**処理は全馬共通**（プレイヤーの馬もNPCも同じ動き。CLAUDE.md §1）。値は全部**仮**（出典に数字なし）。

| 意図 | 付いている択 | 動き |
|---|---|---|
| rail（内で待つ） | 内で待つ／このまま行く・息を入れる（先頭）／内に寄せる | 空いた一番内の筋へ（前`MERGE_AHEAD_CLEAR` 4m・後ろ1馬身）。最後の直線とコーナーの中でも寄る（1ステップの確率`RAIL_DRIFT_PROB` 0.75）。⭐荒れた内も避けない（`傷み×2.2m`の止まりを外す）。我慢の秒数×3、差し・追込の「外へ出す位置」は使わない、詰まる前に避けるのは内だけ |
| tuck（位置を下げる） | 位置を下げる／控える | 前`TUCK_LOOK` 12m以内・横2頭分以内の一番近い馬の真後ろの筋へ入り、前の馬の`TUCK_GAP` 3m後ろに付く（狙いの位置との差が`TUCK_SNAP` 6m以内のとき目標の位置を置き換える）。我慢×2 |
| out（外に出す） | 外に出す（道中・直線）／外へ出す | 前`OUT_LOOK` 12m以内の馬の外1〜4頭分で、前12m・後ろ2馬身空いた筋へ1回。以後は内へ寄らない・「外へ出す位置」は使わない |
| out2（まくる） | まくっていく | outと同じで外2〜5頭分 |
| wide（大外） | 外から一気に／大外から | 前`WIDE_AHEAD` 30m〜後ろ`WIDE_BEHIND` 5mにいる馬の一番外のさらに1頭分外（後ろ2馬身空いていれば）。以後は内へ寄らない |
| inside（内を突く） | 内から抜く／内を突く | 最初は前`INSIDE_LOOK` 8m以内の馬の内の筋へ（前`BLOCK_LOOK`・後ろ2馬身空いていれば）。最後の直線（または直線の択を選んだ後のコーナーでない所）では、前の馬の内が空けば入る（ずっと狙う）。我慢×4。荒れた内も避けない。詰まる前に避けるのは内だけ |
| force（強引に割って出る） | 包まれたときの「強引に割って出る」だけ（下の「包まれたときの3択」） | 最後の直線（または直線の択を選んだ後のコーナーでない所）で前に馬がいれば、その馬の外の筋（空かなければ内の筋）へ、前`FORCE_AHEAD_CLEAR` 1.0mだけ空いていれば入る。**後ろは見ない・2馬身の規則も横の重なりも見ない**。横に並んだ馬（鼻先の差1馬身未満）を押しのける＝相手を1頭分外（内）へ・相手の速さ−`FORCE_BUMP_DV` 0.8m/s・自分−`FORCE_BUMP_SELF_DV` 0.3m/s（**1回の割って出る動きにつき相手1頭に1回**）。我慢×`FORCE_PATIENCE` 0.5 |
| hold | それ以外（すぐ追い出す・もう少し待つ・後続を離す等） | 今の規則のまま |

- 最初の動きは選んでから`LANE_INTENT_TRY_SECONDS`（4秒）のあいだ毎ステップ試し、入れなければやめる（`laneShot`のビット：1＝道中・2＝直線）。
- ⚠️後半（距離の半分〜）は、force以外のどの動きも2馬身の規則（`arch/race-sim.md`の内外の表）で待つ。⇒**斜行は「強引に割って出る」を選んだときだけ起きる**。

---
### ⭐NPCも同じ節目で同じ4択から選ぶ（段3・2026-11-29・`devlog/wave17.md`§3-2・§5）

- **節目**：道中＝距離の半分を通った瞬間、直線＝最後の直線の入口の250m手前を通った瞬間（`stretchCardFrom = max(直線の入口 − 250, 距離の半分)`。
  ⚠️直線のコース・短い距離で距離の半分より手前になるときは距離の半分にし、そのときは道中の節目が無い。仮）。
  その時点の順位の区分（`positionBandOf`）の4択（`dreamSituationId(phase, band)`の組）から1つ選ぶ（`decideCard`）。
  ⭐直線の節目で包まれていれば（`boxedAmong`）、4択の代わりに`"boxed"`の3択から選ぶ（下の「包まれたときの3択」）。
  ⭐`positionBandOf`・`dreamSituationId`は`data/judgmentSituations.js`が正本（simも画面も同じ式。`view/dreamDerbyCommentary.js`・`domain/judgmentCard.js`は再export）。
- **だれが規則で選ぶか**：全馬。プレイヤーの馬は`plan.moves`に手で選んだ択があればそれを使う。⭐**夢のダービーは`plan.manualSelf = true`**
  （プレイヤーの馬は画面のカードを待つ。`domain/dreamDerby.js`の`startDreamDerbySim`）。⭐**週ごとのレースはプレイヤーの馬もNPCと同じ規則で選ぶ**（CLAUDE.md §1）。
- **見るもの**（`cardFeaturesOf`）：手応え＝自分の脚÷全馬の脚の中央値／流れ＝その時点の共通ペースの倍率−1／同じ筋の前10m以内に馬がいるか・
  外の筋が空いているか（包まれたか）・内の筋が空いているか／ラチ沿い2頭目までか／芝の傷み／騎手の度胸（無ければ0.5）／脚質。
- **点数**（`cardScore`。重みは全部仮）：
  - 道中：`(積極性 − 0.35) × (NPC_MID_LEGS(6)×(手応え−1) − NPC_MID_PACE(15)×流れ ± 0.3（逃げ・先行は＋）)` ＋ 素点（rail 0.8・hold 0.5／out・tuck 0／out2 −0.6）
    ＋ rail：`(ラチ沿い2頭目まで0.4) − 0.8×傷み + 0.3×度胸`／tuck：流れが速いとき0.3／out・out2：包まれていれば0.8 ＋ `0.4×傷み`。
  - 直線：早い択は`+(NPC_STR_LEGS(4)×(手応え−1) + 前の区分なら0.2)`、待つ択はその逆符号 ＋ rail `0.3 − 0.8×傷み`／inside `空いていれば0.6・いなければ−0.4 ＋ 0.4×度胸 − 0.8×傷み`／
    out `前に馬0.6・いなければ−0.2 ＋ 0.4×傷み`／wide `包まれていれば0.6・いなければ−0.3 ＋ 0.4×傷み`／
    ⭐force `NPC_FORCE_BASE(0) + NPC_FORCE_COURAGE(0.8)×度胸`（度胸0〜1。度胸が高いほど割って出る）。
    ⚠️wideの「包まれていれば」は`cardFeaturesOf`の`boxed`（同じ筋の前10m以内に馬・外の筋が空いていない）で、3択を出す判定（`boxedAmong`）とは別。
- **乱数**：点数に`NPC_CARD_NOISE(0.5) ×`ガンベル乱数を足して一番大きい択（＝点数のソフトマックスで選ぶのと同じ）。乱数は`RNG_STREAMS.SIM`の
  `"npcCard"`（馬・節目ごとの別の列）＝消費の順に依らず、フォーク前は変わらない。
- 選んだ択は結果の`cardChoices`（`{num, phase, situation, id, d}`。dは選んだ地点。包まれていればsituationは`"boxed"`）に入る（手で選んだプレイヤーの択は入らない）。
- ⚠️触ると：夢のダービーの1着率（`tools/measure-card-winrate.mjs 200 w 0`・`200 w 200`・`200 x 0`）・状況ごとの最善の択（`measure-card-oracle.mjs`）・
  世界の脚質と馬番（`measure-lane-baseline.mjs 26 3`）・勝ちタイム（距離ごとの倍率の表）。⭐**物差しは後から見た最善**（16通りを全部試して1着になれる組があった鞍の割合）。
  目標は後から見た最善5割前後・16通りの一番良い選び方はそれより10ポイント以上低い（2026-11-29のユーザー決定・`devlog/wave17.md`§4）。

---
### ⭐⭐ 判断カードは馬を育てる（B-5のriskの答え）

⚠️B-5は**「適性が着順の大部分を決めるので、判断カードが飾りになりかねない」**という
risk を抱えたままだった。

⭐**答え：カードは着順だけでなく、馬の適応能力を育てる。**
**その鞍で勝てなくても、選んだ作戦が馬を作る。**
⭐**「今日は勝てないが、この馬を持久戦向きに育てておく」という長期の判断が生まれる。**

### 状況の5類型（自分の馬の位置と周りの馬で決まる）

**包まれた／前が開いた／前が遠い／馬が引っ張る／隊列が落ち着いた**

⭐**前作が10年かけて見落とした「馬群の中では前の馬が速度を決める」と同じ軸なので、
simの中身と判断カードが同じ変数を見ることになる。** 択が飾りにならない。
⚠️simに入っているのは**「包まれた」だけ**（下）。ほかの4つ（前が開いた・前が遠い・馬が引っ張る・隊列が落ち着いた）は入っていない
（`SITUATION_CHOICES`に択はあるが、どこからも出ない）。

---
### ⭐包まれたときの3択（6-1・2026-11-29のユーザー決定・`devlog/wave17.md`§7・実装は`devlog/wave18.md`§1）

- **判定**（`sim/raceSim.js`の`boxedAmong(dSelf, xSelf, others)`。全馬共通）：同じ筋（横の差1頭分未満）の前`BOXED_AHEAD` 4m以内に馬がいて、
  かつ外の筋（横`BOXED_OUT_FROM` 0.5m〜`BOXED_OUT_TO` 2.2m外）の鼻先の差`BOXED_SIDE` 3m未満にも馬がいる。値は仮（試しと同じ）。
- **いつ**：直線のカードの地点（直線の入口の250m手前）で包まれていれば、位置の4択の代わりに`SITUATION_CHOICES.boxed`の3択。
  道中のカードには出ない。
- **択**：じっと待つ（`wait`・lane rail・待つ択）／強引に割って出る（`forceOut`・lane force・早い択 effect 1）／一度下げて外へ回す（`pullBack`・lane wide・待つ択）。
- **だれが**：⭐全馬同じ。**どの択になるかは騎手のその鞍の構え（下の「構え」）で決まる**：`"force"`＝必ず強引に割って出る／`"hold"`＝割って出る択を外し、
  残り2つを`decideCard`の点数（＋乱数）で選ぶ。構えが無い（計測の道具がsimを直接呼ぶ・夢のダービーのプレイヤーの馬を規則で走らせる）ときは6-1のまま3択を点数で選ぶ
  （forceの点数`NPC_FORCE_BASE + NPC_FORCE_COURAGE × 度胸`）。週ごとのレースのプレイヤーの馬もNPCと同じ規則（構えは`riders`の`stance`・既定`"hold"`）。
  夢のダービーのプレイヤーの馬は画面のカード（`screens/dreamDerbyEngine.js`の
  `milestoneCardStretch`が`domain/dreamDerby.js`の`dreamStretchSituationAt`で判定。simの中と同じ`boxedAmong`）。

---
### ⭐構え（6-2a・2026-11-29のユーザー決定・`devlog/wave18.md`§2・§3）

- **何か**：騎手の**鞍ごとの**「攻めるか」（2026-11-29に週ごとから鞍ごとへ・`devlog/wave18.md`§5）。`"force"`｜`"hold"`。**直線のカードだけに効く**（道中のカードは変えない）。全騎手が持つ（CLAUDE.md §1）。
  - 包まれた馬：`"force"`＝必ず「強引に割って出る」／`"hold"`＝割って出る択を外す（上の「包まれたときの3択」）。
  - ⭐**包まれていない馬**（2026-11-29のユーザー決定・`devlog/wave19.md`§6・§7）：`"force"`＝**時機を待たずに早めに追い出す**＝その位置の4択のうち「早く追う」択
    （`isEarlyPush`＝`early`で横の動きを持たない択：先頭「すぐ追い出す」・前「早めに仕掛ける」・中団「ここで追い出す」・後方「今すぐ追い出す」）を必ず選ぶ。
    横の動きは今の規則のまま＝**斜行は起きない**（記録は付かない）。脚が残る馬は伸び、残らない馬は最後に垂れる（`STRETCH_CARD_DRAIN`）。`"hold"`＝今の点数で選ぶ（構えが無いときと同じ）。
- **simの入口**：`runRaceSim`の`entries[i].stance`。`decideCard`が直線のカードの地点で読む。⚠️`"hold"`でも`"force"`でも乱数は択の数だけ引く
  ＝holdの選び方は「点数で選んだ択が割って出るでなければそのまま、割って出るなら残り2つの点数の高いほう」と同じ。
- **だれが決めるか**（`domain/stance.js`）：
  - プレイヤー：**`player.forceHorseIdsThisWeek: string[]`（既定`[]`）＝今週攻める馬のid一覧**。`domain/weekLoop.js`が`riders`の各要素の`stance`を`playerStanceFor(一覧, 馬id)`で決める
    （一覧に入っていれば`"force"`・無ければ`"hold"`）。`advanceWeek`は週を進めたら`[]`へ戻す（毎週すべて「攻めない」）。乗らなくなった馬のidが一覧に残っても読まれないだけ（害なし）。
    `withPlayerDefaults`が欄の無い古いセーブへ`[]`を補い、古い週ごとの構え`stanceThisWeek`は読み捨てる。
    ⭐画面は、週の画面で「乗る」と決めた馬ごとに、その馬のidをこの一覧へ入れたり外したりして`advanceWeek`へ渡すプレイヤーを渡せばよい。
  - NPC：`npcStanceFor(jockey, week, saveSeed, { horseId, raceKey, race, popularity })`。`streamRandom(saveSeed, RNG_STREAMS.STANCE, week, 騎手id, raceKey, horseId)`の1つ目＜`npcForceProbability(度胸, 格, 人気)`なら`"force"`。
    **騎手×週×レース×馬で固定**（鞍ごと）。⚠️確率は仮：`min(0.95, 度胸/100 × 0.25 × 格の倍率 × 人気の倍率)`。
    格の倍率（`raceStanceGrade`）：重賞（`source:"graded"`・`grade`がg1〜g3・1983年までの重賞）2.0／特別（`classId`がopen・listed）1.5／それ以外1.0（⚠️条件特別は番組表に名前が無く見分けられないので「それ以外」）。
    人気の倍率：1〜3番人気1.5（`runFieldRace`が先に出す`popularityByHorseId`＝レースの前に取れる公開情報の人気）。`runFieldRace`が騎手の無い馬にも引く（度胸50）。
  - 夢のダービーの相手馬：同じ`npcStanceFor`（騎手が渡らないので度胸50・週の代わりに`DREAM_RACE_KEY`・`race: { grade: "g1" }`・人気は出馬表の`popularity`。`startDreamDerbySim`）。プレイヤーの馬は構えを持たない（包まれたら画面の3択）。
  - ⭐荒れた内の構え`railStance`（`"take"`／`"avoid"`。2026-12-16・`devlog/wave26.md`§4）も同じ`domain/stance.js`が決め、`runFieldRace`が`stance`の隣で渡す：NPCは`npcRailStanceFor`（鍵の末尾に`"rail"`・確率`RAIL_TAKE_K` 0.52×度胸/100）、プレイヤーは`riders`の`railStance`（無ければ`"avoid"`。選ぶ画面はまだ無い）。
    ⚠️読むのは作り直しの計算（v2）だけで、今の計算は読まない。式と実測は`arch/race-sim-v2-judgment.md`§5-5。
- ⚠️触ると：世界の斜行の件数・降着の件数（`scratchpad`の`world6c.mjs`。`devlog/wave18.md`§3）・夢のダービーの1着率（相手馬の構えが変わるため）。
  ⭐構えが`"force"`のNPCは包まれていなくても早めに追う（世界の鞍の約18%。`devlog/wave19.md`§7で世界の脚質・馬番・勝ちタイム・停止の件数がほとんど動かないことを確かめた）。
- ⚠️画面では直線のカードの位置の文言（`positionLabelFor`）はそのまま。実況の`choiceReact.wait／forceOut／pullBack`は2026-11-30に確定稿へ差し替え済み（`devlog/wave19.md`§8）。

---
### ⭐攻める得と損（2026-11-29のユーザー決定・`devlog/wave19.md`§1・§3・§6・§7。検証は`devlog/wave18.md`§7）

- **攻めるの意味**（上の「構え」）：包まれたら強引に割って出る／包まれていなければ直線で早めに追い出す（斜行なし）。
- **割って出た後の得**（`sim/raceSim.js`の`FORCE_BREAK_KICK_BY_STRATEGY`・`forceBreakKickOf(脚質)`）：割って入る動き（force）を最初に始めた時刻（`freedAt`）から後、
  直線の追い出しの速さ`kickMul`に**脚質ごとの量**を足す：差し・追込0.08／逃げ・先行0（⭐脚質＝画面で見える手がかり。2026-11-29に「カードの地点の残った脚」から変えた・`devlog/wave19.md`§6）。
- **脚の損**：最初の割って入る動きで脚（`energy`）を`FORCE_BREAK_DRAIN` 0.03引く（1レースに1回）。
- **早めに追う損得**（包まれていない鞍）：直線の「早く追う」択の今の効き（`arch/judgment.md`「判断カードの反映」の直線の行）そのまま。⇒逃げ・先行は攻めると損（世界の1〜3番人気の逃げで1着−5.5・3着内−13.1ポイント）、
  差し・追込は少し得（`devlog/wave19.md`§7の表）。
- **記録の損**（「重くする」の決定）：押しのけた瞬間に自分の鼻先が相手より`FORCE_BUMP_CHECK_LEAD`（半馬身＝1.2m）以上前なら、相手は直線ならその場で手綱を引く
  （`BLOCK_CHECK_SECONDS`・`BLOCK_CHECK_DROP`と同じ減速。引いている最中なら引き直さない）＝記録は「手綱を引かせた」（相手が0.4秒以内の後ろに入線すれば「降着に当たる妨害」）。制裁の段は変えていない。
  ⇒攻めた包まれた鞍の停止に当たる記録 約5%（世界の全馬）。包まれていない鞍は記録が付かない。
- ⭐**狙い**（`devlog/wave19.md`§1〜§6）：見える手がかり（脚質・人気）で選ぶ攻め方が一番得で、全部攻めると攻めないより勝ちが減る。
  今の値で、プレイヤーの年の勝ちの差（同じ鞍で比べた値）は「差し・追込だけ攻める」が一番（正）・「全部攻める」は負（`devlog/wave19.md`§7）。
- 値はすべて仮（根拠は同じ鞍で比べた表だけ）。⚠️触ると：攻め方ごとのプレイヤーの年の勝ちの差（`scratchpad`の`lane6i/forkall.mjs`＋`anadir.py`・`anaall.py`）・世界の騎乗停止の件数（`tools/measure-discipline.mjs`）・夢のダービーの1着率と包まれた3択。

---
### ⭐斜行の記録（6-1・`devlog/wave18.md`§1）。⚠️制裁の重さはここでは決めない（6-2が読む）

- **数えるもの**：後半（距離の半分〜）に、(a) 自分の1歩で後ろ2馬身未満の馬の筋に新しく入った、(b) 強引に割って出る1歩で横に並んだ馬を押しのけた。
  ⭐**自分の1歩で動いた馬だけが加害馬**（押しのけられて動いた馬・筋に入られた馬には記録が付かない。`moveKind`は狙いに着いたら消す）。
  ⚠️脚が尽きて外へ流れる動き（`fadeMove`）は馬の癖として数えない。⚠️2馬身の規則があるので、(a)は実際にはforceの1歩でしか起きない。
- **種類**（加害馬と被害馬の組ごとに一番重い1件）：
  | kind | 条件 | 決まった制裁（6-2bで入れた。下の「制裁」） |
  |---|---|---|
  | `"demotion"` 降着に当たる妨害 | 相手が筋に入られて（押しのけられて）から`FOUL_WINDOW_SECONDS` 2秒以内に**加害馬のせいで**手綱を引いた（`BLOCK_CHECK`を始めたとき前の馬が加害馬）、かつ相手が加害馬の後ろ`FOUL_DEMOTE_SECONDS` 0.4秒以内（画面の時計）に入線 | 騎乗停止2週末（wave16 §8） |
  | `"checked"` 相手に手綱を引かせた | 上の手綱の条件だけ。⭐または押しのけた瞬間に自分の鼻先が相手より半馬身以上前（相手がその場で手綱を引く・上の「攻める得と損」） | 騎乗停止1週末（wave17 §7） |
  | `"bumped"` 押しのけただけ | 押しのけたが相手は引かなかった | 過怠金（wave17 §7） |
  筋に入っただけで相手が引かず押しのけてもいないものは記録しない（影響なし）。3か月以内の繰り返しで1段重くするのは`domain/discipline.js`（下の「制裁」）。
  ⭐`"demotion"`の組は着順を入れ替える（下の「降着」）。
- **形**：`runRaceSim`の戻り値`fouls`＝`{num, victimNum, kind, cause, bump, d, t, demoted, arrivalPosition?, officialPosition?}`の配列（tの早い順）。
  demoted＝`kind === "demotion"`（降着の対象になった組）。降着の組だけ、加害馬の入線の順位（`arrivalPosition`）と降着後の着順（`officialPosition`）を持つ。num＝加害馬の馬番・victimNum＝被害馬の馬番・
  cause＝`"force"`（割って出る1歩）｜`"jockey"`（ほかの騎手の動き。今は出ない）・bump＝押しのけを含むか・d＝その時の加害馬の距離(m)・t＝画面の時計の秒。
  `domain/raceRun.js`の`runFieldRace`は同じものに`horseId`・`jockeyId`（騎手が無ければnull）・`isSelf`・`victimHorseId`を足して`fouls`で返す。
- 値は全部仮：`FORCE_AHEAD_CLEAR` 1.0m・`FORCE_BUMP_DV` 0.8・`FORCE_BUMP_SELF_DV` 0.3・`FORCE_BUMP_CHECK_LEAD` 1.2m・`FORCE_PATIENCE` 0.5・`FOUL_WINDOW_SECONDS` 2・`FOUL_DEMOTE_SECONDS` 0.4・
  `NPC_FORCE_BASE` 0・`NPC_FORCE_COURAGE` 0.8・`BOXED_*`。
- ⚠️触ると：包まれた鞍の3択の1着率と記録の割合（`scratchpad`の`boxed6.mjs`。`devlog/wave18.md`§1）・世界の斜行の件数・夢のダービーの1着率。
  テスト：`tools/test-judgment.mjs`（押された馬に記録が付かない・包まれた馬は3択）。

---
### ⭐降着（6-2a・2026-11-29のユーザー決定：着順を入れ替える・全年代・`devlog/wave18.md`§2・§3）

- **どこで**：sim（`sim/demotion.js`の`demotedOrder(arrival, pairs)`を`runRaceSim`の最後で呼ぶ）。戻り値に`officialOrder`（確定の着順。`entries`の添字の並び）を足す。
  ⚠️`order`・`finishTime`・`marginMeters`・`winnerIndex`・`winnerTime`・`last3F`は**走ったとおり（到達順位）のまま**（再生・着差・勝ちタイムのため）。
- **使う側**：`domain/raceRun.js`の`runFieldRace`の`finishers`は`officialOrder`から作る＝賞金・勝ち数・収得賞金・戦績の着順は全部降着後。
  計測の道具（`measure-card-winrate`・`measure-card-oracle`・`measure-boxed`・`measure-lane-baseline`）も`officialOrder`で1着を数える。
  ⭐夢のダービーの結果の表（`domain/dreamDerby.js`の`dreamDerbyResult`・6-3b・2026-11-30・`devlog/wave19.md`§8）も`officialOrder`：
  `rows`は確定の順（各行に`arrivalPos`・`demoted`）、`position`・`won`は確定の着順（卒業式へ渡す`won`・紙吹雪もこれ）。戻り値に`arrivalPosition`・`selfDemoted`・
  `demotions`（`{num,name,victimNum,victimName,arrivalPosition,officialPosition,isSelfOffender,isSelfVictim}`）・`featuredDemotion`（実況で言う1件＝自分が降着→自分が被害→入線の順位が一番前）。
  着差`marginMeters`：降着した行は`null`（表は「降着」）、ほかは「入線の順で前・確定の順でも前の一番近い馬」との差（間の降着馬ぶんの入線の差を足す。例：w2436の確定3着（入線4着・自分）3.02＋1.83m→2馬身。2026-11-30に柵の位置と傷みを入れてw1394の降着が無くなったため差し替え）。降着が無い回は従来と同じ値。
  実況（`data/dreamDerbyCommentary.js`）：ゴールの瞬間は入線の順（`finishSelfLose`の`{selfRank}`は入線の順位）。入線1着の馬が降着になるレースは`winnerDemoted`で勝ちを言い切る行（`finish`の「ダービーを勝った」・`finishSelfWin`の3行・`homageWin`全部）を引かない。
  ゴールの後、結果を出すところで`stewards`（審議）→`demotedSelf`／`demotedOther`の順に1件だけ言う（`{foulHorse}`・`{victimHorse}`・`{foulRank}`、`{selfRank}`・`{winner}`は確定）。
  直線のカードの見出し：包まれたときは小さい行「最後の直線　{順位}　ラチから◯頭目」・大きい字「前がふさがっています」（`screens/dreamDerbyEngine.js`の`milestoneCardStretch`）。包まれていないときは小さい行「最後の直線　ラチから◯頭目」・大きい字が順位。道中は「残り1200m　ラチから◯頭目」（数え方は`ARCHITECTURE.md`「判断カードは位置で分ける」）。
- **対象**：`fouls`の`kind === "demotion"`の組（加害馬・被害馬）。同じ加害馬に被害馬が複数あれば全部が対象被害馬。被害馬が先に入線した組は降着にしない。
- **並べ方**＝JRA競馬施行規程（J7）第124条2・第125条2・付録の文言どおり：
  (1) 降着馬でない馬どうしは到達順位どおり／(2) 降着馬は対象被害馬より後／(3) (1)(2)で決まらない降着馬と非降着馬では降着馬が前／
  (4) (1)〜(3)で決まらない降着馬どうしは到達順位どおり。各馬の着順＝前とされる馬の数＋1。
  ⭐(1)(2)で「決まる」は推移閉包で読む（2位入線の加害馬・5位入線の被害馬なら加害馬は5着・3〜5位が1つずつ繰り上がる＝Wikipedia日本語版「降着制度」の例と一致）。
  ⇒被害馬が1頭なら「被害馬のすぐ後ろ」、複数なら「一番後ろの被害馬のすぐ後ろ」、被害馬も降着馬ならその降着後の位置のすぐ後ろ。
  ⚠️規程では前とされる馬の数が同じ馬は同着。simには同着が無いので、(1)(2)の向きを守ったうえで到達順位で並べる（降着馬2頭以上が絡む稀な場合だけ）。
  ⚠️被害馬も加害馬に有責妨害をしていたら降着にしないことができる（第124条1のただし書き）は入れていない（simの`"demotion"`は被害馬が後に入線した組だけ）。
- 全年代で同じ（制度は1991年から・2013年から今の基準。ユーザー決定で全年代を今の形）。
- テスト：`tools/test-judgment.mjs`（規程の例・被害馬2頭・降着馬2頭・被害馬も降着馬・ランダムな組で(1)(2)を破らない・simの`officialOrder`と`fouls`の一致）。

---
### ⭐制裁（6-2b・2026-11-29のユーザー決定・`devlog/wave18.md`§2・§4）

- **どこで**：`domain/discipline.js`（純関数。`data/`・`core/`だけに依存）。`advanceWeek`（`weekLoop.js`）と事前シミュレーション（`bootstrap.js`の`runBootstrapWeek`）が、
  世界のレースの`fouls`（`runNpcGradedRaces`・`runNpcWeeklyRaces`が`raceId`・`raceName`を添えて`fouls`で返す）を`applyWeekSanctions`へ渡す。
  ⭐**全騎手同じ規則・同じ形の記録**（NPCもプレイヤーも。違いは引く先の財布だけ）。夢のダービーは対象外。
- **段**：降着に当たる妨害（`"demotion"`）＝騎乗停止2週／手綱を引かせた（`"checked"`）＝1週／押しのけただけ（`"bumped"`）＝過怠金。**1つのレースで同じ騎手は一番重い1件だけ**（`heaviestFoul`）。
  **13週（3か月）以内に騎乗停止の前歴があれば1段重く**（過怠金→1週・1週→2週・2週→3週・3週で頭打ち。何回あっても1段）。⚠️前歴に数えるのは騎乗停止だけ（`hasRecentSuspension`）。
  同じ週に2件あれば番組表の順（土曜→日曜・レース番号。`raceOrderFromCard`）に処理し、先のものが後のものの前歴になる。
- **停止の始まり**（`suspensionStartWeek(week, year)`）：2019年までは斜行の翌週から・2020年からは2週後から（1993年までの即時・翌日も翌週へ丸める）。年は斜行が起きた週の年。
  停止が重なれば前の停止の最後の週の次から（足し算）。実例・規程は見つかっていない決め方（devlog§4）。
- **過怠金**：3万・5万・10万円を2：3：4（`fineAmount`・`RNG_STREAMS.FINE`・週×レース×騎手で固定）。プレイヤーは`player.money`から引く（0円で止めない）。NPCは`sanctionsByYear`に積むだけ。
- **セーブの形**（騎手。NPC・プレイヤー共通。`withJockeyDefaults`が古いセーブへ補う・`SAVE_SCHEMA_VERSION`は上げない）：
  `jockey.discipline = { suspendedWeeks: number[]（停止する絶対週）, recent: [{ week, year, raceId, raceName, horseId, victimHorseId, kind, sanction, weeks, fine, escalated, startWeek, endWeek }]（13週以内＋最後の1件） }`・
  `jockey.sanctionsByYear[year] = { suspensions, suspendedWeeks, fines, fineTotal }`。`player.forceHorseIdsThisWeek`（今週攻める馬のid一覧。`withPlayerDefaults`が補う）。
- **停止中の騎手**（`isSuspended(jockey, week)`）：NPCは`jockeyBooking.js`の`createBookingContext`で候補から外れる（乗るはずだった馬には別の騎手が付く）。
  ⚠️抜け道を塞いだ2か所＝`pickJockey`の予備の戻り先（主戦が停止中なら停止していない騎手から選ぶ）・`weekLoop.js`／`bootstrap.js`の`jockeyIdOf`の予備（停止中なら`null`）。
  主戦（`horse.primaryJockeyId`・厩舎の主戦）は消さない（停止が明ければ元の重みに戻る）。プレイヤーは`generateWeeklyRequests`が`[]`を返す（依頼0件の週）。
  プレイヤーの主戦の馬が停止中に走ると、今の規則（`RIVAL_WIN_PROBABILITY`）で主戦を失うことがある（新しい仕組みは足していない）。
- **画面への取り出し口**：`advanceWeek`の戻り値`sanctions`（プレイヤーの分）・`npcSanctions`（NPCの分）＝この週に科された制裁の配列
  （`{ jockeyId, week, year, raceId, raceName, horseId, victimHorseId, kind, sanction: "fine"|"suspend", weeks, fine, escalated, startWeek, endWeek }`）。
  `player.jockey.discipline.suspendedWeeks`＋`upcomingSuspension(jockey, week)`（これから止まる期間 `{startWeek,endWeek}`）・`repeatWindowEndsAt(jockey, week)`（次の斜行が重くなる期間の終わり）・
  `player.jockey.sanctionsByYear[year]`（年末のまとめ）。暦の週は`weekOfYear`で直す。
- **画面**（6-3・2026-11-29・見本`design/mocks/discipline-week-v2.html`案2）：文字づくりは`view/disciplineView.js`（`forcePickGroups`・`suspensionStrip`・`sanctionLine`・`repeatWindowText`）、週の表記は`view/weekOffersView.js`の`monthWeekLabel`。
  - 週の画面（`WeekScreen.jsx`）：「この週を進める」の上に乗ると決めた馬の一覧（`.wk-pk`）と「攻める」（`.wk-tgl`）。攻める馬は画面の`forceHorseIds`が持ち、進めるときに`{ ...player, forceHorseIdsThisWeek }`として`advanceWeek`へ渡す（「外す」で一覧からも抜く）。
    攻める馬が1頭以上のときだけ2行（`repeatWindowEndsAt`が週を返せば3行目）。停止中の週＝`.wk-stop`（「あと◯週」＝`upcomingSuspension().endWeek - week + 1`）と4週の並び（`.wk-strip`）、これから止まる週＝疲労の帯の下（`.wk-top`が画面の上に残る器）に4週の並び。
  - 週の結果の画面：`advanceWeek`の`sanctions`・`demotions`（降着になったプレイヤーの鞍＝`{ raceId, horseId, arrivalPosition, officialPosition }`。simの`fouls`の値をそのまま渡すだけ）を`buildWeekResultSummary`へ渡す→`summary.sanctions`（「制裁」の段の行）・`rides[].arrivalPosition`（降着の鞍だけ。着順を「2→3着」と「降着」）。
  - テスト：`tools/test-discipline-view.mjs`。
- ⚠️触ると：世界の騎乗停止・過怠金の件数（`tools/measure-discipline.mjs`）・NPCの乗り替わり・プレイヤーの鞍の数と収入。テスト：`tools/test-discipline.mjs`。

// 計測の道具の共通部品：世界を走らせて、レースの計算の入力（`runRaceSim`に渡したそのまま）を集める。
// 集めた入力は`engine`を付け直せば今の計算とv2の両方へ通せる（`arch/race-sim-v2-tuning.md`§8-4・§10-3）。
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer } from "../src/domain/player.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { setRaceObserver } from "../src/domain/raceRun.js";

/**
 * ⭐`bootstrapRoster`は事前の104週（ゲーム開始の前の世界）を走らせる。その分と、その後の遊んでいる週を分けて返す。
 * @param {{ seed?: string, year?: number, weeks?: number }} opts - `weeks`＝事前の104週の後に進める週の数
 * @returns {{ pre: {inputs:object[], ms:number}, played: {inputs:object[], ms:number, weeks:number} }}
 *   `inputs`＝`runRaceSim`に渡した入力そのまま。`ms`＝世界を進めた時間の全部（今の計算のレースを含む）
 */
export function collectWorldInputs({ seed = "s1", year = 1994, weeks = 4 } = {}) {
  let bucket = [];
  setRaceObserver(({ sim }) => {
    // `sim.input`は渡した入力に`timeScale`（今の計算が決めた時間の倍率）が足されたもの。足された分を外して元の入力に戻す。
    const { timeScale: _timeScale, ...input } = sim.input;
    bucket.push(input);
  });
  let t0 = performance.now();
  let { roster } = bootstrapRoster(seed, year);
  let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: year });
  const pre = { inputs: bucket, ms: performance.now() - t0 };
  bucket = [];
  t0 = performance.now();
  for (let w = 0; w < weeks; w += 1) {
    const res = advanceWeek(seed, roster, player);
    roster = res.roster;
    player = res.player;
  }
  const played = { inputs: bucket, ms: performance.now() - t0, weeks };
  setRaceObserver(null);
  return { pre, played };
}

export const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);

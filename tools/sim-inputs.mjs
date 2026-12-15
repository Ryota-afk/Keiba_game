// 計測の道具の共通部品：世界を走らせて、レースの計算の入力（`runRaceSim`に渡したそのまま）を集める。
// 集めた入力は`engine`を付け直せば今の計算とv2の両方へ通せる（`arch/race-sim-v2-tuning.md`§8-4・§10-3）。
import { bootstrapRoster } from "../src/domain/bootstrap.js";
import { createPlayer } from "../src/domain/player.js";
import { advanceWeek } from "../src/domain/weekLoop.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

/**
 * ⭐プレイヤーの鞍の入力：世界を`weeks`週進めて、プレイヤーが乗ったレースの入力（`runRaceSim`に渡したそのまま）と、その馬の人気を集める。
 * `measure-force-stance.mjs`（目安②）と`measure-rail-stance.mjs`（目安③）が同じ鞍を使う。
 * 環境変数`FS_CACHE_DIR`：集めた入力を種ごとに置く（次からはそれを読む）。
 * @param {string} seed @param {number} year @param {number} weeks
 * @returns {{input:object, pop:number|null}[]}
 */
export function collectPlayerRides(seed, year, weeks) {
  const cacheDir = process.env.FS_CACHE_DIR;
  const file = cacheDir ? `${cacheDir}/fs-${seed}-${year}-${weeks}.json` : null;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  let on = false;
  const rides = [];
  setRaceObserver(({ sim, entries, popularityByHorseId }) => {
    if (!on) return;
    const self = entries.find((e) => e.isSelf);
    if (!self) return;
    const { timeScale: _t, ...input } = sim.input;
    rides.push({ input, pop: popularityByHorseId.get(self.horse.id) ?? null });
  });
  let { roster } = bootstrapRoster(seed, year);
  let player = createPlayer(seed, { stableId: roster.stables[0].id, startYear: year });
  on = true;
  for (let w = 0; w < weeks; w += 1) {
    const res = advanceWeek(seed, roster, player);
    roster = res.roster;
    player = res.player;
  }
  setRaceObserver(null);
  if (file) writeFileSync(file, JSON.stringify(rides));
  return rides;
}

/** 見本の出走表の区分（実データ`data-src/jra-g1-laps/summary.txt`の距離と同じ並び）。 */
export const SAMPLE_KEYS = ["turf-1200", "turf-1600", "turf-2000", "turf-2200", "turf-2400", "turf-3200", "dirt-1600"];
const SAMPLE_MIN_FIELD = 14;

function sampleSelect(key, race, input) {
  if (input.entries.length < SAMPLE_MIN_FIELD) return null;
  const [surface, distStr] = key.split("-");
  const distance = Number(distStr);
  if (race.surface !== surface) return null;
  if (key === "turf-3200") return race.distance >= 2400 ? { distance, courseId: "kyoto" } : null;
  if (key === "dirt-1600") return race.distance >= 1400 && race.distance <= 1800 ? { distance, courseId: "tokyo" } : null;
  return race.distance === distance ? { distance, courseId: input.courseId } : null;
}

/**
 * ⭐見本の出走表（`arch/race-sim-v2-tuning.md`§7-1・§8-2）：世界を1994年開始で走らせ、事前の104週の14頭以上のレースの入力を
 * 区分ごとに集める（芝3200mは芝2400m以上の出走表を京都芝3200mで、ダ1600mはダ1400〜1800mの出走表を東京ダ1600mで走らせる）。
 * 傷みは0・馬場は良に差し替える。`measure-laps.mjs`（T1〜T5）と`measure-passing.mjs`（T5〜T9）が同じ見本を使う。
 * 環境変数`SIM_INPUTS_CACHE`にファイルの場所を渡すと、集めた入力をそこに書き、次からはそれを読む。
 * @param {number} seeds - 世界の種の数（s1〜）
 * @returns {Record<string, {grade:string|null, input:object, popByNum:Record<number, number>}[]>} `popByNum`＝馬番→人気（1が1番人気）
 */
export function collectSampleTables(seeds) {
  const cache = process.env.SIM_INPUTS_CACHE;
  if (cache && existsSync(cache)) {
    const saved = JSON.parse(readFileSync(cache, "utf8"));
    if (saved.version === 2 && saved.seeds >= seeds) return saved.tables;
  }
  const tables = Object.fromEntries(SAMPLE_KEYS.map((k) => [k, []]));
  for (let s = 1; s <= seeds; s += 1) {
    setRaceObserver(({ race, sim, entries, popularityByHorseId }) => {
      const { timeScale: _t, ...input } = sim.input;
      for (const key of SAMPLE_KEYS) {
        const sel = sampleSelect(key, race, input);
        if (!sel) continue;
        tables[key].push({
          grade: race.grade ?? null,
          popByNum: Object.fromEntries(entries.map((e) => [e.num, popularityByHorseId.get(e.horse.id) ?? null])),
          input: { ...input, ...sel, condition: "good", turfWearBands: [], turfWear: 0, course: undefined },
        });
      }
    });
    bootstrapRoster(`s${s}`, 1994);
    setRaceObserver(null);
  }
  if (cache) writeFileSync(cache, JSON.stringify({ version: 2, seeds, tables }));
  return tables;
}

export const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);

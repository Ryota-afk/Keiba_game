// 計測の道具の共通部品：環境変数でレースの計算（v1｜v2）と、乱数の引き直しを選ぶ（段7の7-0・`devlog/wave27.md`§8）。
// ⚠️どちらも渡さなければ何も変わらない（既定＝今の計算v1・引き直しなし。出力も今までと同じ）。
import { setSimEngineForTools } from "../src/sim/index.js";

/**
 * 環境変数`SIM_ENGINE`（v1｜v2）：`engine`の付いていない入力（道具が自分で作るレース・世界のレース）をその計算で走らせる。
 * 道具の頭（最初のレースより前）で1回呼ぶ。渡した時だけ、出力の1行目に`# engine=…`を出す。
 * @returns {"v1"|"v2"|null}
 */
export function useSimEngineFromEnv() {
  const engine = process.env.SIM_ENGINE || null;
  setSimEngineForTools(engine);
  if (engine) console.log(`# engine=${engine}${REDRAW ? ` redraw=${process.env.SIM_REDRAW}` : ""}`);
  return engine;
}

/**
 * 環境変数`SIM_REDRAW`（好きな文字。例：1・2・3）：乱数の鍵に足す文字。替えると同じ道具・同じ引数で別の引きになる（誤差を測る用）。
 * 渡さなければ空文字＝今までと同じ引き。
 */
export const REDRAW = process.env.SIM_REDRAW ? `-redraw${process.env.SIM_REDRAW}` : "";

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// src/ をソースルートに、自己完結の単一 index.html を dist/ へ出力する。
// dist/ の中身をGitHub Actionsがそのまま配信する（リポジトリに成果物は置かない）。
//
// ⭐試しの版（通しプレイ用に公開する版）は`npm run build:playtest`（＝`vite build --mode playtest`）で
// dist-playtest/ へ出す。`__PLAYTEST__`は本番ではfalseの定数になり、試しの版だけの分岐
// （タイトルの「夢のダービーを飛ばす」）はビルドの時点で消える（2026-11-30にユーザーが決定）。
export default defineConfig(({ mode }) => ({
  root: "src",
  plugins: [react(), viteSingleFile()],
  define: {
    __PLAYTEST__: JSON.stringify(mode === "playtest"),
  },
  build: {
    outDir: mode === "playtest" ? "../dist-playtest" : "../dist",
    emptyOutDir: true,
    // 単一ファイル化：チャンク分割を抑止し全アセットをインライン
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
  },
}));

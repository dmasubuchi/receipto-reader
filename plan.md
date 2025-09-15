# 開発計画（plan.md）

## ゴール / 成果物
- レシート画像/PDFから構造化JSONをCLIで出力（ローカル動作、依存最小）。
- 最低限の項目: merchant, datetime, currency, line_items, subtotal, tax, total, raw_text。

## マイルストーン
- v0.1 MVP
  - CLIコマンド `receipto read <path>` でJSON出力。
  - TesseractベースのOCRアダプタ、合計/日付/店舗名の抽出。
  - 単体テストとGoldenテストの土台、基本ドキュメント。
- v0.2 解析拡張
  - 行アイテム推定、CSVエクスポート、ロケール/通貨設定、エラーハンドリング強化。
- v0.3 品質向上
  - レイアウト位置情報、信頼度スコア、規則改善、プラガブル構成の拡張。

## タスク分解
- 基盤
  - プロジェクト雛形（`src/receipto`, `tests`, `assets/samples`）。
  - Lint/Format/Type（Python: ruff/black/mypy | Node: eslint/prettier/tsc）。
  - Makefile または npm scripts（setup/test/lint/run）。
- OCR
  - Tesseractラッパ、言語/PSM指定、エラー時のフォールバック。
- 前処理
  - リサイズ/グレースケール/二値化、deskew、設定値の外出し。
- 解析
  - 合計/税/小計/日付/店舗名の正規表現+ヒューリスティクス。
  - 行アイテム: 行/列整列の検出、数量/単価/合計の推定。
- CLI/出力
  - JSON/CSV出力、stdout/ファイル切替、ログ/詳細度。
- テスト/品質
  - pytest/スナップショット、サンプルデータ、カバレッジ門番（変更行での閾値）。
- ドキュメント
  - `design.md` 同期、`README`/使用例、トラブルシューティング。

## 決定事項（要判断）
- 技術スタック: A) Python / B) Node+TS。
- OCR実行環境: ローカルtesseractの配布/導入手順、言語データ管理。

## 進め方
- 小さなPR単位（機能トグル/フィーチャーフラグ活用）。
- Conventional Commits、PRに目的/検証方法/スクショ・ログ。
- 失敗駆動（再現→テスト→修正）。

## リスクと対策
- OCR精度: 前処理と複数パターンで緩和、閾値可変。
- 多様なレイアウト: ルール拡張しやすいパーサ分割、ゴールデン差分で回帰検知。
- 依存導入の難しさ: 代替コマンド・Docker化をオプションで用意。

## スケジュール目安
- 週1: v0.1基盤+OCR+基本解析。
- 週2: 行アイテム・CSV・設定。
- 週3: 品質改善/位置情報/スコア。

# ローカルVLM OCR テスト 実行計画

目的：Web UI を介さず、Qwen2-VL のみで領収書項目を抽出し、CSV/NDJSON を出力して UI の「CSV 0 件」問題を切り分ける。

手順：
- 入力ディレクトリ `tests/local_data/input-imagefile` の画像（.jpg/.jpeg/.png）を列挙。
 - 画像を必要に応じて長辺 1800px へ縮小し、Base64 へ変換。
  - Qwen2-VL エンドポイントへ投げ、応答テキストから最初のトップレベル JSON を抽出・正規化。
  - 成功は `receipts.csv` および `receipts.ndjson` に保存、失敗は `failed.jsonl` に `{source_path, reason}` を追記。
  - 実行後、成功件数・失敗件数・平均処理時間を標準出力に表示。

入出力：
- 入力: `tests/local_data/input-imagefile`
- 出力: `tests/local_data/output-csv-ndjson/receipts.csv`, `receipts.ndjson`, `failed.jsonl`
- 出力列順（CSV）: `id,date,merchant_name,total_amount,tax_amount,currency,confidence,source_path,notes`

エンドポイント設定（必要に応じて環境変数で指定）：
- `QWEN_API`（既定: `http://localhost:11434/api/generate`）
- `QWEN_KIND` = `ollama` または `openai-compatible`（既定: `ollama`）
- `QWEN_MODEL`（既定: `qwen2.5-vl:7b`）

改善点（今回の再実行で反映）：
- Ollama 利用時に `stream: false` を指定して一括応答を取得。
- `model not found` の場合、`/api/tags` からインストール済みモデルを取得し、`qwen` 且つ `vl` を含むモデルへ自動フォールバック。
- 環境変数 `QWEN_MODEL_FALLBACKS`（カンマ区切り）で候補を指定可能（例: `qwen2.5-vl:latest,qwen2-vl:latest`）。

実行コマンド（例）：
```bash
python tests/local_qwen/run_qwen_tests.py \
  --input tests/local_data/input-imagefile \
  --out tests/local_data/output-csv-ndjson \
  --formats csv ndjson
```

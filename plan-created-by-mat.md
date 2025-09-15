# Receipt OCR Web MVP — 計画（PRD）& Agents.md（開発ルール）

> 目的：ローカルの領収書画像をブラウザにドラッグ&ドロップ→日付・店名・金額等を抽出→CSV/NDJSONをダウンロードできる**クライアントサイド**Webアプリ（MVP）を作成し、Vercelにデプロイする。

---

## 0. エレベーターピッチ（MVP）

**誰のために**：フリーランス/小規模事業者/経理担当者。
**何を**：ブラウザだけで領収書OCR→CSV/NDJSON出力。
**なぜ**：インストール不要・データは端末外に出さない（初期は完全クライアント処理）。
**差別化**：日本語・英語混在のレシートに最適化した軽量UI、即時結果、データ持ち出しゼロ。

---

## 1. スコープ（MVP範囲）

* 入力：`JPG/JPEG/PNG/HEIC/PDF(単ページ/複数)` をブラウザにD\&Dまたはファイル選択。
* 処理：**Tesseract.js (WASM)** によるオンデバイスOCR + ルール/正規表現で項目抽出。
* 抽出項目：`date`（YYYY-MM-DD）/ `merchant_name` / `total_amount` / `tax_amount?` / `currency=JPY(既定)` / `source_filename` / `confidence` / `notes?`。
* 出力：`CSV` と `NDJSON` をダウンロードボタンで保存（クライアント生成）。
* UI：単一ページ（Tailwind）。プレビュー、進捗、エラー表示。
* オフライン：通信不要（フォント/ワーカー/言語データはCDNか初回キャッシュ）。
* **テストフェーズ追加要件**：

  * 開発初期〜テストフェーズは**ローカル環境**で動作確認を行う。
  * テスト用の領収書はローカルの指定フォルダ（例：`Input/`, `Landing/` など）に配置し、そこから読み込んで処理。
  * OCRバックエンドの比較検証として **Qwen2-VL-7B / 14B / 32B** をローカル推論環境で動作させ、Tesseract.js との精度・速度を比較する。
  * Qwen2-VL 系モデルは `llama.cpp` や `vllm` 等のローカル推論ランタイムでテスト可能にし、推論ログを保存。
* 非対応（将来）：ログイン/料金/チーム共有/クラウド保存/勘定科目推定。

---

## 2. ユーザーストーリー（MVP）

1. ユーザーはブラウザでページを開き、領収書画像をまとめてD\&Dする→進捗バーが表示され、完了後に抽出テーブルが表示される→`CSV`/`NDJSON` を保存できる。
2. 誤読がある場合、当該行をクリックして手動修正（インライン編集）→エクスポートに反映。
3. 画像が傾いている/暗い場合でも、自動前処理（回転/しきい値）が適用される。
4. **テストフェーズ**：ローカルフォルダ（例：`Input/` `Landing/`）に置かれた画像群をドラッグ&ドロップし、OCRエンジンを `Tesseract.js` と `Qwen2-VL` から選択可能にして処理結果を比較できる。

---

## 3. 成功指標（MVP）

* 初回読み込み < **2.5s**（WASMロードは除く）。
* 10枚のJPG（300〜800KB/枚）を **60秒以内** に処理（M1/M2級CPU想定）。
* 抽出精度（目安）：日付95%/金額98%/店名90%（良質スキャンのとき）。
* **テストフェーズ**：Qwen2-VL 7B/14B/32B を用いた推論時の速度・精度比較レポートを生成。

---

## 4. 非機能要件

* **プライバシー**：ファイルはクライアント内のみで処理。ネットワーク送信なし。
* **アクセシビリティ**：キーボード操作/コントラスト/ライブリージョンで進捗読上げ。
* **i18n**：`ja` を既定。文言は `src/i18n.ts` に外出し（将来英語切替）。
* **ブラウザ対応**：最新Chrome/Edge/Safari/Firefox。
* **容量**：WASM/langdata は遅延ロードし、キャッシュ（Service Workerは将来）。

---

## 5. アーキテクチャ（MVP）

* 100% クライアント実装（**静的サイト**）。
* OCR：**Tesseract.js**（`eng`, `jpn` 言語データ）+ **テストフェーズでは Qwen2-VL (7B/14B/32B)** のローカル推論（Python + vllm or llama.cpp）も比較。
* 画像前処理：canvas + `opencv.js`（傾き補正/二値化/コントラスト調整）。
* HEIC対応：`heic2any`（ブラウザ変換）/ 変換失敗時は警告。
* PDF：`pdfjs-dist` でページを画像にレンダリングしてOCR。
* データ構造：`ReceiptRecord`（Pydantic相当の型定義をTSで）。
* 依存：Tailwind（CDN）、Tesseract.js、pdfjs-dist、heic2any、Papa Parse（CSV出力）、FileSaver、opencv.js（軽量ビルド）。
* デプロイ：Vercel（静的ホスティング）。`/public` にWASM/言語データを配置。
* **ローカルテスト**：Node.js + Python 環境で Qwen2-VL を動かし、`Input/`/`Landing/` フォルダの領収書をCLI経由で推論→結果をWeb UIと比較。

> **将来のサーバ機能**（非MVP）：大容量PDF、学習推定、Parquet出力、重複検知、監査PNG生成、サーバサイドOCR（PaddleOCR）など。

---

## 6. 画面要素（ワイヤ記述）

* ヘッダ：製品名 + 「オフラインで動作」バッジ + 言語切替（将来）。
* ドロップ領域：D\&D / クリックで選択。枚数/合計サイズ表示。対応拡張子の説明。
* 進捗：全体/個別バー、残り枚数、平均/推定時間。
* 結果テーブル：項目（date/merchant/total/tax/confidence/src）、セル編集、エクスポートボタン（CSV/NDJSON）。
* フッタ：プライバシー説明、OSSライセンス、GitHubリンク（将来）。

---

## 7. データスキーマ（TS型/CSV列）

```ts
export type ReceiptRecord = {
  id: string;           // uuid v4
  source_filename: string;
  date: string;         // YYYY-MM-DD
  merchant_name: string;
  total_amount: number; // 円は整数想定
  tax_amount?: number;
  currency: 'JPY' | 'USD' | string;
  confidence: number;   // 0..1
  notes?: string;
};
```

**CSV列順**：`id,date,merchant_name,total_amount,tax_amount,currency,confidence,source_filename,notes`

---

## 8. ルール/抽出戦略（初期）

* 日付：`YYYY[./-]MM[./-]DD` / `令和?\\d+年\\d+月\\d+日` → 西暦変換。
* 合計：`合計|お買上げ合計|合計金額|TOTAL` 近傍の最大金額。
* 税額：`税|消費税|内税|外税` 近傍の数値。
* 店名：上部大文字行、`TEL|住所|〒` の前後、または行頭のカタカナ・英字行。
* 通貨：`¥|円`→`JPY`、`$`→`USD`（暫定）。

---

## 9. 制約・限界（MVP）

* 手書き領収書、写真が極端に暗い/反射が強いケースは精度低下。
* 複数レシートが1枚に写った画像は非対応（1枚ずつ推奨）。
* Qwen2-VL はローカル推論が必要なため、テスト環境にGPUまたは高性能CPUが必須。

---

## 10. 開発計画（マイルストーン）

**M0**：雛形/デプロイ（0.5日）

* Vercel新規プロジェクト、`index.html` + Tailwind CDN でHello World。

**M1**：入出力/UI基盤（1.0日）

* D\&D/ファイル選択、拡張子/サイズバリデーション、リスト表示、削除/全クリア、CSV/NDJSONダンプ。

**M2**：OCRパイプライン（2.0日）

* Tesseract.jsのWASM/langdata遅延ロード、並列（Web Worker）実行、基本抽出（regex）。

**M2b**：Qwen2-VL統合（2.0日/テスト）

* ローカルPython環境で Qwen2-VL-7B/14B/32B をセットアップ、OCRテキスト抽出精度比較ツール作成、`Input/`/`Landing/` フォルダから一括テスト。

**M3**：前処理（1.0日）

* opencv.js で deskew/binarize/contrast、ON/OFFトグル。

**M4**：PDF/HEIC対応（1.0日）

* pdfjs-dist でページ展開、heic2any で変換。

**M5**：UX磨き（0.5日）

* セル編集、進捗/キャンセル、エラー集約ダイアログ、A11y。

**M6**：公開（0.5日）

* ライセンス表記、簡易プライバシー文言、バージョン表示、Vercel本番デプロイ。

---

## 11. リポジトリ構成（MVP）

```
receipt-ocr-web/
  public/
    tesseract/
      worker.min.js
      tesseract.min.js
      lang-data/eng.traineddata
      lang-data/jpn.traineddata
  src/
    main.ts
    ocr.ts
    extract.ts
    preprocess.ts
    ui.ts
    i18n.ts
    types.ts
    workers/
      ocrWorker.ts
  index.html
  styles.css   # Tailwind directives（CDNでも可）
  package.json
  vercel.json
  README.md
  Agents.md
  tests/
    local_qwen/
      run_qwen_tests.py  # Input/Landing フォルダのOCR比較テスト
```

---

## 12. ビルド/デプロイ（Vercel）

* **最小構成**：静的サイト（Build Command: なし / Output: ルート）。
* もし TypeScript + バンドラ（Vite）を使う場合：Build Command `vite build`、Output `.vercel/output` または `dist/`。
* `vercel.json` 例：

```json
{
  "cleanUrls": true,
  "trailingSlash": false
}
```

---

## 13. セキュリティ/プライバシー（MVP表記例）

* 本アプリはアップロードされたファイルを**サーバに送信しません**。OCRはブラウザ内で実行されます。
* ブラウザのメモリ上で処理され、ページを離れると削除されます。
* 解析結果はユーザー操作でのみダウンロードされます。

---

## 14. 定義：Done / Ready

* **Ready**：仕様の列挙、UIのモック、成功/エラーの挙動定義、テストケースが箇条書きで用意されている。
* **Done**：主要ブラウザで手動E2Eが通る／10枚テストで目標時間内／READMEに手順と限界が明記。

---

# Agents.md（開発ルール & AIコーディング指示）

## A. 役割

* **PM/設計**：このドキュメント（PRD/エピック/タスク）を唯一の仕様源（SSOT）とする。
* **エージェント（CODEX/Claude Code等）**：`/Agents.md` の手順・禁止事項に従い、

  * 小さく動くもの→テスト→コミット→プルリク →Vercelプレビュー → 本番、の順で進める。

## B. コーディング規約

* 言語：TypeScript（strict）、モジュール分割（1ファイル1責務）。
* スタイル：ESLint + Prettier 既定。関数は純粋性を優先。副作用は `ui.ts` に集約。
* 命名：動詞は `parse/format/extract/render/load/save` を基本語彙に統一。
* エラー：ユーザー起因/システム起因を明確化しUIに表示メッセージを用意。
* パフォーマンス：Web Worker でOCRを分離（UIスレッドをブロックしない）。
* 依存：最小主義。まずは **Tesseract.js / pdfjs-dist / heic2any / Papa Parse / FileSaver / opencv.js**。
* アクセシビリティ：ボタンは`<button>`、`aria-live="polite"`で進捗告知、フォーカスリング禁止しない。
* **テストフェーズ追加規約**：

  * Qwen2-VL-7B/14B/32B を使用するPythonテストスクリプトを `tests/local_qwen/` に配置。
  * テスト用の領収書は `Input/` `Landing/` フォルダに置く。
  * OCR比較テストをGitHub Actionsで自動実行できるようにする（ローカルランナー対応）。

## C. 禁止事項

* サーバ送信/外部API呼び出し。トラッキングスクリプト導入。
* 未使用の大型UIフレームワーク導入（React等はMVPでは不使用）。
* ライセンス不明の辞書/フォントバンドル。

## D. ブランチ/コミット

* ブランチ：`feat/*`, `fix/*`, `chore/*`, `docs/*`。
* Conventional Commits：`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`。

## E. タスク分割（プロンプト付き）

* （既存のE1〜E8タスクに加え）
* **E2b. Qwen2-VL ローカルテスト**

```
Set up Python virtualenv with vllm or llama.cpp backend.
Download Qwen2-VL-7B,14B,32B weights.
Implement `tests/local_qwen/run_qwen_tests.py` to OCR images in Input/Landing folders and compare results with Tesseract.js output.
Export metrics: precision/recall/F1/time per image. Save CSV report.
```

## F. 受け入れテスト（手動）

* 5枚のJPGと1つのPDF（2ページ）で、結果テーブルが表示され、CSV/NDJSONがダウンロードできる。
* ネットワークタブに外部送信が

---

## 追補：テストフェーズ（ローカル実行 & Qwen2‑VL 連携）

**目的**：本番はVercel上の静的Web（クライアント処理）だが、テストフェーズでは**ローカルPCのみ**で動かし、Qwen2‑VL（7B/14B/32B）のビジョン言語モデルを併用して抽出精度を検証する。

### A. ローカル入出力フォルダ規約

* `./data/Input`：投入（生ファイル：jpg/jpeg/png/heic/pdf）
* `./data/Landing`：前処理済み（傾き補正/二値化）
* `./data/Processed`：成功（処理後に移動）
* `./data/Failed`：失敗（`error.json` 付きで移動）
* `./data/Out`：エクスポート（`receipts.csv` / `receipts.ndjson` / `eval.md`）

### B. エンジン切替（テスト専用）

* `.env.local` に以下を設定（開発のみ／本番で使用しない）：

```
VITE_ENGINE=hybrid   # tesseract | qwen2-vl | hybrid
VITE_QWEN_API=http://localhost:11434/api/generate   # 例: Ollama
VITE_QWEN_API_KIND=ollama   # ollama | openai-compatible(vLLM/LMDeploy)
VITE_QWEN_MODEL=qwen2.5-vl:7b  # 7b/14b/32b を切替
```

* UIの開発ビルドでエンジンを選択可能（本番ビルドでは `tesseract` のみ有効化）。

### C. Qwen2‑VL 起動手順（どちらか）

**Option 1: Ollama（簡便）**

```
ollama pull qwen2.5-vl:7b   # または :14b / :32b
ollama run  qwen2.5-vl:7b   # 11434でHTTP稼働
```

**Option 2: vLLM / LMDeploy（高性能・OpenAI互換）**

```
docker run --gpus all -p 8000:8000 \
  -e VLLM_WORKER_USE_VISION_MODEL=true \
  vllm/vllm:latest \
  --model Qwen/Qwen2-VL-7B-Instruct --served-model-name qwen2-vl
# API: http://localhost:8000/v1/chat/completions
```

### D. Qwen2‑VL へのプロンプト設計（厳格JSON抽出）

* **system**：

```
You are an information extraction model for receipts. Output only compact JSON with this schema:
{"date":"YYYY-MM-DD","merchant_name":"string|null","total_amount":number|null,"tax_amount":number|null,"currency":"JPY","confidence":0..1}
If uncertain, return null fields and lower confidence.
```

* **user（例）**：

```
<image>
OCR_TEXT:
{{ocr_text}}
Rules: prefer totals near ["合計","TOTAL","お買上げ合計"]. Convert era dates (令和/平成) to Gregorian YYYY-MM-DD. Currency default JPY.
Return JSON only, no prose.
```

* **ハイブリッド戦略**：

  1. まず Tesseract.js + 正規表現で抽出。
  2. `date/merchant/total` のいずれかが欠落・低信頼時のみ Qwen2‑VL で**再推定**→マージ。

### E. ローカル一括処理スクリプト（追加）

* 目的：指定フォルダに入れたファイルを**自動バッチ処理**。
* 位置：`scripts/local-batch.ts`（Node/TypeScript, ts-node）
* 動作：

  * `./data/Input` を監視（または `--once` で単発実行）。
  * 前処理（deskew/binarize）、Tesseract.jsでOCR、正規表現抽出。
  * 必要に応じ Qwen2‑VL API で補完（`VITE_ENGINE`に従う）。
  * `./data/Out/receipts.csv` と `./data/Out/receipts.ndjson` を更新（追記安全）。
  * 成功は `Processed/`、失敗は `Failed/`（`error.json`）へ移動。

### F. 追加ディレクトリ/ファイル（リポジトリ）

```
server-adapters/
  qwen2vl.ts        # Qwen2‑VL HTTPクライアント（Ollama / OpenAI互換両対応）
scripts/
  local-batch.ts    # テスト用フォルダバッチ
.env.local.example   # VITE_ENGINEほか
```

### G. 受け入れ基準（テストフェーズ）

* `./data/Input` に5枚のJPGと1つのPDF（2ページ）を入れると、60秒以内に `./data/Out/receipts.csv` が生成される。
* `VITE_ENGINE=hybrid` で、Tesseract単独より `merchant_name` の充足率が上がる（小サンプルで可）。
* ネットワーク送信は `localhost` のQwen2‑VL以外に発生しない。

### H. Agents.md 追補タスク

* **E9**：`scripts/local-batch.ts` を実装（フォルダ監視・一括処理・失敗理由記録）。
* **E10**：`server-adapters/qwen2vl.ts` を実装（タイムアウト/リトライ、厳格JSONパース、スキーマ検証）。
* **E11**：`scripts/eval.ts` で Tesseract単独 vs Hybrid の精度/速度比較レポート（`./data/Out/eval.md`）。


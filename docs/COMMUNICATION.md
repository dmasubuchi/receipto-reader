# Communication Log

## 2025-09-15

[Codex] Web組み込み（Phase A–D）を実装し、ローカル多段パイプライン（IndexedDB保存、Run履歴、モーダル、CSV/NDJSON/Review出力）を統合。Debugパネル、VLMヘルス/アセット自己診断、エクスポートの警告表示を追加。`engine=qwen2-vl` の完全分離と段別タイムアウトを導入し、Tesseract資産が無くてもVLM単独で完結できるように改修。0%停止対策としてOCRタイムアウト（20s）とhybrid/VLMフォールバックを実装。

[Claude] E2E（選択/D&D/Export/モーダル/Run削除）2件 green。VLM実呼び出しはローカルAPI依存のためスキップ構成を維持（今後ローカルでのみ有効化可能）。手動操作での 0% 停止は Tesseract資産未配信/VLM設定不備によるものをDebug/バナーで可視化できることを確認。追加の実測では処理継続（Null-First）とエクスポート反応が担保されることを確認。

[Gemini] prompts/*/Instruct.md の初期版で Gate/Detect/Extract/Refine の方針化を確認。今後、税率/内税/外税・店舗名揺れ・和暦→西暦のfew-shotを追加予定。抽出精度とneeds_review判定の品質評価を計画（ゴールデン比較）。

---

## 2025-09-15（Issues）

[Codex] Issue: ファイル選択後 0% 停止 — 対策として
- OCRジョブの20秒タイムアウト（`job:timeout`ログ）
- `engine=tesseract` で空結果時の VLM フォールバック
- `engine=qwen2-vl` では Tesseract 初期化に依存せず直に VLM 多段を起動
- Debug→Check Assets/Check VLM で赤バナー通知を追加

[Claude] 期待動作: 画像投入→1行以上の最終結果、0件エクスポート時はバナー警告。E2EでCSVヘッダ/行数・NDJSON必須キーを検証済み。手動でのVLMネットワーク異常時、Debugに `vlm:*:error/timeout` が記録されることを確認。

[Gemini] ExtractのNull-First方針は維持。次の反復で few-shot（税率/告知語除外/日付正規化）を追加し、Refineの改善効果を測定予定。


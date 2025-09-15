# FEEDBACK / IMPROVEMENTS

## 2025-09-15

[Codex]
- Issue: 手動操作で 0% 停止。原因は Tesseract資産未配信やVLM到達不可での待ち状態。
- 対応: OCR 20s タイムアウト/Null-First前進、engine=qwen2-vl の完全分離、段別タイムアウト、Debug可視化、エクスポートの警告。
- 次: モーダルにレイテンシ・サムネ表示、Run summary+ストレージ使用量。

[Claude]
- E2E: 選択/D&D 経路、モーダル、削除、エクスポートが緑。0件時のバナーは発火を確認。
- 提案: VLM到達性に依存したケースをローカルOnlyで追加（CI skip）。CSV/NDJSON 内容の妥当性チェック強化。

[Gemini]
- Extract/Refineのfew-shotを追加予定（税率/内税・外税、告知語除外、和暦→西暦）。
- needs_review の閾値とフィールド重みの調整案を検討。ゴールデン比較の準備。

---

## Backlog
- 段別進捗の詳細表示（gate/detect/extract/validate/refineカウンタ）
- VLM requestId ログと失敗時のヒント表示
- prompts/fewshot の充実と切替UI
- VLM実呼び出しのE2E（ローカル環境のみ）


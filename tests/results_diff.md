# 旧方式 vs 新パイプライン 結果比較レポート（改良後）

## 概要
- 対象ファイル数（共通）: 7 / 旧:7 新:7
- 差分のあるレコード: 7)
- 旧のみ: 0 件, 新のみ: 0 件

## 主な相違点（フィールド別）
- merchant_name: 1 件で相違
- tax_amount: 2 件で相違
- confidence→overall: 7 件で相違

## 代表例（最大5件）
- source_path: /Users/matthew/Documents/GitHub/vs-code-active/receipto-reader/tests/local_data/input-imagefile/IMG_0693 3.JPG
  - tax_amount: 旧=132.0, 新=None
  - confidence→overall: 旧=None, 新=None
- source_path: /Users/matthew/Documents/GitHub/vs-code-active/receipto-reader/tests/local_data/input-imagefile/IMG_0694 3.JPG
  - confidence→overall: 旧=None, 新=None
- source_path: /Users/matthew/Documents/GitHub/vs-code-active/receipto-reader/tests/local_data/input-imagefile/IMG_0695 3.JPG
  - confidence→overall: 旧=None, 新=None
- source_path: /Users/matthew/Documents/GitHub/vs-code-active/receipto-reader/tests/local_data/input-imagefile/IMG_0696 3.JPG
  - confidence→overall: 旧=None, 新=None
- source_path: /Users/matthew/Documents/GitHub/vs-code-active/receipto-reader/tests/local_data/input-imagefile/IMG_0697 3.JPG
  - merchant_name: 旧=ホテル店, 新=シズオカホテル店
  - tax_amount: 旧=840.0, 新=489.0
  - confidence→overall: 旧=None, 新=None

## 備考
- プロンプト強化により tax_amount の曖昧ケースは null を優先。
- refine の対象に tax_amount を追加。必要時に部分再問い合わせで改善可能。
- 中間成果物により差分理由の追跡（extract/validate/refine）が容易。
# Receipto Reader Web

ローカル環境で動作するレシート解析ツール。画像やPDF形式のレシートをブラウザにドラッグ＆ドロップするだけで、OCR（光学的文字認識）を実行し、店舗名、日付、合計金額などの情報を抽出して表示します。

## 主な機能

- **ブラウザ完結の処理**: ファイルはサーバーにアップロードされず、すべてローカルのブラウザ上で処理されるため、プライバシーが保護されます。
- **多彩なファイル形式に対応**: JPG, PNG, HEIC, PDFなど、さまざまな形式のレシートファイルを読み込めます。
- **データ抽出**: レシートから以下の情報を抽出し、表形式で表示します。
  - 購入日 (date)
  - 店舗名 (merchant)
  - 合計金額 (合計)
  - 税込/税抜金額など
- **複数エンジンのサポート**: OCR処理エンジンを `tesseract.js` や `qwen2-vl` などから選択できます。
- **データエクスポート**: 抽出したデータをCSVやNDJSON形式でエクスポートする機能。

## 技術スタック

- **フロントエンド**: TypeScript, Vite
- **OCR**: [tesseract.js](https://github.com/naptha/tesseract.js)
- **PDF処理**: [pdf.js](https://github.com/mozilla/pdf.js)
- **HEICサポート**: [heic2any](https://github.com/alexcorvi/heic2any)
- **CSVパーサー**: [Papa Parse](https://www.papaparse.com/)
- **テスト**: Playwright

## セットアップと実行方法

1.  **リポジトリをクローン:**
    ```bash
    git clone <repository-url>
    cd receipto-reader
    ```

2.  **依存関係をインストール:**
    ```bash
    npm install
    ```

3.  **開発サーバーを起動:**
    ```bash
    npm run dev
    ```
    実行後、ターミナルに表示されるURL（通常は `http://localhost:5173`）にブラウザでアクセスします。

## 利用可能なスクリプト

- `npm run dev`: 開発サーバーを起動します。
- `npm run build`: 本番用にプロジェクトをビルドします。
- `npm run preview`: ビルドされた成果物をプレビューします。
- `npm run lint`: ESLintを実行してコードを静的解析します。
- `npm run format`: Prettierを実行してコードをフォーマットします。
- `npm run typecheck`: TypeScriptの型チェックを実行します。

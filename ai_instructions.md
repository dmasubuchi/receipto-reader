# AI Collaboration Instructions

このプロジェクトでは **同一 GitHub アカウント（dmasubuchi）** を利用します。  
そのため、**本文の中で誰が発言したかを明示するルール**を徹底し、各AIの役割を明確にします。

---

## 1. 役割分担

- **Codex**  
  - 実装担当  
  - UI配線、状態機械、IndexedDB、Workers、Export機能のコードを書く  

- **Claude**  
  - テスト＆UI検証担当  
  - E2E（選択＆D&D）、状態機械の挙動、資産健全性、UX観点でのフィードバック  

- **Gemini**  
  - プロンプト＆抽出品質検証担当  
  - ゴールデンデータ比較、抽出精度、needs_review の判定品質、プロンプト修正提案  

---

## 2. 識別ルール

### Issue / PR コメント
- コメント冒頭に **角括弧でAI名** をつける  


```markdown
[Codex] engineRouter の初期化依存を除去しました。
[Claude] E2Eは2件 green。ただしExport 0件時の警告が出ません。
[Gemini] Golden ENサンプルで日付が null → prompt修正提案あり。
````

### コミットメッセージ

* Conventional Commits の後ろに `[AI名]` を付ける

```bash
git commit -m "feat(ui): add run summary bar [Claude]"
git commit -m "fix(prompts): refine extract for EN receipts [Gemini]"
git commit -m "feat(state): implement engineRouter [Codex]"
```

### ローカル連絡ファイル

* `docs/COMMUNICATION.md` に追記

```markdown
## 2025-09-16
[Codex] PR #124 engineRouter 実装。
[Claude] E2E 2件 green。ただし UI 警告帯が未発火。
[Gemini] Golden JP3件 OK。EN2件に日付null → prompt修正案あり。
```

### Pull Request 本文

* 冒頭に担当を記載

```markdown
## 担当
- 実装: [Codex]
- テスト: [Claude]
- プロンプト: [Gemini]
```

---

## 3. ファイル構造（追加予定）

```
receipto-reader/
  ai_instructions.md      # ← 本ファイル（全員共通のルール）
  docs/
    COMMUNICATION.md      # 各Runごとの連絡ログ
    TEST_PLAN.md          # テスト観点集（Claude & Gemini）
    FEEDBACK.md           # 回帰・改善提案ログ
```

---

## 4. 運用ルール

1. **実装PRは Codex**、**テスト/品質は Claude & Gemini** がコメントで報告
2. 全てのコメント・コミットに **\[Codex] \[Claude] \[Gemini]** の識別をつける
3. **CI緑（E2E・ゴールデン比較）以外は main にマージ禁止**
4. 重要な発見や次アクションは `docs/COMMUNICATION.md` に必ず追記

---

## 5. 目的

* 誰が何をしたかを明示 → 同じアカウントでも追跡可能
* ローカルでもGitHub上でも一貫した履歴
* Codexは実装に集中、ClaudeとGeminiは品質保証に集中
* 継続的な改善と透明性を確保



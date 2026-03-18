# GEHENNA CODEX — Claude 作業指示書

## ⚡ セッション開始時に必ず読むこと

新しいセッションを開始したら、最初に以下のメモリファイルを全て読むこと:

```
~/.claude/projects/-Users-chiba-Develop-grimoire/memory/project_gehenna.md
~/.claude/projects/-Users-chiba-Develop-grimoire/memory/design_language.md
~/.claude/projects/-Users-chiba-Develop-grimoire/memory/technical_lessons.md
~/.claude/projects/-Users-chiba-Develop-grimoire/memory/user_workflow.md
```

---

## プロジェクト概要

ブラッドボーン的ゴシックホラーの世界観を持つ Web 作品。
**GEHENNA CODEX** — 異端の学者が編んだ禁断の文書庫。
教会が封印した獣の記録、大いなる者の断片、狩人たちの遺言が収められている。

---

## 技術スタック

| 役割 | ツール |
|------|--------|
| ビルド / HMR | Vite v6 (vanilla HTML/CSS/JS) |
| フォント | Cinzel Decorative · UnifrakturMaguntia · EB Garamond |
| ホスティング | AWS Amplify (予定) |

---

## デザイン原則（必読）

### カラー
- 背景: `#0d0608`（腐肉の黒）
- プライマリ: `#8b1a1a`（乾いた血）
- アクセント: `#c9a84c`（燃えさし金 / 蝋燭）
- テキスト: `#e8dcc8`（羊皮紙白）
- 啓示: `#5c1a6e`（瘴気の紫）

### 光の質
ネオンではなく**蝋燭の揺らぎ**。`box-shadow` は暖色にじみ。
例: `0 0 12px rgba(201,168,76,0.4), 0 0 40px rgba(139,26,26,0.3)`

### 形状
直線カットでなく**曲線・アーチ・唐草装飾**。
GHOST.NET の斜めクリップパスは使わない。

### アニメーション速度
GHOST.NET より全体的に**遅く・有機的に**。恐怖は急がない。

---

## 実装前に必ず言語化

コードを書く前に、デザイン方針・演出・世界観解釈を箇条書きでまとめること。

---

## Git / GitHub 運用

| ブランチ | 用途 |
|---|---|
| `main` | 安定版。直接コミット禁止 |
| `feature/機能名` | 機能追加 |
| `docs/YYYY-MM-DD` | ドキュメント更新 |

- マージは必ず人間が確認・実行
- 作業のたびに `docs/logs/YYYY-MM-DD-タイトル.md` を作成

---

## 開発フロー

```bash
npm install
npm run dev      # http://localhost:5173
npm run build
npm run preview
```

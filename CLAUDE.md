# インタビュー・コーディングエディタ（画面の名前は「分析ノート」）

質的研究（テーマ分析）のための、1人で使う道具。React 18 + Vite 5 + TypeScript。ビルドすると `dist/index.html` 1枚になり、`local/server.py`（Python 標準ライブラリだけ、ポート 8771）が配る。

利用者は、実データを入れたツールを使いながら、小さな修正を次々に頼む。頼まれたら、実装 → テスト → 配置 → ローカルにコミット → 日本語で報告、の順に進める。

これまでの経緯は、配置先フォルダの `引き継ぎメモ.md` にある（個人情報は入っていない）。最初に読むこと。

## 守ること（利用者が決めたこと）

- **このリポジトリは公開。研究の中身を入れない。** 書き起こし、`coding.json`、参加者や聞き手の名前、所属、Drive のフォルダ名やパス、メールアドレス、コードブックの中身をソース・README・コミットメッセージに書かない。`.gitignore` と `.githooks/pre-commit` が止めるが、頼りきらない。API キーもコードや書き出しに入れない。
- **研究データは、頼まれたとき以外は読まない。** 書き起こしや `data/coding.json` の中身を見る必要が出たら、先に利用者に確かめる。読んだ内容や個人情報をメモリや一時ファイルに残さない。外部のモデルや外部サービスに渡さない。修正の確認は、作りもののデータでする（下の「確かめ方」）。
- **参加者は番号（P01 など）で呼ぶ。** P は Participant。聞き手は「聞き手」。
- **書き起こしの原本は書き換えない。** サーバーにも原本へ書く道はない。本文の直しやブロックの結合・分割は、ツールの中だけの表示として持つ（`Utterance.source_text` / `join` / `piece`）。
- **公開ページ（GitHub Pages）は使わない。** `scripts/deploy.sh` は実行しない。更新するのはローカル版だけ。
- **配置先の `data/` には触らない。** 正本は配置先の `data/coding.json`、控えは `data/backup/`。データを直接直すよう頼まれたときは、先に控えを取る。ツールが起動中（`data/.lock.*` がある）なら、ファイルを直接書かず、サーバーの `/api/data` を通す（`X-Coding-Tool: 1` ヘッダーと `expected` に今の version）。

## 配置

```
sh scripts/deploy-local.sh
```

テスト → ビルド → コピーまで行う。配置先は、リポジトリ直下の `.local-deploy-path`（git 管理外）に1行で書く。配置先は Google Drive の共有フォルダで、書き起こし（`文字起こし確定版/`）と音声（`m4a/`）が隣にある。

報告では、タブの再読み込みだけで済むのか、黒い画面（`起動.command` / `起動.bat`）の起動し直しが要るのかを伝える。起動し直しが要るのは `server.py` を変えたときだけ。

## このマシンで最初にやること

- Node.js、Git、Python 3 を入れる。`npm install`。
- `git config core.hooksPath .githooks`
- `.local-deploy-path` を作り、このマシンでの配置先フォルダのパスを書く（利用者に聞く）。
- Windows では、配置のスクリプトを Git Bash から動かす。ツール自体は、利用者が Windows で `起動.bat` から何度も使っている。Windows でまだ試していないのは、ビルドと配置（`npm install`、`sh scripts/deploy-local.sh`）だけ。

## 確かめ方

- `npx tsc --noEmit`、`npm test`（vitest）、`npm run build`。
- 画面の確認は、作りもののデータを入れた使い捨てのフォルダでする。`分析ツール/`（`index.html`、`server.py`、`data/`）と、隣に `文字起こし確定版/`（例：`20260101_山田さんインタビュー.txt`）を一時フォルダに作り、`python server.py --no-browser` で起動する。`.claude/launch.json` は git 管理外なので、マシンごとに作る。
- ページの中では `window.__store` が使える。
- ブラウザ操作ツールの擬似的なドラッグでは、HTML5 のドラッグ＆ドロップは始まらない。コードやグループのドラッグは、本物のマウスではまだ確かめていない。

## 作り

- `src/store.ts`：書き換えない Doc を `apply` / `batch` で更新する。元に戻す履歴は 200 件まで。
- `src/lib/serversync.ts`：ファイルが正本。1秒まとめて保存、5秒ごとに確認、食い違いの処理あり。
- `src/lib/display.ts`：見た目の設定（localStorage）と、選択中の範囲。
- `src/lib/parse.ts` の `groupConsecutive`：同じ話者の続きを1ブロックにまとめる。`join` に従い、非表示と表示は混ぜない。
- `src/types.ts`：型と、区分・グループの色・番号（`nextParticipantCode`）の補助。
- 画面は `src/components/`。書き起こし（`TranscriptView`、`CodePicker`、`CodebookPanel`）、コードの整理（`CodebookView`、`AnalysisView`）、テーマ（`ThemesView`、`ThemeMap`）、表（`MatrixView`）、設定（`SettingsView`）。

## 言葉

- 利用者の言う「ジャンル」「カテゴリ」は、コードの**グループ**（`Code.group`、`settings.groups`）。
- 「区分」は語り手の分類（ビギナー／ベテラン、`Interview.category`）。
- 「黒い画面」は、サーバーを動かしているターミナルの窓。

## 手を付けていないもの（頼まれたらやる）

- 「未」「確定」の言い回しを中立にする。
- コードの詳細を、フォーカスが外れたときに保存する。
- マップの保存分にメモや矢印を持たせる。
- 本文の最大幅を狭める。
- テーマどうしの境界の比較（テーマが複数できてから）。

## コミット

日本語で、何をしたかを1行で。push は、利用者に頼まれたときだけ。

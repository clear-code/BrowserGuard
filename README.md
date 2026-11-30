# Chronos BrowserGuard

Microsoft Edge 向けのブラウザー拡張機能と、それと通信するネイティブメッセージングホスト、
および両者をまとめて配布するインストーラーです。

| ディレクトリ | 内容 |
| --- | --- |
| `BrowserGuard/` | ネイティブメッセージングホスト (C# / .NET 8) |
| `BrowserGuard.Tests/` | ホストの単体テスト (xUnit) |
| `webextensions/edge/` | Edge 拡張機能 (Manifest V3) |
| `Resources/` | インストーラーが配置する設定ファイルとマニフェスト |
| `BrowserGuard.iss` | Inno Setup のインストーラー定義 |

## ライセンス

[Mozilla Public License, v. 2.0](LICENSE) で提供します。

各ソースファイルの先頭には MPL 2.0 の Exhibit A に沿った告知を記載しています。
新しいファイルを追加する場合も、同じ告知を付けてください。

```
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
```

設定ファイルやマニフェストなど、コメントを書けない形式のファイルには付けていません。
MPL 2.0 の Exhibit A が認めるとおり、ルートの `LICENSE` がそれらを兼ねます。

インストーラーは `LICENSE` をインストール先へ配置します
(同意画面は表示しません。MPL 2.0 は受諾の操作を求めていないためです)。

## 必要なもの

| ツール | 用途 | 備考 |
| --- | --- | --- |
| .NET SDK 8 以降 | ホストのビルド | プロジェクトの対象は `net8.0` |
| Node.js 20 以降 | 拡張機能の lint とパッケージング | |
| Microsoft Edge | crx の署名・パッケージング | `msedge.exe --pack-extension` を使用 |
| Inno Setup 6 | インストーラーのコンパイル | `ISCC.exe` |
| WiX Toolset | MSI パッケージのビルド | NuGet から自動で復元されるため、個別のインストールは不要 |

## 署名鍵の配置

**リリースビルドの前に、所定の署名鍵を `webextensions\pem\edge.pem` に配置してください。**

この鍵から拡張機能 ID が決まります。鍵が違うと ID も変わり、[BrowserGuard.iss](BrowserGuard.iss)と
[Resources/manifest.xml](Resources/manifest.xml) に記載された ID と一致しなくなるため、インストーラーのポリシー登録が機能しません。

鍵はリポジトリに含ていないため、組織で管理しているものを都度配置してください。
配置されていない場合、ルートの `make.bat` は何もせずエラー終了します。

## 一括ビルド

リポジトリのルートで実行します。

```bash
make.bat
```

以下を順に行います。途中で失敗した場合はそこで停止します。

1. ネイティブメッセージングホストの publish
2. 拡張機能の lint と zip 作成
3. crx の署名・作成
4. インストーラーのコンパイル
5. MSI パッケージのビルド

### 生成物

| パス | 内容 |
| --- | --- |
| `SetupOutput\ChronosBrowserGuardSetup-<バージョン>.exe` | インストーラー |
| `SetupOutput\msi\ja\ChronosBrowserGuardSetup-<バージョン>.msi` | MSI パッケージ (日本語) |
| `BrowserGuard\bin\Release\net8.0\publish\win-x64\` | ホスト (自己完結型 / win-x64) |
| `webextensions\BrowserGuardEdge.zip` | 拡張機能 (製品版) |
| `webextensions\BrowserGuardEdgeDev.zip` | 拡張機能 (開発版・名称が異なる) |
| `webextensions\BrowserGuardEdge.crx` | 署名済み拡張機能 (インストーラーに同梱) |
| `webextensions\edge\dev\` | 開発版の未パッケージ版 |

## 個別のビルド

### ネイティブメッセージングホスト

```bash
dotnet publish BrowserGuard\BrowserGuard.csproj -p:PublishProfile=FolderProfile
```

出力先は `BrowserGuard\bin\Release\net8.0\publish\win-x64\` です。
このパスは [BrowserGuard.iss](BrowserGuard.iss) の `[Files]` が参照しているため、変更する場合は両方を合わせてください。

### 拡張機能

`webextensions` ディレクトリで実行します。

```bash
make.bat help
```

| ターゲット | 内容 |
| --- | --- |
| `all` (既定) | `deps` → `lint` → `test` → `clean` → パッケージ作成 |
| `deps` | `npm install` (未インストール時のみ) |
| `lint` | ESLint と JSON の構文チェック |
| `test` | 単体テスト (`node --test`) |
| `format` | ESLint `--fix` |
| `clean` | 生成物の削除 |
| `package` | lint を行わずパッケージのみ作成 |
| `crx` | crx の作成 |

`crx` は `pem\edge.pem` があればそれで署名し、拡張機能 ID が固定されます。
無い場合は Edge が使い捨ての鍵を生成するため、ID がビルドごとに変わります
(警告は出ますが処理は続行します。動作確認用の挙動です)。

開発中に Edge へ読み込む場合は、`edge\dev\` を「パッケージ化されていない拡張機能を読み込む」で指定してください。

### インストーラー

```bash
"C:\Program Files (x86)\Inno Setup 6\ISCC.exe" BrowserGuard.iss
```

crx と zip を先に作っておく必要があります。

### MSI パッケージ

```bash
dotnet build BrowserGuardMsiSetup\BrowserGuardSetup.sln -c Release -p:Platform=x64
```

MSI はインストーラーの exe を同梱して実行する形式のため、
`SetupOutput\ChronosBrowserGuardSetup-<バージョン>.exe` を先に作っておく必要があります。

出力先は `BrowserGuardMsiSetup\bin\x64\Release\<カルチャ>\` です。
`make.bat` はこのうち日本語版を `SetupOutput\msi\ja\` に配置します。
英語版 (`en-US`) も同時に生成されますが、既定では配置されません。

## テスト

```bash
dotnet test BrowserGuard.Tests\BrowserGuard.Tests.csproj
```

拡張機能側の単体テストは `webextensions\test\` にあります。

```bash
cd webextensions && make.bat test
```

Node 標準のテストランナー (`node --test`) を使うため、追加の依存はありません。
`make.bat all` からも実行されます。

ブラウザーの API に触れない部分だけを対象にしています。たとえば
[upload-guard.js](webextensions/edge/upload-guard.js) は `init()` から設定適用を
`applyConfig()` に切り出してあるので、ブラウザーなしで判定ロジックを検証できます。

### 仮の ID で Edge に登録して動作を確認する

リリース用の署名鍵を使わずに、拡張機能とネイティブメッセージングホストの動作を
実機で確認するためのスクリプトです。

```powershell
.\tools\install-test-extension.ps1
```

以下を行います。

1. 初回実行時にテスト用の署名鍵を生成 (**製品版とは異なる拡張機能 ID** になります)
2. 開発版を crx にパッケージングし、更新マニフェストを生成
3. `ExtensionSettings` に登録
4. ネイティブメッセージングホストを `-c Debug` でビルド
5. `bin\Debug\net8.0\BrowserGuard.exe` を指すホストマニフェストを生成して登録
6. テスト用の設定ファイルを生成し、ホストがそれを読むよう登録

HKLM を書き換えるため、**管理者権限の PowerShell** で実行してください。

#### 変更を Edge に反映させる

強制インストールされた拡張機能は、**Edge が更新チェックを実行したときにだけ**新しいビルドに入れ替わります。
Edge は起動直後ではなく数分後にチェックし、以降は数時間おきになるため、
再起動しただけでは古いビルドが動き続けることがあります。

すぐに反映させるには次の操作を行います。

1. `edge://extensions` を開く
2. 「開発者モード」をオンにする
3. 「更新」を押す

反映されたかどうかは、`edge://extensions` に表示されるバージョンで判断できます。
スクリプトは実行するたびに `1.0.<日数>.<分>` 形式の新しいバージョンを埋め込むため、
最後に出力されたバージョンと一致していれば新しいビルドが動いています。
`1.0.0` のままであれば古いビルドのままです。

| コマンド | 内容 |
| --- | --- |
| `install-test-extension.ps1` | ビルドと登録 |
| `install-test-extension.ps1 -RestartEdge` | 登録後に Edge を再起動する |
| `install-test-extension.ps1 -WhatIf` | レジストリを変更せずに内容を確認 |
| `install-test-extension.ps1 -Uninstall` | 登録を解除し、元のレジストリ値に戻す |
| `install-test-extension.ps1 -Uninstall -Purge` | 生成物とテスト鍵も削除 (次回は別の ID になります) |

`-RestartEdge` は Edge のプロセスを終了して起動し直すだけで、プロファイルには触れません。
未保存の作業は失われます。`-Uninstall` と組み合わせることもできます。

`-Purge` を使うと拡張機能 ID が変わります。`edge://extensions` や `edge://policy` で
確認する際は、スクリプトが出力した ID と一致しているか注意してください。

生成物は `.testinstall\` に置かれます (git 管理外)。
`-WhatIf` はレジストリ変更のみを抑止し、crx などの生成は実際に行います。

#### ネイティブメッセージングホストのデバッグ

ホストマニフェストの `path` が `bin\Debug\net8.0\BrowserGuard.exe` を指すため、
ホストを修正したら再ビルドするだけで反映されます。スクリプトの再実行は不要です。

```bash
dotnet build BrowserGuard\BrowserGuard.csproj -c Debug
```

Edge はメッセージのたびにホストを起動するため、再ビルド後の最初のメッセージから
新しいバイナリが使われます。動作は `%LOCALAPPDATA%\Chronos\BrowserGuard\InternalLog\BrowserGuard.log` で確認できます。

有効にする機能は `.testinstall\BrowserGuard.json` を編集して切り替えます。

#### 既存の登録の扱い

ネイティブメッセージングホストの登録名は 1 つしかないため、
**製品版がインストール済みの場合はその登録を置き換えます**。
置き換える前の値は `.testinstall\registry-backup.json` に保存し、
`-Uninstall` で元に戻します (設定ファイルのパスも同様)。

ホストマニフェストの `allowed_origins` にはテスト用と製品版の両方の拡張機能 ID を
書き込むため、製品版の拡張機能も引き続きホストと通信できます。

`ExtensionSettings` は全拡張機能をひとつの JSON 値で表すため、
既存の内容を読み込んでこの拡張機能のメンバーだけを追加・更新します。
他の拡張機能の設定には触れません。

## インストーラーの動作

### 拡張機能の強制インストール

インストーラーは crx と更新マニフェストを `{app}\BrowserGuardExtension` に配置します。
配置するだけでは Edge は拡張機能をインストールしないため、
Edge のポリシー `ExtensionSettings` への登録が別途必要です。

タスク選択画面のチェックボックスでこの登録を行えますが、**既定はオフ**です。
グループポリシーで管理する運用を標準とし、レジストリの直接書き込みは
明示的に選択した場合のみ行うためです。

チェックを入れた場合、以下に登録します。

```
HKLM\SOFTWARE\Policies\Microsoft\Edge
  ExtensionSettings (REG_SZ) =
    {"<拡張機能ID>":{"installation_mode":"force_installed",
     "update_url":"file:///<インストール先>/BrowserGuardExtension/manifest.xml",
     "override_update_url":true}}
```

`override_update_url` が必要な理由は、`ExtensionInstallForcelist` の update_url が
初回インストールにしか使われず、更新時には拡張機能自身の `manifest.json` の
`update_url` が参照されるためです。自己ホストのビルドにはそれが無いため、
`ExtensionSettings` でこの URL を更新時にも使わせています。

`ExtensionSettings` は全拡張機能をひとつの JSON 値で表すため、
既存の内容を読み込んでこの拡張機能のメンバーだけを追加・削除します。
他の拡張機能の設定は保持し、空になった場合のみ値ごと削除します。
JSON の操作は `BrowserGuard.exe policy` サブコマンドが行います
([PolicyCommand.cs](BrowserGuard/PolicyCommand.cs))。

アンインストール時は、このインストーラーが登録した場合にのみ削除します
(手動設定やグループポリシー由来のエントリは残します)。

グループポリシーで同じポリシーが構成されている環境では、
`gpupdate` のたびにグループポリシー側の設定で上書きされます。
実際に適用されている設定は `edge://policy` で確認してください
(`gpedit.msc` はグループポリシーが配信した内容のみを表示するため、
レジストリに直接書き込んだ内容は表示されません)。

### サイレントインストール

```bash
SetupOutput\ChronosBrowserGuardSetup-<バージョン>.exe /VERYSILENT
```

この場合もポリシー登録は行われません。登録するには明示的に指定します。

```bash
SetupOutput\ChronosBrowserGuardSetup-<バージョン>.exe /VERYSILENT /TASKS="extensionpolicy"
```

### 設定ファイル

インストーラーは [Resources/BrowserGuard.json](Resources/BrowserGuard.json) を `{app}\BrowserGuard.json` に配置します。
`onlyifdoesntexist` 指定のため、既に存在する場合は上書きしません (アップグレード時に設定が保持されます)。

各機能の有効・無効はこのファイルで切り替えます。初期状態ではすべて無効です。

### 監査ログの機密情報の保護 (`NetLogger.Masking`)

監査ログの機密情報は、ファイルへの保存、収集サーバーへの送信、未送信分の保管の**前**に`***` へ置き換えます。

置き換えの規則は 3 つのグループに分かれ、どれを適用するかを `Level` で決めます。
`Full` はすべてのグループを、`Light` は秘密情報だけを置き換えます。

| グループ | 置き換えるもの | `Full` (既定) | `Light` |
| --- | --- | --- | --- |
| 秘密情報 | パスワードやトークンなど、認証に使う値 | ○ | ○ |
| 標準の規則 | カード番号、マイナンバー、メールアドレス、電話番号 | ○ (`UseStandardRules` が `false` なら ×) | × |
| 独自の規則 | `Rules` に書いたもの | ○ | × |

秘密情報として置き換えるのは、次の値です (大文字小文字は区別しません)。

| 形式 | 対象 |
| --- | --- |
| `名前=値`、`名前:値` | 名前が `password`、`passwd`、`pwd`、`pass`、`secret`、`token`、`api_key`、`access_key`、`client_secret` で終わるもの (`_` は `-` でも、なしでもよい)。`access_token=` のほか、`compass=` のような無関係な名前も対象になる |
| `--名前 値`、`-名前 値` | 名前が `token`、`password`、`passwd`、`pwd`、`secret`、`api_key`、`access_key`、`client_secret`、`auth` のもの (`_` は同上) |
| 認証ヘッダー | `Authorization: 値`、`Bearer 値` (`Bearer` だけの場合は値が 8 文字以上のとき) |
| URL の認証情報 | `://user:値@` の値 |

設定例:

```json
"Masking": {
  "Level": "Full",
  "UseStandardRules": true,
  "Rules": [
    { "Pattern": "regex:EX-[0-9]{6}" },
    { "Pattern": "regex:(?<=[?&](code|sig)=)[^&#]+" },
    { "Pattern": "*社外秘*", "Scope": "Whole" }
  ]
}
```

| キー | 内容 |
| --- | --- |
| `Level` | `Full` (既定) か `Light`。不正な値は `Full` として扱う |
| `UseStandardRules` | 標準の規則を使うか。既定は `true` |
| `Rules` | 独自の規則。`Pattern` はワイルドカード (`*`、`?`) か `regex:<正規表現>` (大文字小文字は区別しない)。`Scope` は `Part` (既定) か、ワイルドカードのときだけ使える `Whole` (全体が一致したら全体を置き換える) |

- 対象は `operation`、`timestamp` と、ホストが付ける `host`、`user`、`user_displayName`、`session` を除くすべての文字列です。
  UploadFileBridge が診断ログ (`BrowserGuard.log`) に書くファイル名と URL にも適用します。
- `%40` のようにパーセントエンコードされた値も、デコードして検査します。一致した部分だけを特定できない場合は、その文字列全体を置き換えます。
- `Masking` を省略すると `Full` になります。**既存の設定のままバージョンアップした場合も置き換えが始まります。**
- 正規表現が不正な場合や、照合が時間切れになった場合は、記録を漏らさないように文字列全体を `***` にします。
- 8192 文字を超える文字列は切り詰め、末尾を `***` にします。`Level` が `Light` でも同じです。
- `code=` や `sig=` のように名前から秘密と分からない値は置き換えません。必要なら上の例のように規則を追加してください。
- 置き換える前の値は残らないため、元に戻せません。すでに書かれたログと、未送信で保管済みの分 (`NetLogPending.jsonl`) には適用されません。
- UploadFileBridge が保存するファイルの名前と内容には適用されません。

## ドキュメント

| ファイル | 内容 |
| --- | --- |
| [docs/管理者ガイド.md](docs/管理者ガイド.md) | 導入・展開・運用の手順と、設定ファイルおよび監査ログの書式 |
| [docs/連結テスト手順書.md](docs/連結テスト手順書.md) | 拡張機能・ホスト・インストーラーを組み合わせた状態での確認手順 |
| [docs/parameter-sheet.xlsm](docs/parameter-sheet.xlsm) | 設定内容を記録・管理し、設定ファイルを出力するパラメータシート |


## パラメータシート

[docs/parameter-sheet.xlsm](docs/parameter-sheet.xlsm) は設定内容を記録・管理するための Excel ブックです。
機能ごとにシートが分かれており、「エクスポート」シートのボタンを押すと、記入内容から
`BrowserGuard.json` を書き出します (出力先はブックと同じ場所の `BrowserGuard_export\<日時>\`)。
未記入のまま出力すると [Resources/BrowserGuard.json](Resources/BrowserGuard.json) と同じ内容になります。

ブックは [tools/parameter-sheet/](tools/parameter-sheet/) から生成しています。
パラメータを増減する場合は、シートの体裁を組む `make-parameter-sheet.ps1` と、
JSON を組み立てる `ExportConfig.bas` の両方を直してから作り直してください
(xlsm を直接編集しても、次回の生成で失われます)。

```powershell
pwsh -File tools\parameter-sheet\make-parameter-sheet.ps1
pwsh -File tools\parameter-sheet\test-parameter-sheet.ps1
```

生成には Excel と、トラスト センターの
「VBA プロジェクト オブジェクト モデルへのアクセスを信頼する」が必要です。
`test-parameter-sheet.ps1` はブックを読み取り専用で開き、初期状態の出力が
`Resources/BrowserGuard.json` と一致すること、値を入れた場合の JSON とエスケープ、
入力チェックの動作を確認します。

## 補足

`webextensions/Makefile` は Linux 環境向けの旧ビルド定義です。
現在の Windows でのビルド手順には対応しておらず (crx ターゲットが無く、
ESLint 9 で廃止されたオプションを使用しています)、メンテナンスされていません。

`.github/workflows/webextension.yml` は CI 用で、`windows-latest` 上で
拡張機能の lint・zip・crx を作成します。CI では署名鍵を配置しないため、
生成される crx の拡張機能 ID は毎回変わります。動作確認用と位置づけてください。

# Chronos BrowserGuard

Microsoft Edge 向けのブラウザー拡張機能と、それと通信するネイティブメッセージングホストです。

| ディレクトリ | 内容 |
| --- | --- |
| `BrowserGuard/` | ネイティブメッセージングホスト (C# / .NET 8) |
| `BrowserGuard.Tests/` | ホストの単体テスト (xUnit) |
| `webextensions/edge/` | Edge 拡張機能 (Manifest V3) |
| `Resources/` | インストーラーが配置する設定ファイルとマニフェスト |

インストーラーの定義と作成スクリプト、および管理者向けのドキュメントは、
このリポジトリには含まれていません。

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

## 必要なもの

| ツール | 用途 | 備考 |
| --- | --- | --- |
| .NET SDK 8 以降 | ホストのビルド | プロジェクトの対象は `net8.0` |
| Node.js 20 以降 | 拡張機能の lint とパッケージング | |
| Microsoft Edge | crx の署名・パッケージング | `msedge.exe --pack-extension` を使用 |

## 署名鍵の配置

**リリースビルドの前に、所定の署名鍵を `webextensions\pem\edge.pem` に配置してください。**

この鍵から拡張機能 ID が決まります。鍵が違うと ID も変わり、
[Resources/manifest.xml](Resources/manifest.xml) やインストーラーの定義に記載された ID と
一致しなくなるため、インストーラーのポリシー登録が機能しません。

鍵はリポジトリに含めていないため、組織で管理しているものを都度配置してください。

## ビルド

### ネイティブメッセージングホスト

```bash
dotnet publish BrowserGuard\BrowserGuard.csproj -p:PublishProfile=FolderProfile
```

出力先は `BrowserGuard\bin\Release\net8.0\publish\win-x64\` です。
このパスはインストーラーの定義が参照しているため、変更する場合は両方を合わせてください。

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

### 生成物

| パス | 内容 |
| --- | --- |
| `BrowserGuard\bin\Release\net8.0\publish\win-x64\` | ホスト (自己完結型 / win-x64) |
| `webextensions\BrowserGuardEdge.zip` | 拡張機能 (製品版) |
| `webextensions\BrowserGuardEdgeDev.zip` | 拡張機能 (開発版・名称が異なる) |
| `webextensions\BrowserGuardEdge.crx` | 署名済み拡張機能 (インストーラーに同梱) |
| `webextensions\edge\dev\` | 開発版の未パッケージ版 |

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

## 設定ファイル

各機能の有効・無効は `BrowserGuard.json` で切り替えます。
インストーラーが配置する初期状態は [Resources/BrowserGuard.json](Resources/BrowserGuard.json) で、すべての機能が無効です。

Edge のポリシー `ExtensionSettings` の JSON を操作する処理は、
ホストの `BrowserGuard.exe policy` サブコマンドにあります
([PolicyCommand.cs](BrowserGuard/SubCommands/Policy/PolicyCommand.cs))。
インストーラーが拡張機能の強制インストールを登録・解除する際に、これを呼び出します。

### 設定を読み込めないときのアップロード (`UploadGuardOnConfigLoadFailure`)

ホストから設定を取得できないときにアップロードを許可するかどうかは、
`BrowserGuard.json` ではなく拡張機能のポリシーで指定します。
設定を取得できない状況でも読めるよう、ホストを介さない場所に置いています。

| 値 | 動作 |
| --- | --- |
| `Allow` (既定) | 許可する |
| `Block` | ブロックし、管理者への連絡を促すダイアログを出す |

```
HKLM\SOFTWARE\Policies\Microsoft\Edge\3rdparty\extensions\<拡張機能 ID>\policy
    UploadGuardOnConfigLoadFailure (REG_SZ) = Block
```

どちらの場合も、設定の取得は 30 秒以上の間隔で再試行します。
取得できた時点から `UploadGuard` のルールで判定します。
スキーマは [schema.json](webextensions/edge/schema.json) です。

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

## 補足

`.github/workflows/webextension.yml` は CI 用で、`windows-latest` 上で
拡張機能の lint・zip・crx を作成します。CI では署名鍵を配置しないため、
生成される crx の拡張機能 ID は毎回変わります。動作確認用と位置づけてください。

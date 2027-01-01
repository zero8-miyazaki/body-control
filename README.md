# BODY CONTROL

個人用の記録アプリ。画面はGitHub Pages、ログインと記録の保存はSupabaseを使います。

- アプリ本体は暗号化した `private.enc` に入っています。このリポジトリに個人の記録と鍵は置きません。
- `config.js` の公開用キー（`sb_publishable_`）は、ブラウザに渡る前提のキーです。
- `source.enc` は、修正に使う元のファイル一式を同じ鍵で暗号化したものです。

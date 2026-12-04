// 公開用の設定（窓口のアドレスと、ログインの戻り先）。鍵・ID は置かない（ログインの Client ID は窓口の bootstrap から受け取る）。
window.APP_CONFIG = Object.freeze({ gasUrl: 'https://script.google.com/macros/s/AKfycbzGERffYxZMmQ77GSx7tBxeUeMvLtolquHKHxZh9Ua4UPiRGSJoeONCqZbWLNwSgAM/exec', oauthRedirectUri: 'https://acoop-ai.github.io/yakuin-release/', clientId: '', dev: false });

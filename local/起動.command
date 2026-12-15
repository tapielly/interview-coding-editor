#!/bin/sh
cd "$(dirname "$0")" || exit 1

if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; then
    printf '%s\n' 'Python 3.10 以上が必要です。' \
        'https://www.python.org/downloads/macos/ から macOS 用の Python 3 をダウンロードし、' \
        'インストーラを実行してから、もう一度「起動.command」を開いてください。' \
        'Enter キーで終了します。'
    read -r answer
    exit 1
fi

exec python3 server.py

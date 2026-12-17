#!/bin/zsh
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# If another terminal already hosts this lobby, join it instead of splitting the group.
base="http://127.0.0.1:${PORT:-4173}/"
if curl -sSI --noproxy '*' --max-time 1 "$base" | grep -iq '^X-Star-Lobby: 1'; then
  open "$base"
  exit 0
fi
exec node --experimental-strip-types serve.mjs

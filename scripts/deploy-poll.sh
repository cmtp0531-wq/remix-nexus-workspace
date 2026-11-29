#!/bin/sh
# 워크챗 루트 앱만 gh-pages 에 재배포합니다. (vocabuddy/ 등 다른 경로는 건드리지 않음)
set -e
export PATH=/workspace/work/node-v22.14.0-linux-x64/bin:$PATH
MSG="${1:-워크챗 재배포}"
cd /workspace/work/nexus-workspace
node ./node_modules/.bin/vite build >/tmp/build.log 2>&1
node scripts/stamp-sw.mjs | tail -1
cd /workspace/tmp/ghp-poll
git fetch origin gh-pages >/dev/null 2>&1
git rebase origin/gh-pages >/tmp/rebase.log 2>&1 || { git rebase --abort; echo "rebase conflict"; exit 1; }
rm -rf assets
cp -r /workspace/work/nexus-workspace/dist/* .
git add -A
git -c user.name=CMTP -c user.email=cmtp0531@gmail.com commit -q -m "$MSG"
git push origin HEAD:gh-pages 2>&1 | tail -1

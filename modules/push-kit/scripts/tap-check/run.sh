#!/bin/bash
# Debug only (planning#1618). Opens real notifications on a simulator and drags over every kind of control of the content extension:
# a scroll must press nothing and a tap must press once.
#
#   modules/push-kit/scripts/tap-check/run.sh <simulator udid> [test name ...]
#
# Use a small phone of your own (iPhone SE), so the notification is taller than the screen; its language is set to English and it is
# restarted for that. Needs Xcode, python3 and the `xcodeproj` gem. OUT keeps the build, the shots and `events.log`; KIT is another
# checkout of the kit to test, for instance one without the rule. Use iOS 26 for the whole check: iOS 18 gives a touch that begins
# more than a screen below the top of the content a wrong place, so the box switch row cannot be reached on a small phone there.
set -u
CHECK=$(cd "$(dirname "$0")" && pwd)
KIT=${KIT:-$(cd "$CHECK/../.." && pwd)}
OUT=${OUT:-${TMPDIR:-/tmp}/tap-check}
U=$1; shift
mkdir -p "$OUT/certs" "$OUT/shots"
cd "$OUT/certs" || exit 2
if [ ! -f leaf.pem ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 300 -subj "/CN=Tap check" -addext "basicConstraints=critical,CA:TRUE" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -keyout leaf.key -out leaf.csr -subj "/CN=localhost" 2>/dev/null
  printf 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > leaf.ext
  openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out leaf.pem -days 300 -extfile leaf.ext 2>/dev/null
fi
xcrun simctl bootstatus "$U" -b > /dev/null
if ! xcrun simctl spawn "$U" defaults read -g AppleLanguages 2>/dev/null | grep -q '^ *en'; then
  xcrun simctl spawn "$U" defaults write -g AppleLanguages -array en
  xcrun simctl shutdown "$U"; xcrun simctl bootstatus "$U" -b > /dev/null
fi
xcrun simctl keychain "$U" add-root-cert ca.pem
# The answers given to a question on an earlier run are kept by the app.
xcrun simctl uninstall "$U" app.tapcheck.host
cd "$OUT" || exit 2
rm -rf TapCheck.xcodeproj
ruby "$CHECK/project.rb" "$KIT" "$OUT" || exit 2
xcodebuild build-for-testing -project TapCheck.xcodeproj -scheme TapCheck -destination "id=$U" -derivedDataPath derived -jobs 4 COMPILER_INDEX_STORE_ENABLE=NO > build.log 2>&1 ||
  { grep 'error:' build.log | sort -u | head -20; exit 2; }
python3 -u "$CHECK/server.py" certs "$U" > events.log 2>&1 & SERVER=$!
trap 'kill $SERVER; wait $SERVER 2>/dev/null' EXIT
sleep 2
kill -0 $SERVER 2>/dev/null || { tail -1 events.log; exit 2; }
ONLY=(-only-testing:TapCheck)
if [ $# -gt 0 ]; then ONLY=(); for name in "$@"; do ONLY+=("-only-testing:TapCheck/TapCheck/$name"); done; fi
TEST_RUNNER_SHOTS="$OUT/shots" xcodebuild test-without-building -xctestrun derived/Build/Products/*.xctestrun -destination "id=$U" "${ONLY[@]}" > test.log 2>&1
CODE=$?
grep -E "error:|^Test Case.*(passed|failed)|^tap-check" test.log | sed 's/^.*TapCheck.swift/TapCheck.swift/' | cut -c1-400
exit $CODE

#!/bin/sh
# Runs the parser unit tests (notification parser + bank-SMS parser + Compare link rules + phone-pin rules) on any machine with a JDK 17+ (no Android SDK needed).
set -e
cd "$(dirname "$0")/../android-plugin"
OUT=$(mktemp -d)/UpiParserTest.java
{ cat UpiParser.java BankSmsParser.java BankHeaders.java CompareApps.java CapturePin.java | grep '^import ' | sort -u
  sed '/^import /d;/^package /d' test/Harness.java.tpl
  for f in UpiParser.java BankSmsParser.java BankHeaders.java CompareApps.java CapturePin.java; do sed '/^import /d;/^package /d' "$f"; done; } > "$OUT"
java "$OUT"

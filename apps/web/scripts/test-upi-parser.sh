#!/bin/sh
# Runs the parser unit tests (notification parser + bank-SMS parser) on any machine with a JDK 17+ (no Android SDK needed).
set -e
cd "$(dirname "$0")/../android-plugin"
OUT=$(mktemp -d)/UpiParserTest.java
{ cat UpiParser.java BankSmsParser.java | grep '^import ' | sort -u
  sed '/^import /d;/^package /d' test/Harness.java.tpl
  sed '/^import /d;/^package /d' UpiParser.java
  sed '/^import /d;/^package /d' BankSmsParser.java; } > "$OUT"
java "$OUT"

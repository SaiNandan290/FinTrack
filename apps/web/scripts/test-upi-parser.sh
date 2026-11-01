#!/bin/sh
# Runs the UPI parser unit tests on any machine with a JDK 17+ (no Android SDK needed).
set -e
cd "$(dirname "$0")/../android-plugin"
OUT=$(mktemp -d)/UpiParserTest.java
{ grep '^import ' UpiParser.java; sed '/^import /d;/^package /d' test/Harness.java.tpl; sed '/^import /d;/^package /d' UpiParser.java; } > "$OUT"
java "$OUT"

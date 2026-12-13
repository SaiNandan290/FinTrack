#!/bin/sh
# Runs "This phone" (which account the phone records payments for) through the REAL UpiStore / CapturePin code on a
# simulated phone (in-memory storage, small JSON stand-in). Needs only a JDK 17+.
set -e
cd "$(dirname "$0")/../android-plugin"
OUT=$(mktemp -d)
javac -Xlint:none -d "$OUT" $(find test/sim -name "*.java") UpiStore.java CapturePin.java BankSmsParser.java BankHeaders.java
java -cp "$OUT" app.fintrack.mobile.SimPin

# Building and running the Android app

Requirements: Node 20+, Android Studio (current stable; bundles JDK 21), Android SDK Platform 35 (Android Studio → Settings → Languages & Frameworks → Android SDK).
Versions pinned by Capacitor 7: Gradle 8.11.1, Android Gradle Plugin 8.7.2, compileSdk 35, minSdk 23.

## A. Quick test: emulator + API on your PC (development only)
1. API: in `apps/api/.env` make sure `CORS_ORIGINS` includes `http://localhost`, then `uvicorn app.main:app --host 0.0.0.0 --reload`.
2. `cd apps/web && npm install && npm run android:dev` (emulator reaches your PC at `http://10.0.2.2:8000`).
   Real phone on the same Wi-Fi instead: `npm run android:dev -- --api http://YOUR_PC_IP:8000`.
3. `npm run android:open`, wait for Gradle sync, choose a device, press Run.
Dev builds allow plain http. Never share or publish them.

## B. Production-style build (https API)
`npm run android:setup -- --api https://your-api.example.com`, then `npm run android:open`.
Debug APK: `cd android && ./gradlew assembleDebug` (Windows: `gradlew.bat assembleDebug`) → `android/app/build/outputs/apk/debug/app-debug.apk`.

The API address is compiled into the app. Re-run the setup command whenever it changes or whenever you edit web code.

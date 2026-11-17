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

## Windows with Android Studio on another drive (example: E:)
Moving the Android Studio *program* does not move the big folders. These stay on C: unless you move them:

| What | Default (C:) | Suggested (E:) | How Windows is told |
|---|---|---|---|
| Android SDK + emulator system images | `C:\Users\<you>\AppData\Local\Android\Sdk` | `E:\Android\Sdk` | SDK Manager setting + `ANDROID_HOME` |
| Gradle cache (often 5-10 GB) | `C:\Users\<you>\.gradle` | `E:\gradle-home` | `GRADLE_USER_HOME` |
| Emulator devices (AVDs) | `C:\Users\<you>\.android\avd` | `E:\Android\avd` | `ANDROID_AVD_HOME` |
| npm cache | `C:\Users\<you>\AppData\Local\npm-cache` | `E:\npm-cache` | `npm config set cache` |

1. **Close Android Studio.** Move or create the folders above on E:.
2. **Set the variables** (PowerShell, adjust the paths to yours; your SDK path is shown in Android Studio under *Settings → Languages & Frameworks → Android SDK → Android SDK Location*):
   ```powershell
   setx ANDROID_HOME "E:\Android\Sdk"
   setx GRADLE_USER_HOME "E:\gradle-home"
   setx ANDROID_AVD_HOME "E:\Android\avd"
   npm config set cache "E:\npm-cache"
   ```
   Close and reopen PowerShell and Android Studio afterwards. Check with `echo $env:ANDROID_HOME`.
3. **Old emulators** that were created on C: may not start after moving. Delete them in Device Manager and create new ones.
4. **Keep the project on E: with a short path**, for example `E:\fintrack` (not inside the Android Studio folder). Long paths under `node_modules` and Gradle can hit Windows' 260-character limit.
5. **Build**:
   ```powershell
   cd E:\fintrack\apps\web
   npm install
   npm run android:dev -- --sdk "E:\Android\Sdk"
   npm run android:open
   ```
   `--sdk` is optional when `ANDROID_HOME` is set. It writes `android/local.properties` so Gradle finds the SDK even when you build from the command line.
6. If Android Studio says "SDK location not found", open *Settings → Android SDK* and set the path to your E: folder, then *File → Sync Project with Gradle Files*.

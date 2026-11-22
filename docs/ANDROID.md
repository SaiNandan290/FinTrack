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
| `.android` folder (adb keys, settings, AVDs) | `C:\Users\<you>\.android` | `E:\.android` | `ANDROID_USER_HOME` |
| Emulator devices (AVDs) | `C:\Users\<you>\.android\avd` | `E:\.android\avd` | `ANDROID_AVD_HOME` |
| npm cache | `C:\Users\<you>\AppData\Local\npm-cache` | `E:\npm-cache` | `npm config set cache` |

1. **Close Android Studio.** Move or create the folders above on E:.
2. **Set the variables** (PowerShell, adjust the paths to yours; your SDK path is shown in Android Studio under *Settings → Languages & Frameworks → Android SDK → Android SDK Location*):
   ```powershell
   setx ANDROID_HOME "E:\Android\Sdk"
   setx GRADLE_USER_HOME "E:\gradle-home"
   setx ANDROID_USER_HOME "E:\.android"
   setx ANDROID_AVD_HOME "E:\.android\avd"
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

## Troubleshooting: Android Studio still uses old C: paths
The FinTrack source contains no hard-coded drive paths (checked by `npm run android:doctor`). Old paths come from files generated on your machine *before* the move:

| Where | Why it is stale | Fix |
|---|---|---|
| `apps\web\android\local.properties` | Android Studio wrote `sdk.dir=C\:\\Users\\...` when the project was first opened. Changing the IDE setting does not always rewrite it | `npm run android:reset` (regenerates the project) |
| `apps\web\android\.idea`, `.gradle`, `build` | cached project paths | removed by `android:reset` |
| `<AVD folder>\*.ini` | each emulator stores an absolute `path=` to its `.avd` folder | edit `path=` to the new location, or delete and recreate the emulator |
| `ANDROID_USER_HOME` not set | tools silently re-create `C:\Users\<you>\.android` | set the variable (step 2 above) |
| Android Studio's own caches | `C:\Users\<you>\AppData\Local\Google\AndroidStudio*` | *Help → Edit Custom Properties*, add `idea.system.path=E:/AndroidStudioData/system` and `idea.config.path=E:/AndroidStudioData/config`, restart. Then *File → Invalidate Caches → Invalidate and Restart* |
| Gradle JDK | *Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK* may still name a C: JDK | choose **jbr-21** (the JDK bundled with your E: install) |

`ijJvmDebugger*.gradle` is a temporary Gradle script the IDE generates for every Run. It is not part of FinTrack. It only repeats whatever paths the IDE and Gradle currently hold, so it stops showing C: paths once the sources above are fixed.

**Recommended order**
1. Close Android Studio.
2. `cd E:\fintrack\apps\web`
3. `npm run android:doctor` and read the FIX lines.
4. Fix environment variables and emulator `.ini` files as shown.
5. `npm run android:reset -- --sdk "E:\Android\Sdk"` then `npm run android:open`.
6. In Android Studio: *File → Sync Project with Gradle Files*, then Run.

## Testing UPI capture on the emulator (no payment apps needed)
Real capture only reads notifications from GPay, PhonePe, Paytm, banking apps etc. For testing, **debug builds** (the ones Android Studio's Run button installs) also accept notifications posted from the adb shell. Release builds do not.

1. Create a Pixel 9 emulator (any API 33+ image works) and Run FinTrack from Android Studio. Log in once so the app has a session.
2. Grant notification access: on the emulator open **Settings → Notifications → Device & app notifications** (or Settings → Apps → Special app access → Notification read, reply & control) and switch **FinTrack** on. You can also use the button in the app: **More → UPI auto-capture → Turn on in Android settings**.
   If the switch is greyed out ("restricted setting"): Settings → Apps → FinTrack → ⋮ menu → **Allow restricted settings**, then try again.
3. Post a fake payment from your PC (emulator running, `ANDROID_HOME` set):
   ```powershell
   cd E:\fintrack\apps\web
   npm run android:fakepay                          # Rs 349 to Swiggy
   npm run android:fakepay -- 1250.5 BigBasket      # custom amount and merchant
   ```
   A "Payment successful" notification appears in the emulator's shade.
4. In FinTrack open **More → Settings → UPI auto-capture**: it should say "1 waiting to upload". Press **Upload now** (or wait about a minute with the app open).
5. Open **Spends**: you should see Swiggy as **Food**, payment method UPI, with the small phone icon. Merchant "BigBasket" becomes **Groceries**, "Uber" becomes **Transport**.
6. Open the PC web version: the same spend appears after a refresh or within a minute.

Things to try: an incoming-money text (`adb shell cmd notification post -S bigtext -t Money tagx 'You received Rs 500 from Rahul'`) must be **ignored**; a message containing a phone number or UPI ID must not appear in the saved note. Run the same notification twice: only one spend should be created.

If nothing appears: confirm notification access is on, check `adb devices` shows the emulator, and make sure the build is a debug build (installed from Android Studio, not a release APK). Use plain `Rs` rather than the ₹ sign in custom adb text, because Windows terminals often garble ₹.

## Real phone shows "Can't reach the server"
The server address is compiled into the app. `npm run android:dev` defaults to `http://10.0.2.2:8000`, which exists **only inside the emulator**. A real phone must use your PC's Wi-Fi address.

**Fastest check (30 seconds):** on the phone's browser open `http://<PC-IP>:8000/health`. You should see `{"status":"ok"}`.
* Page does not load → network problem (steps 1-3 below).
* Page loads → the app has the wrong address, or CORS/cleartext is blocking it (steps 4-5).

1. **Start the API for the network:** `uvicorn app.main:app --host 0.0.0.0 --reload` (plain `--reload` only listens on the PC itself).
2. **Same Wi-Fi:** phone and PC on the same network (not guest Wi-Fi, not mobile data). Some routers block device-to-device traffic ("AP/client isolation").
3. **Windows Firewall:** set the Wi-Fi network profile to *Private*, or run once as Administrator:
   `netsh advfirewall firewall add rule name="FinTrack API" dir=in action=allow protocol=TCP localport=8000`
4. **CORS:** in `apps/api/.env` make sure `CORS_ORIGINS` contains `http://localhost` (dev builds identify as `http://localhost`). Restart uvicorn.
5. **Rebuild with the right address (once)** and run from Android Studio again:
   ```powershell
   cd E:\fintrack\apps\web
   npm run android:dev -- --lan                    # finds your PC's Wi-Fi IP automatically
   npm run android:dev -- --api http://192.168.1.20:8000   # or type it yourself (see ipconfig)
   ```
   After this build you can change the address **without rebuilding**: on the login screen open **Server settings**, type the address, press **Test connection**, then **Save**. The test explains the most likely cause when it fails.

Your PC's IP can change when you reconnect to Wi-Fi; if the app suddenly stops connecting, update it in Server settings.
Release-style builds (`android:setup`) accept only `https://` addresses; plain http is blocked on purpose.

## Phone browser says "connection timed out"
A timeout means packets never reach the PC (a refused connection would fail instantly). Run the checker on the PC while the API is running:
```powershell
cd E:\fintrack\apps\web
npm run android:netcheck
```
It lists every network adapter with its address (virtual ones such as WSL, VirtualBox, Hyper-V and VPN are marked and ranked last), tries to connect to the API on each, and tells you which case you are in:

| Checker says | Meaning | Fix |
|---|---|---|
| `127.0.0.1` FAIL | API not running | start it with `--host 0.0.0.0` |
| `127.0.0.1` OK, network address FAIL | API started without `--host 0.0.0.0` | restart it with `--host 0.0.0.0` |
| both OK, phone still times out | firewall, different Wi-Fi, router isolation, or wrong adapter | see below |

For the last case: allow the port (PowerShell **as Administrator**)
`netsh advfirewall firewall add rule name="FinTrack API" dir=in action=allow protocol=TCP localport=8000`,
set the Wi-Fi network to *Private*, and make sure the phone and PC share the same Wi-Fi (the first three numbers of both IPs match, e.g. 192.168.1.x). Guest, college and office Wi-Fi often block phone-to-PC traffic. Try each non-virtual address from the checker in the phone's browser: `http://<address>:8000/health`.

### The reliable fallback: USB (no Wi-Fi, firewall or IP involved)
1. Plug the phone in with USB debugging on; `adb devices` should list it as `device`.
2. `npm run android:usb` (runs `adb reverse tcp:8000 tcp:8000`). Repeat after every reconnect of the cable.
3. Phone browser: `http://localhost:8000/health` should now show `{"status":"ok"}`.
4. Build the app for it, or skip the rebuild:
   * Rebuild: `npm run android:dev -- --usb`, then Run from Android Studio.
   * No rebuild: in the app's login screen open **Server settings**, enter `http://localhost:8000`, **Test connection**, **Save**. (Works with the development builds made by `android:dev`.)

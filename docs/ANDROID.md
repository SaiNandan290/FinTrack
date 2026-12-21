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

## A real UPI payment was not captured
**How it works:** reading is automatic and runs in the background (a notification listener). Uploading needs the app, because it uses your login: it happens about once a minute while FinTrack is open and whenever you open it. "Upload now" only forces it. Captured payments wait safely on the phone until then.

**Find out where it got stuck** (rebuild and Run once so the app includes the capture log), then open **Admin → This phone: capture log** (sign in with the administrator account; see `docs/ADMIN.md`). It updates live every few seconds. Regular users only see a short **Needs your decision** list under Settings → UPI auto-capture.

| What you see | Meaning | Fix |
|---|---|---|
| Notification access **off** | not granted | Turn on in Android settings; switch FinTrack on |
| Access on, service **not connected yet** | Android has not started the listener (common after reinstalling from Android Studio) | switch notification access **off and on** for FinTrack |
| Service running, **log empty** after a payment | the payment app posted no notification, or the phone's battery saver is stopping FinTrack | check the payment app has notifications enabled and the notification appears in the shade; set FinTrack battery to **Unrestricted** (Settings → Apps → FinTrack → Battery) and allow autostart (Xiaomi/Oppo/Vivo/Realme/Samsung) |
| Log: **"NOT on the allow-list"** + a package name | your payment/bank app is not in `ALLOWED` | add that package name to `ALLOWED` in `UpiListenerService.java`, rebuild |
| Log: **"Ignored: ..."** for an allowed app | the notification wording is not understood by the parser | note the wording (hide personal details) and extend the parser in `UpiParser.java`; tell me the wording and I will do it |
| Log: **Captured**, "Waiting to upload" > 0 | capture works; upload has not happened | open the app and wait a minute or press **Upload now**; if it errors, fix the server address (login screen → Server settings) |

Privacy note: the log stores only the app package name, a time and a result code, never notification text. In **debug** builds the listener also glances at notifications from non-listed apps to spot payment-looking ones, and records just their package name; release builds never look inside non-listed apps.

## "It worked before, now the phone can't reach the server"
Something about the address or the network changed. In order of likelihood:

1. **Your PC's IP changed.** Home routers hand out new addresses after a reconnect or reboot. Run `npm run android:netcheck`: it prints the line *"Type this in the app: http://<address>:8000"*. Enter it in the app (login screen → **Server settings** → **Test connection** → **Save**). No rebuild needed.
2. **Windows reset the Wi-Fi to Public** after reconnecting. Set it back to *Private* (Settings → Network & internet → Wi-Fi → your network).
3. **A rebuild used the emulator address.** Earlier versions of `android:dev` silently baked in `http://10.0.2.2:8000` when you gave no flag; that address only works inside the emulator. The script now reuses the address of your last build (stored in `apps/web/.android-target.json`) and prints how the address was chosen (`[from the options you gave]`, `[REUSED ...]` or `[DEFAULT - EMULATOR ONLY]`). Rebuild with `--lan`, `--usb` or `--api http://...` and read that line.
4. **USB forwarding was lost** (cable replug, adb restart, phone reboot): run `npm run android:usb` again.
5. **The API stopped or restarted without `--host 0.0.0.0`**: `npm run android:netcheck` shows it.
6. The phone switched to mobile data or another Wi-Fi.

**What the app does by itself:** if a request fails, the app tries the current address, addresses that worked before, `http://localhost:8000` (USB) and `http://10.0.2.2:8000` (emulator), switches to the first that answers, retries the request, and shows "Reconnected to the server at ...". It **cannot discover a brand-new PC IP**, so after an IP change you still need to enter the new address once (step 1). The login screen's **Test connection** lists every address it tried with ✓/✗ and a **Use this** button for a working one.

Tip: a USB connection (`--usb`) never changes address, so it is the most stable way to test.

## Payments to people and the Miscellaneous category
* **Which apps are read:** only the built-in payment/bank apps plus any you add yourself (**Settings → UPI auto-capture → Payment apps FinTrack may read**). If your payment app is not on that list, *none* of its payments are captured, whoever you pay. Debug builds list unknown payment apps under **Needs your decision** with an **Allow this app** button; otherwise type the package name.
* **Who you paid does not matter:** payments to people and unknown merchants are captured like any other. The merchant list (Swiggy, Uber, BigBasket ...) only decides the *category*. Anything not recognised is filed under **Miscellaneous** (priority medium; you can change both).
* The payee's name is kept as the transaction note (encrypted at rest) so you can recognise the payment; edit or clear it in **Spends**. UPI notes are never sent to the AI provider by the chatbot tools.
* Older "Uncategorized" / "Other" spends are converted to Miscellaneous automatically when the API starts.
* Wordings understood include "paid to NAME ₹X", "You paid NAME ₹X", "Sent Rs X to NAME", "₹X paid to NAME" and bank "debited ... to NAME" (money out, logged as spends).
* **Money received** is logged as **income**: "You received ₹X from NAME", "NAME sent you ₹X", "Received ₹X from NAME", "₹X refunded to your account". Payment **requests** ("NAME requested ₹X", collect requests), failed/pending payments, OTPs, reminders, offers and wallet/reward/cashback-points credits are never counted. It can be switched off under Settings → UPI auto-capture → *Also log money received as income*. Emulator test: `npm run android:fakepay -- 500 Rahul --received`.

### Reading the capture log correctly (Admin → This phone)
Each row is **the app that showed the notification** (its package name, e.g. `com.zeptonow...`), the time FinTrack saw it, and a result. FinTrack never filters by *who you paid*: only by which **app** posted the notification, and then by whether the wording looks like an outgoing payment.
* A row for a shop or delivery app (Zepto, Swiggy, Amazon, ...) is just that app's own order/delivery notification containing a ₹ amount. It is not your payment and should stay unallowed.
* Rows can appear for notifications that were already in the notification shade when you installed the app or switched notification access on, because Android hands those to a newly connected listener. The time shown is when FinTrack saw it, not when you paid.
* What matters is whether the **UPI/bank app you paid from** (Google Pay, PhonePe, Paytm, your bank) appears at all after a payment. If it appears with "Captured" or "Ignored: ..." the pipeline works. If it never appears, that app did not post a notification for the payment (some apps do not post one for payments you make), or Android stopped FinTrack in the background.

## The PC's IP address keeps changing
Routers hand out addresses by DHCP, so your PC can get a new IP after a reboot or reconnect, and an app built with the old one stops connecting.

**What the app does now (development builds from `android:dev`):**
* When a saved LAN address stops answering, the app first tries addresses that worked before, USB (`localhost`) and the emulator alias, then **scans the phone's own Wi-Fi subnet** (about 250 addresses, port 8000, about 5 seconds) for the FinTrack API (`/health` returns `"app": "fintrack"`). If found, it switches, retries your request and shows "Reconnected to the server at ...".
* Manual buttons: **Find my PC** on the login screen (Server settings) and under **More → Settings → Server**.
* If a server answers but the app is not allowed to read it, the message says exactly that: add `http://localhost` to `CORS_ORIGINS` in `apps/api/.env`.
* It only scans your phone's private Wi-Fi/USB-tether subnets, never cellular, and only probes the API port.

**Limits:** the PC and phone must be on the same subnet (same Wi-Fi, not guest/isolated), the PC firewall must allow the port, and release builds (https only) cannot scan plain-http hosts.

**Make it permanent (recommended):** give the PC a fixed address so it never changes.
* Router: *DHCP reservation* / *address reservation* for your PC's MAC address, or
* Windows: Settings → Network & internet → Wi-Fi → your network → IP assignment → Edit → Manual (pick an unused address in your router's range, e.g. 192.168.1.50, same gateway and subnet mask), or
* use USB: `npm run android:usb` + `http://localhost:8000` never changes.

## Timeout only when the PC has one specific address (e.g. 192.168.0.3)
Same network, different last number: this is rarely the app. Most likely causes, in order:
1. **Address conflict** - another device (an IoT gadget with a fixed address, a repeater, your own phone) holds the same IP, so the phone's packets reach the wrong device.
2. **Two adapters on one network** - Wi-Fi *and* Ethernet connected at the same time, so replies leave through the other one.
3. **Router quirk** - per-device rules (reservation, MAC filter, parental control) that apply to the address.

**Checks (2 minutes)**
* On the PC run `npm run android:netcheck`. The new *Address checks* section reports addresses Windows itself marks `(Duplicate)`, warns when two real adapters share the same network, and lists your PC's hardware (MAC) address.
* Manually: `ipconfig /all` - look for `(Duplicate)` after the IPv4 address.
* Open your router's page (usually `http://192.168.0.1`) -> connected devices / DHCP clients. Find who has `192.168.0.3`. If the hardware address is **not** your PC's, that is the conflict.
* On the phone: Settings -> Wi-Fi -> your network. The phone's own address must not be the same as the PC's. (The app now also shows it: **More -> Settings -> Server**.)
* Telling network from app: from the phone's browser open `http://192.168.0.3:8000/health`. Timeout here while it works on the PC itself means the network path (conflict, isolation, firewall), not FinTrack.

**Fixes**
* PowerShell **as Administrator**: `ipconfig /release` then `ipconfig /renew`, or turn Wi-Fi off and on.
* Give the PC a different address: router -> DHCP reservation for the PC's MAC (pick something outside the router's automatic range, e.g. `192.168.0.50`), or Windows Wi-Fi settings -> IP assignment -> Manual.
* Unplug Ethernet (or disable Wi-Fi) so only one adapter is active.
* Until it is fixed, `npm run android:usb` + `http://localhost:8000` bypasses the network.

## Bank SMS capture (when your payment apps show no notification)
Some payment apps (BHIM, Google Pay on some phones) post nothing when a payment completes, so the notification reader has nothing to read. The bank's confirmation SMS is then the only record. **Settings -> UPI auto-capture -> Bank SMS capture** reads it, with these rules:

| Rule | How it is enforced |
|---|---|
| Opt-in | off until you press *Turn on*; Android shows its own permission prompt |
| Receive-only | only `RECEIVE_SMS` is requested; **`READ_SMS` is not**, so the app can never browse or search your inbox, only receive new messages |
| Only Android can deliver | the receiver is declared with `android:permission="android.permission.BROADCAST_SMS"`, so other apps cannot send it fake "SMS" |
| Sender gate first | the sender ID is checked before the text is touched. Phone numbers (contacts, people) and promotional senders (`-P`) are dropped untouched |
| Built-in bank list | `BankHeaders.java` holds the registered sender codes of 40+ Indian banks and payments banks (IDFC FIRST `IDFCFB`, SBI, HDFC, ICICI, Axis, Kotak, PNB, BoB, Canara, Union, Yes, IndusInd, Federal, Paytm/Airtel/India Post Payments Bank, ...). Debits (spends) and credits (income) from these count **immediately**, from any of your accounts - you never choose a bank |
| Other business senders | counted only if the message has the structure of a real bank alert (masked account/card number such as `A/c XX1234` **and** debit or credit wording). The first payment from such a sender waits as *pending* ("new SMS sender - check it's your bank"); tap **Always trust this sender** under Settings → UPI auto-capture → **Needs your decision** once and its payments count immediately from then on. Shop/wallet promos ("Rs 199 paid via Swiggy Money") are ignored |
| Strict content gate | **Money out** must look like a debit with an amount; messages that only say "transferred to"/"trf to" (also used for money coming in) wait for your confirmation. **Money in** counts only when the wording says *your* account was credited ("credited to your A/c", "A/c XX1234 is credited", "Received Rs X in your a/c"); a debit alert that mentions the payee being "credited" stays a spend. OTPs, payment/collect requests, failed/pending messages, promises ("will be credited"), offers ("pre-approved loan can be credited") and money credited to a **credit card** (bill payments, card refunds) are never income. A credit without a masked account number waits for confirmation |
| Payment method & payee | the method is read from the wording - UPI, NEFT / IMPS / RTGS / net banking / NACH auto-debit (shown as *net banking*), credit card, debit card (POS), ATM (*cash*); a bank alert that names no method but carries a 12-digit UPI reference (some banks' UPI alerts never say "UPI") counts as UPI; otherwise *other*. When the same payment arrives as both a bank SMS and a payment-app notification, the copy waiting to upload keeps whichever names the method - and sent only as a fixed code the server checks against a list. Netbanking transfers made on a laptop are captured from the bank SMS on your phone. Billers are found after "towards" with payment-gateway prefixes removed ("towards BillDesk-AIRTEL" → Airtel), after "mandate" ("NACH mandate NETFLIX" → Netflix) and after "at" for card shops |
| Own-account transfers | a debit and a credit with the same UPI reference (RRN) are money moving between two of *your* accounts: the second one waits as *pending* ("looks like a transfer between your own accounts") so it doesn't inflate both spending and income |
| Fake "sent you money by mistake" texts | come from phone numbers, which are dropped before their text is read; a business sender that is not a bank needs a masked account number and waits for confirmation. Captured income never overrides income you entered yourself |
| Same payment twice | a payment-app notification and the bank SMS for the same payment (same amount within 5 minutes) are recorded once. If the payee names clearly disagree, the second one is kept but marked "maybe captured twice" |
| Linked to one account ("This phone") | the phone records payments for ONE FinTrack account: the one that turned payment capture on, after naming the phone (1-30 letters/numbers, no email address or phone number; the name stays on the phone and is shown to anyone else who signs in). It does **not** follow whoever is signed in: payments made while you are signed out, or while another account is signed in, still go to you and upload at your next sign-in. Another account can take the phone over only with **your** email and password, checked by the server (`POST /upi/phone-handover`: same answer for every kind of failure, 5 wrong tries lock it for 15 minutes for that owner and for the asking account, no sign-in tokens issued) - you then see a notice in Settings for 30 days. The link also remembers the verified identity of the FinTrack server it was made on, and a switch confirmed by any other server is refused (so pointing the app at a server that always says "yes" does not work). If the linked account was deleted (for example from the PC), another account can take the phone after the same server confirms that account no longer exists (`POST /upi/phone-orphan`). You can also let go yourself (*Settings → UPI auto-capture → This phone → Stop recording on this phone*). Only the linked account can change the capture settings (SMS on/off, money received, apps, trusted senders); the phone enforces this as well as the screen. Payments already waiting stay with the account they were captured for; deleting your account removes them and the link from the phone. Phones updated from an older version keep recording for the account they remembered (it is asked to name the phone) |
| Minimal extraction | only amount, receiver name and time. **Account digits and balance are never extracted.** The RRN is used only to build a de-duplication id |
| Nothing stored from the text | parsed in memory; the raw SMS is never saved or logged. The capture log shows `sms:<sender-id>` + a result code only |
| Keyed ids | id = HMAC-SHA256(random per-install secret, RRN). The server never sees the RRN and cannot reverse the id |
| Server re-scrub | the API still rejects unknown fields and strips VPAs/phone numbers/digit runs from the receiver |

**"This phone" limits.** Android's own *Notification access* switch is outside FinTrack: anyone who can unlock the phone can turn capture off there, or clear FinTrack's data / reinstall it (which deletes the waiting payments and the link - they are never handed to another account). The phone name is a label only; it is not a username and never reaches the server.

**Honest limits.** `RECEIVE_SMS` is a broad Android permission: the operating system cannot restrict an app to "bank messages only". To recognise a bank alert from a sender that is not on the built-in list, FinTrack has to look at the text of business (alphanumeric) senders in memory; it never stores it. The restriction above is in FinTrack's code (open for you to audit: `SmsReceiver.java`, `BankSmsParser.java`), not enforced by Android. If you do not want that trade-off, leave it off. On Android 13+ a sideloaded app may need *Settings -> Apps -> FinTrack -> ⋮ -> Allow restricted settings* before Android lets you grant it. Google Play would reject this permission for a store release; sideloading is fine. Revoke at any time in Android settings or with *Turn off*.

**Using it**
1. Re-run `npm run android:dev ...` (the manifest and Java code changed), press Run.
2. **More -> Settings -> UPI auto-capture -> Bank SMS capture -> Turn on**, allow the permission.
3. Make a small UPI payment. When the bank SMS arrives, the capture log (Admin page) shows `sms:<your bank's sender id>` with *Captured* (or the reason it was ignored). Press **Upload now**, then open **Spends**: the receiver name is the note, the category is Miscellaneous unless the name matches a known merchant.
4. It only sees SMS that arrive **after** you turn it on. Old messages are not imported.

**If it says "Ignored"**: bank SMS wording varies a lot. The parser is tested on illustrative HDFC / SBI / ICICI / Axis style messages written from memory, **not on your bank's real text**. Send me one of your SMS with the personal parts replaced (account digits, name, RRN, balance -> `XXXX`/`NAME`/`123456789012`/`0000`), keeping every other word and symbol, and I will tune it.

Both capture routes can run together; the same payment seen by both is recorded once (see the table above).

## IDFC FIRST Bank
* **What is verified:** nothing about IDFC's exact SMS wording, sender ID or Android package name. I could not find them online, so the parser is only tested on five *illustrative* IDFC-style layouts ("debited from your A/c XX1234 ... UPI txn to NAME (UPI Ref no ...)", "towards UPI payment to NAME", `handle@bank (NAME)`, `UPI/P2A/<rrn>/NAME/...`, `UPI-<rrn>-NAME`). Real messages may differ.
* **Test with your real message, on the phone, safely:** **Admin → This phone → Test a bank message** (administrator account). Paste an IDFC SMS and press **Check**. It runs on the phone only; nothing is saved, logged or sent. It tells you whether the message would be captured (amount, receiver, whether an RRN was found) or why it would be ignored.
* **Share it with me safely:** the same box shows a **masked copy** (every number except the debit amount, UPI IDs, the receiver and other names hidden) with a *Copy masked message* button. Send me that, and I will tune the parser to IDFC's real layout.
* **Sender ID:** IDFC FIRST's registered codes (`IDFCFB`, `IDFCBK`, ...) are on the built-in list, with any operator prefix/suffix (`JD-IDFCFB-S`, `AX-IDFCFB`). Type the sender shown in your SMS app into the tester's *Sender* box to see how it would be treated. If your messages come from a code that is not listed, the first payment waits for you; tap **Always trust this sender**.
* **IDFC app notifications:** `com.idfcfirstbank.optimus` is in the built-in app list but is from memory and unverified. If the IDFC app posts a debit notification (try enabling transaction alerts in its notification settings), the real package name appears under **Needs your decision** with an **Allow this app** button if it differs (and in the admin capture log).

## Release build for everyday use (recommended once the API is deployed)
`npm run android:dev` / Android Studio's Run button make **debug** builds: they can be inspected over USB (including the app's stored session), allow plain http, and let the notification reader look at other apps to help you find payment apps. For daily use install a signed **release** build that talks to your deployed https API:
```bash
keytool -genkeypair -v -keystore fintrack-release.jks -alias fintrack -keyalg RSA -keysize 4096 -validity 10000   # once; keep the file + passwords safe
# set FINTRACK_KEYSTORE, FINTRACK_KEYSTORE_PASS, FINTRACK_KEY_ALIAS, FINTRACK_KEY_PASS (see scripts/android-release.mjs)
npm run android:release -- --api https://your-api.example.com
adb uninstall app.fintrack.mobile    # only if a debug build is installed (different signature)
adb install android/app/build/outputs/apk/release/app-release-signed.apk
```
Every build (debug and release) now turns **off Android backup** of FinTrack's data (`allowBackup=false` + data-extraction rules), so the payment queue and your session are never copied to Google Drive backups or to a new phone.

## Server identity (why "Find my PC" may refuse an address)
After you log in, the app remembers your server's public key. Before it switches to a different address automatically (PC got a new IP, USB reconnect, a remembered address), the new address must sign a random challenge with the matching private key (`GET /health/identity`). Another device on the Wi-Fi that merely answers like FinTrack never receives your session. If you reset the server's key (deleted `apps/api/.dev-secret` or changed `SECRET_KEY`), "Find my PC" says the server is different and offers *use it and sign in again*.


## Compare before you buy (Share → FinTrack)

In Blinkit, Zepto, Instamart, BigBasket, JioMart, Swiggy, Zomato or magicpin, tap **Share** on an item or restaurant and
pick **FinTrack** ("Compare in FinTrack"). FinTrack opens its Compare page with the name filled in and buttons that open
the same search in the *other* apps - in the app itself when it is installed, otherwise its website. The name is also
copied, so where an app can't open a search directly you paste it: Zomato and magicpin open on their home page, and the
Swiggy app opens on Instamart / food but doesn't fill in the search from a link.

**Blinkit** shares the product *picture* with its name and link attached, so FinTrack only appears in its Share menu
after you turn on **Show FinTrack when sharing pictures** (Compare page, off by default). FinTrack then reads only the
attached text, never the picture; with it on, FinTrack also appears when sharing photos from other apps. Without it,
use Blinkit's **Copy link** and paste into the Compare page. You compare the final checkout
total yourself: prices depend on your address and fees, and these apps offer no official price data to outside apps.
The page also shows your Groceries / Food budget left and this month's spend and orders per app (from captured payments).

| Safeguard | How |
|---|---|
| Only text is read from shares | the main Share entry accepts `text/plain` only. A second entry for picture shares is disabled until the user turns it on, and even then only the attached text is read - the picture (`EXTRA_STREAM`) is never opened. No deep links into FinTrack screens |
| Shared text stays on the phone | kept in memory until the Compare page takes it (then forgotten); never stored, logged or uploaded. Links in it are discarded (they can carry tracking/session codes); only a cleaned name of at most 80 characters is used |
| The server never sees the item | the page only asks the server for `kind=grocery|food` to show your budget and per-app spend |
| Only these apps can be opened | the native code accepts a fixed list of apps, `https` links only, and only that app's own web host; anything else is refused |
| No broad app visibility | Android `<queries>` names just these 7 packages (no `QUERY_ALL_PACKAGES`), no Accessibility Service, no screen reading |

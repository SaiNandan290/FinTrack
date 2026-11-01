"""Idempotently registers the notification-listener service in the generated Android manifest."""
import pathlib
import sys

p = pathlib.Path("android/app/src/main/AndroidManifest.xml")
if not p.exists():
    sys.exit("android/ not found - run `npx cap add android` first")
s = p.read_text()
if "UpiListenerService" not in s:
    service = (
        '\n        <service android:name=".UpiListenerService" android:label="FinTrack payment capture" android:exported="true"'
        ' android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">\n'
        '            <intent-filter><action android:name="android.service.notification.NotificationListenerService" /></intent-filter>\n'
        "        </service>\n    "
    )
    s = s.replace("</application>", service + "</application>", 1)
    p.write_text(s)
    print("manifest patched")
else:
    print("manifest already patched")

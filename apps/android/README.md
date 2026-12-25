# فكس فون — غلاف APK لواجهة الويب

التطبيق الآن **واجهة ويب واحدة** (`apps/web/index.html`) داخل غلاف WebView أصلي.
نفس الشكل في المتصفح وفي الهاتف، ونفس الخادم ونفس التشفير.

## الهوية

| البند | القيمة |
|---|---|
| اسم الحزمة | `com.fixphone.app` |
| الإصدار | 2.2.0 (versionCode 7) |
| minSdk / targetSdk | 24 / 34 |
| الوجهة | الموقع الحقيقي على `fixphone-gate` (احتياطي: `app.fixphone.local` من الأصول) |

## كيف يعمل الغلاف

1. `MainActivity` يفتح **الموقع الحقيقي** على الوركر مباشرة (`https://fixphone-gate.hmzzhproxy29127.workers.dev`) مع كسر كاش عند كل تشغيل، فأي تعديل تنشره يظهر في التطبيق فوراً بلا إعادة بناء الـ APK.
2. النسخة المدمجة في `assets` تُستخدم فقط عند انقطاع الشبكة أو تعطّل الوركر (تبقى تتصل بنفس الخادم).
3. اختيار الملفات (رفع مخطط من اللوحة) مدعوم عبر `onShowFileChooser`، وأي رابط خارجي يُفتح في المتصفح لا داخل الغلاف.
3. لا يوجد أي `addJavascriptInterface`: لا جسر أصلي يمكن استغلاله، ولا مفاتيح داخل التطبيق.

## التصليب

- `setAllowFileAccess(false)` و`setAllowContentAccess(false)` و`setAllowUniversalAccessFromFileURLs(false)`.
- `MIXED_CONTENT_NEVER_ALLOW` + `usesCleartextTraffic=false` + `network_security_config`.
- `WebView.setWebContentsDebuggingEnabled(false)` في كل النسخ.
- `allowBackup=false`، والجلسة (التوكن) في ذاكرة الصفحة فقط.
- R8 على نسخة release: تشويش وتقليص.

## البناء

```bash
cd apps/android
gradle :app:assembleRelease
```

الأصول تُقرأ مباشرة من `apps/web` (`assets.srcDirs`)، فلا نسخة مكرّرة من الواجهة.

الأيقونة مولّدة لا مرسومة يدويًا: `python3 apps/web/scripts/make-icon.py` يكتب الأيقونة التكيّفية وكثافات الـmipmap وأيقونة الويب، وتغيير الشكل يتم من ثوابت الهندسة في ذلك الملف.

## التوقيع

`.github/workflows/android.yml` ينشر APK موقّعًا على وسم `android-v*`. إن وُجد السر `ANDROID_KEYSTORE_B64` (مع `ANDROID_KEY_ALIAS`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_PASSWORD`) يُستخدم فتصبح الترقيات فوق بعضها ممكنة. بدونه يولّد كل بناء مفتاحًا جديدًا، فيرفض أندرويد الترقية ويحتاج المستخدم إلى حذف الإصدار القديم أولًا.

```bash
openssl genrsa -out key.pem 2048
openssl req -new -x509 -key key.pem -out cert.pem -days 10000 -subj "/CN=Tekko/O=Tekko/C=SA"
openssl pkcs12 -export -name fixphone -inkey key.pem -in cert.pem -out keystore.p12
base64 -w0 keystore.p12    # ← هذا ما يوضع في ANDROID_KEYSTORE_B64
```

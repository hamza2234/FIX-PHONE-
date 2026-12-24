# فكس فون — غلاف APK لواجهة الويب

التطبيق الآن **واجهة ويب واحدة** (`apps/web/index.html`) داخل غلاف WebView أصلي.
نفس الشكل في المتصفح وفي الهاتف، ونفس الخادم ونفس التشفير.

## الهوية

| البند | القيمة |
|---|---|
| اسم الحزمة | `com.fixphone.fixphone.client` |
| الإصدار | 2.0.0 (versionCode 4) |
| minSdk / targetSdk | 24 / 34 |
| الأصل الداخلي | `https://app.fixphone.local` (من الأصول المدمجة) |

## كيف يعمل الغلاف

1. `MainActivity` يقرأ `index.html` من أصول التطبيق ويستبدل `__DEVICE_ID__` بمعرّف الجهاز المُشتق (SHA-256 لـ Android ID) ثم يقدّمه على أصل https داخلي.
2. الواجهة تتصل بالـ Worker الذي يختار عنوانه المستخدم؛ الـ Worker يسمح بـ CORS لهذا الأصل فقط.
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

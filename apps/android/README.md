# فكس فون — غلاف APK لواجهة الويب

التطبيق الآن **واجهة ويب واحدة** (`apps/web/index.html`) داخل غلاف WebView أصلي.
نفس الشكل في المتصفح وفي الهاتف، ونفس الخادم ونفس التشفير.

## الهوية

| البند | القيمة |
|---|---|
| اسم الحزمة | `com.fixphone.fixphone.client` |
| الإصدار | 2.1.0 (versionCode 5) |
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

# فكس فون — تطبيق أندرويد

عميل Java بلا أي مكتبات خارجية (لا SDK تحليلات، لا مفاتيح، لا تخزين للمحتوى).

## الهوية

| البند | القيمة |
|---|---|
| اسم الحزمة (`applicationId`) | `com.fixphone.phonex.client` |
| الاسم الظاهر | فكس فون |
| الإصدار | 1.0.0 (versionCode 1) |
| minSdk / targetSdk | 24 / 34 |
| التوقيع | مفتاح مستقل عن تطبيق PhoneX الحالي |

لأن اسم الحزمة مختلف، يُثبَّت التطبيق **جنباً إلى جنب** مع التطبيق القديم دون أي تعارض.

## ما يفعله

1. شاشة دخول: عنوان الخادم (https فقط) + البريد + كلمة المرور.
2. يُرسل معرّف الجهاز المُشتق (SHA-256 لـ Android ID) في الرأس `x-device-id`، فيرفض الخادم الجهاز الثاني للحساب نفسه.
3. تصفّح الأقسام → الملفات → عرض المخطط، وتصفّح الموديلات → التوافقات.
4. المخطط يُفكّ تشفيره على الخادم ويُعرض في الذاكرة فقط: لا يُكتب على القرص، ولا يوجد زر تنزيل أو مشاركة.

## الخصوصية والتصليب

- `allowBackup="false"`، لا نسخ احتياطي تلقائي.
- `usesCleartextTraffic="false"` + `network_security_config` يمنع أي اتصال HTTP.
- التوكن في الذاكرة فقط: إغلاق التطبيق ينهي الجلسة محلياً.
- R8 يعمل على `release`: تشويش وإزالة الرموز وتقليص الحجم.

## بناء محلي

```bash
cd apps/android
gradle :app:assembleRelease      # أو assembleDebug للتجربة
```

يتطلب JDK 17 وAndroid SDK 34. ملفات `*.jks` و`build/` مستثناة من git.

## النشر الآلي

`.github/workflows/android.yml` يبني APK موقّعاً على كل وسم `android-v*` وينشره كأصل في الإصدار.

- بلا أسرار: يولّد المفتاح في كل بناء (توقيع جديد في كل مرة، فلا تحديث فوق إصدار أقدم).
- لتوقيع ثابت ودائم، أضف هذه الأسرار في المستودع:

```bash
keytool -genkeypair -keystore release.jks -alias fixphone \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks > release.jks.b64

gh secret set ANDROID_KEYSTORE_B64 --repo hamza2234/FIX-PHONE- < release.jks.b64
gh secret set ANDROID_KEY_ALIAS --repo hamza2234/FIX-PHONE- --body fixphone
gh secret set ANDROID_STORE_PASSWORD --repo hamza2234/FIX-PHONE-
gh secret set ANDROID_KEY_PASSWORD --repo hamza2234/FIX-PHONE-
```

احتفظ بـ `release.jks` خارج المستودع: فقدانه يعني استحالة تحديث التطبيق المثبّت.

## التالي

- تثبيت الشهادة (certificate pinning) بعد تحديد النطاق النهائي.
- كشف الروت عبر Play Integrity قبل طلب أي محتوى.

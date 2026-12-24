# الحزمة مفتوحة المصدر المستخدمة

كل طبقة حماية في فكس فون مبنية على مشروع قائم مفتوح المصدر، لا على كود نكتبه من الصفر.

| الحاجة | المشروع | الترخيص | أين يُستخدم |
|---|---|---|---|
| الحسابات والجلسات والأدوار والحظر | **better-auth** 1.7 | MIT | جداول `user`/`session`/`account`/`verification`، إضافات `admin` و`bearer` و`jwt` |
| ربط الحساب بجهاز واحد | **better-auth** `databaseHooks.session.create.before` | MIT | الرفض قبل إنشاء الجلسة |
| تشفير الملفات (AES-256-GCM) | **@noble/ciphers** 2.5 | MIT | تشفير مقطّع + تغليف DEK |
| التجزئة وHMAC للفهرس الأعمى | **@noble/hashes** 2.5 | MIT | `hmac(sha256)` |
| إطار الـ API | **Hono** 4 | MIT | Worker على Cloudflare |
| الوصول إلى D1 | **kysely** + **kysely-d1** | MIT | استعلامات مُتحقَّق من نوعها |
| الحصص لكل حساب | Cloudflare Durable Objects + `src/lib/quota.ts` | — | حد الملفات والبايتات اليومية |
| تخزين الملفات | Cloudflare R2 (خاص) | — | لا وصول عام إطلاقاً |
| بوابة المالك | better-auth `admin` + **Cloudflare Access** (Zero Trust) | MIT / خدمة | `/v1/admin` + صفحة اللوحة |
| لوحة إدارة كاملة (اختياري) | **SonicJS** (CMS على Workers/D1) | MIT | إن أردت إدارة محتوى بواجهة جاهزة |
| فحص الـ APK ومنع الهندسة العكسية | **MobSF** | GPL-3.0 | تحليل آلي لكل إصدار قبل النشر |
| تشويش الكود | **R8 / ProGuard** | BSD-3 | `release` build فقط |
| تشفير قاعدة البيانات المحلية | **SQLCipher** أو `EncryptedSharedPreferences` | BSD / Apache-2.0 | مخططات مخزّنة على الجهاز |
| كشف الروت والتلاعب | **RootBeer** + Play Integrity | Apache-2.0 | قبل طلب أي محتوى |
| صدّ الهجمات | Cloudflare WAF Managed Rules + **Turnstile** + Rate Limiting | خدمة | طبقة الشبكة قبل الـ Worker |
| الأسرار | Cloudflare Secrets Store | خدمة | KEK وبذور JWT |

## ملاحظات على الخيارات

- **better-auth** بدل كود مصادقة داخلي: يعطينا الأدوار (`owner`/`admin`/`user`)، الحظر (`banned`)، إبطال الجلسات، وتوكنات Bearer جاهزة لتطبيق أندرويد.
- **kysely-d1** يمنح better-auth مساراً واحداً للـ D1 في الإنتاج وفي توليد المخطط (`scripts/gen-auth-schema.mjs`).
- **@noble** مكتبة مراجَعة تدقيقياً وتعمل في Workers بدون WebCrypto، فيبقى نفس الكود قابلاً للاختبار في Node.
- **Cloudflare Access** ليس OSS لكنه مجاني حتى 50 مستخدماً ويعزل لوحة المالك على مستوى الشبكة، قبل أن يصل الطلب إلى أي كود لنا.

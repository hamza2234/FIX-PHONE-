# فكس فون

تطبيق صيانة الهواتف — مشروع **مستقل تمامًا** عن أي تطبيق آخر (بما فيه مستودع Bluesky)، مع خادم خلفي مركزي مبني بالكامل على Cloudflare.

| العنصر | الوصف |
|---|---|
| الهدف | مكتبة مخططات وتوافقات قطع الهواتف (10,000+ ملف) مع اشتراكات وصلاحيات دقيقة |
| المنصة | Cloudflare: Workers + D1 + R2 + Durable Objects + Queues |
| العميل | تطبيق Android (مستقل) |
| الترخيص | TBD |

## المبدأ المعماري

```
Android ──TLS──> api (Gatekeeper Worker)  ──> D1 (استحقاق) → DO (حصص) → R2 (بثّ مشفّر)
                          ▲
admin ──CF Access──> admin Worker (لوحة الإدارة)
```

قاعدة واحدة غير قابلة للتفاوض: **لا يصل التطبيق إلى R2 مباشرة أبدًا**. كل بايت يمرّ عبر بوابة واحدة تتحقق من الهوية والاستحقاق والحصة.

## الحالة

- [x] هيكل المستودع والتوثيق
- [x] مخطط قاعدة البيانات (D1) — `apps/api/migrations/0001_init.sql`
- [x] التشفير المغلف المقطّع + تغليف المفاتيح + الفهرس الأعمى — `apps/api/src/lib/crypto.ts`
- [x] محرّك الحصص + Durable Object — `apps/api/src/lib/quota.ts`، `apps/api/src/durable/quota-object.ts`
- [x] Worker (Hono) + ربط D1/R2/DO — `apps/api/src/app.ts`
- [x] المصادقة بالكامل عبر **better-auth** (حسابات، جلسات، أدوار، حظر، توكنات Bearer) — `apps/api/src/auth.ts`
- [x] ربط الحساب بجهاز واحد — hook على إنشاء الجلسة
- [x] كتالوج الموديلات وقطع الغيار والتوافقات — `apps/api/src/routes/catalog.ts`
- [x] مسارات المالك `/v1/admin/*` (نظرة عامة، حظر، تحرير جهاز) — `apps/api/src/routes/admin.ts`
- [ ] التحقق من البريد الإلكتروني وإعادة تعيين كلمة المرور
- [ ] Gatekeeper لتمرير الوسائط من R2
- [x] كشف السحب الجماعي والتصعيد التلقائي (رفض متكرر → حظر)
- [x] لوحة المالك `/admin` (Tabler) مع دخول المالك فقط
- [x] Gatekeeper للميديا: استحقاق + حصة + فك تشفير على الخادم + Range — `apps/api/src/routes/media.ts`
- [x] رفع الملفات مشفّرة من لوحة المالك — `POST /v1/admin/items`
- [x] حظر تلقائي عند محاولات السحب الجماعي + Honeytokens

## التطبيقات

```
apps/android/        غلاف APK لواجهة الويب (حزمة وتوقيع مستقلان)
apps/web/            واجهة فكس فون (HTML/CSS/JS، تعمل في المتصفح وفي الـ APK)
apps/api/            خدمة Cloudflare Worker (Hono + D1 + R2 + Durable Objects)
  src/lib/           منطق نقي قابل للاختبار (تشفير، حصص)
  src/durable/       Durable Objects
  migrations/        مخطط D1
  test/              اختبارات vitest
```

```bash
cd apps/api && npm ci && npm test    # 47 اختبارًا (وحدة + تكامل على D1/R2/DO)
```

## المستندات

- [docs/requirements.md](docs/requirements.md) — المتطلبات السبعة وحالة التغطية
- [docs/architecture.md](docs/architecture.md) — التصميم التقني وقراراته
- [docs/references.md](docs/references.md) — المشاريع مفتوحة المصدر المرجعية وملفاتها المفيدة
- [docs/api.md](docs/api.md) — مسارات API وأخطاؤها وخطوات التشغيل
- [docs/stack.md](docs/stack.md) — الحزمة مفتوحة المصدر المستخدمة في كل طبقة
- [docs/hardening.md](docs/hardening.md) — الجهاز الواحد، مقاومة الهندسة العكسية، منع سحب البيانات
- [docs/deploy-cloudflare.md](docs/deploy-cloudflare.md) — النشر الكامل على Cloudflare والتكلفة

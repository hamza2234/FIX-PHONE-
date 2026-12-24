# مراجع مفتوحة المصدر (منزّلة محليًا)

نُسخ ضحلة (`--depth 1`) في `/workspace/vendor/` — **خارج** هذا المستودع، لا تُرفع مع الكود.

| المشروع | الترخيص | الحجم | لماذا |
|---|---|---|---|
| [payloadcms/payload](https://github.com/payloadcms/payload) | MIT | 167M | لوحة إدارة + جلسات + صلاحيات مستندية + قالب Cloudflare رسمي |
| [better-auth/better-auth](https://github.com/better-auth/better-auth) | MIT | 83M | مصادقة، جلسات، حظر، rate limit، RBAC، JWT، مفاتيح API |
| [SonicJs-Org/sonicjs](https://github.com/SonicJs-Org/sonicjs) | MIT | 133M | CMS كامل على Workers + D1 + R2 |
| [FlareStarter/flarestarter](https://github.com/FlareStarter/flarestarter) | Apache-2.0 | 5.8M | R2 خاص يُبثّ عبر مسار + اشتراكات + لوحة إدارة |
| [zpg6/better-auth-cloudflare](https://github.com/zpg6/better-auth-cloudflare) | MIT | 2.4M | ربط better-auth بـ D1/KV/Hyperdrive |

## الملفات التي نستقي منها فعليًا

### المصادقة والجلسات
- `better-auth/packages/better-auth/src/api/rate-limiter/` — محدد معدل مع تخزين قابل للاستبدال (D1/DO).
- `better-auth/packages/better-auth/src/plugins/admin/` — حظر مستخدم + **إبطال كل جلساته**، انتحال، أدوار.
- `better-auth/packages/better-auth/src/plugins/organization/` — RBAC بأدوار وصلاحيات مخصصة.
- `better-auth/packages/better-auth/src/plugins/jwt/` — إصدار JWT للتحقق في خدمة منفصلة (حالة Gatekeeper).
- `payload/packages/payload/src/auth/` — `cookies.ts`، `createAuthToken.ts`، `crypto.ts` (PBKDF2 + حد 100k تكرار على Workers).

### الخصوصية والصلاحيات للملفات
- `payload/packages/payload/src/auth/applyUserReadAccess.ts` — تحويل صلاحية القراءة إلى قيد استعلام.
- `payload/packages/payload/src/collections/operations/find.ts` — تطبيق `where` المستندي قبل الاستعلام.

### بثّ الملفات من R2
- `payload/packages/storage-r2/src/{index,adapter,getFile}.ts` — قراءة عبر binding ثم تمرير `body` للاستجابة (بلا روابط عامة).
- `payload/packages/storage-s3/src/index.ts` — `signedDownloads` (نرفضه: رابط قابل للمشاركة حتى 7 أيام).
- `flarestarter/src/features/storage/storage.server.ts` — أبسط نموذج: `bucket.get(key)` ثم بثّ من مسار مُصادَق.

### الاشتراكات والخطط
- `flarestarter/src/features/billing/plans.ts` — تعريف الخطط وبوابات الوصول.
- `flarestarter/src/features/auth/auth.server.ts` + `auth.schema.ts` — تركيب better-auth على Workers.

### التخزين على Cloudflare
- `payload/templates/with-cloudflare-d1/wrangler.jsonc` — bindings لـ D1 و R2 على Worker.
- `payload/templates/with-cloudflare-d1/src/payload.config.ts` — `sqliteD1Adapter` + `r2Storage`.
- `payload/packages/db-d1-sqlite/` — محوّل D1.

### لوحة الإدارة
- `flarestarter/src/features/admin/` — جدول مستخدمين، حظر، انتحال، إحصاءات.
- `sonicjs/` — بنية لوحة إدارة كاملة تعمل على Workers (HTMX) مع أدوار ووسائط.

## ما لا يوجد في أي منها (وهو ما نبنيه في `apps/api`)
التشفير المغلف للملفات، حصص الاستهلاك الذرّية، كشف السحب الجماعي، العلامة المائية الجنائية، تصعيد الحظر التلقائي. لا مشروع مفتوح المصدر يوفّر هذه الطبقة.

## تحديث النسخ

```bash
for d in /workspace/vendor/*/; do git -C "$d" pull --depth 1 --ff-only; done
```

## التزامات الترخيص

MIT و Apache-2.0 تسمحان بالاستخدام التجاري. عند **نسخ** كود (لا مجرد الاقتباس) يجب حفظ إشعار حقوق النشر الأصلي وإضافة `NOTICE` عند Apache-2.0.

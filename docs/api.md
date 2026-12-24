# واجهة API

## التشغيل المحلي

```bash
cd apps/api
npm ci
npx wrangler d1 create fixphone                     # ضع database_id في wrangler.jsonc
npx wrangler r2 bucket create fixphone-content
npx wrangler d1 migrations apply fixphone --local
npx wrangler d1 execute fixphone --local --file=seed/001_catalog.sql
cp .dev.vars.example .dev.vars                   # ثم املأ القيم
npm run dev
```

## المصادقة — better-auth

كل مسارات better-auth تحت `/api/auth/*`. الأهم للتطبيق:

| المسار | الطلب | ملاحظات |
|---|---|---|
| `POST /api/auth/sign-up/email` | `{ email, password, name, deviceId }` | ينشئ الحساب والجلسة ويعيد التوكن |
| `POST /api/auth/sign-in/email` | `{ email, password }` + رأس `x-device-id` | يرفض الجهاز الثاني |
| `GET /api/auth/get-session` | رأس `Authorization: Bearer …` | يعيد المستخدم والجلسة |
| `POST /api/auth/sign-out` | رأس `Authorization` | يُبطل الجلسة |
| `POST /api/auth/token` | رأس `Authorization` | توكن JWT قصير للاستخدام مع البوابة |

- `deviceId` إلزامي: يُرسل في جسم طلب التسجيل، وفي رأس `x-device-id` عند تسجيل الدخول (better-auth يُسقط الحقول غير المعروفة من جسم الدخول). الحساب يُربط بجهاز واحد افتراضياً (`device_already_bound` عند غيره).
- كلمة المرور: 10 أحرف على الأقل، والتجزئة يتولاها better-auth.
- الدور (`user`/`admin`/`owner`) والحظر (`banned`) يديرهما إضافة `admin`.

## لوحة المالك — `/v1/admin` (owner فقط)

| المسار | الوظيفة |
|---|---|
| `GET /v1/admin/overview` | عدد المستخدمين، الجلسات، الملفات، التنبيهات المفتوحة |
| `GET /v1/admin/users?q=` | بحث في المستخدمين مع الدور والحظر |
| `POST /v1/admin/users/:id/ban` | حظر فوري وإبطال الجلسات |
| `POST /v1/admin/users/:id/unban` | رفع الحظر |
| `POST /v1/admin/users/:id/revoke-sessions` | تحرير الجهاز المرتبط |

إنشاء حساب المالك:

```bash
curl -X POST https://<api>/api/auth/sign-up/email \
  -H 'content-type: application/json' \
  -d '{"email":"owner@fixphone.app","password":"<strong>","name":"Owner","deviceId":"owner-device-1"}'

npx wrangler d1 execute fixphone --remote \
  --command "UPDATE \"user\" SET role='owner' WHERE email='owner@fixphone.app'"
```

## الكتالوج — يتطلب جلسة صالحة

| المسار | المعاملات | المحتوى |
|---|---|---|
| `GET /v1/catalog/sections` | — | أقسام المكتبة |
| `GET /v1/catalog/models` | `q`, `brand`, `limit` | موديلات الهواتف |
| `GET /v1/catalog/parts` | `q`, `category`, `limit` | قطع الغيار |
| `GET /v1/catalog/compatibility` | `partId` أو `modelId` | التوافق: `exact` / `compatible` / `requires_modification` |
| `GET /v1/library/items` | `sectionId`, `limit` | بيانات وصفية فقط — **بلا `r2_key`** |

القوائم محدودة: 50 افتراضياً و200 كحد أقصى.

## بوابة الميديا — `/v1/media/:itemId`

مسار واحد فقط، يتطلب جلسة صالحة:

1. يتحقق من الاستحقاق (الاشتراك + القسم + الاستثناءات). الرفض `403 not_entitled` مع `reason`:
   `no_subscription` / `section_not_in_plan` / `explicit_deny`.
2. يحجز حصة من Durable Object (ملفات مختلفة/يوم، تغطية القسم، تزامن، بايتات). الرفض `429 quota_exceeded` مع `reason`.
3. يفكّ تغليف الـ DEK داخل الـ Worker، يقرأ القطع المشفّرة من R2، يفكّ تشفيرها ويرسل المدى المطلوب فقط.
4. يسجّل الوصول في `access_events` ويحرّر الجلسة بعد انتهاء البثّ.

- يدعم `Range: bytes=…` ويرد `206` مع `content-range`.
- `Accept-Ranges: bytes`، `cache-control: no-store`، لا روابط R2 ولا مفاتيح في الاستجابة.
- **Honeytoken**: أي وصول لصف مُعلَّم → تنبيه `critical` + حظر فوري.
- **الحظر التلقائي**: 5 عمليات رفض في 24 ساعة → `banned = 1` وحذف كل الجلسات وتنبيه `bulk_extraction_suspected`.

## لوحة المالك

`GET /admin` — صفحة واحدة (Tabler، MIT) يخدمها الـ Worker نفسه:

- دخول بالبريد وكلمة المرور، وتُقبل فقط جلسة دورها `owner`.
- إحصاءات، جدول مستخدمين (حظر/رفع حظر/تحرير جهاز)، ورفع مخططات مباشرة.
- CSP صارم: لا سكربتات خارجية، والمصادر محصورة بالنطاق نفسه عدا CSS من CDN.

إضافات المالك:

| المسار | الوظيفة |
|---|---|
| `POST /v1/admin/items` | رفع multipart (`sectionId`, `title`, `file`) → تشفير مقطّع + R2 + صفوف D1 |
| `DELETE /v1/admin/items/:id` | حذف الملف وكل قطعه من R2 |
| `GET /v1/admin/plans` | الخطط المتاحة |
| `POST /v1/admin/users/:id/subscription` | `{ planId, periodDays }` لتفعيل/تغيير الاشتراك |

## داخلي

`POST /internal/quota/reserve` — يتطلب `x-internal-token`، ويحوّل الطلب إلى Durable Object للحصص.

## أكواد الأخطاء

| الرمز | HTTP | المعنى |
|---|---|---|
| `device_id_required` | 400 | لم يُرسل معرّف الجهاز |
| `device_already_bound` | 403 | الحساب مرتبط بجهاز آخر — يحتاج تحريراً من المالك |
| `account_disabled` | 403 | الحساب محظور |
| `unauthorized` | 401 | لا جلسة صالحة |
| `forbidden` | 403 | الدور ليس `owner` |

# واجهة API

## التشغيل المحلي

```bash
cd apps/api
npm ci
npx wrangler d1 create phonex                     # ضع database_id في wrangler.jsonc
npx wrangler r2 bucket create phonex-content
npx wrangler d1 migrations apply phonex --local
npx wrangler d1 execute phonex --local --file=seed/001_catalog.sql
cp .dev.vars.example .dev.vars                   # ثم املأ القيم
npm run dev
```

## المصادقة — better-auth

كل مسارات better-auth تحت `/api/auth/*`. الأهم للتطبيق:

| المسار | الطلب | ملاحظات |
|---|---|---|
| `POST /api/auth/sign-up/email` | `{ email, password, name, deviceId }` | ينشئ الحساب والجلسة ويعيد التوكن |
| `POST /api/auth/sign-in/email` | `{ email, password, deviceId }` | يرفض الجهاز الثاني |
| `GET /api/auth/get-session` | رأس `Authorization: Bearer …` | يعيد المستخدم والجلسة |
| `POST /api/auth/sign-out` | رأس `Authorization` | يُبطل الجلسة |
| `POST /api/auth/token` | رأس `Authorization` | توكن JWT قصير للاستخدام مع البوابة |

- `deviceId` إلزامي. الحساب يُربط بجهاز واحد افتراضياً (`device_already_bound` عند غيره).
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
  -d '{"email":"owner@phonex.app","password":"<strong>","name":"Owner","deviceId":"owner-device-1"}'

npx wrangler d1 execute phonex --remote \
  --command "UPDATE \"user\" SET role='owner' WHERE email='owner@phonex.app'"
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

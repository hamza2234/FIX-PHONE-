# واجهة API

## التشغيل المحلي

```bash
cd apps/api
npm ci
npx wrangler d1 create phonex                     # ضع database_id في wrangler.jsonc
npx wrangler r2 bucket create phonex-content
npx wrangler d1 migrations apply phonex --local
npx wrangler d1 execute phonex --local --file=seed/001_catalog.sql
npx wrangler secret put AUTH_JWT_KEY               # openssl rand -base64 32
npx wrangler secret put INTERNAL_TOKEN             # openssl rand -hex 32
npm run dev
```

## المصادقة

| المسار | الطلب | الاستجابة |
|---|---|---|
| `POST /v1/auth/signup` | `{ email, password, deviceId }` | `201 { token, expiresIn, user }` |
| `POST /v1/auth/login` | `{ email, password, deviceId }` | `200 { token, expiresIn, user }` |
| `POST /v1/auth/refresh` | رأس `Authorization` | `200 { token, expiresIn }` |
| `GET /v1/auth/session` | رأس `Authorization` | `200 { user, sid }` |
| `POST /v1/auth/logout` | رأس `Authorization` | `200 { ok: true }` |

- كلمة المرور: PBKDF2-SHA256 بـ 100,000 تكرار، ملح عشوائي 16 بايت لكل حساب.
- الرمز: JWT HS256 صالح ساعة واحدة، ويحمل `sid` مربوطًا بجلسة في D1 → **إلغاء الجلسة يُبطل الرمز فورًا**.
- `deviceId` إلزامي (4 أحرف على الأقل) لتطبيق حد الأجهزة حسب الخطة.

### أخطاء المصادقة

| الرمز | HTTP | المعنى |
|---|---|---|
| `invalid_payload` / `invalid_email` | 400 | مدخلات ناقصة أو بريد غير صالح |
| `password_too_short` / `password_too_weak` | 400 | أقل من 10 أحرف أو بلا حرف ورقم |
| `device_id_required` | 400 | لم يُرسل معرّف الجهاز |
| `email_taken` | 409 | البريد مسجّل |
| `invalid_credentials` | 401 | بريد أو كلمة مرور خطأ (رسالة واحدة للحالتين) |
| `account_disabled` | 403 | الحساب موقوف |
| `device_limit_reached` | 403 | تجاوز عدد الأجهزة (`maxDevices`) |
| `session_revoked` | 401 | الجلسة أُلغيت |

## الكتالوج

| المسار | المعاملات | المحتوى |
|---|---|---|
| `GET /v1/catalog/sections` | — | أقسام المكتبة |
| `GET /v1/catalog/models` | `q`, `brand`, `limit` | موديلات الهواتف |
| `GET /v1/catalog/parts` | `q`, `category`, `limit` | قطع الغيار |
| `GET /v1/catalog/compatibility` | `partId` أو `modelId` | مصفوفة التوافق مع `fit`: `exact` / `compatible` / `requires_modification` |
| `GET /v1/library/items` | `sectionId`, `limit` | بيانات وصفية للمخططات — **بلا `r2_key`** |

جميع مسارات `/v1/*` تتطلب `Authorization: Bearer <token>`.

## داخلي

`POST /internal/quota/reserve` — يتطلب رأس `x-internal-token`، ويمرّر الطلب إلى Durable Object للتحقق من الحصص.

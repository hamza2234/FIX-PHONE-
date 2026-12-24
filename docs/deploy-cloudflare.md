# النشر على Cloudflare من الصفر

كل الخطوات على حسابك، بلا VPS.

## 1. الموارد

```bash
cd apps/api
npx wrangler login
npx wrangler d1 create fixphone                 # انسخ database_id إلى wrangler.jsonc
npx wrangler r2 bucket create fixphone-content  # خاص افتراضياً — لا تفعّل أي نطاق عام
```

## 2. الأسرار

```bash
openssl rand -base64 32 | npx wrangler secret put BETTER_AUTH_SECRET
openssl rand -hex 32    | npx wrangler secret put INTERNAL_TOKEN
openssl rand -base64 32 | npx wrangler secret put CONTENT_KEK
```

- `CONTENT_KEK` هو مفتاح تغليف الـ DEK. تدويره يعني إعادة تغليف كل المفاتيح، فلا تغيّره إلا بخطة.
- الأفضل حفظه في **Secrets Store** وربطه بالـ Worker بدل `wrangler secret` العادي.

## 3. المخطط والبيانات

```bash
npx wrangler d1 migrations apply fixphone --remote
npx wrangler d1 execute fixphone --remote --file=seed/001_catalog.sql   # اختياري
```

الترتيب إجباري: `0001_init` → `0002_catalog` → `0003_better_auth`.

## 4. النشر

```bash
npx wrangler deploy
```

ثم اضبط `BETTER_AUTH_URL` في `wrangler.jsonc` على النطاق الفعلي، وأعد النشر.
اربط نطاقاً مثل `api.fixphone.app` من لوحة Workers → Custom Domains (TLS تلقائي).

## 5. حساب المالك

```bash
curl -X POST https://api.fixphone.app/api/auth/sign-up/email \
  -H 'content-type: application/json' \
  -d '{"email":"owner@fixphone.app","password":"<strong>","name":"Owner","deviceId":"owner-phone"}'

npx wrangler d1 execute fixphone --remote \
  --command "UPDATE \"user\" SET role='owner' WHERE email='owner@fixphone.app'"
```

بعدها لا يفتح `/v1/admin/*` إلا هذا الحساب.

## 6. قفل اللوحة على مستوى الشبكة (موصى به)

Cloudflare Zero Trust → Access → Applications → Self-hosted:
- النطاق: `admin.fixphone.app` (أو `api.fixphone.app/v1/admin*`).
- السياسة: `Allow` + `Emails = owner@fixphone.app` فقط.
- بهذا لا يصل أي طلب إلى لوحة المالك قبل التحقق من الهوية عند حافة Cloudflare.

## 7. حماية الحافة

1. **WAF → Managed Rules**: تفعيل Cloudflare Managed Ruleset و OWASP Core Ruleset.
2. **Security → Bots**: Bot Fight Mode = On، وTurnstile على نموذج التسجيل.
3. **Rate Limiting**: قاعدة على `/api/auth/*` (مثلاً 10 طلبات/دقيقة لكل IP) وأخرى على `/v1/*` (120/دقيقة).
4. **SSL/TLS**: Full (strict)، HSTS مفعّل، Minimum TLS 1.2.
5. **Caching**: لا تخزين لاستجابات `/v1/*` (الـ Worker يرسل `cache-control: no-store`).

## 8. النشر الآلي

`.github/workflows/deploy.yml` يعمل يدوياً (`workflow_dispatch`) ويحتاج سرّين في المستودع:

- `CLOUDFLARE_API_TOKEN` (صلاحيات: Workers Scripts:Edit، D1:Edit، R2:Edit).
- `CLOUDFLARE_ACCOUNT_ID`.

## 9. التكلفة المتوقعة

| المورد | الحد المجاني | عند التجاوز |
|---|---|---|
| Workers | 100k طلب/يوم | ~$5/شهر لـ 10M |
| D1 | 5M قراءة/يوم، 5GB | ~$0.75/مليون قراءة إضافية |
| R2 | 10GB تخزين، بلا رسوم سحب | $0.015/GB/شهر |
| Durable Objects | خطة مدفوعة للـ SQLite classes | ~$5/شهر |
| Zero Trust Access | 50 مستخدم | — |

Durable Objects للمخطط SQLite يتطلب خطة Workers Paid ($5/شهر) — وهو البند الوحيد الإلزامي المدفوع.


## نشر معزول تماماً (بدون أي تأثير على التطبيقات الأخرى)

هذا النشر يستخدم أسماءً جديدة بالكامل، فلا يتصل بأي Worker أو D1 أو R2 قائم:

| المورد | الاسم |
|---|---|
| Worker | `fixphone-gate` |
| D1 | `fixphone-gate-db` |
| R2 | `fixphone-gate-content` |

```bash
cd apps/api
export CLOUDFLARE_API_TOKEN=...      # توكن جديد مقيّد لهذا العمل
export CLOUDFLARE_ACCOUNT_ID=...
./scripts/provision-cloudflare.sh    # ينشئ D1 وR2 فقط
# انسخ database_id إلى wrangler.prod.jsonc ثم:
npx wrangler d1 migrations apply fixphone-gate-db --remote --config wrangler.prod.jsonc
npx wrangler secret put BETTER_AUTH_SECRET --config wrangler.prod.jsonc
npx wrangler secret put CONTENT_KEK --config wrangler.prod.jsonc
npx wrangler secret put INTERNAL_TOKEN --config wrangler.prod.jsonc
npx wrangler deploy --config wrangler.prod.jsonc
```

`CONTENT_KEK` يجب أن يكون 32 بايت base64: `openssl rand -base64 32`.

الواجهة تُخدم من نفس الـ Worker على `/` (Workers Static Assets)، فيعمل المتصفح
والتطبيق على نفس الأصل دون أي إعداد CORS إضافي.

### ربط المكتبة الحالية دون تعديلها

البيانات الحالية (المخططات والتوافقات) تبقى كما هي. الطريق الآمن:

1. تصدير للقراءة فقط من المصدر (نسخة SQL أو ملفات R2) — لا كتابة إطلاقاً.
2. استيرادها إلى `fixphone-gate-db` و`fixphone-gate-content` عبر `POST /v1/admin/items`
   الذي يشفّر كل ملف قبل تخزينه.
3. لا يوجد أي binding مباشر بين الـ Worker الجديد وقواعدك الحالية.

## النشر الحالي (مباشر)

| المورد | الاسم |
|---|---|
| Worker | `fixphone-gate` |
| الرابط | https://fixphone-gate.hmzzhproxy29127.workers.dev |
| D1 | `fixphone-gate-db` (`184580b7-b760-4dd5-81e9-8ca36382002e`) |
| R2 | `fixphone-gate-content` |

لم يُنشأ أو يُعدّل أي مورد آخر في الحساب.

# التصميم التقني

## 1. المكوّنات

| المكوّن | التقنية | المسؤولية |
|---|---|---|
| `api` (Gatekeeper) | Worker + Hono | مصادقة، استحقاق، حصص، بثّ الوسائط |
| `admin` | Worker + لوحة إدارة | إدارة المستخدمين والملفات والاشتراكات والتنبيهات |
| `D1` | SQLite | المستخدمون، الجلسات، الفهرس، الاستحقاق، الفواتير، السجلات |
| `R2` | Object storage خاص | المحتوى **مشفّرًا** فقط |
| `DO` | Durable Object لكل حساب | عدّادات الحصص الذرّية |
| `Queue` | Cloudflare Queues | كتابة السجلات، التنبيهات، تنظيف العلامات المائية |

## 2. تدفّق الطلب

```
1. Android: GET /v1/media/{itemId}   Authorization: Bearer <jwt>
2. Gatekeeper: تحقّق التوقيع + الجلسة (sid) + الجهاز
3. تحقّق الاستحقاق: الخطة تغطي القسم && لا قيد على الملف && المستخدم غير محظور
4. DO(account): هل الحصة تسمح؟ (ملفات مختلفة/يوم، تغطية قسم، تزامن، بايت)
5. R2.get(key, {range}) → فك تغليف DEK → فك تشفير القطعة → بثّ
6. Queue: حدث وصول (user, item, bytes, sid, ip)
```

## 3. قرارات قابلة للدفاع

| القرار | السبب |
|---|---|
| لا روابط موقّعة لـ R2 | الرابط الموقّع قابل للمشاركة، وحدّه 7 أيام |
| بثّ عبر Worker | كل بايت يمرّ على تحقّق وعدّاد؛ النقل من R2 مجاني |
| DO للحصص لا Rate Limiting binding | الأخير محلي لكل موقع ومتّسق نهائيًا وفتراته 10/60ث فقط |
| تشفير مغلف مقطّع (1MiB/chunk) | ذاكرة Worker 128MB، و`Range` يحتاج وصولًا عشوائيًا، وGCM غير قابل للتنقل |
| جلسات في D1 | الإلغاء الفوري عند الحظر أو الاشتباه |
| S3/R2 لا يُخزّن مفاتيح | المفاتيح في Secrets Store فقط |

## 4. نموذج البيانات (مسوّدة)

```
users(id, email, status, role, created_at)
sessions(sid, user_id, device_id, ip, ua, created_at, last_seen, revoked_at)
devices(id, user_id, fingerprint, integrity_verdict, first_seen)
plans(id, name, max_devices, quota_profile)
subscriptions(id, user_id, plan_id, status, period_end)
sections(id, parent_id, title, sort)
items(id, section_id, title, r2_key, mime, bytes, sensitivity, is_honeytoken)
plan_sections(plan_id, section_id)
item_grants(user_id, item_id, allow)
object_keys(item_id, wrapped_dek, kek_version, iv, chunks, size)
quota_policies(id, distinct_items_per_day, section_coverage_pct, concurrent, bytes_per_day)
quota_counters(user_id, window, kind, value)
access_events(id, user_id, item_id, action, bytes, sid, ip, ts)
security_alerts(id, user_id, rule, severity, evidence, status, ts)
admin_audit_log(id, actor_id, action, target, before, after, ts)
```

## 5. طبقات التشفير

| الطبقة | التنفيذ |
|---|---|
| النقل | TLS 1.3 + HSTS + Full(strict) + certificate pinning في التطبيق |
| التخزين | R2 و D1 مشفّران على القرص تلقائيًا |
| التطبيق | AES-256-GCM مقطّع عند الإدخال، فك عند البثّ فقط |
| المفاتيح | KEK في Secrets Store بإصدارات، DEK لكل ملف مغلّف في D1 |
| الحقول | تشفير أعمدة PII + فهرس أعمى `HMAC(value)` للبحث |
| الأسرار | لا مفاتيح في تطبيق Android إطلاقًا |

## 6. قواعد كشف السحب الجماعي

| القاعدة | العتبة الابتدائية | الإجراء |
|---|---|---|
| ملفات مختلفة/يوم | 60 | تحذير ثم تقييد |
| تغطية قسم/24س | 25% | تقييد + تنبيه |
| تزامن التنزيلات | 2 | رفض 429 |
| مسح تسلسلي للمعرّفات | 20 متتالية | تقييد |
| Honeytoken | أي طلب | تعليق فوري + قتل الجلسات |
| فشل 403 متكرر | 10/ساعة | Turnstile ثم حظر |

## 7. بيئات النشر

`dev` (wrangler محلي + miniflare) → `staging` (D1/R2 منفصلان) → `production`.

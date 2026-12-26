import { Hono } from "hono";
import type { AppEnv } from "../env";

const CONTACT = "Www.hmzhh123.com@gmail.com";
const UPDATED_AR = "2026-12-26";

const style = `
  :root { color-scheme: light dark; }
  body { margin:0; font-family: system-ui, "Segoe UI", Tahoma, sans-serif; line-height:1.9; }
  main { max-width: 780px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 1.6rem; margin: 0 0 4px; }
  h2 { font-size: 1.1rem; margin: 28px 0 6px; }
  .meta { opacity:.65; font-size:.85rem; }
  ul { padding-inline-start: 22px; }
  a { color: #2563eb; }
  .en { direction: ltr; text-align: left; border-top: 1px solid #8884; margin-top: 40px; padding-top: 24px; }
`;

const layout = (title: string, body: string) => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${style}</style>
</head>
<body><main>${body}</main></body>
</html>`;

const privacyAr = `
<h1>سياسة الخصوصية — تيكو FixPhone</h1>
<p class="meta">آخر تحديث: ${UPDATED_AR}</p>
<p>يوضح هذا النص ما يجمعه تطبيق «تيكو — FixPhone» (اسم الحزمة <code>com.fixphone.app</code>) من بيانات، ولماذا، وكيف تحذفها.</p>

<h2>1. بيانات نجمعها</h2>
<ul>
<li><b>بيانات الحساب:</b> اسم المستخدم أو البريد أو رقم الهاتف الذي تُدخله عند التسجيل، وكلمة السر محفوظة مشفّرة (تجزئة) ولا يمكننا قراءتها.</li>
<li><b>بيانات الاستخدام المرتبطة بحسابك:</b> عمليات البحث داخل المكتبة وسجلّ الاشتراك، لتشغيل الخدمة وحساب حدود الاستخدام.</li>
<li><b>بيانات تقنية:</b> عنوان IP، نوع الجهاز والنظام، ومعرّف تثبيت عشوائي، وتُستخدم للأمان ومنع إساءة الاستخدام وتشخيص الأعطال.</li>
</ul>
<p>لا نجمع: الموقع الجغرافي، جهات الاتصال، الصور، الملفات، الرسائل، أو معرّفات الإعلانات.</p>

<h2>2. لماذا نستخدمها</h2>
<ul>
<li>إنشاء حسابك وتسجيل دخولك وتشغيل وظائف التطبيق (المخططات والتوافقات).</li>
<li>حماية الخدمة ومنع الاستخدام غير المصرّح به.</li>
<li>الدعم الفني والرد على طلباتك.</li>
</ul>

<h2>3. المشاركة</h2>
<p>لا نبيع بياناتك ولا نعرض إعلانات. تشارك البيانات فقط مع مزوّد الاستضافة (Cloudflare) لتشغيل الخدمة وتخزينها، أو عند إلزامنا بطلب قانوني.</p>

<h2>4. الحفظ والتأمين</h2>
<p>كل الاتصالات مشفّرة عبر HTTPS. تُحفظ بيانات الحساب ما دام الحساب قائماً، وتُحذف عند طلب الحذف. تُحفظ السجلات التقنية والأخطاء مدة أقصاها 90 يوماً.</p>

<h2>5. حذف الحساب والبيانات</h2>
<p>يمكنك طلب الحذف من داخل التطبيق، أو من صفحة <a href="/delete-account">حذف الحساب</a>، أو بمراسلة <a href="mailto:${CONTACT}">${CONTACT}</a>. يُعطَّل الحساب فور الطلب، ويُحذف نهائياً بعد 7 أيام. يمكنك إلغاء الطلب خلال المهلة بمراسلة الدعم.</p>

<h2>6. الأطفال</h2>
<p>التطبيق موجّه للفنيين البالغين (18 عاماً وأكثر) ولا يستهدف الأطفال.</p>

<h2>7. التغييرات</h2>
<p>أي تعديل جوهري على هذه السياسة ننشره في هذه الصفحة مع تحديث تاريخها أعلاه.</p>

<h2>8. التواصل</h2>
<p><a href="mailto:${CONTACT}">${CONTACT}</a></p>

<div class="en">
<h1>Privacy Policy — Teko FixPhone</h1>
<p class="meta">Last updated: ${UPDATED_AR}</p>
<p>This policy explains what the app "Teko — FixPhone" (<code>com.fixphone.app</code>) collects.</p>
<h2>Data we collect</h2>
<ul>
<li>Account data: the username, email or phone number you enter. Passwords are stored hashed.</li>
<li>Usage tied to your account: library searches and subscription state, used to run the service.</li>
<li>Technical data: IP address, device/OS type and a random install identifier, used for security and diagnostics.</li>
</ul>
<p>We do not collect location, contacts, photos, files, messages or advertising identifiers.</p>
<h2>Sharing</h2>
<p>We do not sell data and show no ads. Data is processed only by our hosting provider (Cloudflare) and where legally required.</p>
<h2>Retention and security</h2>
<p>All traffic is encrypted in transit (HTTPS). Account data is kept while the account exists; technical logs are kept up to 90 days.</p>
<h2>Deletion</h2>
<p>Request deletion in the app, on the <a href="/delete-account">account deletion page</a>, or by email to <a href="mailto:${CONTACT}">${CONTACT}</a>. The account is disabled at once and deleted permanently after 7 days; you can cancel within that window by contacting support.</p>
<h2>Children</h2>
<p>The app targets adult technicians (18+) and is not directed to children.</p>
<h2>Contact</h2>
<p><a href="mailto:${CONTACT}">${CONTACT}</a></p>
</div>`;

const deleteAr = `
<h1>حذف الحساب والبيانات — تيكو FixPhone</h1>
<p class="meta">آخر تحديث: ${UPDATED_AR}</p>
<p>يمكنك حذف حسابك في تطبيق «تيكو — FixPhone» بأي من الطرق التالية:</p>
<ol>
<li><b>من داخل التطبيق:</b> الإعدادات ← الحساب ← «حذف الحساب»، ثم أكّد العملية.</li>
<li><b>من هذه الصفحة:</b> أرسل بريداً إلى <a href="mailto:${CONTACT}?subject=%D8%AD%D8%B0%D9%81%20%D8%A7%D9%84%D8%AD%D8%B3%D8%A7%D8%A8">${CONTACT}</a> بعنوان «حذف الحساب» مع اسم المستخدم أو البريد أو رقم الهاتف المسجّل.</li>
</ol>

<h2>ما الذي يُحذف</h2>
<ul>
<li>حساب المستخدم وبيانات الدخول.</li>
<li>سجل الاستخدام والاشتراك المرتبط بالحساب.</li>
<li>ربط الجهاز بالحساب ومعرّف التثبيت.</li>
</ul>
<p>يُعطَّل الحساب فور استلام الطلب (وتُلغى جلساته)، ويُحذف نهائياً بعد 7 أيام من تاريخ الطلب. لا يمكن إنشاء حساب جديد على الهاتف نفسه قبل انتهاء هذه المهلة، وهي حماية من إساءة الاستخدام. قد تُحفظ سجلات الأخطاء المجهولة (بلا معرّف حساب) مدة أقصاها 90 يوماً، وقد نحتفظ بسجلات مالية أو قانونية إن أوجبها القانون.</p>

<h2>التواصل</h2>
<p><a href="mailto:${CONTACT}">${CONTACT}</a></p>

<div class="en">
<h1>Account and data deletion — Teko FixPhone</h1>
<p class="meta">Last updated: ${UPDATED_AR}</p>
<p>Delete your account in the app (Settings → Account → Delete account), or email <a href="mailto:${CONTACT}">${CONTACT}</a> from any address with your username, email or phone number.</p>
<p>The account is disabled when the request arrives and deleted permanently 7 days later. No new account can be created on the same phone before that window ends. Anonymous crash logs may be kept up to 90 days.</p>
</div>`;

const termsAr = `
<h1>اتفاقية استخدام — تيكو FixPhone</h1>
<p class="meta">آخر تحديث: ${UPDATED_AR}</p>
<p>باستخدامك تطبيق «تيكو — FixPhone» (اسم الحزمة <code>com.fixphone.app</code>) أو موقعه، فإنك توافق على هذه الشروط. إن لم توافق فلا تستخدم الخدمة.</p>

<h2>1. الحساب</h2>
<ul>
<li>أنت مسؤول عن صحة بيانات حسابك وسرية كلمة السر وعن كل نشاط يجري عبره.</li>
<li>الحساب شخصي وغير قابل للتحويل. يحق لنا تعليق أو إيقاف أي حساب يُستخدم بشكل مخالف أو مشترك.</li>
<li>عمر المستخدم 18 عاماً أو أكثر.</li>
</ul>

<h2>2. ترخيص الاستخدام</h2>
<p>نمنحك ترخيصاً شخصياً غير حصري وغير قابل للتحويل لاستخدام التطبيق في أعمال الصيانة. لا يجوز نسخ التطبيق أو تعديله أو إعادة توزيعه أو هندسته عكسياً أو محاولة استخراج المكتبة أو المخططات أو تجاوز أنظمة الحماية والحدود.</p>

<h2>3. المحتوى والملكية</h2>
<p>المخططات والتوافقات وقاعدة بيانات الأجهزة والعلامات التجارية المذكورة ملك لأصحابها أو مرخّصة لنا، وتُقدَّم للاستخدام المرجعي في الصيانة فقط. قد تحتوي المعلومات أخطاء، ويجب التحقق منها قبل تنفيذ أي عمل على الجهاز.</p>

<h2>4. الاستخدام المقبول</h2>
<ul>
<li>لا استخدام للتطبيق في أنشطة غير قانونية أو للوصول إلى بيانات لا تملك حق الوصول إليها.</li>
<li>لا محاولة إغراق الخدمة أو استخراج البيانات آلياً أو مشاركة بيانات الدخول.</li>
</ul>

<h2>5. الاشتراك والدفع</h2>
<p>بعض الوظائف تتطلب اشتراكاً مدفوعاً. الأسعار والمدة تظهران قبل الشراء. يُدار الاشتراك عبر منصتنا، ولا يُسترد المبلغ بعد بدء الاستفادة إلا حيث يوجب القانون أو عند خطأ في الفوترة.</p>

<h2>6. التوفر والتغييرات</h2>
<p>نسعى لاستمرار الخدمة لكنها تُقدَّم «كما هي» دون ضمان عدم الانقطاع. قد نعدّل الوظائف أو نوقفها، وسننشر أي تغيير جوهري على هذه الصفحة.</p>

<h2>7. حدود المسؤولية</h2>
<p>لا نتحمّل مسؤولية أي تلف في الأجهزة أو فقد بيانات أو خسارة ناتجة عن الاعتماد على معلومات التطبيق أو عن انقطاع الخدمة، وذلك في الحدود التي يسمح بها القانون.</p>

<h2>8. الإنهاء</h2>
<p>يمكنك إيقاف استخدام التطبيق وطلب حذف حسابك في أي وقت من صفحة <a href="/delete-account">حذف الحساب</a>. ويحق لنا إنهاء الخدمة عند الإخلال بهذه الاتفاقية.</p>

<h2>9. القانون الواجب التطبيق</h2>
<p>تخضع هذه الاتفاقية لأحكام القانون اليمني، وأي نزاع يُحال إلى الجهات المختصة في صنعاء.</p>

<h2>10. التواصل</h2>
<p><a href="mailto:${CONTACT}">${CONTACT}</a></p>

<div class="en">
<h1>Terms of Use — Teko FixPhone</h1>
<p class="meta">Last updated: ${UPDATED_AR}</p>
<p>By using the app "Teko — FixPhone" (<code>com.fixphone.app</code>) you agree to these terms.</p>
<h2>Account</h2>
<p>You are responsible for your credentials and all activity on your account. Accounts are personal; you must be 18 or older.</p>
<h2>Licence</h2>
<p>You get a personal, non-exclusive, non-transferable licence to use the app for repair work. Copying, modifying, redistributing, reverse engineering, extracting the library or bypassing protections and usage limits is not allowed.</p>
<h2>Content</h2>
<p>Schematics, compatibility data, device databases and trademarks belong to their owners or are licensed to us and are provided for reference only. Verify before performing any repair.</p>
<h2>Acceptable use</h2>
<p>No illegal use, no unauthorised access to data, no scraping, flooding, or sharing of credentials.</p>
<h2>Subscriptions</h2>
<p>Some features require a paid subscription. Price and duration are shown before purchase and subscriptions are managed on our platform; refunds only where required by law or for billing errors.</p>
<h2>Availability</h2>
<p>The service is provided "as is" without an uptime guarantee; features may change and material changes are announced on this page.</p>
<h2>Liability</h2>
<p>To the extent permitted by law we are not liable for device damage, data loss or consequential loss arising from reliance on the app or from downtime.</p>
<h2>Termination</h2>
<p>You may stop using the app and request deletion from the <a href="/delete-account">deletion page</a>. We may terminate service for breach of these terms.</p>
<h2>Governing law</h2>
<p>The laws of Yemen apply, with jurisdiction in Sana'a.</p>
<h2>Contact</h2>
<p><a href="mailto:${CONTACT}">${CONTACT}</a></p>
</div>`;

const hubAr = `
<h1>المستندات القانونية — تيكو FixPhone</h1>
<p class="meta">آخر تحديث: ${UPDATED_AR}</p>
<p>روابط دائمة على نطاق الخدمة، متاحة للجميع بلا تسجيل دخول:</p>
<ul>
<li><a href="/privacy">سياسة الخصوصية</a> — ما نجمعه وكيف نستخدمه ونحميه.</li>
<li><a href="/terms">اتفاقية الاستخدام</a> — شروط استخدام التطبيق والاشتراك.</li>
<li><a href="/delete-account">حذف الحساب والبيانات</a> — كيف تحذف حسابك وما يُحذف ومتى.</li>
</ul>
<p>للتواصل: <a href="mailto:${CONTACT}">${CONTACT}</a></p>
`;

export const legalRoutes = new Hono<AppEnv>();

legalRoutes.get("/privacy", (c) =>
  c.html(layout("سياسة الخصوصية — تيكو FixPhone", privacyAr)),
);

legalRoutes.get("/delete-account", (c) =>
  c.html(layout("حذف الحساب — تيكو FixPhone", deleteAr)),
);

legalRoutes.get("/terms", (c) =>
  c.html(layout("اتفاقية الاستخدام — تيكو FixPhone", termsAr)),
);

legalRoutes.get("/legal", (c) =>
  c.html(layout("المستندات القانونية — تيكو FixPhone", hubAr)),
);

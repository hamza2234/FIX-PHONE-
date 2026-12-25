const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "font-src 'self' https://cdn.jsdelivr.net",
  "script-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

export const dashboardCsp = CSP;

export const dashboardHtml = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>لوحة مالك فكس فون</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/core@1.0.0-beta20/dist/css/tabler.rtl.min.css">
<style>
  /* The owner works from a phone as often as a desk, so the panels fold down
     instead of pushing tables off the screen. */
  @media (max-width: 820px) {
    .container-xl { padding-inline: .7rem; }
    #tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
    #tabs::-webkit-scrollbar { display: none; }
    #tabs .nav-link { white-space: nowrap; font-size: .85rem; padding: .45rem .6rem; }
    .card-header { flex-wrap: wrap; gap: .4rem; }
    .card-body { padding: .8rem .85rem; }
    .card-table { font-size: .84rem; }
    .card-table th, .card-table td { padding: .45rem .4rem; white-space: nowrap; }
    .btn-sm { font-size: .74rem; padding: .22rem .45rem; }
    .h1 { font-size: 1.25rem; }
    .page-header .h3 { font-size: 1.05rem; }
  }
</style>
</head>
<body class="antialiased">
<div class="page">
  <header class="navbar navbar-expand-md d-print-none">
    <div class="container-xl">
      <span class="navbar-brand">فكس فون — لوحة المالك</span>
      <div class="navbar-nav flex-row order-md-last">
        <button class="btn btn-sm btn-outline-secondary" id="signout" hidden>خروج</button>
      </div>
    </div>
  </header>

  <div class="page-wrapper">
    <div class="page-body">
      <div class="container-xl">

        <section id="login-card" class="card card-md mx-auto" style="max-width:26rem">
          <div class="card-body">
            <h2 class="h3 text-center mb-3">دخول المالك</h2>
            <div class="mb-3">
              <label class="form-label">البريد</label>
              <input class="form-control" id="email" type="email" autocomplete="username">
            </div>
            <div class="mb-3">
              <label class="form-label">كلمة المرور</label>
              <input class="form-control" id="password" type="password" autocomplete="current-password">
            </div>
            <div class="alert alert-danger d-none" id="login-error"></div>
            <button class="btn btn-primary w-100" id="login">دخول</button>
          </div>
        </section>

        <div id="app" hidden>
          <div class="row row-cards">
            <div class="col-sm-6 col-lg-3"><div class="card"><div class="card-body">
              <div class="text-secondary">المستخدمون</div>
              <div class="h1 m-0" id="stat-users">-</div>
            </div></div></div>
            <div class="col-sm-6 col-lg-3"><div class="card"><div class="card-body">
              <div class="text-secondary">الجلسات</div>
              <div class="h1 m-0" id="stat-sessions">-</div>
            </div></div></div>
            <div class="col-sm-6 col-lg-3"><div class="card"><div class="card-body">
              <div class="text-secondary">الملفات</div>
              <div class="h1 m-0" id="stat-items">-</div>
            </div></div></div>
            <div class="col-sm-6 col-lg-3"><div class="card"><div class="card-body">
              <div class="text-secondary">تنبيهات مفتوحة</div>
              <div class="h1 m-0 text-danger" id="stat-alerts">-</div>
            </div></div></div>
            <div class="col-sm-6 col-lg-3"><div class="card"><div class="card-body">
              <div class="text-secondary">ملفات مشفّرة</div>
              <div class="h1 m-0" id="stat-encrypted">-</div>
            </div></div></div>
            <div class="col-sm-6 col-lg-3"><div class="card"><div class="card-body">
              <div class="text-secondary">طلبات الوصول اليوم</div>
              <div class="h1 m-0" id="stat-events">-</div>
            </div></div></div>
          </div>

          <div class="card mt-3">
            <div class="card-body">
              <ul class="nav nav-pills" id="tabs">
                <li class="nav-item"><button class="nav-link active" data-tab="users">المستخدمون</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="subs">الاشتراكات</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="library">المكتبة</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="sessions">الجلسات والأجهزة</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="access">التحكم والهدايا</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="limits">حدود الاستخدام</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="alerts">التنبيهات</button></li>
                <li class="nav-item"><button class="nav-link" data-tab="audit">سجل العمليات</button></li>
              </ul>
            </div>
          </div>

          <div class="card mt-3" id="panel-users">
            <div class="card-header"><h3 class="card-title">المستخدمون</h3>
              <div class="card-actions">
                <input class="form-control form-control-sm" id="user-search" placeholder="بحث بالبريد">
              </div>
            </div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>البريد</th><th>الدور</th><th>محظور</th><th>إجراءات</th></tr></thead>
                <tbody id="users"></tbody>
              </table>
            </div>
          </div>

          <div class="card mt-3" id="panel-subs" hidden>
            <div class="card-header"><h3 class="card-title">الاشتراكات</h3></div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>البريد</th><th>الخطة</th><th>الأجهزة</th><th>الحالة</th><th>نهاية الفترة</th></tr></thead>
                <tbody id="subs"></tbody>
              </table>
            </div>
          </div>

          <div class="card mt-3" id="panel-access" hidden>
            <div class="card-header"><h3 class="card-title">التحكم في التطبيق</h3></div>
            <div class="card-body">
              <label class="form-label">إعلان الشاشة الرئيسية</label>
              <input class="form-control mb-2" id="ann-title" maxlength="120" placeholder="عنوان الإعلان (اختياري)">
              <textarea class="form-control" id="ann-text" rows="3" maxlength="1200" placeholder="نص الإعلان الذي يراه كل مستخدم أعلى الشاشة الرئيسية"></textarea>
              <div class="d-flex gap-2 mt-2">
                <button class="btn btn-primary flex-fill" id="ann-save">نشر الإعلان</button>
                <button class="btn btn-outline-secondary" id="ann-clear">إخفاء</button>
              </div>
              <div class="text-muted small mt-1" id="ann-state"></div>

              <hr class="my-3">
              <div class="row g-2 align-items-end">
                <div class="col-12 col-md-5">
                  <label class="form-label">حالة التطبيق</label>
                  <select class="form-select" id="access-mode">
                    <option value="off">مفتوح للجميع</option>
                    <option value="subscribers">للمشتركين وأصحاب الأيام فقط</option>
                    <option value="closed">مغلق تماماً (المالك فقط)</option>
                  </select>
                </div>
                <div class="col-6 col-md-3">
                  <label class="form-label">أيام التجربة الجديدة</label>
                  <input type="number" min="0" max="3650" class="form-control" id="access-trial">
                </div>
                <div class="col-6 col-md-4">
                  <button class="btn btn-primary w-100" id="access-save">حفظ</button>
                </div>
              </div>
              <div class="text-muted small mt-2" id="access-state"></div>

              <hr class="my-3">
              <h4 class="mb-2">إهداء أيام</h4>
              <div class="row g-2 align-items-end">
                <div class="col-12 col-md-4">
                  <label class="form-label">لمن</label>
                  <select class="form-select" id="gift-scope">
                    <option value="expired">المنتهية اشتراكاتهم</option>
                    <option value="all">الجميع</option>
                    <option value="free">أصحاب الخطة المجانية</option>
                    <option value="user">حساب محدد</option>
                  </select>
                </div>
                <div class="col-7 col-md-3">
                  <label class="form-label">عدد الأيام</label>
                  <input type="number" min="1" max="3650" value="7" class="form-control" id="gift-days">
                </div>
                <div class="col-5 col-md-5">
                  <button class="btn btn-success w-100" id="gift-send">إرسال الهدية</button>
                </div>
                <div class="col-12" id="gift-email-wrap" hidden>
                  <label class="form-label">بريد الحساب</label>
                  <input type="email" class="form-control" id="gift-email" placeholder="user@example.com">
                </div>
              </div>
              <div class="text-muted small mt-2" id="gift-state"></div>
            </div>
          </div>

          <div class="card mt-3" id="panel-sessions" hidden>
            <div class="card-header"><h3 class="card-title">الجلسات والأجهزة</h3>
              <div class="card-actions"><input class="form-control form-control-sm" id="session-search" placeholder="بحث بالبريد"></div>
            </div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>البريد</th><th>الجهاز</th><th>IP</th><th>أُنشئت</th><th>تنتهي</th></tr></thead>
                <tbody id="sessions"></tbody>
              </table>
            </div>
          </div>

          <div class="card mt-3" id="panel-limits" hidden>
            <div class="card-header"><h3 class="card-title">حدود الاستخدام</h3>
              <div class="card-actions text-secondary small">آخر 24 ساعة لكل حساب</div>
            </div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>البريد</th><th>مشاهدات</th><th>ملفات مختلفة</th><th>مرفوض</th><th>بايت</th></tr></thead>
                <tbody id="usage"></tbody>
              </table>
            </div>
            <div class="card-body">
              <h4 class="card-title">سياسات الحصص</h4>
              <div class="table-responsive">
                <table class="table table-vcenter">
                  <thead><tr><th>المعرّف</th><th>ملفات/يوم</th><th>تغطية القسم %</th><th>متزامن</th><th>بايت/يوم</th><th></th></tr></thead>
                  <tbody id="policies"></tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="card mt-3" id="panel-alerts" hidden>
            <div class="card-header"><h3 class="card-title">التنبيهات الأمنية</h3></div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>البريد</th><th>القاعدة</th><th>الخطورة</th><th>الحالة</th><th>الوقت</th><th></th></tr></thead>
                <tbody id="alerts"></tbody>
              </table>
            </div>
          </div>

          <div class="card mt-3" id="panel-audit" hidden>
            <div class="card-header"><h3 class="card-title">سجل العمليات الإدارية</h3></div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>المشرف</th><th>العملية</th><th>الهدف</th><th>الوقت</th></tr></thead>
                <tbody id="audit"></tbody>
              </table>
            </div>
          </div>

          <div class="card mt-3" id="panel-library" hidden>
            <div class="card-header"><h3 class="card-title">المكتبة والأقسام</h3>
              <div class="card-actions"><input class="form-control form-control-sm" id="item-search" placeholder="بحث في الملفات"></div>
            </div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>القسم</th><th>الملفات</th><th>الحجم</th></tr></thead>
                <tbody id="sections"></tbody>
              </table>
            </div>
            <div class="table-responsive">
              <table class="table table-vcenter card-table">
                <thead><tr><th>العنوان</th><th>القسم</th><th>النوع</th><th>الحجم</th><th></th></tr></thead>
                <tbody id="items"></tbody>
              </table>
            </div>
          </div>

          <div class="card mt-3" id="panel-upload">
            <div class="card-header"><h3 class="card-title">رفع مخطط جديد</h3></div>
            <div class="card-body">
              <div class="row">
                <div class="col-md-4 mb-2">
                  <label class="form-label">القسم</label>
                  <select class="form-select" id="upload-section"></select>
                </div>
                <div class="col-md-4 mb-2">
                  <label class="form-label">العنوان</label>
                  <input class="form-control" id="upload-title">
                </div>
                <div class="col-md-4 mb-2">
                  <label class="form-label">الملف</label>
                  <input class="form-control" id="upload-file" type="file">
                </div>
              </div>
              <button class="btn btn-primary" id="upload">تشفير ورفع</button>
              <div class="mt-2 small" id="upload-result"></div>
            </div>
          </div>
        </div>

      </div>
    </div>
  </div>
</div>
<script src="/admin/app.js"></script>
</body>
</html>`;

export const dashboardJs = `
(function () {
  var deviceKey = 'fixphone.owner.device';
  var deviceId = localStorage.getItem(deviceKey);
  if (!deviceId) {
    deviceId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
    localStorage.setItem(deviceKey, deviceId);
  }

  function el(id) { return document.getElementById(id); }

  function api(path, options) {
    var opts = options || {};
    opts.credentials = 'same-origin';
    return fetch(path, opts).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          var err = new Error(body.message || body.error || 'http_' + res.status);
          err.status = res.status;
          err.code = body.message || body.error || '';
          throw err;
        });
      }
      if (res.status === 204) { return null; }
      return res.json();
    });
  }

  /** A bare "try again" hides the real reason: origin, rate limit, password. */
  function loginReason(err) {
    var code = String((err && err.code) || '');
    if (/device/i.test(code)) return 'هذا الحساب مرتبط بأجهزة أخرى. حرّر الجهاز من التطبيق أو من لوحة المستخدمين.';
    if (/origin/i.test(code)) return 'الرابط الذي فتحت منه اللوحة غير مسموح للمصادقة. افتح ' + location.origin;
    if (err && err.status === 429) return 'محاولات دخول كثيرة. انتظر دقيقة ثم أعد المحاولة.';
    if (err && err.status === 401) return 'البريد أو كلمة المرور غير صحيحة.';
    if (err && err.status === 403) return 'رفض الخادم الدخول (' + (code || 'forbidden') + ').';
    if (err && err.status === 400) return 'طلب غير مكتمل (' + (code || 'bad_request') + ').';
    return 'تعذّر الدخول' + (err && err.status ? ' (رمز ' + err.status + ')' : '') + '.';
  }

  function showLogin() {
    el('app').hidden = true;
    el('login-card').hidden = false;
    el('signout').hidden = true;
  }

  function showApp() {
    el('login-card').hidden = true;
    el('app').hidden = false;
    el('signout').hidden = false;
    loadAll();
  }

  function loadAll() {
    api('/v1/admin/overview').then(function (s) {
      el('stat-users').textContent = s.users;
      el('stat-sessions').textContent = s.sessions;
      el('stat-items').textContent = s.items;
      el('stat-alerts').textContent = s.openAlerts;
    }).catch(showLogin);
    api('/v1/admin/storage').then(function (s) {
      el('stat-encrypted').textContent = s.encrypted + ' / ' + s.items;
      el('stat-events').textContent = s.eventsToday;
    }).catch(function () {});
    loadUsers('');
    loadSections();
    loadSubs();
    loadSessions('');
    loadUsage();
    loadAlerts();
    loadAudit();
    loadLibrary('');
  }

  function fmtDate(value) {
    if (!value) return '-';
    var d = new Date(value);
    return isNaN(d.getTime()) ? String(value) : d.toLocaleString('ar');
  }
  function fmtBytes(n) {
    var v = Number(n) || 0;
    var units = ['بايت', 'ك.ب', 'م.ب', 'ج.ب'];
    var i = 0;
    while (v >= 1024 && i < units.length - 1) { v = v / 1024; i++; }
    return v.toFixed(i ? 1 : 0) + ' ' + units[i];
  }
  function row(cells) {
    var tr = document.createElement('tr');
    cells.forEach(function (cell) {
      var td = document.createElement('td');
      if (cell instanceof Node) td.appendChild(cell); else td.textContent = cell == null ? '-' : String(cell);
      tr.appendChild(td);
    });
    return tr;
  }
  function button(label, cls, onClick) {
    var b = document.createElement('button');
    b.className = 'btn btn-sm ' + cls;
    b.textContent = label;
    b.onclick = onClick;
    return b;
  }
  function fill(id, rows) {
    var body = el(id);
    body.innerHTML = '';
    if (!rows.length) { body.appendChild(row(['لا توجد بيانات'])); return; }
    rows.forEach(function (tr) { body.appendChild(tr); });
  }

  function loadSubs() {
    api('/v1/admin/subscriptions').then(function (data) {
      fill('subs', (data.subscriptions || []).map(function (s) {
        return row([s.email || s.user_id, s.plan || '-', s.max_devices, s.status, fmtDate(s.period_end)]);
      }));
    }).catch(function () {});
  }

  function loadSessions(q) {
    api('/v1/admin/sessions?q=' + encodeURIComponent(q || '')).then(function (data) {
      fill('sessions', (data.sessions || []).map(function (s) {
        return row([s.email || s.userId, s.deviceId || '-', s.ipAddress || '-', fmtDate(s.createdAt), fmtDate(s.expiresAt)]);
      }));
    }).catch(function () {});
  }

  function loadUsage() {
    api('/v1/admin/usage?hours=24').then(function (data) {
      fill('usage', (data.usage || []).map(function (u) {
        return row([u.email || u.user_id, u.views, u.items, u.denied, fmtBytes(u.bytes)]);
      }));
    }).catch(function () {});
    api('/v1/admin/policies').then(function (data) {
      var body = el('policies');
      body.innerHTML = '';
      (data.policies || []).forEach(function (p) {
        var inputs = {};
        function box(key, value) {
          var input = document.createElement('input');
          input.type = 'number';
          input.className = 'form-control form-control-sm';
          input.value = value;
          inputs[key] = input;
          return input;
        }
        var save = button('حفظ', 'btn-outline-primary', function () {
          var payload = {};
          Object.keys(inputs).forEach(function (k) { payload[k] = Number(inputs[k].value); });
          api('/v1/admin/policies/' + encodeURIComponent(p.id), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          }).then(function () { loadUsage(); loadAudit(); });
        });
        body.appendChild(row([
          p.id,
          box('distinct_items_per_day', p.distinct_items_per_day),
          box('section_coverage_pct', p.section_coverage_pct),
          box('max_concurrent', p.max_concurrent),
          box('max_bytes_per_day', p.max_bytes_per_day),
          save,
        ]));
      });
    }).catch(function () {});
  }

  function loadAlerts() {
    api('/v1/admin/alerts?status=all').then(function (data) {
      fill('alerts', (data.alerts || []).map(function (a) {
        var action = a.status === 'open'
          ? button('إقرار', 'btn-outline-secondary', function () {
              api('/v1/admin/alerts/' + a.id + '/ack', { method: 'POST' }).then(function () { loadAlerts(); });
            })
          : '';
        return row([a.email || a.user_id, a.rule, a.severity, a.status, fmtDate(a.ts), action]);
      }));
    }).catch(function () {});
  }

  function loadAudit() {
    api('/v1/admin/audit').then(function (data) {
      fill('audit', (data.entries || []).map(function (e) {
        return row([e.email || e.actor_id, e.action, e.target || '-', fmtDate(e.ts)]);
      }));
    }).catch(function () {});
  }

  function loadLibrary(q) {
    api('/v1/admin/library?q=' + encodeURIComponent(q || '')).then(function (data) {
      fill('sections', (data.sections || []).map(function (s) {
        return row([s.title, s.items, fmtBytes(s.bytes)]);
      }));
      fill('items', (data.items || []).map(function (i) {
        var remove = button('حذف', 'btn-outline-danger', function () {
          if (!confirm('حذف الملف من المكتبة؟')) return;
          api('/v1/admin/items/' + encodeURIComponent(i.id), { method: 'DELETE' }).then(function () {
            loadLibrary(el('item-search').value); loadAudit();
          });
        });
        return row([i.title, i.section_id, i.mime, fmtBytes(i.bytes), remove]);
      }));
    }).catch(function () {});
  }

  function loadUsers(q) {
    api('/v1/admin/users?q=' + encodeURIComponent(q || '')).then(function (data) {
      var body = el('users');
      body.innerHTML = '';
      (data.users || []).forEach(function (u) {
        var tr = document.createElement('tr');
        var email = document.createElement('td');
        email.textContent = u.email;
        var role = document.createElement('td');
        role.textContent = u.role || 'user';
        var banned = document.createElement('td');
        banned.textContent = u.banned ? 'نعم' : 'لا';
        var actions = document.createElement('td');

        var toggle = document.createElement('button');
        toggle.className = 'btn btn-sm btn-outline-' + (u.banned ? 'success' : 'danger') + ' me-1';
        toggle.textContent = u.banned ? 'رفع الحظر' : 'حظر';
        toggle.onclick = function () {
          api('/v1/admin/users/' + u.id + (u.banned ? '/unban' : '/ban'), { method: 'POST' })
            .then(function () { loadUsers(el('user-search').value); });
        };

        var release = document.createElement('button');
        release.className = 'btn btn-sm btn-outline-secondary';
        release.textContent = 'تحرير الجهاز';
        release.onclick = function () {
          api('/v1/admin/users/' + u.id + '/revoke-sessions', { method: 'POST' })
            .then(function () { loadUsers(el('user-search').value); });
        };

        actions.appendChild(toggle);
        actions.appendChild(release);
        tr.appendChild(email);
        tr.appendChild(role);
        tr.appendChild(banned);
        tr.appendChild(actions);
        body.appendChild(tr);
      });
    }).catch(showLogin);
  }

  function loadSections() {
    api('/v1/catalog/sections').then(function (data) {
      var select = el('upload-section');
      select.innerHTML = '';
      (data.sections || []).forEach(function (s) {
        var option = document.createElement('option');
        option.value = s.id;
        option.textContent = s.title;
        select.appendChild(option);
      });
    }).catch(function () {});
  }

  el('login').onclick = function () {
    var error = el('login-error');
    error.classList.add('d-none');
    api('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': deviceId },
      body: JSON.stringify({
        email: el('email').value,
        password: el('password').value,
        deviceId: deviceId,
      }),
    }).then(function () {
      el('password').value = '';
      return api('/api/auth/get-session');
    }).then(function (session) {
      if (!session || !session.user || session.user.role !== 'owner') {
        error.textContent = 'هذا الحساب ليس المالك.';
        error.classList.remove('d-none');
        return api('/api/auth/sign-out', { method: 'POST' }).catch(function () {});
      }
      showApp();
    }).catch(function (err) {
      error.textContent = loginReason(err);
      error.classList.remove('d-none');
    });
  };

  el('signout').onclick = function () {
    api('/api/auth/sign-out', { method: 'POST' }).catch(function () {}).then(showLogin);
  };

  el('user-search').oninput = function (event) {
    loadUsers(event.target.value);
  };

  el('session-search').oninput = function (event) {
    loadSessions(event.target.value);
  };

  el('item-search').oninput = function (event) {
    loadLibrary(event.target.value);
  };

  Array.prototype.forEach.call(document.querySelectorAll('#tabs [data-tab]'), function (tab) {
    tab.onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll('#tabs .nav-link'), function (n) {
        n.classList.toggle('active', n === tab);
      });
      ['users', 'subs', 'library', 'sessions', 'access', 'limits', 'alerts', 'audit'].forEach(function (name) {
        var panel = el('panel-' + name);
        if (panel) panel.hidden = name !== tab.dataset.tab;
      });
      if (tab.dataset.tab === 'access') loadAccess();
    };
  });

  function loadAnnouncement() {
    api('/v1/announcement').then(function (a) {
      el('ann-title').value = a.title || '';
      el('ann-text').value = a.text || '';
      el('ann-state').textContent = a.text ? 'منشور الآن' : 'لا يوجد إعلان';
    }).catch(function () {});
  }

  function publishAnnouncement(title, text) {
    api('/v1/admin/announcement', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: title, text: text }),
    }).then(function () {
      loadAnnouncement();
      el('ann-state').textContent = text ? 'تم النشر' : 'تم الإخفاء';
    }).catch(function () { el('ann-state').textContent = 'تعذر الحفظ'; });
  }

  el('ann-save').onclick = function () {
    var text = el('ann-text').value.trim();
    if (!text) { el('ann-state').textContent = 'اكتب نص الإعلان أولاً'; return; }
    publishAnnouncement(el('ann-title').value.trim(), text);
  };

  el('ann-clear').onclick = function () {
    el('ann-text').value = '';
    el('ann-title').value = '';
    publishAnnouncement('', '');
  };

  function loadAccess() {
    loadAnnouncement();
    api('/v1/admin/access').then(function (d) {
      el('access-mode').value = d.mode;
      el('access-trial').value = d.trial_days;
      el('access-state').textContent = 'الحسابات: ' + d.users + ' · لديهم وصول: ' + d.covered +
        ' · بلا وصول: ' + d.expired;
    }).catch(function () {});
  }

  el('access-save').onclick = function () {
    api('/v1/admin/access', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: el('access-mode').value, trial_days: Number(el('access-trial').value) }),
    }).then(function () { loadAccess(); el('access-state').textContent += ' — تم الحفظ'; })
      .catch(function () { el('access-state').textContent = 'تعذر الحفظ'; });
  };

  el('gift-scope').onchange = function () {
    el('gift-email-wrap').hidden = el('gift-scope').value !== 'user';
  };

  el('gift-send').onclick = function () {
    var scope = el('gift-scope').value;
    var payload = { scope: scope, days: Number(el('gift-days').value) };
    if (scope === 'user') payload.email = el('gift-email').value.trim();
    el('gift-state').textContent = 'جارٍ الإرسال…';
    api('/v1/admin/gift', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(function (d) {
      el('gift-state').textContent = 'تم إهداء ' + d.days + ' يوم إلى ' + d.granted + ' حساب.';
    }).catch(function (e) {
      el('gift-state').textContent = e.status === 400 ? 'تحقق من الأيام أو البريد' : 'تعذر إرسال الهدية';
    });
  };

  el('upload').onclick = function () {
    var file = el('upload-file').files[0];
    var title = el('upload-title').value.trim();
    var section = el('upload-section').value;
    var out = el('upload-result');
    if (!file || !title || !section) {
      out.textContent = 'اختر القسم والعنوان والملف.';
      return;
    }
    var form = new FormData();
    form.append('sectionId', section);
    form.append('title', title);
    form.append('file', file);
    out.textContent = 'جارٍ التشفير والرفع...';
    api('/v1/admin/items', { method: 'POST', body: form }).then(function (res) {
      out.textContent = 'تم: ' + res.chunks + ' قطعة مشفّرة، ' + res.bytes + ' بايت.';
      el('upload-title').value = '';
      el('upload-file').value = '';
    }).catch(function () { out.textContent = 'فشل الرفع.'; });
  };

  api('/api/auth/get-session').then(function (session) {
    if (session && session.user && session.user.role === 'owner') { showApp(); } else { showLogin(); }
  }).catch(showLogin);
})();
`;

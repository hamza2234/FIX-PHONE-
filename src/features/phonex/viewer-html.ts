function jsString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ')
}

/**
 * محرّك العرض: يبدأ بأفضل ملاءمة للصفحة (كاملة داخل الشاشة)، ثم تكبير
 * بإصبعين حتى 64×، سحب مع تقييد صارم يمنع خروج المحتوى عن الشاشة، نقر
 * مزدوج، وإعادة رسم صفحات PDF بدقة أعلى عند التكبير.
 */
const ENGINE = `
<style>
  html,body{margin:0;height:100%;background:#000;overflow:hidden;font-family:-apple-system,system-ui,sans-serif;
    -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;overscroll-behavior:none}
  #stage{position:fixed;inset:0;overflow:hidden;touch-action:none;background:#000;contain:paint}
  #content{position:absolute;left:0;top:0;width:max-content;transform-origin:0 0;will-change:transform;
    line-height:0;font-size:0}
  #content img{display:block;max-width:none;image-rendering:auto}
  .page{position:relative;background:#fff;margin:0 auto;box-shadow:0 2px 14px #000a;width:max-content}
  /* الفراغ بين الصفحات عبر الهامش العلوي فقط، فلا يبقى هامش زائد أسفل آخر
     صفحة يُحسب في الارتفاع فيظهر فراغ أسود أسفل المخطط. */
  .page + .page{margin-top:12px}
  .page canvas{display:block;background:#fff}
  .wm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;overflow:hidden}
  .wm span{color:rgba(0,0,0,.06);font-size:22px;font-weight:900;transform:rotate(-28deg);white-space:nowrap}
  #hud{position:fixed;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;gap:10px;
    padding:12px 12px calc(18px + var(--sb,0px));background:linear-gradient(to top,#000e,#0000);z-index:30}
  .btn{background:#1b1b23;color:#fff;border:1px solid #2e2e3a;border-radius:14px;min-width:52px;height:48px;
    font-size:20px;font-weight:800;display:flex;align-items:center;justify-content:center}
  .btn:active{background:#FF7A18;border-color:#FF7A18}
  #pct{color:#fff;font-size:13px;font-weight:800;min-width:62px;text-align:center;background:#1b1b23;
    border:1px solid #2e2e3a;border-radius:14px;height:48px;display:flex;align-items:center;justify-content:center}
  #msg{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#8a8a96;font-size:14px;
    text-align:center;padding:28px;line-height:24px;z-index:10}
</style>
<div id="stage"><div id="content"></div></div>
<div id="msg">جارٍ التحميل…</div>
<div id="hud">
  <button class="btn" id="out">−</button>
  <button class="btn" id="fit">⤢</button>
  <div id="pct">100%</div>
  <button class="btn" id="in">+</button>
</div>
<script>
(function(){
  var stage=document.getElementById('stage'), content=document.getElementById('content'),
      pct=document.getElementById('pct'), msg=document.getElementById('msg'),
      hud=document.getElementById('hud');
  var s=1, tx=0, ty=0, W=0, H=0, cw=0, ch=0, pw=0, ph=0,
      MIN=0.02, MAX=64, fitScale=1, interacted=false, fitMode='page';
  /* ارتفاع شريط الأزرار يُقاس لا يُفترض، حتى لا يغطّي أسفل الصفحة. */
  function availH(){ var hh=hud?hud.offsetHeight:0;
    return Math.max(120,(H||window.innerHeight)-hh); }
  /*
   * WebView على أندرويد قد يوسّع منفذ التخطيط إذا كان المحتوى أعرض من الشاشة
   * (أو إذا كبّر المستخدم خط النظام)، فيصير clientWidth أكبر من العرض المرئي
   * ويُحسب التصغير على عرض وهمي فيُقصّ المخطط من اليمين. المنفذ المرئي هو
   * المرجع الصحيح دائمًا.
   */
  function vw(){ var v=window.visualViewport; return v?Math.round(v.width):0; }
  function vh(){ var v=window.visualViewport; return v?Math.round(v.height):0; }
  function measure(){
    W=Math.min(stage.clientWidth||1e9, vw()||1e9);
    H=Math.min(stage.clientHeight||1e9, vh()||1e9);
    if(!isFinite(W)||W<=0) W=window.innerWidth||390;
    if(!isFinite(H)||H<=0) H=window.innerHeight||844;
    cw=content.offsetWidth||0; ch=content.offsetHeight||0;
    var f=content.firstElementChild;
    pw=f?f.offsetWidth:cw; ph=f?f.offsetHeight:ch;
  }
  /*
   * التقييد هو جوهر الإصلاح: لا يُسمح للمحتوى بأن يخرج من الشاشة أو يترك
   * فراغًا. عند التصغير يتوسّط، وعند التكبير تبقى حافة المحتوى ملتصقة بحافة
   * الشاشة على الأكثر. بدونه كان أي سحب خفيف أو ضغطة تصغير تدفع المخطط خارج
   * الإطار فيظهر مقصوصًا من اليمين أو الأعلى أو الأسفل.
   */
  function clampView(){
    var cwid=cw*s, chei=ch*s, ah=availH();
    if(cwid<=W){ tx=(W-cwid)/2; }
    else { tx=Math.min(0,Math.max(W-cwid,tx)); }
    if(chei<=ah){ ty=Math.max(0,(ah-chei)/2); }
    else { ty=Math.min(0,Math.max(ah-chei,ty)); }
  }
  function apply(){
    clampView();
    content.style.transform='translate3d('+tx+'px,'+ty+'px,0) scale('+s+')';
    pct.textContent=Math.round(s*100)+'%';
  }
  /* الملاءمة الافتراضية: الصفحة الأولى كاملة داخل المساحة المتاحة. */
  function fitPage(){ measure(); if(!pw||!ph) return;
    s=Math.min(W/pw, availH()/ph); if(!(s>0)) s=1;
    fitScale=s; tx=0; ty=0; apply(); }
  function fitWidth(){ measure(); if(!pw) return;
    s=W/pw; fitScale=s; tx=0; ty=0; apply(); }
  function doFit(){ if(fitMode==='width') fitWidth(); else fitPage(); }
  /* شبكة أمان: إن بقي المحتوى أعرض أو أطول من المساحة بعد أي حساب نعيد
     الملاءمة، فلا يظهر أي جزء مقصوصًا مهما تغيّر المقاس. */
  function guard(){
    measure();
    /* لا نُلغي تكبير المستخدم: التقييد في apply() يمنع خروج المحتوى أصلًا. */
    if(interacted) return;
    if(pw&&ph&&(cw*s>W+1||ch*s>availH()+1)) doFit();
  }
  function zoomAt(f,cx,cy){ interacted=true;
    var ns=Math.min(MAX,s*f);
    /* التصغير إلى ما دون الملاءمة يعود تلقائيًا إلى الملاءمة الكاملة، فلا
       يبقى المخطط صغيرًا في زاوية الشاشة أو مقصوصًا بعد عدة تصغيرات. */
    if(ns<=fitScale*1.02){ doFit(); return; }
    var k=ns/s;
    tx=cx-(cx-tx)*k; ty=cy-(cy-ty)*k; s=ns; apply(); }
  var pts={}, lastDist=0, lastMid=null, panning=false, last=null, moved=0;
  function dist(a,b){var dx=a.x-b.x,dy=a.y-b.y;return Math.sqrt(dx*dx+dy*dy);}
  function mid(a,b){return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};}
  function count(){var n=0,k;for(k in pts) if(pts.hasOwnProperty(k)) n++;return n;}
  function firstTwo(){
    var ids=[],k; for(k in pts) if(pts.hasOwnProperty(k)) ids.push(k);
    return [pts[ids[0]],pts[ids[1]]];
  }
  stage.addEventListener('touchstart',function(e){
    for(var i=0;i<e.changedTouches.length;i++){
      var t=e.changedTouches[i]; pts[t.identifier]={x:t.clientX,y:t.clientY};
    }
    var n=count();
    if(n===1){ panning=false; moved=0; last=pts[Object.keys(pts)[0]]; }
    else if(n>=2){ panning=true; moved=99;
      var a=firstTwo(); lastDist=dist(a[0],a[1]); lastMid=mid(a[0],a[1]); }
  },{passive:false});
  stage.addEventListener('touchmove',function(e){
    e.preventDefault();
    for(var i=0;i<e.changedTouches.length;i++){
      var t=e.changedTouches[i];
      if(pts[t.identifier]) pts[t.identifier]={x:t.clientX,y:t.clientY};
    }
    var n=count();
    if(n>=2){
      var a=firstTwo(), d=dist(a[0],a[1]), m=mid(a[0],a[1]);
      if(lastDist>0) zoomAt(d/lastDist,m.x,m.y);
      if(lastMid){ tx+=m.x-lastMid.x; ty+=m.y-lastMid.y; apply(); }
      lastDist=d; lastMid=m;
    } else if(n===1){
      var p=pts[Object.keys(pts)[0]];
      /* عتبة 8 بكسل: لمسة الإصبع الأولى لا تحرّك المخطط، فلا يبدأ العرض مقصوصًا. */
      if(!panning && last){ moved+=Math.abs(p.x-last.x)+Math.abs(p.y-last.y);
        if(moved>8){ panning=true; interacted=true; } }
      if(panning && last){ tx+=p.x-last.x; ty+=p.y-last.y; apply(); }
      last=p;
    }
  },{passive:false});
  function endTouch(e){
    for(var i=0;i<e.changedTouches.length;i++) delete pts[e.changedTouches[i].identifier];
    var n=count();
    if(n<2){ lastDist=0; lastMid=null; }
    if(n===1){ panning=false; moved=0; last=pts[Object.keys(pts)[0]]; }
    if(n===0){ panning=false; last=null; onZoomEnd(); }
  }
  stage.addEventListener('touchend',endTouch);
  stage.addEventListener('touchcancel',endTouch);
  var lastTap=0, lx=0, ly=0;
  stage.addEventListener('click',function(e){
    var now=Date.now();
    if(now-lastTap<300 && Math.abs(e.clientX-lx)<40 && Math.abs(e.clientY-ly)<40){
      /* النقر المزدوج يعيد الملاءمة بدل التصغير إلى نسبة عشوائية. */
      if(s>fitScale*1.2) doFit(); else zoomAt(2.6,e.clientX,e.clientY);
      onZoomEnd(); lastTap=0;
    } else { lastTap=now; lx=e.clientX; ly=e.clientY; }
  });
  document.getElementById('in').onclick=function(){zoomAt(1.4,W/2,availH()/2);onZoomEnd();};
  document.getElementById('out').onclick=function(){zoomAt(1/1.4,W/2,availH()/2);onZoomEnd();};
  document.getElementById('fit').onclick=function(){doFit();onZoomEnd();};

  /* ---------- فأرة ولوحة مفاتيح: سطح المكتب ووندوز ---------- */
  var mDown=false, mLast=null;
  stage.style.cursor='grab';
  stage.addEventListener('mousedown',function(e){
    if(e.button!==0) return;
    mDown=true; mLast={x:e.clientX,y:e.clientY};
    stage.style.cursor='grabbing'; e.preventDefault();
  });
  window.addEventListener('mousemove',function(e){
    if(!mDown||!mLast) return;
    interacted=true;
    tx+=e.clientX-mLast.x; ty+=e.clientY-mLast.y;
    mLast={x:e.clientX,y:e.clientY}; apply();
  });
  window.addEventListener('mouseup',function(){
    if(!mDown) return;
    mDown=false; mLast=null; stage.style.cursor='grab'; onZoomEnd();
  });
  /* عجلة الفأرة تُكبّر عند مؤشر الفأرة نفسه، وShift+العجلة تُمرّر أفقيًا. */
  stage.addEventListener('wheel',function(e){
    e.preventDefault();
    if(e.shiftKey && !e.ctrlKey){
      tx-=e.deltaY; apply();
    } else {
      zoomAt(Math.pow(1.0015,-e.deltaY), e.clientX, e.clientY);
      onZoomEnd();
    }
  },{passive:false});
  window.addEventListener('keydown',function(e){
    var k=e.key;
    if(k==='Escape'){ post('close'); return; }
    if(k==='+'||k==='='){ zoomAt(1.25,W/2,availH()/2); onZoomEnd(); e.preventDefault(); return; }
    if(k==='-'||k==='_'){ zoomAt(1/1.25,W/2,availH()/2); onZoomEnd(); e.preventDefault(); return; }
    if(k==='0'){ doFit(); onZoomEnd(); e.preventDefault(); return; }
    if(k==='ArrowUp'){ ty+=40; apply(); e.preventDefault(); return; }
    if(k==='ArrowDown'){ ty-=40; apply(); e.preventDefault(); return; }
    if(k==='ArrowLeft'){ tx+=40; apply(); e.preventDefault(); return; }
    if(k==='ArrowRight'){ tx-=40; apply(); e.preventDefault(); return; }
  });
  /* لا نعرض نص الخطأ التقني ولا الرابط للمستخدم أبدًا. */
  function fail(){ failText('تعذّر فتح المخطط الآن. أعد المحاولة بعد قليل.'); }
  function failText(t){ msg.style.display='flex'; msg.textContent=t; }
  /* تنزيل واحد كامل للملف بدل ترك pdf.js يطلب النطاقات. */
  function load(url,cb){
    fetch(url,{cache:'no-store'}).then(function(r){
      if(!r.ok){ cb({status:r.status}); return null; }
      return r.arrayBuffer();
    }).then(function(b){ if(b) cb(null,b); })
      .catch(function(){ cb({status:0}); });
  }
  /* إن لم يصل رد من التطبيق (أو تعذّر الحصول على رابط جديد) نُظهر الرسالة
     الودّية بدل أن تبقى الشاشة على «جارٍ التحميل» إلى الأبد. */
  function retry(){ try{ if(window.ReactNativeWebView)
    window.ReactNativeWebView.postMessage('retry'); }catch(e){}
    setTimeout(function(){ fail(); },4000); }
  var onZoomEnd=function(){};
  window.__engine={stage:stage,content:content,msg:msg,fit:doFit,fitPage:fitPage,fitWidth:fitWidth,
    zoomAt:zoomAt,setFitMode:function(m){fitMode=m;},setZoomEnd:function(f){onZoomEnd=f;},fail:fail,
    failText:failText,load:load,retry:retry,getW:function(){return W||window.innerWidth;},
    getH:function(){return availH();},
    /* مقياس التكبير قابل للضبط من الاختبار الآلي. */
    setScale:function(v){ s=v; apply(); },
    getScale:function(){ return s; },
    /* تشخيص المقاسات الفعلية بعد الملاءمة — يُنسخ من شاشة الخطأ عند الحاجة. */
    diag:function(tag){ measure();
      var o={tag:tag,W:Math.round(W),H:Math.round(availH()),cw:cw,ch:ch,pw:pw,ph:ph,
        s:Number(s.toFixed(3)),right:Math.round(tx+cw*s),bottom:Math.round(ty+ch*s)};
      try{ if(window.ReactNativeWebView)
        window.ReactNativeWebView.postMessage('fit:'+JSON.stringify(o)); }catch(e){} },
    /* إعادة الضبط تلقائيًا بعد تغيّر المقاس فقط ما لم يكبر/يحرّك المستخدم الصفحة */
    refit:function(){ if(!interacted) doFit(); else apply(); },
    /* بعض WebView لا يثبّت أبعاد الصفحة إلا بعد عدة إطارات، فنعيد الملاءمة
       حتى تستقر — وإلا بقي المخطط بمقاسه الأصلي فبدا مقصوصًا. */
    settle:function(tries){ tries=tries||12;
      (function tick(){
        measure();
        if(!interacted){ doFit(); }
        if(--tries>0) setTimeout(tick,80);
      })(); },
    setInset:function(px){ document.documentElement.style.setProperty('--sb',(px||0)+'px'); },
    getPage:function(){ return content.firstElementChild; },
    getScale:function(){return s;}};
  /*
   * أي تغيّر في مقاس المحتوى (صفحة وصلت متأخرة، إعادة رسم بدقة أعلى، دوران
   * الشاشة) يُعيد الملاءمة ما لم يكن المستخدم قد كبّر بنفسه. هذا يُغلق باب
   * القصّ نهائيًا: العرض يتبع المحتوى الفعلي لا لحظة التحميل.
   */
  if(window.ResizeObserver){
    try{ new ResizeObserver(function(){ guard(); }).observe(content); }catch(e){}
  }
})();
</script>
`

function viewerHtml(url: string, watermark: string): string {
  const src = jsString(url)
  const wm = jsString(watermark)
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"/>
</head><body>
${ENGINE}
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
<script>
(function(){
  var E=window.__engine, URL_="${src}", WM="${wm}";
  var MAXSIDE=3072, MAXCSS=2400, tried=false;
  var DPR=Math.min(window.devicePixelRatio||1,3);

  function post(m){ try{ if(window.ReactNativeWebView)
    window.ReactNativeWebView.postMessage(m); }catch(e){} }
  function diag(d){ d.dpr=DPR; d.vw=Math.round((window.visualViewport||{}).width||0);
    d.cw=document.getElementById('stage').clientWidth; post('diag:'+JSON.stringify(d)); }

  /*
   * نُنزّل الملف مرة واحدة بأنفسنا ثم نقرأ أول بايتاته: بعض الملفات صور
   * بامتداد pdf وبعضها العكس، والامتداد وحده لا يكفي. وهذا أيضًا يمنع
   * طلبات النطاقات المتعددة التي كانت تستهلك رمز التنزيل قصير العمر.
   */
  function sniff(buf){
    var u=new Uint8Array(buf.slice(0,12));
    if(u[0]===0x25&&u[1]===0x50&&u[2]===0x44&&u[3]===0x46) return 'pdf';
    if(u[0]===0x89&&u[1]===0x50&&u[2]===0x4e&&u[3]===0x47) return 'png';
    if(u[0]===0xff&&u[1]===0xd8) return 'jpg';
    if(u[0]===0x47&&u[1]===0x49&&u[2]===0x46) return 'gif';
    if(u[0]===0x52&&u[1]===0x49&&u[2]===0x46&&u[3]===0x46) return 'webp';
    if(u[0]===0x50&&u[1]===0x4b) return 'zip';
    if(u[0]===0x52&&u[1]===0x61&&u[2]===0x72) return 'zip';
    return 'unknown';
  }
  function mimeOf(k){ return k==='png'?'image/png':k==='jpg'?'image/jpeg':
    k==='gif'?'image/gif':'image/webp'; }

  function onErr(d){
    diag(d);
    if(d.stage==='fetch'&&d.status===404){
      /* الملف غير موجود في التخزين — رمز جديد لا ينفع، فنُبلّغ التطبيق. */
      try{ if(window.ReactNativeWebView)
        window.ReactNativeWebView.postMessage('missing'); }catch(e){}
      E.failText('هذا الملف غير متوفر على الخادم حاليًا. جرّب ملفًا آخر أو أبلغ الدعم.');
      return;
    }
    if(!tried){ tried=true; E.retry(); } else E.fail();
  }

  /* ---------- صورة: العنصر الأصلي بدقته الكاملة ---------- */
  var imgEl=null;
  function showImage(buf, kind){
    imgEl=new Image();
    var url=URL.createObjectURL(new Blob([buf],{type:mimeOf(kind)}));
    imgEl.onload=function(){
      var nw=imgEl.naturalWidth||1, nh=imgEl.naturalHeight||1;
      /*
       * 1 بكسل صورة = 1 بكسل CSS، والصورة الأصلية هي المعروضة لا نسخة مرسومة
       * في لوحة قماشية محدودة بـ2048: تلك اللوحة كانت تُقرأ منها البكسلات عند
       * التكبير فيظهر المخطط ضبابيًا ومشوّهًا. المتصفح الآن يعيد أخذ العينات
       * من الملف الأصلي عند كل مقاس، فتبقى الدقة كاملة حتى أقصى تكبير.
       */
      imgEl.style.display='block';
      imgEl.style.maxWidth='none';
      imgEl.style.width=nw+'px';
      imgEl.style.height=nh+'px';
      var wrap=document.createElement('div');
      wrap.style.position='relative';wrap.style.display='inline-block';wrap.style.lineHeight='0';
      wrap.appendChild(imgEl);
      if(WM){var w=document.createElement('div');w.className='wm';
        var sp=document.createElement('span');sp.textContent=WM;w.appendChild(sp);wrap.appendChild(w);}
      E.content.appendChild(wrap);
      E.msg.style.display='none';
      E.setFitMode('page');E.fit();E.settle();E.diag('image');
      URL.revokeObjectURL(url);
    };
    imgEl.onerror=function(){ onErr({stage:'img'}); };
    imgEl.src=url;
  }

  /* ---------- PDF: صفحة أساسية + بلاطة بدقة الجهاز عند التكبير ---------- */
  var doc=null, pages=[], timer=null, TILE_MAX=3072;
  /*
   * دقة الصفحة الأساسية: تكفي لعرض الصفحة كاملة داخل الشاشة، لا للتكبير.
   * عند التكبير تُرسم «بلاطة» للمنطقة المرئية وحدها بدقة الجهاز الحقيقية،
   * فيبقى النص والمسارات واضحة عند أي نسبة تكبير بدل أن تُمدّ بكسلات قليلة.
   */
  function baseQuality(p){
    /* الدقة الأساسية تُحسب من مقاس الملاءمة لا من التكبير الحالي، فتبقى
       الصفحة الأساسية خفيفة والتكبير يعالجه البلاط. */
    var fit=Math.min(E.getW()/Math.max(1,p.cssW),E.getH()/Math.max(1,p.cssH));
    var dispW=Math.max(1,p.cssW*Math.max(fit,0.1));
    var pxW=Math.max(64,Math.min(MAXSIDE,Math.round(dispW*DPR)));
    var pxH=Math.round(pxW*p.cssH/p.cssW);
    if(pxH>MAXSIDE){pxH=MAXSIDE;pxW=Math.max(64,Math.round(pxH*p.cssW/p.cssH));}
    return {pxW:pxW,pxH:pxH,q:p.cssW>0?pxW/p.cssW:1};
  }
  function renderBase(i){
    var p=pages[i]; if(!p||p.rendering) return;
    var b=baseQuality(p);
    if(p.renderedQuality&&p.renderedQuality>=b.q*0.98) return;
    p.rendering=true;
    var vp=p.page.getViewport({scale:b.q});
    var next=document.createElement('canvas');
    next.width=Math.max(1,Math.round(vp.width));
    next.height=Math.max(1,Math.round(vp.height));
    next.style.display='block';
    next.style.width=p.cssW+'px';
    next.style.height=p.cssH+'px';
    p.page.render({canvasContext:next.getContext('2d'), viewport:vp}).promise.then(function(){
      if(p.canvas&&p.canvas.parentNode) p.canvas.parentNode.replaceChild(next,p.canvas);
      p.canvas=next;
      p.renderedQuality=b.q; p.rendering=false;
    }).catch(function(){ p.rendering=false; });
  }
  /* البلاطة: المنطقة المرئية فقط، ببكسل جهاز لكل نقطة صفحة. */
  function renderTile(i){
    var p=pages[i]; if(!p||p.tiling||!p.wrap) return;
    var s=E.getScale(); if(!(s>0)) return;
    var dev=s*DPR;
    var baseQ=p.renderedQuality||0;
    if(dev<=baseQ*1.15){                       /* الأساسية تكفي: لا بلاطة */
      if(p.tile){ if(p.tile.parentNode) p.tile.parentNode.removeChild(p.tile); p.tile=null; }
      return;
    }
    var st=E.stage.getBoundingClientRect();
    var pr=p.wrap.getBoundingClientRect();
    if(!pr.width||!pr.height) return;
    var x0=(st.left-pr.left)/s, y0=(st.top-pr.top)/s;
    var x1=x0+st.width/s, y1=y0+st.height/s;
    x0=Math.max(0,Math.min(p.cssW,x0)); x1=Math.max(0,Math.min(p.cssW,x1));
    y0=Math.max(0,Math.min(p.cssH,y0)); y1=Math.max(0,Math.min(p.cssH,y1));
    if(x1-x0<2||y1-y0<2) return;
    var mx=(x1-x0)*0.12, my=(y1-y0)*0.12;
    x0=Math.max(0,x0-mx); y0=Math.max(0,y0-my);
    x1=Math.min(p.cssW,x1+mx); y1=Math.min(p.cssH,y1+my);
    var tw=(x1-x0)*dev, th=(y1-y0)*dev;
    var k=Math.min(1, TILE_MAX/Math.max(tw,th));
    var scale=dev*k;
    p.tiling=true;
    var vp=p.page.getViewport({scale:scale});
    var cv=document.createElement('canvas');
    cv.width=Math.max(1,Math.round((x1-x0)*scale));
    cv.height=Math.max(1,Math.round((y1-y0)*scale));
    cv.style.position='absolute';
    cv.style.left=x0+'px'; cv.style.top=y0+'px';
    cv.style.width=(x1-x0)+'px'; cv.style.height=(y1-y0)+'px';
    cv.style.pointerEvents='none';
    var ctx=cv.getContext('2d');
    ctx.translate(-x0*scale,-y0*scale);
    p.page.render({canvasContext:ctx, viewport:vp}).promise.then(function(){
      p.tiling=false;
      if(p.tile&&p.tile.parentNode) p.tile.parentNode.removeChild(p.tile);
      p.tile=cv; p.wrap.appendChild(cv);
    }).catch(function(){ p.tiling=false; });
  }
  function renderVisible(q){
    if(!doc) return;
    var st=E.stage.getBoundingClientRect();
    for(var i=0;i<pages.length;i++){
      var p=pages[i], r=p.canvas.getBoundingClientRect();
      var near=r.bottom>st.top-600&&r.top<st.bottom+600;
      if(near){ renderBase(i); continue; }
      /*
       * الصفحات البعيدة تُفرَّغ ذاكرتها: مستند من خمسين صفحة بدقة الجهاز
       * يتجاوز مئات الميغابايت ويُسقط التطبيق. تُعاد الرسم عند العودة إليها.
       */
      if(r.bottom<st.top-2500||r.top>st.bottom+2500){
        if(p.canvas.width>1){ p.canvas.width=1; p.canvas.height=1; p.renderedQuality=0; }
        if(p.tile){ if(p.tile.parentNode) p.tile.parentNode.removeChild(p.tile); p.tile=null; }
      }
    }
  }
  function sharpNow(){
    if(!doc) return;
    var st=E.stage.getBoundingClientRect();
    for(var i=0;i<pages.length;i++){
      var r=pages[i].canvas.getBoundingClientRect();
      if(r.bottom>st.top-200&&r.top<st.bottom+200) renderTile(i);
    }
  }
  E.setZoomEnd(function(){ if(timer) clearTimeout(timer); timer=setTimeout(sharpNow,180); });
  /* مقابس الاختبار الآلي للبلاطة (السكربت الثاني يرى صفحات PDF). */
  window.__tile={pages:pages,renderTile:renderTile,renderBase:renderBase,
    showPdf:showPdf,renderVisible:renderVisible};

  function showPdf(buf){
    pdfjsLib.getDocument({data:new Uint8Array(buf), disableRange:true, disableStream:true})
      .promise
      .then(function(d){
        doc=d;
        return d.getPage(1).then(function(){
          var jobs=[];
          for(var n=1;n<=d.numPages;n++){
            jobs.push((function(num){
              return d.getPage(num).then(function(pg){
                /* 1pt = 1px CSS: المقاس الحقيقي للصفحة لا عرض الشاشة. */
                var vpCss=pg.getViewport({scale:1});
                var wrap=document.createElement('div');wrap.className='page';
                var cv=document.createElement('canvas');
                cv.style.width=Math.floor(vpCss.width)+'px';
                cv.style.height=Math.floor(vpCss.height)+'px';
                cv.style.display='block';
                wrap.appendChild(cv);
                if(WM){var w=document.createElement('div');w.className='wm';
                  var sp=document.createElement('span');sp.textContent=WM;w.appendChild(sp);wrap.appendChild(w);}
                E.content.appendChild(wrap);
                pages.push({page:pg,canvas:cv,wrap:wrap,cssW:Math.floor(vpCss.width),
                  cssH:Math.floor(vpCss.height),renderedQuality:0,rendering:false,
                  tiling:false,tile:null});
              });
            })(n));
          }
          return Promise.all(jobs);
        });
      })
      .then(function(){
        E.msg.style.display='none';
        E.setFitMode('page');
        E.fit();E.settle();E.diag('pdf');
        renderBase(0);
        setTimeout(function(){renderVisible(1);},120);
      })
      .catch(function(e){
        onErr({stage:'pdf', name:(e&&e.name)||'', msg:String((e&&e.message)||'').slice(0,90)});
      });
  }

  /* ---------- التحميل ---------- */
  E.load(URL_, function(err, buf){
    if(err){ onErr({stage:'fetch', status:err.status||0}); return; }
    var kind=sniff(buf);
    diag({stage:'bytes', n:buf.byteLength, magic:kind});
    if(kind==='pdf'){ showPdf(buf); return; }
    if(kind==='zip'){ E.failText('هذا الملف مضغوط ولا يمكن عرضه داخل التطبيق.'); return; }
    showImage(buf, kind==='unknown'?'jpg':kind);
  });

  window.addEventListener('resize',function(){E.refit();});
  window.addEventListener('orientationchange',function(){setTimeout(function(){E.refit();},250);});
  if(window.visualViewport) window.visualViewport.addEventListener('resize',function(){E.refit();});
})();
</script>
</body></html>`
}

export function buildViewerHtml(
  url: string,
  watermark: string,
  _kind = '',
  bottomInset = 0,
): string {
  const html = viewerHtml(url, watermark)
  const inset = Math.max(0, Math.round(bottomInset))
  if (!inset) return html
  /* المساحة الآمنة أسفل الشاشة (شريط النظام) تُطرح من المساحة المتاحة، وإلا
     جلس أسفل المخطط تحت الشريط فظهر مقصوصًا. */
  return html.replace(
    '<body>',
    `<body><script>document.documentElement.style.setProperty('--sb','${inset}px');</script>`,
  )
}

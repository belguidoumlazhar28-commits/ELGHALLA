# إعداد API لتقارير ELGHALLA

يخزن هذا الـ API التقرير في D1، ويجعل QR يحتوي رابطاً ومعرّفاً عشوائياً فقط. من يملك الرابط يستطيع قراءة التقرير، ولا توجد واجهة تعديل في رابط QR.

## 1. إنشاء قاعدة البيانات

1. أنشئ حساب Cloudflare وافتح **Workers & Pages → D1 SQL Database**.
2. أنشئ قاعدة باسم `elghalla-reports`.
3. افتح **Console** للقاعدة ونفّذ محتوى `schema.sql`.

## 2. إنشاء Worker

1. افتح **Workers & Pages → Create → Worker** وأنشئ `elghalla-report-api`.
2. الصق محتوى `worker.js` في محرر Worker ثم احفظ وانشر.
3. من إعدادات Worker أضف **D1 database binding**:
   - Variable name: `DB`
   - Database: `elghalla-reports`
4. أضف متغيراً عادياً باسم `ALLOWED_ORIGIN` وقيمة:
   `https://belguidoumlazhar28-commits.github.io`
5. أعد نشر Worker. احتفظ بعنوانه `https://....workers.dev`.
6. افتح `https://....workers.dev/health` وتأكد أن الرد هو `{"ok":true}`.

## 3. ربط الموقع

في `api-config.js` ضع عنوان Worker من حسابك:

```js
window.ELGHALLA_API_BASE = "https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev";
```

ارفع `index.html` و`api-config.js` إلى جذر مستودع GitHub Pages. ملفات `worker.js` و`schema.sql` تُستخدمان في Cloudflare، ولا تحتويان أسراراً.

## ملاحظات

- رابط QR عامّ القراءة لمن يملكه؛ لا تضع فيه بيانات لا تريد مشاركتها مع حاملي الرابط.
- لا تضع كلمات مرور أو مفاتيح في `api-config.js`.
- يوجد حدّ أقصى 20 عملية حفظ لكل عنوان IP في الساعة، وحجم التقرير الأقصى 200KB.
- الخطة المجانية لها حدود استخدام ولا تقدم ضمان توافر تعاقدياً 24/7. خذ نسخة احتياطية من قاعدة D1 دورياً.
- تبقى التقارير في D1 إلى أن تحذفها يدوياً؛ وأي شخص لديه رابط QR يستطيع قراءة التقرير.
- راجع [حدود Workers المجانية](https://developers.cloudflare.com/workers/platform/pricing/) و[حدود D1](https://developers.cloudflare.com/d1/platform/pricing/).

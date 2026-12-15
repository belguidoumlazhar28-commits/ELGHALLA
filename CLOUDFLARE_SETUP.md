# إعداد Cloudflare لتقرير رئيس الورشة

1. افتح قاعدة D1 الموجودة باسم `elghalla-reports`.
2. نفّذ محتوى `schema.sql`.
3. إذا كانت قاعدة قديمة، نفّذ `migration_add_report_ref.sql` مرة واحدة قبل تحديث الـ Worker.
4. حدّث Worker الموجود بمحتوى `worker.js`.
5. تأكد من وجود binding باسم `DB` إلى قاعدة `elghalla-reports`.
6. تأكد أن المتغير `ALLOWED_ORIGIN` يساوي رابط GitHub Pages للموقع.
7. انشر مجلد الموقع مع `api-config.js` وملفات الواجهة والشعار.

صيغة المرجع النهائية:

`GHL-YYMMDD-XXXXXXXX`

التاريخ هو تاريخ إنشاء التقرير، والجزء الأخير معرف عشوائي فريد بطول 22 حرفاً في رابط QR. يمكن البحث في D1 برقم المرجع:

```sql
SELECT id, ref, created_at FROM reports WHERE ref = 'GHL-YYMMDD-XXXXXXXX';
```

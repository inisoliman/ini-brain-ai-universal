# Auto-Update — تحديثات تلقائية

## ما يفعله
يفحص المصادر المسجلة عند تفعيل الإعداد، حسب الفترة المحددة وأثناء تشغيل
VS Code. يبلغ عن فشل الفحص ولا يعتبره دليلًا على أن جميع المصادر محدثة.
التنزيل مربوط بالـcommit الذي تم فحصه؛ فشل التنزيل لا يسجل تحديثًا ناجحًا.

## الـsources
- ponytail
- caveman
- claude-token-efficient
- spec-kit
- superpowers
- graphify
- token-optimizer
- gstack
- codebase-memory-mcp
- delegate-skills

الفحص الدوري يعرض إشعارًا فقط. تطبيق الملفات يحتاج إجراءً صريحًا من المستخدم.

## الإعدادات
- `iniBrain.autoUpdate.enabled` (default: false)
- `iniBrain.autoUpdate.intervalHours` (default: 168 = أسبوع)
- `iniBrain.autoUpdate.requireApproval` (default: true)

## الأوامر
- `INI Brain: Check Upstream Updates`
- `INI Brain: Configure Auto-Update`

## ملاحظة
لا يحتاج API key. GitHub public API يسمح بـ60 req/h.

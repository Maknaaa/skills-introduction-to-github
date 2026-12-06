import { createContext, useContext, useEffect, useState } from 'react';

// Bilingual strings (English + Arabic). Missing Arabic keys fall back to English.
const AR = {
  'EIS SolarGuard': 'إيس سولار جارد', Overview: 'نظرة عامة', Tickets: 'البلاغات', Sites: 'المواقع', 'Spare Parts': 'قطع الغيار',
  Reports: 'التقارير', Users: 'المستخدمون', 'Sign in': 'تسجيل الدخول', 'Sign out': 'خروج', Email: 'البريد الإلكتروني', Password: 'كلمة المرور',
  'Open tickets': 'البلاغات المفتوحة', 'Critical alerts': 'تنبيهات حرجة', 'Low stock items': 'أصناف منخفضة المخزون', 'Active sites': 'المواقع النشطة',
  'Preventive today': 'صيانة وقائية اليوم', 'KPI dashboard': 'مؤشرات الأداء', Availability: 'جاهزية النظام', 'Preventive completion': 'إنجاز الصيانة الوقائية',
  'Response compliance': 'الالتزام بزمن الاستجابة', 'Resolution compliance': 'الالتزام بزمن الحل', 'Spare parts fill rate': 'معدل توفر القطع', 'Reporting timeliness': 'الالتزام بمواعيد التقارير',
  Target: 'الهدف', 'Site performance': 'أداء المواقع', Site: 'الموقع', State: 'الولاية', Status: 'الحالة', Priority: 'الأولوية', Critical: 'حرج', High: 'عالٍ', Medium: 'متوسط', Low: 'منخفض',
  'New ticket': 'بلاغ جديد', Title: 'العنوان', Description: 'الوصف', Create: 'إنشاء', Cancel: 'إلغاء', Close: 'إغلاق', Save: 'حفظ', Assign: 'تعيين', Start: 'بدء',
  'On time': 'في الوقت', 'At risk': 'معرّض للخطر', Breached: 'متأخر', Met: 'ملتزم', 'Audit trail': 'سجل التدقيق', 'Close ticket': 'إغلاق البلاغ',
  'Root cause category': 'فئة السبب الجذري', 'Root cause': 'السبب الجذري', 'Corrective action': 'الإجراء التصحيحي', Recommendations: 'التوصيات',
  Stock: 'المخزون', Requests: 'الطلبات', Quantity: 'الكمية', Justification: 'المبرر', Approve: 'موافقة', Reject: 'رفض', Issue: 'صرف', 'Low stock': 'مخزون منخفض',
  'Monthly Progress Report': 'التقرير الشهري', 'Incident report': 'تقرير الحادث', 'KPI report': 'تقرير مؤشرات الأداء', 'Stock report': 'تقرير المخزون', Generate: 'إنشاء',
  Month: 'الشهر', Equipment: 'المعدات', Readings: 'القراءات', 'Record reading': 'تسجيل قراءة', Name: 'الاسم', Role: 'الدور', Active: 'نشط', 'Add user': 'إضافة مستخدم',
  'Manager review': 'مراجعة المدير', 'UNICEF approval': 'موافقة اليونيسف', Requested: 'مطلوب', Issued: 'مصروف', Rejected: 'مرفوض',
};
const Ctx = createContext({ t: (s) => s, lang: 'en', setLang: () => {} });
export const useT = () => useContext(Ctx);

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(localStorage.getItem('sg_lang') || 'en');
  useEffect(() => {
    localStorage.setItem('sg_lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  const t = (s) => (lang === 'ar' && AR[s]) || s;
  return <Ctx.Provider value={{ t, lang, setLang }}>{children}</Ctx.Provider>;
}

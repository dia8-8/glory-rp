// Readable labels for the dashboards (question text instead of raw answer keys). Server only.
import { DEFAULT_INTERVIEW_FIELDS } from '@/lib/interview';
import { JOBS } from '@/lib/jobs';
import { TICKETS } from '@/lib/tickets';
import { CITYHALL } from '@/lib/cityhall';
import type { Labels } from '@/components/admin/AdminDashboard';

export function buildLabels(): Labels {
  const fields: Labels['fields'] = { rulesOk: { en: 'Accepted rules', ar: 'وافق على القوانين' } };
  const categories: Labels['categories'] = { interview: { en: 'Join interview', ar: 'مقابلة الانضمام' } };
  const addFields = (list: any[]) => {
    for (const f of list ?? []) fields[f.name] ??= { en: f.labelEn ?? f.name, ar: f.labelAr ?? f.name };
  };
  addFields(DEFAULT_INTERVIEW_FIELDS);
  for (const src of [JOBS, TICKETS, CITYHALL] as Record<string, any>[]) {
    for (const [k, v] of Object.entries(src)) {
      categories[k] = { en: v.titleEn ?? k, ar: v.titleAr ?? k };
      addFields(v.fields);
    }
  }
  return { fields, categories };
}

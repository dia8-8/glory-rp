// Accept / refuse messages for department (job) applications. Server only.
// Each department's chief edits them in Admin → Department applications; they're stored in
// site_settings under the key 'dept_messages' as { [jobKey]: { accept, reject } }.
import { db } from './db';
import { JOBS } from '@/lib/jobs';

export type DeptMessages = { accept: string; reject: string };
export const MAX_MESSAGE = 1500; // Discord DMs allow 2000 characters

/** Placeholders the chief can use: {name} {department} {department_ar} */
export const DEFAULT_MESSAGES: DeptMessages = {
  accept:
    '✅ Congratulations {name}! Your application to the {department} has been accepted. Contact the department leadership on Discord for your next steps.\n\n' +
    '✅ مبروك {name}! تم قبول طلبك في {department_ar}. تواصل مع قيادة القسم في الديسكورد لمعرفة الخطوات القادمة.',
  reject:
    '❌ Hello {name}, thank you for applying to the {department}. Unfortunately your application was not accepted this time.\n\n' +
    '❌ مرحبًا {name}، شكرًا لتقديمك في {department_ar}. للأسف لم يتم قبول طلبك هذه المرة.',
};

async function readAll(): Promise<Record<string, Partial<DeptMessages>>> {
  const client = db();
  if (!client) return {};
  const { data, error } = await client.from('site_settings').select('value').eq('key', 'dept_messages').maybeSingle();
  return !error && data?.value && typeof data.value === 'object' ? (data.value as Record<string, Partial<DeptMessages>>) : {};
}

/** Saved messages for each department (falling back to the defaults). */
export async function getDeptMessages(departments: string[]): Promise<Record<string, DeptMessages>> {
  const all = await readAll();
  return Object.fromEntries(
    departments.map((d) => [d, { accept: all[d]?.accept || DEFAULT_MESSAGES.accept, reject: all[d]?.reject || DEFAULT_MESSAGES.reject }])
  );
}

export async function saveDeptMessages(department: string, messages: DeptMessages, who: string) {
  const client = db();
  if (!client) throw new Error('Supabase is not configured');
  const all = await readAll();
  all[department] = messages;
  const { error } = await client
    .from('site_settings')
    .upsert({ key: 'dept_messages', value: all, updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Fills {name}, {department}, {department_ar} */
export function renderMessage(template: string, vars: { name: string; department: string }) {
  const job = (JOBS as Record<string, any>)[vars.department];
  return template
    .replaceAll('{name}', vars.name)
    .replaceAll('{department_ar}', job?.titleAr ?? vars.department)
    .replaceAll('{department}', job?.titleEn ?? vars.department)
    .slice(0, MAX_MESSAGE);
}

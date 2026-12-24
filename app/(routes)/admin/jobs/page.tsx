import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getLang } from '@/lib/i18n-server';
import { getAccess, departmentsFor } from '@/lib/server/discord';
import { db } from '@/lib/server/db';
import { buildLabels } from '@/lib/server/labels';
import { JOBS } from '@/lib/jobs';
import AdminDashboard from '@/components/admin/AdminDashboard';
import { Briefcase } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Department applications', robots: { index: false } };

/** Job applications, split by department: each chief sees only their department (admins see all). */
export default async function JobsAdminPage() {
  const isAr = getLang() === 'ar';
  const session = await getServerSession(authOptions);
  const access = await getAccess(session?.user?.id);
  const keys = departmentsFor(access);

  if (!keys.length) {
    return (
      <div className="card max-w-lg p-8">
        <Briefcase className="h-10 w-10 text-amber-300" />
        <h2 className="mt-4 text-2xl font-extrabold">{isAr ? 'لرؤساء الأقسام فقط' : 'Department chiefs only'}</h2>
        <p className="mt-2 text-white/60">
          {isAr
            ? 'تظهر طلبات الوظائف لرئيس كل قسم فقط (مثل رئيس الشرطة أو الإسعاف).'
            : 'Job applications are shown only to each department’s chief (for example the Police or EMS chief).'}
        </p>
      </div>
    );
  }

  const departments = keys.map((k) => ({ key: k, en: (JOBS as any)[k]?.titleEn ?? k, ar: (JOBS as any)[k]?.titleAr ?? k }));
  return <AdminDashboard mode="jobs" isAdmin={access.admin} departments={departments} labels={buildLabels()} configured={!!db()} />;
}

import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getAccess } from '@/lib/server/discord';
import { db } from '@/lib/server/db';
import { buildLabels } from '@/lib/server/labels';
import AdminDashboard from '@/components/admin/AdminDashboard';

export const dynamic = 'force-dynamic';

// Access is checked in admin/layout.tsx. Members who aren't staff go to the page they can use.
export default async function AdminPage() {
  const session = await getServerSession(authOptions);
  const access = await getAccess(session?.user?.id);
  if (!access.staff) redirect(access.chiefOf.length ? '/admin/jobs' : '/admin/store');
  return <AdminDashboard isAdmin={access.admin} labels={buildLabels()} configured={!!db()} />;
}

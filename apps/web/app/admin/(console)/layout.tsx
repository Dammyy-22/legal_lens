import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getServerUser } from '@/lib/supabase/server'
import {
  ADMIN_GATEWAY_COOKIE,
  verifyAdminGatewayCookie,
} from '@/lib/admin-gateway-cookie'
import { AdminShell } from '@/components/admin/AdminShell'

export default async function AdminConsoleLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getServerUser()
  if (!user) {
    redirect('/admin')
  }

  const cookieStore = await cookies()
  const gwSession = await verifyAdminGatewayCookie(
    cookieStore.get(ADMIN_GATEWAY_COOKIE)?.value,
    user.id,
  )
  if (!gwSession) {
    redirect('/admin')
  }

  const userName = (user.user_metadata?.full_name as string | undefined) ?? null
  return (
    <AdminShell userEmail={user.email ?? null} userName={userName}>
      {children}
    </AdminShell>
  )
}

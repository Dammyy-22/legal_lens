import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getServerUser } from '@/lib/supabase/server'
import { DashboardShell } from '@/components/DashboardShell'

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getServerUser()

  if (!user) {
    redirect('/auth/login')
  }

  const fullName = (user.user_metadata?.full_name as string | undefined) ?? null
  const isAdmin = user.app_metadata?.role === 'admin'

  return (
    <DashboardShell user={{ fullName, email: user.email ?? null, isAdmin }}>
      {children}
    </DashboardShell>
  )
}

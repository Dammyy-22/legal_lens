import { createClient } from '@/lib/supabase/server'
import DashboardOverview, { type DashboardActivitySnapshot } from './DashboardOverview'

export default async function DashboardPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const fullName = (user?.user_metadata?.full_name as string | undefined) ?? null

  const emptyActivity: DashboardActivitySnapshot = {
    conversations: [],
    documents: [],
    matters: [],
    upcomingTasks: [],
    savedSearches: [],
    agentRuns: [],
    notifications: [],
  }

  if (!user) {
    return <DashboardOverview fullName={fullName} activity={emptyActivity} />
  }

  const [convRes, docRes, matterRes, taskRes, searchRes, agentRes, notifRes] = await Promise.allSettled([
    supabase
      .from('conversations')
      .select('id, title, updated_at')
      .order('updated_at', { ascending: false })
      .limit(4),
    supabase
      .from('user_documents')
      .select('id, original_filename, processing_status, updated_at')
      .order('updated_at', { ascending: false })
      .limit(4),
    supabase
      .from('legal_matters')
      .select('id, title, status, practice_area, updated_at')
      .eq('status', 'open')
      .order('updated_at', { ascending: false })
      .limit(4),
    supabase
      .from('legal_matter_tasks')
      .select('id, title, due_date, matter_id')
      .is('completed_at', null)
      .not('due_date', 'is', null)
      .order('due_date', { ascending: true })
      .limit(5),
    supabase
      .from('saved_searches')
      .select('id, title, query, created_at')
      .order('created_at', { ascending: false })
      .limit(4),
    supabase
      .from('agent_runs')
      .select('id, agent_type, title, status, created_at')
      .order('created_at', { ascending: false })
      .limit(4),
    supabase
      .from('user_notifications')
      .select('id, category, title, body, link_href, created_at')
      .is('read_at', null)
      .order('created_at', { ascending: false })
      .limit(4),
  ])

  const activity: DashboardActivitySnapshot = {
    conversations: convRes.status === 'fulfilled' && !convRes.value.error ? (convRes.value.data ?? []) : [],
    documents: docRes.status === 'fulfilled' && !docRes.value.error ? (docRes.value.data ?? []) : [],
    matters: matterRes.status === 'fulfilled' && !matterRes.value.error ? (matterRes.value.data ?? []) : [],
    upcomingTasks: taskRes.status === 'fulfilled' && !taskRes.value.error ? (taskRes.value.data ?? []) : [],
    savedSearches: searchRes.status === 'fulfilled' && !searchRes.value.error ? (searchRes.value.data ?? []) : [],
    agentRuns: agentRes.status === 'fulfilled' && !agentRes.value.error ? (agentRes.value.data ?? []) : [],
    notifications: notifRes.status === 'fulfilled' && !notifRes.value.error ? (notifRes.value.data ?? []) : [],
  }

  return <DashboardOverview fullName={fullName} activity={activity} />
}

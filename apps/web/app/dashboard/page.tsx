import { createClient, getServerUser } from '@/lib/supabase/server'
import { deriveConversationTitle } from '@/lib/legal-triage'
import DashboardOverview, { type DashboardActivitySnapshot } from './DashboardOverview'

function isUntitled(title: string | null | undefined): boolean {
  const cleaned = (title ?? '').trim().toLowerCase()
  return !cleaned || cleaned === 'untitled conversation'
}

export default async function DashboardPage() {
  const [user, supabase] = await Promise.all([getServerUser(), createClient()])

  const fullName = (user?.user_metadata?.full_name as string | undefined) ?? null

  const emptyActivity: DashboardActivitySnapshot = {
    conversations: [],
    documents: [],
    matters: [],
    upcomingTasks: [],
    savedSearches: [],
    notifications: [],
  }

  if (!user) {
    return <DashboardOverview fullName={fullName} activity={emptyActivity} />
  }

  const [convRes, docRes, matterRes, taskRes, searchRes, notifRes] = await Promise.allSettled([
    supabase
      .from('conversations')
      .select('id, title, updated_at')
      .order('updated_at', { ascending: false })
      .limit(3),
    supabase
      .from('user_documents')
      .select('id, original_filename, processing_status, updated_at')
      .order('updated_at', { ascending: false })
      .limit(3),
    supabase
      .from('legal_matters')
      .select('id, title, status, practice_area, updated_at')
      .eq('status', 'open')
      .order('updated_at', { ascending: false })
      .limit(3),
    supabase
      .from('legal_matter_tasks')
      .select('id, title, due_date, matter_id')
      .is('completed_at', null)
      .not('due_date', 'is', null)
      .order('due_date', { ascending: true })
      .limit(3),
    supabase
      .from('saved_searches')
      .select('id, title, query, created_at')
      .order('created_at', { ascending: false })
      .limit(3),
    supabase
      .from('user_notifications')
      .select('id, category, title, body, link_href, created_at')
      .is('read_at', null)
      .order('created_at', { ascending: false })
      .limit(3),
  ])

  let conversations =
    convRes.status === 'fulfilled' && !convRes.value.error ? (convRes.value.data ?? []) : []

  const untitledConvs = conversations.filter((c) => isUntitled(c.title))
  if (untitledConvs.length > 0) {
    const untitledIds = untitledConvs.map((c) => c.id)
    const { data: firstMessages } = await supabase
      .from('messages')
      .select('conversation_id, content, created_at')
      .in('conversation_id', untitledIds)
      .eq('role', 'user')
      .order('created_at', { ascending: true })

    const firstByConv = new Map<string, string>()
    if (Array.isArray(firstMessages)) {
      for (const msg of firstMessages) {
        if (!firstByConv.has(msg.conversation_id) && typeof msg.content === 'string') {
          firstByConv.set(msg.conversation_id, msg.content)
        }
      }
    }

    const backfillUpdates: Array<PromiseLike<unknown>> = []
    conversations = conversations.map((conv) => {
      if (!isUntitled(conv.title)) return conv
      const firstText = firstByConv.get(conv.id)
      const computedTitle = firstText ? deriveConversationTitle(firstText) : 'Legal inquiry'
      backfillUpdates.push(
        supabase.from('conversations').update({ title: computedTitle }).eq('id', conv.id),
      )
      return { ...conv, title: computedTitle }
    })

    if (backfillUpdates.length > 0) {
      await Promise.allSettled(backfillUpdates)
    }
  }

  const activity: DashboardActivitySnapshot = {
    conversations,
    documents: docRes.status === 'fulfilled' && !docRes.value.error ? (docRes.value.data ?? []) : [],
    matters: matterRes.status === 'fulfilled' && !matterRes.value.error ? (matterRes.value.data ?? []) : [],
    upcomingTasks: taskRes.status === 'fulfilled' && !taskRes.value.error ? (taskRes.value.data ?? []) : [],
    savedSearches: searchRes.status === 'fulfilled' && !searchRes.value.error ? (searchRes.value.data ?? []) : [],
    notifications: notifRes.status === 'fulfilled' && !notifRes.value.error ? (notifRes.value.data ?? []) : [],
  }

  return <DashboardOverview fullName={fullName} activity={activity} />
}

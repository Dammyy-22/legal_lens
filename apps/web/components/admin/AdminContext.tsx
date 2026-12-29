'use client'

import { createContext, useContext } from 'react'
import type { AdminMeResponse } from '@/lib/admin-client'

export interface AdminContextValue {
  access: AdminMeResponse | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  can: (permission?: string) => boolean
}

export const AdminContext = createContext<AdminContextValue>({
  access: null,
  loading: true,
  error: null,
  refresh: async () => {},
  can: () => false,
})

export function useAdminAccess() {
  return useContext(AdminContext)
}

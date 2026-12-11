'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { sharedJson } from '@/lib/web/poll'
import { createWebStartupReader } from '@/lib/web/startup'

const WebStartupContext = createContext<ReturnType<typeof createWebStartupReader>>({
  read: sharedJson,
  invalidate: () => {},
})

export function WebStartupProvider({ children }: { children: ReactNode }) {
  const [reader] = useState(createWebStartupReader)
  return <WebStartupContext.Provider value={reader}>{children}</WebStartupContext.Provider>
}

export function useWebStartup() {
  return useContext(WebStartupContext)
}

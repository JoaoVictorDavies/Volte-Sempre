import { createContext, useContext } from 'react'

export const BentoJobsContext = createContext(null)

export function useBentoJobs() {
  const ctx = useContext(BentoJobsContext)
  if (!ctx) {
    throw new Error('useBentoJobs deve ser utilizado dentro de BentoJobsProvider.')
  }
  return ctx
}

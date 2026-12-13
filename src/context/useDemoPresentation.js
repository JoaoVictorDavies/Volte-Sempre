import { createContext, useContext } from 'react'

export const DemoPresentationContext = createContext(null)

export function useDemoPresentation() {
  const ctx = useContext(DemoPresentationContext)
  if (!ctx) {
    throw new Error('useDemoPresentation deve ser usado dentro de DemoPresentationProvider.')
  }
  return ctx
}

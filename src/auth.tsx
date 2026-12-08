import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { hasSupabase, supabase } from './lib/supabase'

type AuthContextValue = {
  user: User | null
  session: Session | null
  loading: boolean
  passwordRecovery: boolean
  clearPasswordRecovery: () => void
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function hasRecoveryCallbackInUrl() {
  if (typeof window === 'undefined') return false
  const sources = [
    new URLSearchParams(window.location.hash.slice(1)),
    new URLSearchParams(window.location.search),
  ]
  return sources.some(
    (params) => params.get('type') === 'recovery' && !params.get('error') && !params.get('error_code'),
  )
}

let pendingInitialRecovery = hasRecoveryCallbackInUrl()

function consumeInitialRecoveryFlag() {
  const active = pendingInitialRecovery || hasRecoveryCallbackInUrl()
  pendingInitialRecovery = false
  return active
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(hasSupabase)
  const [passwordRecovery, setPasswordRecovery] = useState(() => (hasSupabase ? consumeInitialRecoveryFlag() : false))

  useEffect(() => {
    if (!hasSupabase) return
    let active = true
    let authEventReceived = false
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return
      authEventReceived = true
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true)
      else if (event === 'SIGNED_OUT') setPasswordRecovery(false)
      setLoading(false)
    })
    supabase.auth.getSession().then(({ data: sessionData }) => {
      if (!active || authEventReceived) return
      setSession(sessionData.session)
      if (!sessionData.session) setPasswordRecovery(false)
      setLoading(false)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    user: session?.user ?? null,
    session,
    loading,
    passwordRecovery,
    clearPasswordRecovery: () => setPasswordRecovery(false),
    signOut: async () => {
      setPasswordRecovery(false)
      await supabase.auth.signOut()
    },
  }), [session, loading, passwordRecovery])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}

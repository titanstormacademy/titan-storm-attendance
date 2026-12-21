import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getProfile, loginWithSimpleAccess } from '../lib/api'
import { supabase } from '../lib/supabase'
import type { Profile } from '../types/models'
import { AuthContext, type AuthContextValue } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const simpleLoginInProgress = useRef(false)
  const sessionRequest = useRef(0)
  const profileUserId = useRef<string | null>(null)

  useEffect(() => {
    let active = true

    async function applySession(nextSession: Session | null) {
      // Name-based sign-in owns its intermediate anonymous session. Keep the
      // login form mounted so it can display errors and retain the entered name.
      if (!active || simpleLoginInProgress.current) return
      if (nextSession?.user && nextSession.user.id === profileUserId.current) {
        setSession((current) => current?.access_token === nextSession.access_token ? current : nextSession)
        return
      }
      const requestId = ++sessionRequest.current
      profileUserId.current = null
      if (nextSession?.user) setLoading(true)
      setSession(nextSession)
      setProfile(null)
      if (!nextSession?.user) {
        setLoading(false)
        return
      }
      try {
        const nextProfile = await getProfile(nextSession.user.id)
        if (active && requestId === sessionRequest.current) {
          profileUserId.current = nextSession.user.id
          setProfile(nextProfile)
        }
      } finally {
        if (active && requestId === sessionRequest.current) setLoading(false)
      }
    }

    supabase.auth.getSession().then(({ data }) => applySession(data.session))
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setTimeout(() => applySession(nextSession), 0)
    })

    return () => {
      active = false
      subscription.subscription.unsubscribe()
    }
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    session,
    user: session?.user || null,
    profile,
    loading,
    async signInWithName(name, password) {
      simpleLoginInProgress.current = true
      profileUserId.current = null
      setProfile(null)
      try {
        const anonymous = await supabase.auth.signInAnonymously({ options: { data: { full_name: name } } })
        if (anonymous.error) throw anonymous.error
        if (!anonymous.data.session?.user) throw new Error('Could not create a secure attendance session')
        const nextProfile = await loginWithSimpleAccess(name, password)
        profileUserId.current = anonymous.data.session.user.id
        setSession(anonymous.data.session)
        setProfile(nextProfile)
        setLoading(false)
      } catch (error) {
        await supabase.auth.signOut({ scope: 'local' })
        setSession(null)
        setProfile(null)
        setLoading(false)
        throw error
      } finally {
        simpleLoginInProgress.current = false
      }
    },
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
    },
    async signUp(email, password, fullName) {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } },
      })
      if (error) throw error
    },
    async signOut() {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
    },
  }), [loading, profile, session])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

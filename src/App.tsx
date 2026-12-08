import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ActionIcon, Alert, AppShell, Avatar, Box, Button, Center, Group, Image, Menu, NavLink, Paper, Select, Stack, Text, ThemeIcon, Title, useComputedColorScheme, useMantineColorScheme } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { IconAlertCircle, IconBallBasketball, IconBuilding, IconCalendarEvent, IconChartBar, IconChevronDown, IconClipboardCheck, IconLogout, IconMenu2, IconMoon, IconSchool, IconSettings, IconSun, IconUsers, type Icon } from '@tabler/icons-react'
import { useAuth } from './contexts/useAuth'
import { getAcademySettings, getBootstrapData, getBranches } from './lib/api'
import { isSupabaseConfigured, publicImageUrl } from './lib/supabase'
import { PageLoader } from './components/ui'
import { LoginPage } from './pages/LoginPage'
import { useNavigationGuardContext } from './contexts/useNavigationGuard'
import type { BootstrapData } from './types/models'

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const AttendancePage = lazy(() => import('./pages/AttendancePage').then((module) => ({ default: module.AttendancePage })))
const StudentsPage = lazy(() => import('./pages/StudentsPage').then((module) => ({ default: module.StudentsPage })))
const ClassesPage = lazy(() => import('./pages/ClassesPage').then((module) => ({ default: module.ClassesPage })))
const CoachesPage = lazy(() => import('./pages/CoachesPage').then((module) => ({ default: module.CoachesPage })))
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((module) => ({ default: module.ReportsPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })))

export type PageKey = 'dashboard' | 'attendance' | 'students' | 'classes' | 'coaches' | 'reports' | 'settings'

interface NavItem {
  key: PageKey
  label: string
  icon: Icon
  admin?: boolean
}

const lastLocationStorageKey = 'titan-storm-last-location'

const navigation: NavItem[] = [
  { key: 'dashboard', label: 'Overview', icon: IconChartBar },
  { key: 'attendance', label: 'Attendance', icon: IconClipboardCheck },
  { key: 'students', label: 'Students', icon: IconUsers },
  { key: 'classes', label: 'Classes & sessions', icon: IconCalendarEvent, admin: true },
  { key: 'coaches', label: 'Coaches', icon: IconSchool, admin: true },
  { key: 'reports', label: 'Reports', icon: IconChartBar, admin: true },
  { key: 'settings', label: 'Settings', icon: IconSettings, admin: true },
]

export default function App() {
  const { user, profile, loading: authLoading, signOut } = useAuth()
  const { setColorScheme } = useMantineColorScheme()
  const colorScheme = useComputedColorScheme('light', { getInitialValueInEffect: true })
  const { confirmLeave } = useNavigationGuardContext()
  const [page, setPage] = useState<PageKey>(() => restoreLastLocation())
  const pageRef = useRef(page)
  const locationRef = useRef(currentUrl())
  const scrollRestoreRef = useRef<(() => void) | null>(null)
  const [studentCreateRequest, setStudentCreateRequest] = useState(0)
  const [navbarOpened, navbar] = useDisclosure(false)
  const [branchId, setBranchId] = useState<number | null>(() => {
    const stored = localStorage.getItem('titan-storm-branch')
    return stored ? Number(stored) : null
  })
  const isAdmin = profile?.role === 'admin'

  const branchesQuery = useQuery({ queryKey: ['branches', user?.id], queryFn: getBranches, enabled: Boolean(user && profile) })
  const settingsQuery = useQuery({ queryKey: ['academy-settings'], queryFn: getAcademySettings, enabled: Boolean(user && profile) })
  const branches = useMemo(() => branchesQuery.data || [], [branchesQuery.data])
  const activeBranches = useMemo(() => branches.filter((branch) => branch.status === 'Active'), [branches])

  useEffect(() => {
    if (!activeBranches.length) return
    const selectedExists = activeBranches.some((branch) => branch.id === branchId)
    if (!selectedExists) {
      const nextId = activeBranches.find((branch) => branch.id === settingsQuery.data?.default_branch_id)?.id || activeBranches[0].id
      setBranchId(nextId)
      localStorage.setItem('titan-storm-branch', String(nextId))
    }
  }, [activeBranches, branchId, settingsQuery.data?.default_branch_id])

  useEffect(() => {
    pageRef.current = page
    rememberLastLocation()
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.page-header h1')?.focus({ preventScroll: true }))
  }, [page])

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colorScheme === 'dark' ? '#0b1220' : '#101b33')
  }, [colorScheme])

  useEffect(() => {
    const previousScrollRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    window.history.replaceState({ ...window.history.state, titanPage: pageRef.current }, '', window.location.href)
    return () => { window.history.scrollRestoration = previousScrollRestoration }
  }, [])

  useEffect(() => {
    if (!branchId) return
    window.history.replaceState({ ...window.history.state, titanBranchId: branchId }, '', window.location.href)
  }, [branchId])

  useEffect(() => {
    const handleLocationChange = (event: Event) => {
      locationRef.current = (event as CustomEvent<string>).detail
      rememberLastLocation(locationRef.current)
    }
    const handlePopState = () => {
      const previousUrl = locationRef.current
      const nextPage = pageFromHistory()
      const storedBranchId = historyBranchId()
      const nextBranchId = storedBranchId && activeBranches.some((branch) => branch.id === storedBranchId) ? storedBranchId : branchId
      const pageChanged = nextPage !== pageRef.current
      const branchChanged = nextBranchId != null && nextBranchId !== branchId
      if (navbarOpened && !window.history.state?.mobileNav) navbar.close()
      if (!pageChanged && !branchChanged) {
        locationRef.current = currentUrl()
        rememberLastLocation(locationRef.current)
        const scrollY = historyScrollPosition()
        if (scrollY != null) startScrollRestoration(scrollY)
        return
      }
      if (!confirmLeave()) {
        window.history.pushState({ titanPage: pageRef.current, titanBranchId: branchId, titanScrollY: branchId ? storedScrollPosition(pageRef.current, branchId) : window.scrollY, guardRestored: true }, '', previousUrl)
        locationRef.current = previousUrl
        return
      }
      stopScrollRestoration()
      locationRef.current = currentUrl()
      rememberLastLocation(locationRef.current)
      if (branchChanged) {
        setBranchId(nextBranchId)
        localStorage.setItem('titan-storm-branch', String(nextBranchId))
      }
      if (pageChanged) {
        pageRef.current = nextPage
        setPage(nextPage)
      }
      navbar.close()
    }
    window.addEventListener('titan-location-change', handleLocationChange)
    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('titan-location-change', handleLocationChange)
      window.removeEventListener('popstate', handlePopState)
    }
  }, [activeBranches, branchId, confirmLeave, navbar, navbarOpened])

  useEffect(() => {
    if (!profile || isAdmin || !navigation.find((item) => item.key === page)?.admin) return
    if (branchId) rememberScrollPosition(page, branchId)
    pageRef.current = 'dashboard'
    setPage('dashboard')
    window.history.replaceState({ titanPage: 'dashboard', titanBranchId: branchId, titanScrollY: branchId ? storedScrollPosition('dashboard', branchId) : 0 }, '', pageUrl('dashboard'))
  }, [branchId, isAdmin, page, profile])

  const dataQuery = useQuery({
    queryKey: ['bootstrap', branchId, isAdmin],
    queryFn: () => getBootstrapData(branchId!, Boolean(isAdmin)),
    enabled: Boolean(user && profile && branchId),
  })

  useEffect(() => {
    if (!user || !profile || !branchId || !dataQuery.data) return
    const scrollY = historyBranchId() === branchId ? historyScrollPosition() ?? storedScrollPosition(page, branchId) : storedScrollPosition(page, branchId)
    startScrollRestoration(scrollY)
    return stopScrollRestoration
  }, [branchId, dataQuery.data, page, profile, user])

  useEffect(() => {
    if (!user || !profile || !branchId) return
    let frame = 0
    const handleScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        rememberScrollPosition(pageRef.current, branchId)
      })
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', handleScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [branchId, profile, user])

  const visibleNavigation = useMemo(() => navigation.filter((item) => !item.admin || isAdmin), [isAdmin])
  const activeBranch = branches.find((branch) => branch.id === branchId)

  async function refreshAll() {
    const results = await Promise.all([dataQuery.refetch(), branchesQuery.refetch(), settingsQuery.refetch()])
    const error = results.find((result) => result.error)?.error
    if (error) throw error
  }

  async function refreshData() {
    const result = await dataQuery.refetch()
    if (result.error) throw result.error
  }

  function stopScrollRestoration() {
    scrollRestoreRef.current?.()
    scrollRestoreRef.current = null
  }

  function startScrollRestoration(scrollY: number) {
    stopScrollRestoration()
    scrollRestoreRef.current = restoreScrollPosition(scrollY)
  }

  function navigate(nextPage: PageKey) {
    if (nextPage === page || !confirmLeave()) return
    if (branchId) rememberScrollPosition(page, branchId)
    stopScrollRestoration()
    if (window.history.state?.mobileNav) window.history.replaceState({ ...window.history.state, mobileNav: false }, '', pageUrl(page))
    pageRef.current = nextPage
    setPage(nextPage)
    window.history.pushState({ titanPage: nextPage, titanBranchId: branchId, titanScrollY: branchId ? storedScrollPosition(nextPage, branchId) : 0 }, '', pageUrl(nextPage))
    locationRef.current = currentUrl()
    navbar.close()
  }

  function prepareBranchPicker() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'))
      window.scrollTo({ left: 0, behavior: 'auto' })
    })
  }

  function changeBranch(value: string | null) {
    if (!value || !confirmLeave()) return
    const nextPage: PageKey = 'dashboard'
    const nextBranchId = Number(value)
    if (branchId) rememberScrollPosition(page, branchId)
    stopScrollRestoration()
    setBranchId(nextBranchId)
    localStorage.setItem('titan-storm-branch', value)
    pageRef.current = nextPage
    setPage(nextPage)
    window.history.pushState({ titanPage: nextPage, titanBranchId: nextBranchId, titanScrollY: storedScrollPosition(nextPage, nextBranchId) }, '', pageUrl(nextPage))
    locationRef.current = currentUrl()
  }

  async function guardedSignOut() {
    if (confirmLeave()) await signOut()
  }

  function toggleColorScheme() {
    setColorScheme(colorScheme === 'dark' ? 'light' : 'dark')
  }

  function toggleNavigation() {
    if (navbarOpened) {
      if (window.history.state?.mobileNav) window.history.back()
      else navbar.close()
      return
    }
    window.history.pushState({ ...window.history.state, mobileNav: true }, '', window.location.href)
    locationRef.current = currentUrl()
    navbar.open()
  }

  function registerStudentFromAttendance() {
    if (!confirmLeave()) return
    if (branchId) rememberScrollPosition(page, branchId)
    stopScrollRestoration()
    setStudentCreateRequest((current) => current + 1)
    pageRef.current = 'students'
    setPage('students')
    window.history.pushState({ titanPage: 'students', titanBranchId: branchId, titanScrollY: branchId ? storedScrollPosition('students', branchId) : 0 }, '', pageUrl('students'))
    locationRef.current = currentUrl()
    navbar.close()
  }

  if (!isSupabaseConfigured) return <ConfigurationRequired />
  if (authLoading) return <Center h="100vh"><Stack align="center"><ThemeIcon size={64} radius={20}><IconBallBasketball size={36} /></ThemeIcon><Text fw={700}>{user ? 'Completing sign-in…' : 'Loading Titan Storm…'}</Text></Stack></Center>
  if (!user) return <LoginPage />
  if (!profile) return <Center h="100vh"><Alert color="red" icon={<IconAlertCircle size={18} />}>Your user profile could not be loaded. Ask an administrator to verify the database migration.</Alert></Center>
  if (branchesQuery.isError) return <QueryFailure title="Could not load branch access" error={branchesQuery.error} onRetry={() => branchesQuery.refetch()} />
  if (!branchesQuery.isLoading && !activeBranches.length) return <Center h="100vh"><Paper p="xl" radius="lg" withBorder ta="center"><IconBuilding size={36} /><Title order={3} mt="md">No branch access yet</Title><Text c="dimmed" maw={420} mt="xs">Your account is ready, but an administrator must assign you to at least one branch.</Text><Button mt="lg" variant="light" onClick={signOut}>Sign out</Button></Paper></Center>

  const logoUrl = publicImageUrl('academy-assets', settingsQuery.data?.logo_path || null)
  const primaryNavigation = visibleNavigation.slice(0, 3)
  const isMoreActive = navbarOpened || !primaryNavigation.some((item) => item.key === page)

  return (
    <AppShell
      header={{ height: { base: 60, sm: 72 } }}
      navbar={{ width: 270, breakpoint: 'sm', collapsed: { mobile: !navbarOpened } }}
      padding="xl"
    >
      <AppShell.Header className="app-header">
        <Group className="app-header-inner" h="100%" px={{ base: 'xs', sm: 'xl' }} justify="space-between" wrap="nowrap">
          <Group className="app-brand" gap="sm" wrap="nowrap">
            {logoUrl ? <Image className="app-logo" src={logoUrl} alt="" w={{ base: 36, sm: 42 }} h={{ base: 36, sm: 42 }} radius="md" fit="contain" /> : <ThemeIcon className="app-logo" size={42} radius="md" color="orange"><IconBallBasketball size={24} /></ThemeIcon>}
            <Text className="mobile-brand-name" hiddenFrom="sm" fw={850} c="white">Titan Storm</Text>
            <Box visibleFrom="sm"><Text className="desktop-brand-name" fw={850} lh={1.1}>{settingsQuery.data?.academy_name || 'Titan Storm'}</Text><Text className="desktop-brand-subtitle" size="xs">Academy operations</Text></Box>
          </Group>
          <Group className="app-header-actions" gap="md" wrap="nowrap">
            <Select className="branch-select" aria-label="Active branch" leftSection={<IconBuilding size={16} />} value={branchId ? String(branchId) : null} onPointerDown={prepareBranchPicker} onDropdownOpen={() => requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))} onChange={changeBranch} data={activeBranches.map((branch) => ({ value: String(branch.id), label: branch.name }))} w={{ base: 148, sm: 210 }} allowDeselect={false} />
            <ActionIcon className="header-theme-toggle" aria-label={colorScheme === 'dark' ? 'Use light mode' : 'Use dark mode'} variant="subtle" color="gray" size={44} radius="xl" onClick={toggleColorScheme}>{colorScheme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}</ActionIcon>
            <Menu position="bottom-end" shadow="lg">
              <Menu.Target>
                <Button className="profile-menu-trigger" aria-label={`Open account menu for ${profile.full_name}`} variant="subtle" color="dark" px="xs" rightSection={<Box visibleFrom="sm"><IconChevronDown size={14} /></Box>}>
                  <Group gap="xs" wrap="nowrap"><Avatar name={profile.full_name} color="orange" size={32} /><Box visibleFrom="sm" ta="left"><Text size="sm" fw={700} lh={1}>{profile.full_name}</Text><Text size="xs" c="dimmed" mt={4}>{isAdmin ? 'Administrator' : 'Staff'}</Text></Box></Group>
                </Button>
              </Menu.Target>
              <Menu.Dropdown><Menu.Label>Account</Menu.Label><Menu.Item leftSection={<IconLogout size={16} />} color="red" onClick={guardedSignOut}>Sign out</Menu.Item></Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar id="full-navigation" p="md" className="app-navbar" aria-label="Full navigation">
        <Stack h="100%">
          <Box flex={1}>
            <Text size="xs" tt="uppercase" fw={800} c="dimmed" px="sm" mb="xs">Workspace</Text>
            {visibleNavigation.map((item) => <NavLink key={item.key} label={item.label} leftSection={<item.icon size={19} stroke={1.8} />} active={page === item.key} aria-current={page === item.key ? 'page' : undefined} onClick={() => navigate(item.key)} variant="filled" className="nav-link" />)}
          </Box>
          <Paper p="md" radius="lg" className="branch-card">
            <Group wrap="nowrap"><ThemeIcon variant="light" color="orange"><IconBuilding size={18} /></ThemeIcon><Box style={{ minWidth: 0 }}><Text size="sm" fw={700} truncate>{activeBranch?.name}</Text><Text size="xs" c="dimmed" truncate>{activeBranch?.subtitle || 'Active branch'}</Text></Box></Group>
          </Paper>
        </Stack>
      </AppShell.Navbar>

      {navbarOpened && <Box component="button" type="button" className="mobile-nav-overlay" aria-label="Close full navigation" onClick={toggleNavigation} hiddenFrom="sm" />}

      <AppShell.Main className="app-main">
        <Box maw={1500} mx="auto">
          {dataQuery.isError ? <QueryFailure title="Could not load academy data" error={dataQuery.error} onRetry={() => dataQuery.refetch()} /> : page === 'settings' && settingsQuery.isError ? <QueryFailure title="Could not load academy settings" error={settingsQuery.error} onRetry={() => settingsQuery.refetch()} /> : dataQuery.isLoading || !dataQuery.data || (page === 'settings' && settingsQuery.isLoading) ? <PageLoader label={page === 'settings' ? 'Loading settings…' : 'Loading academy data…'} /> : <Suspense fallback={<PageLoader />}><Box key={`${page}-${branchId}`} className="page-transition">{renderPage(page, {
            branchId: branchId!, branchName: activeBranch?.name || '', data: dataQuery.data, isAdmin: Boolean(isAdmin),
            onChanged: refreshData, refreshAll,
            navigate, registerStudentFromAttendance, studentCreateRequest, onStudentCreateHandled: () => setStudentCreateRequest(0), branches, settings: settingsQuery.data || { academy_name: 'Titan Storm', logo_path: null, default_branch_id: branchId },
          })}</Box></Suspense>}
        </Box>
      </AppShell.Main>

      <Box component="nav" className="mobile-nav" aria-label="Primary navigation" hiddenFrom="sm">
        {primaryNavigation.map((item) => <button type="button" key={item.key} className={page === item.key ? 'active' : ''} aria-current={page === item.key ? 'page' : undefined} onClick={() => navigate(item.key)}><item.icon size={21} aria-hidden="true" /><span>{item.label.split(' ')[0]}</span></button>)}
        <button type="button" className={isMoreActive ? 'active' : ''} aria-expanded={navbarOpened} aria-controls="full-navigation" onClick={toggleNavigation}><IconMenu2 size={21} aria-hidden="true" /><span>More</span></button>
      </Box>
    </AppShell>
  )
}

interface PageProps {
  branchId: number
  branchName: string
  data: BootstrapData
  isAdmin: boolean
  onChanged: () => Promise<unknown>
  refreshAll: () => Promise<void>
  navigate: (page: PageKey) => void
  registerStudentFromAttendance: () => void
  studentCreateRequest: number
  onStudentCreateHandled: () => void
  branches: Awaited<ReturnType<typeof getBranches>>
  settings: Awaited<ReturnType<typeof getAcademySettings>>
}

function renderPage(page: PageKey, props: PageProps) {
  switch (page) {
    case 'attendance': return <AttendancePage branchId={props.branchId} data={props.data} isAdmin={props.isAdmin} onRegisterStudent={props.registerStudentFromAttendance} onChanged={props.onChanged} />
    case 'students': return <StudentsPage branchId={props.branchId} data={props.data} isAdmin={props.isAdmin} createRequest={props.studentCreateRequest} onCreateHandled={props.onStudentCreateHandled} onChanged={props.onChanged} />
    case 'classes': return <ClassesPage branchId={props.branchId} data={props.data} onChanged={props.onChanged} />
    case 'coaches': return <CoachesPage branchId={props.branchId} branches={props.branches} data={props.data} onChanged={props.onChanged} />
    case 'reports': return <ReportsPage branchId={props.branchId} data={props.data} onChanged={props.onChanged} />
    case 'settings': return <SettingsPage branches={props.branches} settings={props.settings} onChanged={props.refreshAll} />
    default: return <DashboardPage data={props.data} branchName={props.branchName} isAdmin={props.isAdmin} />
  }
}

function QueryFailure({ title, error, onRetry }: { title: string; error: unknown; onRetry: () => Promise<unknown> }) {
  return <Center mih={320} p="xl"><Paper p="xl" radius="lg" withBorder maw={520}><Alert color="red" icon={<IconAlertCircle size={18} />} title={title}>{error instanceof Error ? error.message : 'Please check your connection and try again.'}</Alert><Button mt="lg" onClick={() => onRetry()}>Retry</Button></Paper></Center>
}

function ConfigurationRequired() {
  return <Center h="100vh" p="xl"><Paper p={36} radius="xl" withBorder maw={620}><ThemeIcon size={56} radius="lg" color="orange"><IconBallBasketball size={31} /></ThemeIcon><Title order={2} mt="xl">Connect Supabase to continue</Title><Text c="dimmed" mt="sm">Create <Text span ff="monospace">titan-storm-web/.env.local</Text> and add your project URL and publishable key.</Text><Alert mt="xl" icon={<IconAlertCircle size={18} />} color="orange"><Text ff="monospace" size="sm">VITE_SUPABASE_URL=https://your-project.supabase.co<br />VITE_SUPABASE_ANON_KEY=your-publishable-key</Text></Alert></Paper></Center>
}

function restoreLastLocation(): PageKey {
  const currentPage = pageFromHistory()
  if (new URLSearchParams(window.location.search).has('page')) return currentPage
  try {
    const stored = localStorage.getItem(lastLocationStorageKey)
    if (!stored) return currentPage
    const url = new URL(stored, window.location.origin)
    if (url.origin !== window.location.origin || url.pathname !== window.location.pathname) return currentPage
    const storedPage = pageFromUrl(url)
    window.history.replaceState({ ...window.history.state, titanPage: storedPage }, '', `${url.pathname}${url.search}${url.hash}`)
    return storedPage
  } catch {
    return currentPage
  }
}

function pageFromHistory(): PageKey {
  return pageFromUrl(new URL(window.location.href))
}

function pageFromUrl(url: URL): PageKey {
  const value = url.searchParams.get('page')
  return navigation.some((item) => item.key === value) ? value as PageKey : 'dashboard'
}

function rememberLastLocation(url = currentUrl()) {
  try { localStorage.setItem(lastLocationStorageKey, url) } catch {}
}

function currentUrl() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`
}

function pageUrl(page: PageKey) {
  const url = new URL(window.location.href)
  if (page === 'dashboard') url.searchParams.delete('page')
  else url.searchParams.set('page', page)
  url.searchParams.delete('attendanceClass')
  url.searchParams.delete('attendanceMode')
  return `${url.pathname}${url.search}${url.hash}`
}

function scrollStorageKey(page: PageKey, branchId: number) {
  return `titan-scroll-${branchId}-${page}`
}

function storedScrollPosition(page: PageKey, branchId: number) {
  const value = Number(sessionStorage.getItem(scrollStorageKey(page, branchId)))
  return Number.isFinite(value) && value >= 0 ? value : 0
}

function historyBranchId() {
  const value = window.history.state?.titanBranchId
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function historyScrollPosition() {
  const value = window.history.state?.titanScrollY
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function rememberScrollPosition(page: PageKey, branchId: number) {
  const scrollY = Math.max(0, window.scrollY)
  sessionStorage.setItem(scrollStorageKey(page, branchId), String(scrollY))
  window.history.replaceState({ ...window.history.state, titanPage: page, titanBranchId: branchId, titanScrollY: scrollY }, '', window.location.href)
}

function restoreScrollPosition(scrollY: number) {
  const target = Math.max(0, scrollY)
  let frame = 0
  let timeout = 0
  const observer = new ResizeObserver(() => restore())
  const stop = () => {
    observer.disconnect()
    if (frame) window.cancelAnimationFrame(frame)
    if (timeout) window.clearTimeout(timeout)
  }
  const restore = () => {
    if (frame) return
    frame = window.requestAnimationFrame(() => {
      frame = 0
      const maximum = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      window.scrollTo({ top: Math.min(target, maximum), left: 0, behavior: 'auto' })
      if (maximum >= target) stop()
    })
  }
  observer.observe(document.documentElement)
  timeout = window.setTimeout(stop, 5000)
  restore()
  return stop
}

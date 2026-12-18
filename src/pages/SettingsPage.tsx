import { useEffect, useState } from 'react'
import { ActionIcon, Alert, Badge, Box, Button, FileInput, Grid, Group, Modal, MultiSelect, Paper, PasswordInput, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { IconBuilding, IconDeviceFloppy, IconEdit, IconKey, IconPhoto, IconPlus, IconUserShield } from '@tabler/icons-react'
import { getBranchMemberships, getProfiles, removeUploadedImage, saveBranch, setSharedAdminPassword, updateAcademySettings, updateProfileAccess, uploadImage } from '../lib/api'
import { PageHeader } from '../components/ui'
import { BranchRegistrationForm } from '../components/BranchRegistrationForm'
import { useNavigationGuard } from '../contexts/useNavigationGuard'
import type { Branch, Profile } from '../types/models'

export function SettingsPage({ branches, settings, onChanged }: {
  branches: Branch[]
  settings: { academy_name: string; logo_path: string | null; default_branch_id: number | null }
  onChanged: () => Promise<unknown>
}) {
  const [branchOpened, branchModal] = useDisclosure(false)
  const [branchForm, setBranchForm] = useState<Partial<Branch> & { name: string }>({ name: '', subtitle: '', status: 'Active' })
  const [academyName, setAcademyName] = useState(settings.academy_name)
  const [defaultBranchId, setDefaultBranchId] = useState<string | null>(settings.default_branch_id ? String(settings.default_branch_id) : null)
  const [logo, setLogo] = useState<File | null>(null)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [memberships, setMemberships] = useState<Array<{ user_id: string; branch_id: number }>>([])
  const [adminPassword, setAdminPassword] = useState('')
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [auxiliaryLoading, setAuxiliaryLoading] = useState(true)
  const [auxiliaryError, setAuxiliaryError] = useState('')
  const [reloadRequest, setReloadRequest] = useState(0)
  const [branchBaseline, setBranchBaseline] = useState('')
  const [registrationGuard, setRegistrationGuard] = useState({ dirty: false, pending: false })
  const [accessBaseline, setAccessBaseline] = useState('[]')
  const brandDirty = academyName !== settings.academy_name || defaultBranchId !== (settings.default_branch_id ? String(settings.default_branch_id) : null) || Boolean(logo)
  const passwordDirty = Boolean(adminPassword || confirmAdminPassword)
  const branchDirty = branchOpened && JSON.stringify(branchForm) !== branchBaseline
  const accessDirty = JSON.stringify([profiles, memberships]) !== accessBaseline
  const dirty = brandDirty || passwordDirty || branchDirty || accessDirty
  const { confirmDiscard } = useNavigationGuard('settings-editors', { dirty, pending: saving })

  useEffect(() => {
    let active = true
    setAuxiliaryLoading(true)
    setAuxiliaryError('')
    Promise.all([getProfiles(), getBranchMemberships()]).then(([nextProfiles, nextMemberships]) => {
      if (!active) return
      setProfiles(nextProfiles); setMemberships(nextMemberships)
      setAccessBaseline(JSON.stringify([nextProfiles, nextMemberships]))
    }).catch((error) => { if (active) setAuxiliaryError(errorMessage(error)) }).finally(() => { if (active) setAuxiliaryLoading(false) })
    return () => { active = false }
  }, [reloadRequest])

  function editBranch(branch?: Branch) {
    const next = branch ? { ...branch } : { name: '', subtitle: '', status: 'Active' as const }
    setBranchForm(next)
    setBranchBaseline(JSON.stringify(next))
    branchModal.open()
  }

  function closeBranch() {
    if (confirmDiscard({ dirty: branchDirty || registrationGuard.dirty, pending: saving || registrationGuard.pending })) branchModal.close()
  }

  async function submitBranch() {
    if (!branchForm.name.trim()) return
    if (!confirmDiscard(registrationGuard)) return
    setSaving(true)
    try {
      await saveBranch(branchForm)
      branchModal.close()
      notifications.show({ color: 'green', message: 'Branch saved' })
      await onChanged()
    } catch (error) {
      notifications.show({ color: 'red', message: errorMessage(error) })
    } finally {
      setSaving(false)
    }
  }

  async function saveAdminPassword() {
    if (adminPassword.length < 8) { notifications.show({ color: 'red', message: 'Admin password must contain at least 8 characters' }); return }
    if (adminPassword !== confirmAdminPassword) { notifications.show({ color: 'red', message: 'Admin passwords do not match' }); return }
    setSaving(true)
    try {
      await setSharedAdminPassword(adminPassword)
      setAdminPassword('')
      setConfirmAdminPassword('')
      notifications.show({ color: 'green', message: 'Shared admin password updated' })
    } catch (error) {
      notifications.show({ color: 'red', message: errorMessage(error) })
    } finally {
      setSaving(false)
    }
  }

  async function saveBrand() {
    setSaving(true)
    try {
      const logoPath = logo ? await uploadImage('academy-assets', settings.default_branch_id || branches[0]?.id || 1, logo) : settings.logo_path
      try {
        await updateAcademySettings({ academy_name: academyName, logo_path: logoPath || undefined, default_branch_id: defaultBranchId ? Number(defaultBranchId) : undefined })
      } catch (error) {
        if (logo && logoPath) await removeUploadedImage('academy-assets', logoPath).catch(() => undefined)
        throw error
      }
      if (logo && settings.logo_path && settings.logo_path !== logoPath) await removeUploadedImage('academy-assets', settings.logo_path).catch(() => undefined)
      setLogo(null)
      notifications.show({ color: 'green', message: 'Academy branding updated' })
      try { await onChanged() } catch (error) { notifications.show({ color: 'orange', title: 'Branding saved, refresh failed', message: errorMessage(error) }) }
    } catch (error) {
      notifications.show({ color: 'red', message: errorMessage(error) })
    } finally {
      setSaving(false)
    }
  }

  async function saveUser(profile: Profile) {
    const branchIds = memberships.filter((item) => item.user_id === profile.id).map((item) => item.branch_id)
    if (profile.role === 'staff' && !branchIds.length) { notifications.show({ color: 'red', message: 'Assign at least one branch before saving staff access.' }); return }
    const [originalProfiles] = JSON.parse(accessBaseline) as [Profile[], Array<{ user_id: string; branch_id: number }>]
    const original = originalProfiles.find((item) => item.id === profile.id)
    if (original && original.role !== profile.role && !window.confirm(`Change ${profile.full_name}'s role from ${original.role} to ${profile.role}?`)) return
    setSaving(true)
    try {
      await updateProfileAccess(profile.id, profile.role, branchIds)
      setAccessBaseline((current) => updateAccessBaseline(current, profile, memberships))
      notifications.show({ color: 'green', message: `${profile.full_name}'s access updated` })
    } catch (error) {
      notifications.show({ color: 'red', message: errorMessage(error) })
    } finally {
      setSaving(false)
    }
  }

  function setUserBranches(userId: string, values: string[]) {
    setMemberships((current) => [...current.filter((item) => item.user_id !== userId), ...values.map((value) => ({ user_id: userId, branch_id: Number(value) }))])
  }

  return (
    <>
      <PageHeader title="Settings" description="Academy branding, locations, and team access" />
      {auxiliaryLoading && <Alert mb="lg" color="blue" title="Loading team access">Please wait before editing team access.</Alert>}
      {auxiliaryError && <Alert mb="lg" color="red" title="Could not load team access">{auxiliaryError}<Button mt="md" size="xs" onClick={() => setReloadRequest((current) => current + 1)}>Retry</Button></Alert>}
      <Grid gutter="xl">
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack>
            <Paper p={{ base: 'md', sm: 'xl' }} radius="lg" withBorder>
              <Group mb="lg"><IconPhoto size={22} /><Title order={4}>Academy branding</Title></Group>
              <Stack><TextInput label="Academy name" value={academyName} onChange={(event) => setAcademyName(event.currentTarget.value)} /><Select label="Default branch" value={defaultBranchId} onChange={setDefaultBranchId} data={branches.filter((branch) => branch.status === 'Active').map((branch) => ({ value: String(branch.id), label: branch.name }))} /><FileInput label="Logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" value={logo} onChange={setLogo} clearable /><Button leftSection={<IconDeviceFloppy size={17} />} onClick={saveBrand} loading={saving}>Save branding</Button></Stack>
            </Paper>
            <Paper p={{ base: 'md', sm: 'xl' }} radius="lg" withBorder>
              <Group mb="xs"><IconKey size={22} /><Title order={4}>Shared admin password</Title></Group>
              <Text c="dimmed" size="sm" mb="lg">Administrators enter this password with their name. It is securely hashed and cannot be viewed after saving.</Text>
              <Stack><PasswordInput label="New admin password" value={adminPassword} onChange={(event) => setAdminPassword(event.currentTarget.value)} minLength={8} autoComplete="new-password" /><PasswordInput label="Confirm password" value={confirmAdminPassword} onChange={(event) => setConfirmAdminPassword(event.currentTarget.value)} minLength={8} autoComplete="new-password" /><Button leftSection={<IconDeviceFloppy size={17} />} onClick={saveAdminPassword} loading={saving} disabled={!adminPassword || !confirmAdminPassword}>Save admin password</Button></Stack>
            </Paper>
            <Paper p={{ base: 'md', sm: 'xl' }} radius="lg" withBorder>
              <Group justify="space-between" mb="lg"><Group><IconBuilding size={22} /><Title order={4}>Branches</Title></Group><Button size="xs" variant="light" leftSection={<IconPlus size={15} />} onClick={() => editBranch()}>Add</Button></Group>
              <Stack gap="sm">{branches.map((branch) => <Paper key={branch.id} p="md" radius="md" withBorder><Group justify="space-between" wrap="nowrap"><Box style={{ minWidth: 0 }}><Text fw={700} truncate>{branch.name}</Text><Text size="sm" c="dimmed" truncate>{branch.subtitle || 'No location subtitle'}</Text></Box><Group gap={4} wrap="nowrap"><Badge color={branch.status === 'Active' ? 'green' : 'gray'} variant="light">{branch.status}</Badge><ActionIcon aria-label={`Edit ${branch.name}`} size={44} variant="subtle" onClick={() => editBranch(branch)}><IconEdit size={16} /></ActionIcon></Group></Group></Paper>)}</Stack>
            </Paper>
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Stack>
            <Paper p={{ base: 'md', sm: 'xl' }} radius="lg" withBorder>
              <Group mb="xs"><IconUserShield size={22} /><Title order={4}>Team access</Title></Group>
              <Text c="dimmed" size="sm" mb="lg">Emergency email accounts are managed here. Name-only basic users automatically receive limited attendance access to active branches.</Text>
              <Stack>{profiles.map((profile) => <Paper key={profile.id} p="md" radius="md" withBorder><Grid align="end"><Grid.Col span={{ base: 12, md: 3 }}><Text fw={700}>{profile.full_name || 'Unnamed user'}</Text><Text size="xs" c="dimmed">{profile.id.slice(0, 8)}…</Text></Grid.Col><Grid.Col span={{ base: 12, sm: 4, md: 3 }}><Select label="Role" value={profile.role} onChange={(value) => setProfiles((current) => current.map((item) => item.id === profile.id ? { ...item, role: value as Profile['role'] } : item))} data={[{ value: 'staff', label: 'Staff' }, { value: 'admin', label: 'Admin' }]} /></Grid.Col><Grid.Col span={{ base: 12, sm: 8, md: 4 }}><MultiSelect label="Branches" disabled={profile.role === 'admin'} value={memberships.filter((item) => item.user_id === profile.id).map((item) => String(item.branch_id))} onChange={(values) => setUserBranches(profile.id, values)} data={branches.filter((branch) => branch.status === 'Active').map((branch) => ({ value: String(branch.id), label: branch.name }))} /></Grid.Col><Grid.Col span={{ base: 12, md: 2 }}><Button fullWidth variant="light" onClick={() => saveUser(profile)} loading={saving} leftSection={<IconDeviceFloppy size={17} />}>Save</Button></Grid.Col></Grid></Paper>)}</Stack>
            </Paper>
          </Stack>
        </Grid.Col>
      </Grid>

      <Modal opened={branchOpened} onClose={closeBranch} title={branchForm.id ? 'Edit branch' : 'Add branch'} centered classNames={{ inner: 'branch-editor-modal-inner', content: 'branch-editor-modal-content', body: 'branch-editor-modal-body' }}>
        <Stack><TextInput label="Branch name" value={branchForm.name} onChange={(event) => setBranchForm({ ...branchForm, name: event.currentTarget.value })} required /><TextInput label="Subtitle / location" value={branchForm.subtitle || ''} onChange={(event) => setBranchForm({ ...branchForm, subtitle: event.currentTarget.value })} /><Select label="Status" value={branchForm.status} onChange={(value) => setBranchForm({ ...branchForm, status: value as Branch['status'] })} data={['Active', 'Inactive']} /><Group justify="flex-end"><Button variant="default" disabled={saving} onClick={closeBranch}>Cancel</Button><Button onClick={submitBranch} loading={saving}>Save branch</Button></Group></Stack>
        {branchForm.id && branchOpened ? <BranchRegistrationForm key={branchForm.id} branchId={branchForm.id} onGuardChange={setRegistrationGuard} /> : !branchForm.id && <Text size="sm" c="dimmed" mt="md">Save this branch first, then edit it to connect a Google registration form.</Text>}
      </Modal>
    </>
  )
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

function updateAccessBaseline(baseline: string, profile: Profile, memberships: Array<{ user_id: string; branch_id: number }>) {
  const [baselineProfiles, baselineMemberships] = JSON.parse(baseline) as [Profile[], Array<{ user_id: string; branch_id: number }>]
  return JSON.stringify([
    baselineProfiles.map((item) => item.id === profile.id ? profile : item),
    [...baselineMemberships.filter((item) => item.user_id !== profile.id), ...memberships.filter((item) => item.user_id === profile.id)],
  ])
}

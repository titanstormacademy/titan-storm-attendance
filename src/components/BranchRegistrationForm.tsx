import { useEffect, useState } from 'react'
import { Alert, Badge, Button, Code, CopyButton, Divider, Group, List, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core'
import { useNavigationGuard } from '../contexts/useNavigationGuard'
import type { GuardState } from '../contexts/navigation-guard-context'
import { configureRegistrationForm, disableRegistrationForm, getRegistrationForm, registrationScript, type RegistrationForm } from '../lib/googleFormRegistration'

export function BranchRegistrationForm({ branchId, onGuardChange }: { branchId: number; onGuardChange: (state: GuardState) => void }) {
  const [config, setConfig] = useState<RegistrationForm | null>(null)
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [keyCopied, setKeyCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const dirty = url !== (config?.form_url || '') || Boolean(key && !keyCopied)
  useNavigationGuard('branch-registration', { dirty, pending: saving })
  useEffect(() => {
    onGuardChange({ dirty, pending: saving })
    return () => onGuardChange({ dirty: false, pending: false })
  }, [dirty, saving, onGuardChange])

  useEffect(() => {
    let active = true
    setLoading(true)
    getRegistrationForm(branchId).then((value) => {
      if (active) { setConfig(value); setUrl(value?.form_url || ''); setError(''); setLoaded(true) }
    }).catch(() => {
      if (active) setError('Could not load registration settings. Check the connection and make sure the registration database migration has been applied.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [branchId, reload])

  async function saveConnection() {
    if (!/^https:\/\/docs\.google\.com\/forms\/d\/[A-Za-z0-9_-]+\/(?:edit|viewform)(?:\?[^\s]*)?$/.test(url.trim())) {
      setError('Paste the full Google Forms editor link ending in /edit, not a shortened or published /d/e/ link.')
      return
    }
    if (config && !window.confirm('Replace this branch’s connection key? The existing script will stop importing until its TITAN_FORM_KEY is updated.')) return
    setSaving(true); setError('')
    try {
      const nextKey = await configureRegistrationForm(branchId, url)
      setKey(nextKey)
      setKeyCopied(false)
      // Preserve the one-time key even if a later refresh fails.
      const formId = url.trim().split('/')[5]
      setConfig({ branch_id: branchId, form_url: url.trim(), form_id: formId, enabled: true, last_imported_at: config?.form_id === formId ? config.last_imported_at : null })
      setUrl(url.trim())
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save connection') }
    finally { setSaving(false) }
  }

  async function disable() {
    if (!window.confirm('Stop importing new submissions for this branch? Existing students will remain unchanged.')) return
    setSaving(true); setError('')
    try {
      await disableRegistrationForm(branchId)
      setConfig((value) => value ? { ...value, enabled: false } : value)
      setKey('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not disable connection') }
    finally { setSaving(false) }
  }

  return <Stack gap="sm">
    <Divider my="sm" />
    <Group justify="space-between">
      <Title order={5}>Registration form</Title>
      {!loading && <Badge color={config?.enabled ? 'blue' : 'gray'}>{config?.enabled ? 'Connection enabled' : 'Not enabled'}</Badge>}
    </Group>
    <Text size="sm" c="dimmed">Import student name, age, parent name and parent phone into this branch. Students use Active status and have no class enrolment. Other answers stay in Google Forms.</Text>
    {error && <Alert color="red" title="Registration connection">{error}<Button variant="subtle" size="xs" onClick={() => setReload((value) => value + 1)} disabled={saving}>Reload settings</Button></Alert>}
    {loading ? <Text size="sm">Loading registration settings…</Text> : loaded && <>
      <TextInput label="Google Form editor link" description="Open your form in edit mode and paste its full address." placeholder="https://docs.google.com/forms/d/…/edit" value={url} onChange={(event) => setUrl(event.currentTarget.value)} disabled={saving} />
      <Group>
        <Button variant="light" onClick={saveConnection} loading={saving} disabled={!url.trim()}>{config ? 'Save connection & replace key' : 'Save connection & generate key'}</Button>
        {config?.enabled && <Button variant="subtle" color="red" onClick={disable} disabled={saving}>Disable imports</Button>}
      </Group>
      <Text size="xs" c="dimmed">Connection settings save separately from branch details. Saving a link alone does not install the Google trigger.</Text>
      {key && <Stack gap="xs">
        <PasswordInput label="Connection key — copy before closing" description="Store only in this form’s Script Properties. It cannot be retrieved later." value={key} readOnly />
        <CopyButton value={key}>{({ copied, copy }) => <Button variant="light" onClick={() => { copy(); setKeyCopied(true) }}>{copied ? 'Key copied' : 'Copy connection key'}</Button>}</CopyButton>
      </Stack>}
      {config?.enabled && <>
        <Title order={6}>Connect this form once</Title>
        <List size="sm" type="ordered" spacing="xs">
          <List.Item>In Google Forms, open ⋮ → Script editor. Paste the setup code below alongside any existing code.</List.Item>
          <List.Item>In Project Settings → Script Properties, add <Code>TITAN_FORM_KEY</Code> with the connection key above.</List.Item>
          <List.Item>Keep these required Short answer questions: Player Name, Age, Parent Name, Parent Contact Number. If your labels differ, edit TITAN_QUESTIONS in the code.</List.Item>
          <List.Item>Save and run <Code>setupTitanRegistration</Code>, then authorise Google’s permissions. This installs the submit trigger; do not add another manually.</List.Item>
          <List.Item>Submit a test response, then refresh Students in this branch. Each separate response creates one student. Existing responses are not imported automatically.</List.Item>
        </List>
        <CopyButton value={registrationScript(config.form_id)}>{({ copied, copy }) => <Button variant="light" onClick={copy}>{copied ? 'Setup code copied' : 'Copy Google Forms setup code'}</Button>}</CopyButton>
        <Text size="xs" c="dimmed">Question IDs are mapped during setup, so reordering or renaming questions does not change imports. If you replace a question, update its label in the code and run setup again. Use one Google account to install the trigger.</Text>
        <Text size="xs" c="dimmed">Failed imports appear in Apps Script → Executions and Google’s trigger failure emails. The code retries temporary failures and includes retryTitanResponse for manual recovery.</Text>
      </>}
      {config?.last_imported_at && <Text size="xs">Last successful import: {new Date(config.last_imported_at).toLocaleString()}</Text>}
    </>}
  </Stack>
}

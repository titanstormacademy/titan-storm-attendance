import { useEffect, useMemo, useRef, useState, type ComponentPropsWithRef } from 'react'
import dayjs from 'dayjs'
import { Alert, Badge, Box, Button, Collapse, Group, NumberInput, Paper, Popover, Select, SimpleGrid, Skeleton, Stack, Table, Text, TextInput, Textarea, UnstyledButton } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { useQueryClient } from '@tanstack/react-query'
import { IconCheck, IconClipboard, IconNote, IconPlus, IconSearch, IconUsers } from '@tabler/icons-react'
import { recordStudentPayment, saveMonthRemark } from '../lib/api'
import { getReportsData, reportBranchData } from '../lib/reportData'
import { findDuplicateReference } from '../lib/paymentOperations'
import { publicImageUrl } from '../lib/supabase'
import { EmptyState, PageHeader, PersonAvatar, ResponsiveModal } from '../components/ui'
import { StudentsPage } from './StudentsPage'
import type { AcademyClass, BootstrapData, Enrollment, Payment, PaymentMethod, PaymentStatus, Student } from '../types/models'

type ReportData = Awaited<ReturnType<typeof getReportsData>>
type Ledger = ReportData['ledger']
type CellStatus = 'paid' | 'partial' | 'unpaid' | 'outstanding' | 'not-enrolled' | 'not-due'
type MonthCell = { month: string; status: CellStatus; attended: number; scheduled: number; dates: string[]; payments: Payment[]; remark: string }
type FollowUpStatus = 'partial' | 'unpaid' | 'outstanding'
type MonthSummary = { month: string; paid: number; total: number; amount: number; partial: number; unpaid: number; outstanding: number; notDue: number }
type ClassSummary = { label: string; branchId?: number; students: number; months: MonthSummary[] }
type LedgerRow = { student: Student; branchLabel?: string; classLabel: string; dayOrder: number; age: number | null; attended: number; scheduled: number; months: MonthCell[] }
const emptyData: BootstrapData = { students: [], coaches: [], classes: [], sessions: [], enrollments: [], payments: [] }
const amountExplanation = 'Amounts follow fee-month records, not the date received. Multi-month payments store the full amount in the latest fee month; earlier months may be Paid with RM0.'

const methods: PaymentMethod[] = ['Cash', 'Bank Transfer', "Touch 'n Go eWallet", 'Online', 'Others']
const statuses: PaymentStatus[] = ['Paid', 'Partial', 'Unpaid']
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const statusLabels: Record<CellStatus, string> = { paid: 'Paid', partial: 'Partial', unpaid: 'Unpaid', outstanding: 'Outstanding', 'not-enrolled': 'Not enrolled', 'not-due': 'Not due' }
const legend: CellStatus[] = ['paid', 'partial', 'unpaid', 'outstanding', 'not-enrolled']
const sessionsPerClass = 4
type ReportPeriod = '3' | '6' | '12' | 'year'
const periodOptions = [{ value: '3', label: '3 months' }, { value: '6', label: '6 months' }, { value: '12', label: '12 months' }, { value: 'year', label: 'Full year' }]
const popoverMiddlewares = {
  flip: { fallbackPlacements: ['top', 'left', 'right'] as Array<'top' | 'left' | 'right'>, fallbackStrategy: 'bestFit' as const, padding: 12 },
  shift: { padding: 12 },
  size: { padding: 12, apply: ({ availableHeight, elements }: { availableHeight: number; elements: { floating: HTMLElement } }) => { elements.floating.style.maxHeight = `${Math.max(240, Math.min(availableHeight, 640))}px` } },
}
const chipTones = ['amber', 'pink', 'violet', 'blue', 'green', 'orange', 'slate']
const branchCardColors = ['blue', 'violet', 'teal', 'grape', 'indigo', 'cyan']

export function ReportsPage({ onChanged }: { branchId: number; data: BootstrapData; onChanged: () => Promise<unknown> }) {
  const queryClient = useQueryClient()
  const [year, setYear] = useState(dayjs().format('YYYY'))
  const [period, setPeriod] = useState<ReportPeriod>('year')
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const data = report?.data || emptyData
  const [branchFilter, setBranchFilter] = useState<string | null>(null)
  const [overviewMonth, setOverviewMonth] = useState(dayjs().format('YYYY-MM'))
  const [followUp, setFollowUp] = useState<{ month: string; status?: FollowUpStatus } | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [reloadRequest, setReloadRequest] = useState(0)
  const [search, setSearch] = useState('')
  const [classFilter, setClassFilter] = useState<string | null>(null)
  const [active, setActive] = useState<{ studentId: number; month: string } | null>(null)
  const [detailStudent, setDetailStudent] = useState<Student | null>(null)
  const [detailRequest, setDetailRequest] = useState(0)
  const [activeSummaryMonth, setActiveSummaryMonth] = useState<string | null>(null)
  const isMobile = useMediaQuery('(max-width: 62em)')
  const currentMonth = dayjs().format('YYYY-MM')
  const monthKeys = useMemo(() => {
    if (period === 'year') return Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`)
    const count = Number(period)
    return Array.from({ length: count }, (_, index) => dayjs(`${currentMonth}-01`).subtract(count - 1 - index, 'month').format('YYYY-MM'))
  }, [currentMonth, period, year])
  const rangeStart = `${monthKeys[0]}-01`
  const rangeEnd = dayjs(`${monthKeys.at(-1)}-01`).endOf('month').format('YYYY-MM-DD')
  const spansYears = monthKeys[0].slice(0, 4) !== monthKeys.at(-1)!.slice(0, 4)
  const periodLabel = period === 'year' ? year : `${dayjs(rangeStart).format('MMM YYYY')} – ${dayjs(rangeEnd).format('MMM YYYY')}`
  const monthHeader = (month: string) => dayjs(`${month}-01`).format(spansYears ? 'MMM YY' : 'MMM')
  const years = Array.from({ length: 8 }, (_, index) => String(dayjs().year() - index))
  const selectedMonth = monthKeys.includes(overviewMonth) ? overviewMonth : monthKeys.at(-1)!
  const branchName = (id: number) => report?.branches.find((branch) => branch.id === id)?.name || `Branch ${id}`
  const scopeLabel = branchFilter ? branchName(Number(branchFilter)) : 'All branches'

  useEffect(() => {
    let alive = true
    setLoading(true)
    setLoadError('')
    setLedger(null)
    setReport(null)
    getReportsData(rangeStart, rangeEnd)
      .then((next) => { if (alive) { setReport(next); setLedger(next.ledger) } })
      .catch((error) => { if (alive) setLoadError(errorMessage(error)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [rangeEnd, rangeStart, reloadRequest])

  const rows = useMemo(() => {
    if (!ledger) return []
    const classById = new Map(data.classes.map((item) => [item.id, item]))
    const attendanceByStudent = new Map<number, Ledger['attendance']>()
    ledger.attendance.filter((record) => !record.is_trial).forEach((record) => attendanceByStudent.set(record.student_id, [...(attendanceByStudent.get(record.student_id) || []), record]))
    const remarks = new Map(ledger.remarks.map((item) => [`${item.student_id}:${item.month.slice(0, 7)}`, item.remark]))
    const rangePayments = data.payments.filter((payment) => payment.fee_month >= rangeStart && payment.fee_month <= rangeEnd)

    return data.students.flatMap((student): LedgerRow[] => {
      const enrollments = data.enrollments.filter((entry) => entry.student_id === student.id)
      const rangeEnrollments = enrollments.filter((entry) => entry.start_date <= rangeEnd && (!entry.end_date || entry.end_date >= rangeStart))
      const attendance = attendanceByStudent.get(student.id) || []
      const payments = rangePayments.filter((payment) => payment.student_id === student.id)
      const include = (student.status === 'Active' || student.status === 'Inactive') && (rangeEnrollments.length > 0 || attendance.length > 0 || payments.length > 0)
      if (!include) return []

      const covering = (classId: number, date: string) => enrollments.some((entry) => entry.class_id === classId && entry.start_date <= date && (!entry.end_date || entry.end_date >= date))
      const classes = [...new Map(rangeEnrollments.map((entry) => [entry.class_id, classById.get(entry.class_id)])).values()].filter((item): item is AcademyClass => Boolean(item)).sort((a, b) => days.indexOf(a.day_of_week) - days.indexOf(b.day_of_week) || a.label.localeCompare(b.label))
      const months = monthKeys.map((month): MonthCell => {
        const scheduled = new Set(enrollments.filter((entry) => entry.start_date.slice(0, 7) <= month && (!entry.end_date || entry.end_date.slice(0, 7) >= month)).map((entry) => entry.class_id)).size * sessionsPerClass
        const dates = attendance.filter((record) => record.attendance_date.startsWith(month) && covering(record.class_id, record.attendance_date)).map((record) => record.attendance_date).sort()
        const monthPayments = payments.filter((payment) => payment.fee_month.startsWith(month))
        return { month, status: cellStatus(student, enrollments, monthPayments, month, currentMonth), attended: dates.length, scheduled, dates, payments: monthPayments, remark: remarks.get(`${student.id}:${month}`) || '' }
      })
      const counted = months.filter((cell) => cell.month <= currentMonth)
      return [{
        student,
        branchLabel: branchFilter ? undefined : report?.branches.find((branch) => branch.id === student.branch_id)?.name || `Branch ${student.branch_id}`,
        classLabel: classes.map((item) => item.short_label?.trim() || item.day_of_week.slice(0, 3)).join(' & ') || '—',
        dayOrder: classes.length ? days.indexOf(classes[0].day_of_week) * 10 + classes.length : 99,
        age: student.date_of_birth ? dayjs().diff(dayjs(student.date_of_birth), 'year') : student.age ?? null,
        attended: counted.reduce((sum, cell) => sum + cell.attended, 0),
        scheduled: counted.reduce((sum, cell) => sum + cell.scheduled, 0),
        months,
      }]
    }).sort((a, b) => a.dayOrder - b.dayOrder || a.classLabel.localeCompare(b.classLabel) || a.student.name.localeCompare(b.student.name))
  }, [branchFilter, currentMonth, data.classes, data.enrollments, data.payments, data.students, ledger, monthKeys, rangeEnd, rangeStart, report?.branches])

  const branchRows = rows.filter((row) => !branchFilter || row.student.branch_id === Number(branchFilter))
  const classOptions = [...new Map(branchRows.map((row) => {
    const value = classFilterKey(row.student.branch_id, row.classLabel)
    return [value, { value, label: `${row.classLabel} · ${branchName(row.student.branch_id)}` }]
  })).values()]
  const classScopeLabel = classOptions.find((option) => option.value === classFilter)?.label || 'All classes'
  const needle = search.trim().toLowerCase()
  const visibleRows = branchRows.filter((row) => (!classFilter || classFilterKey(row.student.branch_id, row.classLabel) === classFilter) && (!needle || row.student.name.toLowerCase().includes(needle)) && (!followUp || row.months.some((cell) => cell.month === followUp.month && (followUp.status ? cell.status === followUp.status : needsFollowUp(cell.status)))))
  const summaryRows = useMemo(() => {
    const scoped = rows.filter((row) => (!branchFilter || row.student.branch_id === Number(branchFilter)) && (!classFilter || classFilterKey(row.student.branch_id, row.classLabel) === classFilter))
    const summarize = (label: string, list: LedgerRow[], branchId?: number): ClassSummary => ({
      label,
      branchId,
      students: list.length,
      months: monthKeys.map((month, index) => {
        const enrolled = list.map((row) => row.months[index]).filter((cell) => cell.status !== 'not-enrolled')
        return {
          month, paid: enrolled.filter((cell) => cell.status === 'paid').length, total: enrolled.length,
          amount: enrolled.reduce((sum, cell) => sum + recordedAmount(cell.payments), 0),
          partial: enrolled.filter((cell) => cell.status === 'partial').length,
          unpaid: enrolled.filter((cell) => cell.status === 'unpaid').length,
          outstanding: enrolled.filter((cell) => cell.status === 'outstanding').length,
          notDue: enrolled.filter((cell) => cell.status === 'not-due').length,
        }
      }),
    })
    const groups = [...new Set(scoped.map((row) => row.classLabel))].map((label) => summarize(label, scoped.filter((row) => row.classLabel === label)))
    const branches = (report?.branches || []).filter((branch) => !branchFilter || branch.id === Number(branchFilter)).map((branch) => summarize(branch.name, scoped.filter((row) => row.student.branch_id === branch.id), branch.id))
    return { total: summarize(branchFilter ? 'All classes' : 'All branches', scoped), classes: groups, branches }
  }, [branchFilter, classFilter, monthKeys, report?.branches, rows])
  const activeRow = active ? rows.find((row) => row.student.id === active.studentId) : undefined
  const activeCell = activeRow?.months.find((cell) => cell.month === active?.month)

  function openStudent(student: Student) {
    setActive(null)
    setDetailStudent(student)
    setDetailRequest((current) => current + 1)
  }

  function open(studentId: number, month: string) {
    setActiveSummaryMonth(null)
    setActive((current) => current?.studentId === studentId && current.month === month ? null : { studentId, month })
  }

  function updateRemark(studentId: number, month: string, remark: string) {
    const branchId = data.students.find((student) => student.id === studentId)!.branch_id
    setLedger((current) => current && { ...current, remarks: [...current.remarks.filter((item) => !(item.student_id === studentId && item.month.startsWith(month))), ...(remark ? [{ id: 0, branch_id: branchId, student_id: studentId, month: `${month}-01`, remark }] : [])] })
  }

  function selectBranch(value: string | null) {
    setBranchFilter(value)
    setClassFilter(null)
    setFollowUp(null)
    setActive(null)
    setActiveSummaryMonth(null)
  }

  function showFollowUp(month: string, status?: FollowUpStatus, branchId?: number) {
    if (branchId != null) setBranchFilter(String(branchId))
    setSearch('')
    setFollowUp({ month, status })
    setOverviewMonth(month)
    setActive(null)
    setActiveSummaryMonth(null)
  }

  async function refreshReport(affectedBranchId: number) {
    // A report can edit another branch while the app still has its previous data cached.
    await queryClient.invalidateQueries({ queryKey: ['bootstrap', affectedBranchId], refetchType: 'none' })
    try { await onChanged() } finally { setReloadRequest((current) => current + 1) }
  }

  async function copyReport() {
    const heading = ['No.', 'Branch', 'Class', 'Student', 'Attendance', ...monthKeys.map(monthHeader)]
    const summary = [summaryRows.total, ...(branchFilter ? summaryRows.classes : summaryRows.branches)].map((item) => ['', branchFilter ? scopeLabel : item.label, branchFilter ? item.label : 'All classes', 'Summary', `${item.students} students`, ...item.months.map((cell) => `Paid ${cell.paid}/${cell.total} · Recorded RM ${money(cell.amount)} · Partial ${cell.partial} · Unpaid ${cell.unpaid} · No payment record ${cell.outstanding} · Not due ${cell.notDue}`)])
    const body = visibleRows.map((row, index) => [index + 1, branchName(row.student.branch_id), row.classLabel, row.student.name, `${row.attended}/${row.scheduled}`, ...row.months.map((cell) => [statusLabels[cell.status], attendanceText(cell, currentMonth), `Recorded RM ${money(recordedAmount(cell.payments))}`, cell.remark].filter(Boolean).join(' · '))])
    const scope = [`${periodLabel} · ${scopeLabel} · ${classScopeLabel}`, `Student search: ${search || 'None'} · Follow-up: ${followUp ? `${followUp.month} / ${followUp.status ? statusLabels[followUp.status] : 'All incomplete payments'}` : 'None'}`, 'Summary totals follow branch and class filters; student rows also follow search and follow-up filters.', amountExplanation]
    try {
      await navigator.clipboard.writeText([...scope.map((line) => [line]), heading, ...summary, ...body].map((cells) => cells.map((cell) => String(cell).replace(/\t|\r?\n/g, ' ')).join('\t')).join('\n'))
      notifications.show({ color: 'green', message: `${periodLabel} ledger copied` })
    } catch {
      notifications.show({ color: 'red', message: 'Clipboard access was not available' })
    }
  }

  function openSummary(month: string) {
    setActive(null)
    setOverviewMonth(month)
    setActiveSummaryMonth((current) => current === month ? null : month)
  }

  const breakdown = activeSummaryMonth && ledger ? <SummaryBreakdown month={activeSummaryMonth} scopeLabel={scopeLabel} total={summaryRows.total} groups={branchFilter ? summaryRows.classes : summaryRows.branches} byBranch={!branchFilter} onBranch={(id) => { selectBranch(String(id)); setActiveSummaryMonth(activeSummaryMonth) }} onFollowUp={(status, branchId, classLabel) => { if (classLabel && branchFilter) setClassFilter(classFilterKey(Number(branchFilter), classLabel)); showFollowUp(activeSummaryMonth, status, branchId) }} /> : null

  const panel = activeRow && activeCell ? <MonthPanel key={`${activeRow.student.id}:${activeCell.month}`} branchId={activeRow.student.branch_id} data={reportBranchData(data, activeRow.student.branch_id)} row={activeRow} cell={activeCell} currentMonth={currentMonth} portalDropdowns={Boolean(isMobile)} onRemarkSaved={updateRemark} onPaymentSaved={async () => { setActive(null); try { await refreshReport(activeRow.student.branch_id) } catch (error) { notifications.show({ color: 'orange', title: 'Payment saved, refresh failed', message: errorMessage(error) }) } }} /> : null

  return <>
    <PageHeader title="Reports" description="Attendance and fee ledger across all branches" action={<Group gap="xs"><Select aria-label="Report period" value={period} onChange={(value) => { setPeriod((value as ReportPeriod) || 'year'); setActive(null); setActiveSummaryMonth(null); setFollowUp(null) }} data={periodOptions} allowDeselect={false} w={130} />{period === 'year' && <Select aria-label="Report year" value={year} onChange={(value) => { setYear(value || dayjs().format('YYYY')); setActive(null); setActiveSummaryMonth(null); setFollowUp(null) }} data={years} allowDeselect={false} w={100} />}<Button variant="light" leftSection={<IconClipboard size={17} />} onClick={copyReport} disabled={!ledger || !rows.length}>Copy</Button></Group>} />

    <Group mb="md" align="flex-end">
      <Select label="Report branch" aria-label="Filter reports by branch" searchable allowDeselect={false} value={branchFilter || 'all'} onChange={(value) => selectBranch(value === 'all' ? null : value)} data={[{ value: 'all', label: 'All branches' }, ...(report?.branches || []).map((branch) => ({ value: String(branch.id), label: branch.name }))]} w={300} maw="100%" disabled={!ledger} />
      <Text size="xs" c="dimmed">This filter applies only to Reports.</Text>
    </Group>
    {ledger && <Paper p="md" mb="lg" radius="lg" withBorder className="report-overview">
      <Group justify="space-between" align="flex-start">
        <Box><Text fw={800} size="lg">Monthly payment overview</Text><Text size="sm" c="dimmed">{scopeLabel} · {classScopeLabel}</Text></Box>
        <Select aria-label="Payment overview month" value={selectedMonth} onChange={(value) => { if (value) { setOverviewMonth(value); setFollowUp(null) } }} data={monthKeys.map((month) => ({ value: month, label: dayjs(`${month}-01`).format('MMMM YYYY') }))} allowDeselect={false} w={180} maw="100%" />
      </Group>
      <Text size="xs" c="dimmed" mt="xs">{amountExplanation}</Text>
      <Text size="xs" c="dimmed" mt={4}>Totals follow branch and class filters. Student search and follow-up filters only narrow the ledger.</Text>
      <Box mt="md">
        <PaymentSummary cell={summaryRows.total.months.find((cell) => cell.month === selectedMonth)!} onFollowUp={(status) => showFollowUp(selectedMonth, status)} />
      </Box>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm" mt="md" aria-label="Branch payment comparison">
        {summaryRows.branches.map((branch) => {
          const cell = branch.months.find((item) => item.month === selectedMonth)!
          const incomplete = cell.partial + cell.unpaid + cell.outstanding
          const color = branchCardColors[(report?.branches.findIndex((item) => item.id === branch.branchId) ?? 0) % branchCardColors.length]
          return <Paper key={branch.branchId} p="md" radius="md" withBorder style={{ backgroundColor: `var(--mantine-color-${color}-light)`, borderColor: `var(--mantine-color-${color}-light-hover)` }}>
            <Stack gap="xs" h="100%" align="flex-start">
              <UnstyledButton onClick={() => selectBranch(String(branch.branchId))} c={`light-dark(var(--mantine-color-${color}-8), var(--mantine-color-${color}-2))`} maw="100%"><Text fw={700} size="sm">{branch.label}</Text></UnstyledButton>
              <Text fw={800} size="lg">RM {money(cell.amount)}</Text>
              <Text size="sm">{cell.paid}/{cell.total} students paid</Text>
              <Group gap={6} wrap="wrap">
                <Badge size="sm" radius="sm" variant="light" color={cell.partial ? 'orange' : 'gray'} tt="none">Partial: {cell.partial}</Badge>
                <Badge size="sm" radius="sm" variant="light" color={cell.unpaid ? 'red' : 'gray'} tt="none">Unpaid: {cell.unpaid}</Badge>
                <Badge size="sm" radius="sm" variant="light" color={cell.outstanding ? 'pink' : 'gray'} tt="none">No record: {cell.outstanding}</Badge>
                {cell.notDue > 0 && <Badge size="sm" radius="sm" variant="light" color="gray" tt="none">Not due: {cell.notDue}</Badge>}
              </Group>
              {incomplete > 0 && <Button size="compact-xs" variant="light" mt="auto" onClick={() => showFollowUp(selectedMonth, undefined, branch.branchId)} aria-label={`View ${branch.label} payment follow-up`}>{incomplete} need follow-up</Button>}
            </Stack>
          </Paper>
        })}
      </SimpleGrid>
    </Paper>}

    <Paper radius="lg" withBorder className="ledger-card">
      <Box p="lg" pb="md">
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Box><Text fw={800} size="lg">Student ledger</Text><Text c="dimmed" size="sm">Colour shows the month’s payment status; numbers show sessions attended / target (4 per class each month). Select a student month for payments and notes, or a Paid students month for amounts and breakdown.</Text></Box>
          <Badge variant="light" size="lg">{periodLabel}</Badge>
        </Group>
        <Group mt="md" gap="sm" wrap="wrap">
          <TextInput className="ledger-search" aria-label="Search ledger students by name" leftSection={<IconSearch size={16} />} placeholder="Search student name…" value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
          <Select aria-label="Filter ledger by class" placeholder="All classes" clearable searchable value={classFilter} onChange={(value) => { setClassFilter(value); setActiveSummaryMonth(null) }} data={classOptions} w={300} maw="100%" />
        </Group>
        {followUp && <Group mt="sm" gap="xs"><Text size="sm" fw={600}>Payment follow-up · {dayjs(`${followUp.month}-01`).format('MMMM YYYY')} · {followUp.status === 'outstanding' ? 'No payment record' : followUp.status ? statusLabels[followUp.status] : 'Partial, unpaid and no payment record'}</Text><Button size="compact-xs" variant="subtle" onClick={() => setFollowUp(null)}>Clear follow-up</Button></Group>}
        <Group mt="md" gap="lg" wrap="wrap" className="ledger-legend" role="list" aria-label="Legend">
          {legend.map((status) => <Group key={status} gap={6} wrap="nowrap" role="listitem"><span className="ledger-swatch" data-status={status} /><Text size="xs" fw={600}>{statusLabels[status]}</Text></Group>)}
          <Group gap={6} wrap="nowrap" role="listitem"><span className="ledger-swatch ledger-swatch-note" /><Text size="xs" fw={600}>Has note</Text></Group>
        </Group>
        {ledger && <Text size="xs" c="dimmed" mt="sm">{visibleRows.length === rows.length ? `${rows.length} student${rows.length === 1 ? '' : 's'}` : `${visibleRows.length} of ${rows.length} students`}{loading ? ' · Refreshing…' : ''}</Text>}
      </Box>

      {loadError ? <Box p="lg" pt={0}><Alert color="red" title="Could not load ledger">{loadError}<Button mt="md" size="xs" onClick={() => setReloadRequest((current) => current + 1)}>Retry</Button></Alert></Box>
        : !ledger ? <Stack p="lg" pt={0} gap="xs" role="status" aria-label="Loading ledger">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} height={44} radius="sm" />)}</Stack>
          : !visibleRows.length ? <Box p="lg" pt={0}><EmptyState title="No students to show" message={rows.length ? 'No student matches the selected filters.' : `No enrolled students for ${periodLabel}.`} icon={IconUsers} /></Box>
            : isMobile ? <Stack p="md" pt={0} gap="sm">{summaryRows.total && <LedgerSummaryCard summary={summaryRows.total} currentMonth={currentMonth} onOpen={openSummary} />}{visibleRows.map((row) => <LedgerCard key={row.student.id} row={row} currentMonth={currentMonth} onOpen={(month) => open(row.student.id, month)} onOpenStudent={() => openStudent(row.student)} />)}</Stack>
              : <Box className="ledger-scroll">
                <Table className="ledger-table" style={{ minWidth: 456 + monthKeys.length * 72 }}>
                  <Table.Thead><Table.Tr>
                    <Table.Th className="ledger-sticky ledger-col-no">No.</Table.Th>
                    <Table.Th className="ledger-sticky ledger-col-class">Class</Table.Th>
                    <Table.Th className="ledger-sticky ledger-col-student">Student</Table.Th>
                    <Table.Th className="ledger-sticky ledger-col-attendance">Attendance</Table.Th>
                    {monthKeys.map((month) => <Table.Th key={month} className={month === currentMonth ? 'ledger-month is-current' : 'ledger-month'}>{monthHeader(month)}</Table.Th>)}
                  </Table.Tr></Table.Thead>
                  <Table.Tbody>{summaryRows.total && <Table.Tr className="ledger-summary-row is-total is-last">
                    <Table.Td className="ledger-sticky ledger-col-no" />
                    <Table.Td className="ledger-sticky ledger-col-class"><Text size="xs" fw={800}>{summaryRows.total.label === 'All classes' ? 'All' : summaryRows.total.label}</Text></Table.Td>
                    <Table.Td className="ledger-sticky ledger-col-student"><Text size="xs" fw={800}>Paid students</Text></Table.Td>
                    <Table.Td className="ledger-sticky ledger-col-attendance"><Text size="xs" c="dimmed">{summaryRows.total.students} student{summaryRows.total.students === 1 ? '' : 's'}</Text></Table.Td>
                    {summaryRows.total.months.map((cell) => {
                      const opened = activeSummaryMonth === cell.month
                      return <Table.Td key={cell.month} className={cell.month === currentMonth ? 'ledger-month-cell is-current' : 'ledger-month-cell'}>
                        {cell.total ? <Popover opened={opened} onChange={(next) => { if (!next) setActiveSummaryMonth(null) }} width={360} position="bottom" withArrow shadow="lg" middlewares={popoverMiddlewares}>
                          <Popover.Target><SummaryCell label={summaryRows.total!.label} cell={cell} opened={opened} onClick={() => openSummary(cell.month)} /></Popover.Target>
                          <Popover.Dropdown className="ledger-popover">{opened && breakdown}</Popover.Dropdown>
                        </Popover> : <SummaryCell label={summaryRows.total!.label} cell={cell} />}
                      </Table.Td>
                    })}
                  </Table.Tr>}{visibleRows.map((row, index) => <Table.Tr key={row.student.id} className={row.student.status === 'Active' ? undefined : 'is-inactive'}>
                    <Table.Td className="ledger-sticky ledger-col-no">{index + 1}</Table.Td>
                    <Table.Td className="ledger-sticky ledger-col-class"><ClassChip label={row.classLabel} /></Table.Td>
                    <Table.Td className="ledger-sticky ledger-col-student"><StudentLabel row={row} onOpen={() => openStudent(row.student)} /></Table.Td>
                    <Table.Td className="ledger-sticky ledger-col-attendance"><AttendanceTotal row={row} /></Table.Td>
                    {row.months.map((cell) => {
                      const opened = active?.studentId === row.student.id && active.month === cell.month
                      return <Table.Td key={cell.month} className={cell.month === currentMonth ? 'ledger-month-cell is-current' : 'ledger-month-cell'}>
                        <Popover opened={opened} onChange={(next) => { if (!next) setActive(null) }} width={360} position="bottom" withArrow shadow="lg" trapFocus middlewares={popoverMiddlewares}>
                          <Popover.Target><MonthButton row={row} cell={cell} currentMonth={currentMonth} opened={opened} onClick={() => open(row.student.id, cell.month)} /></Popover.Target>
                          <Popover.Dropdown className="ledger-popover">{opened && panel}</Popover.Dropdown>
                        </Popover>
                      </Table.Td>
                    })}
                  </Table.Tr>)}</Table.Tbody>
                </Table>
              </Box>}
    </Paper>

    {isMobile && <ResponsiveModal opened={Boolean(panel)} onClose={() => setActive(null)} title="Month details">{panel}</ResponsiveModal>}
    {isMobile && <ResponsiveModal opened={Boolean(breakdown)} onClose={() => setActiveSummaryMonth(null)} title="Paid students">{breakdown}</ResponsiveModal>}
    {detailStudent && <StudentsPage key={detailStudent.branch_id} branchId={detailStudent.branch_id} data={reportBranchData(data, detailStudent.branch_id)} isAdmin dialogOnly dialogStudent={detailStudent} dialogRequest={detailRequest} onDialogClose={() => setDetailStudent(null)} onChanged={() => refreshReport(detailStudent.branch_id)} />}
  </>
}

function MonthButton({ row, cell, currentMonth, opened, onClick, compact, ...rest }: { row: LedgerRow; cell: MonthCell; currentMonth: string; opened?: boolean; onClick: () => void; compact?: boolean } & Omit<ComponentPropsWithRef<'button'>, 'onClick'>) {
  const attendance = attendanceText(cell, currentMonth)
  return <button {...rest} type="button" className={compact ? 'ledger-cell ledger-cell-compact' : 'ledger-cell'} data-status={cell.status} aria-expanded={opened} aria-label={`${row.student.name}, ${dayjs(`${cell.month}-01`).format('MMMM')}: ${statusLabels[cell.status]}${attendance ? `, attended ${cell.attended} of ${cell.scheduled}` : ''}${cell.remark ? ', has note' : ''}`} onClick={onClick}>
    {compact && <span className="ledger-cell-month">{dayjs(`${cell.month}-01`).format('MMM')}</span>}
    <span className="ledger-cell-value">{attendance || (cell.status === 'not-enrolled' ? '—' : '')}</span>
    {cell.remark && <span className="ledger-note-flag" aria-hidden="true" />}
  </button>
}

function LedgerCard({ row, currentMonth, onOpen, onOpenStudent }: { row: LedgerRow; currentMonth: string; onOpen: (month: string) => void; onOpenStudent: () => void }) {
  return <Paper p="md" radius="md" withBorder className={row.student.status === 'Active' ? 'ledger-mobile-card' : 'ledger-mobile-card is-inactive'}>
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <StudentLabel row={row} onOpen={onOpenStudent} />
      <AttendanceTotal row={row} />
    </Group>
    <Box mt="xs"><ClassChip label={row.classLabel} /></Box>
    <SimpleGrid cols={6} spacing={6} mt="sm">{row.months.map((cell) => <MonthButton key={cell.month} row={row} cell={cell} currentMonth={currentMonth} onClick={() => onOpen(cell.month)} compact />)}</SimpleGrid>
  </Paper>
}

function SummaryCell({ label, cell, compact, opened, onClick, ...rest }: { label: string; cell: ClassSummary['months'][number]; compact?: boolean; opened?: boolean; onClick?: () => void } & Omit<ComponentPropsWithRef<'button'>, 'onClick'>) {
  const title = `${label}, ${dayjs(`${cell.month}-01`).format('MMMM YYYY')}: ${cell.paid} of ${cell.total} students paid`
  const className = `ledger-summary-cell${compact ? ' ledger-summary-cell-compact' : ''}`
  const content = <>
    {compact && <span className="ledger-cell-month">{dayjs(`${cell.month}-01`).format('MMM')}</span>}
    <span>{cell.total ? `${cell.paid}/${cell.total}` : '—'}</span>
  </>
  if (!onClick || !cell.total) return <span className={className} data-complete={cell.total > 0 && cell.paid === cell.total} data-empty={cell.total === 0} title={title}>{content}</span>
  return <button {...rest} type="button" className={className} data-complete={cell.paid === cell.total} aria-expanded={opened} aria-label={`${title}. Show payment breakdown`} title={title} onClick={onClick} onKeyDown={(event) => { if (event.key === 'Escape' && opened) { event.preventDefault(); onClick() } }}>{content}</button>
}

function LedgerSummaryCard({ summary, currentMonth, onOpen }: { summary: ClassSummary; currentMonth: string; onOpen?: (month: string) => void }) {
  return <Paper p="sm" radius="md" withBorder className="ledger-summary-card">
    <Group gap="xs" wrap="nowrap"><Text fw={800} size="xs">Paid students</Text><Text size="xs" c="dimmed">{summary.students} student{summary.students === 1 ? '' : 's'}{onOpen ? ' · tap a month for details' : ''}</Text></Group>
    <SimpleGrid cols={6} spacing={6} mt={6}>{summary.months.map((cell) => <Box key={cell.month} className={cell.month === currentMonth ? 'is-current' : undefined}><SummaryCell label={summary.label} cell={cell} compact onClick={onOpen ? () => onOpen(cell.month) : undefined} /></Box>)}</SimpleGrid>
  </Paper>
}

function PaymentSummary({ cell, onFollowUp }: { cell: MonthSummary; onFollowUp: (status?: FollowUpStatus) => void }) {
  const incomplete = cell.partial + cell.unpaid + cell.outstanding
  return <Stack gap="xs">
    <Group justify="space-between" align="flex-start">
      <Box><Text size="xs" c="dimmed">Recorded amount</Text><Text fw={800} size="xl">RM {money(cell.amount)}</Text></Box>
      <Box ta="right"><Text fw={800} size="lg">{cell.paid}/{cell.total}</Text><Text size="xs" c="dimmed">{cell.total ? `${Math.round(cell.paid / cell.total * 100)}% of students paid` : 'No students this month'}</Text></Box>
    </Group>
    <Group gap="xs">
      {(['partial', 'unpaid', 'outstanding'] as const).map((status) => <Button key={status} size="compact-xs" variant="light" color={status === 'partial' ? 'orange' : 'red'} disabled={!cell[status]} onClick={() => onFollowUp(status)}>{status === 'outstanding' ? 'No payment record' : statusLabels[status]}: {cell[status]}</Button>)}
      {cell.notDue > 0 && <Text size="xs" c="dimmed">Not due: {cell.notDue}</Text>}
    </Group>
    {incomplete > 0 && <Button variant="subtle" size="compact-sm" onClick={() => onFollowUp()} styles={{ root: { alignSelf: 'flex-start', maxWidth: '100%', height: 'auto', minHeight: 28 }, label: { whiteSpace: 'normal' } }}>View {incomplete} students needing payment follow-up</Button>}
  </Stack>
}

function SummaryBreakdown({ month, scopeLabel, total, groups, byBranch, onBranch, onFollowUp }: { month: string; scopeLabel: string; total: ClassSummary; groups: ClassSummary[]; byBranch: boolean; onBranch: (branchId: number) => void; onFollowUp: (status?: FollowUpStatus, branchId?: number, classLabel?: string) => void }) {
  const index = total.months.findIndex((cell) => cell.month === month)
  const overall = total.months[index]
  if (!overall) return null
  const rows = groups.map((item) => ({ label: item.label, branchId: item.branchId, ...item.months[index] })).filter((item) => item.total > 0)
  return <Stack gap="md" className="ledger-breakdown">
    <Box><Text fw={800}>{dayjs(`${month}-01`).format('MMMM YYYY')}</Text><Text size="xs" c="dimmed">{scopeLabel} · {byBranch ? 'By branch' : 'By class group'}</Text></Box>
    <PaymentSummary cell={overall} onFollowUp={onFollowUp} />
    <Stack gap="sm">{rows.map((item) => {
      const complete = item.paid === item.total
      const incomplete = item.partial + item.unpaid + item.outstanding
      return <Box key={item.label} className="ledger-breakdown-row">
        <Group justify="space-between" wrap="nowrap" gap="xs">
          {byBranch ? <UnstyledButton onClick={() => onBranch(item.branchId!)} aria-label={`Show ${item.label} class breakdown`}><Text size="sm" fw={700}>{item.label}</Text></UnstyledButton> : <ClassChip label={item.label} />}
          <Text size="xs" fw={700} className="ledger-breakdown-count" data-complete={complete}>{item.paid}/{item.total}{complete ? ' · all paid' : ''}</Text>
        </Group>
        <div className="ledger-breakdown-bar" aria-hidden="true"><span data-complete={complete} style={{ transform: `scaleX(${item.total ? item.paid / item.total : 0})` }} /></div>
        <Text size="sm" fw={700} mt={4}>RM {money(item.amount)}</Text>
        {!complete && <Text size="xs" c="dimmed">Partial: {item.partial} · Unpaid: {item.unpaid} · No record: {item.outstanding}{item.notDue ? ` · Not due: ${item.notDue}` : ''}</Text>}
        {incomplete > 0 && <Button size="compact-xs" variant="subtle" mt={4} aria-label={`View ${item.label} payment follow-up`} onClick={() => onFollowUp(undefined, item.branchId, byBranch ? undefined : item.label)}>{incomplete} need follow-up</Button>}
      </Box>
    })}</Stack>
    <Text size="xs" c="dimmed">{amountExplanation}</Text>
  </Stack>
}

function StudentLabel({ row, onOpen }: { row: LedgerRow; onOpen: () => void }) {
  return <UnstyledButton className="ledger-student-button" aria-label={`Open ${row.student.name} details`} onClick={onOpen}>
    <Group gap="sm" wrap="nowrap" miw={0}>
      <PersonAvatar name={row.student.name} src={publicImageUrl('student-photos', row.student.photo_path)} size={34} />
      <Box miw={0}>
        <Text fw={700} size="sm" truncate="end" className="ledger-student-name">{row.student.name}</Text>
        {row.branchLabel && <Text size="xs" c="dimmed" truncate="end" title={row.branchLabel} className="ledger-student-branch">{row.branchLabel}</Text>}
        <Text size="xs" c="dimmed">{row.student.status === 'Active' ? row.age != null ? `Age ${row.age}` : 'Age not set' : 'Inactive'}</Text>
      </Box>
    </Group>
  </UnstyledButton>
}

function AttendanceTotal({ row }: { row: LedgerRow }) {
  return <Box className="ledger-attendance-total">
    <Text fw={800} size="sm">{row.attended} / {row.scheduled}</Text>
    <Text size="xs" c="dimmed">{row.scheduled ? `${Math.round((row.attended / row.scheduled) * 100)}%` : 'No target'}</Text>
  </Box>
}

function ClassChip({ label }: { label: string }) {
  const tone = chipTones[[...label].reduce((sum, char) => sum + char.charCodeAt(0), 0) % chipTones.length]
  return <span className="ledger-class-chip" data-tone={tone} title={label}>{label}</span>
}

function MonthPanel({ branchId, data, row, cell, currentMonth, portalDropdowns, onRemarkSaved, onPaymentSaved }: {
  branchId: number
  data: BootstrapData
  row: LedgerRow
  cell: MonthCell
  currentMonth: string
  portalDropdowns: boolean
  onRemarkSaved: (studentId: number, month: string, remark: string) => void
  onPaymentSaved: () => Promise<void>
}) {
  const hasPaid = cell.payments.some((payment) => payment.status === 'Paid')
  const [remark, setRemark] = useState(cell.remark)
  const [formOpen, setFormOpen] = useState(!hasPaid)
  const [amount, setAmount] = useState<number | string>(row.student.monthly_fee ?? '')
  const [status, setStatus] = useState<PaymentStatus | null>('Paid')
  const [method, setMethod] = useState<PaymentMethod | null>('Bank Transfer')
  const [dateReceived, setDateReceived] = useState(dayjs().format('YYYY-MM-DD'))
  const [referenceNo, setReferenceNo] = useState('')
  const [paymentRemarks, setPaymentRemarks] = useState('')
  const [savingRemark, setSavingRemark] = useState(false)
  const [savingPayment, setSavingPayment] = useState(false)
  const submitLock = useRef(false)
  const attendance = attendanceText(cell, currentMonth)
  const monthLabel = dayjs(`${cell.month}-01`).format('MMMM YYYY')
  const comboboxProps = { withinPortal: portalDropdowns }
  const paymentValidation = amount === '' || !status ? '' : status === 'Unpaid' && Number(amount) > 0 ? 'Unpaid records must have RM0 received.' : status !== 'Unpaid' && Number(amount) <= 0 ? `${status} records require an amount greater than RM0.` : ''

  async function submitRemark() {
    setSavingRemark(true)
    try {
      await saveMonthRemark(branchId, row.student.id, cell.month, remark)
      onRemarkSaved(row.student.id, cell.month, remark.trim())
      notifications.show({ color: 'green', message: remark.trim() ? 'Note saved' : 'Note removed' })
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not save note', message: errorMessage(error) })
    } finally {
      setSavingRemark(false)
    }
  }

  async function submitPayment() {
    if (amount === '' || !status || !method || !dateReceived || paymentValidation || submitLock.current) return
    submitLock.current = true
    setSavingPayment(true)
    try {
      const duplicate = await findDuplicateReference(branchId, referenceNo)
      if (duplicate && !window.confirm(`Reference already exists for ${duplicate.student?.name || 'another student'} (${dayjs(duplicate.fee_month).format('MMM YYYY')}). Save anyway?`)) return
      const enrollment = data.enrollments.find((item) => item.student_id === row.student.id && !item.end_date)
      const coachId = data.classes.find((item) => item.id === enrollment?.class_id)?.coach_id || null
      await recordStudentPayment({ studentId: row.student.id, feeMonths: [cell.month], amount: Number(amount), method, status, dateReceived, remarks: paymentRemarks, referenceNo, coachId, receiptPath: null })
      notifications.show({ color: 'green', title: 'Payment recorded', message: `${row.student.name} · ${monthLabel}` })
      await onPaymentSaved()
    } catch (error) {
      notifications.show({ color: 'red', title: 'Could not save payment', message: errorMessage(error) })
    } finally {
      submitLock.current = false
      setSavingPayment(false)
    }
  }

  return <Stack gap="md" className="ledger-panel">
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <Box miw={0}>
        <Text fw={800} truncate="end">{row.student.name}</Text>
        <Text size="sm" c="dimmed">{monthLabel} · RM {money(row.student.monthly_fee || 0)} / month</Text>
      </Box>
      <span className="ledger-status-pill" data-status={cell.status}>{statusLabels[cell.status]}</span>
    </Group>

    <Box>
      <Text size="xs" fw={700} tt="uppercase" c="dimmed">Attendance</Text>
      <Text size="sm" fw={650} mt={2}>{attendance ? `${cell.attended} of ${cell.scheduled} sessions attended` : cell.month > currentMonth ? 'Upcoming month' : 'Not enrolled this month'}</Text>
      {cell.dates.length > 0 && <Group gap={6} mt={6}>{cell.dates.map((date, index) => <Badge key={`${date}-${index}`} variant="light" color="green" leftSection={<IconCheck size={11} />}>{dayjs(date).format('D MMM')}</Badge>)}</Group>}
    </Box>

    {cell.payments.length > 0 && <Box>
      <Text size="xs" fw={700} tt="uppercase" c="dimmed">Payments</Text>
      <Stack gap={6} mt={4}>{cell.payments.map((payment) => <Box key={payment.id} className="ledger-payment-line">
        <Group justify="space-between" wrap="nowrap"><Text size="sm" fw={700}>RM {money(payment.amount)}</Text><span className="ledger-status-pill" data-status={payment.status.toLowerCase()}>{payment.status}</span></Group>
        <Text size="xs" c="dimmed">{[payment.method || 'No method', payment.date_received ? dayjs(payment.date_received).format('D MMM YYYY') : null, payment.reference_no || null].filter(Boolean).join(' · ')}</Text>
        {payment.remarks && <Text size="xs" mt={2}>{payment.remarks}</Text>}
      </Box>)}</Stack>
    </Box>}

    <Box>
      <Textarea label="Month note" leftSection={<IconNote size={15} />} placeholder="e.g. On leave, replacement class on 25/4" autosize minRows={2} maxRows={4} value={remark} onChange={(event) => setRemark(event.currentTarget.value)} />
      <Group justify="flex-end" mt={6}><Button size="xs" variant="light" onClick={submitRemark} loading={savingRemark} disabled={remark.trim() === cell.remark}>Save note</Button></Group>
    </Box>

    {hasPaid && !formOpen && <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} onClick={() => setFormOpen(true)}>Add another payment</Button>}
    <Collapse in={formOpen}>
      <Stack gap="xs" className="ledger-payment-form">
        <Text size="xs" fw={700} tt="uppercase" c="dimmed">Record payment for {dayjs(`${cell.month}-01`).format('MMM YYYY')}</Text>
        <Group grow gap="xs"><NumberInput label="Amount (RM)" value={amount} onChange={setAmount} min={0} decimalScale={2} required /><Select label="Status" value={status} onChange={(value) => setStatus(value as PaymentStatus)} data={statuses} allowDeselect={false} comboboxProps={comboboxProps} /></Group>
        <Group grow gap="xs"><Select label="Method" value={method} onChange={(value) => setMethod(value as PaymentMethod)} data={methods} allowDeselect={false} comboboxProps={comboboxProps} /><TextInput label="Date received" type="date" value={dateReceived} onChange={(event) => setDateReceived(event.currentTarget.value)} required /></Group>
        <TextInput label="Reference number" value={referenceNo} onChange={(event) => setReferenceNo(event.currentTarget.value)} />
        <TextInput label="Payment remarks" placeholder="e.g. includes registration fee" value={paymentRemarks} onChange={(event) => setPaymentRemarks(event.currentTarget.value)} />
        {paymentValidation && <Text size="xs" c="red">{paymentValidation}</Text>}
        <Button mt={4} onClick={submitPayment} loading={savingPayment} disabled={amount === '' || !dateReceived || Boolean(paymentValidation)}>Save payment</Button>
      </Stack>
    </Collapse>
  </Stack>
}

function cellStatus(student: Student, enrollments: Enrollment[], payments: Payment[], month: string, currentMonth: string): CellStatus {
  if (payments.some((payment) => payment.status === 'Paid')) return 'paid'
  const enrolled = enrollments.some((entry) => entry.start_date.slice(0, 7) <= month && (!entry.end_date || entry.end_date.slice(0, 7) >= month))
  if (enrolled && month <= currentMonth) {
    const received = payments.filter((payment) => payment.status === 'Partial').reduce((sum, payment) => sum + Number(payment.amount), 0)
    if (Number(student.monthly_fee || 0) - received <= 0) return 'paid'
    if (received > 0) return 'partial'
    return payments.some((payment) => payment.status === 'Unpaid') ? 'unpaid' : 'outstanding'
  }
  if (payments.length) return payments.some((payment) => payment.status === 'Partial') ? 'partial' : 'unpaid'
  return enrolled ? 'not-due' : 'not-enrolled'
}

function classFilterKey(branchId: number, label: string) {
  return JSON.stringify([branchId, label])
}

function recordedAmount(payments: Payment[]) {
  return payments.filter((payment) => payment.status !== 'Unpaid').reduce((sum, payment) => sum + Number(payment.amount), 0)
}

function needsFollowUp(status: CellStatus) {
  return status === 'partial' || status === 'unpaid' || status === 'outstanding'
}

function attendanceText(cell: MonthCell, currentMonth: string) {
  return cell.month <= currentMonth && (cell.scheduled || cell.attended) ? `${cell.attended}/${cell.scheduled}` : ''
}

function money(value: number) {
  return Number(value || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

import { expect, test, type Page, type Route } from '@playwright/test'

const userId = '22222222-2222-4222-8222-222222222222'

function jwt() {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, is_anonymous: true })}.signature`
}

function fixtureData() {
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const comparisonMonth = (now.getMonth() + 6) % 12
  const comparisonMonthDate = `${now.getFullYear()}-${String(comparisonMonth + 1).padStart(2, '0')}-15`
  const gapMonthDate = `${now.getFullYear()}-${String(Math.min(now.getMonth(), comparisonMonth) + 2).padStart(2, '0')}-15`
  const month = `${today.slice(0, 7)}-01`
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now)
  const students = [
    { id: 201, branch_id: 1, name: 'Avery Basketball Student With A Long Name', nric: 'S001', gender: 'Female', date_of_birth: `${now.getFullYear() - 12}-08-02`, age: null, height: '155', school: 'Titan International School', tshirt_size: 'M', student_phone: '0123456789', parent_name: 'Taylor Parent', parent_contact: '0198765432', email: 'avery@example.test', father_height: '180', mother_height: '165', monthly_fee: 150, level: 'Intermediate', status: 'Active', photo_path: 'fixtures/avery.jpg', created_at: now.toISOString() },
    { id: 202, branch_id: 1, name: 'Blake Trial', nric: '', gender: 'Male', date_of_birth: null, age: 9, height: '', school: '', tshirt_size: '', student_phone: '', parent_name: '', parent_contact: '', email: '', father_height: '', mother_height: '', monthly_fee: 120, level: 'Beginner', status: 'Trial', photo_path: null, created_at: now.toISOString() },
  ]
  const coaches = [
    { id: 301, branch_id: 1, name: 'Jordan Head Coach', phone: '0123000000', coach_type: 'Head', hourly_rate: 0, status: 'Active', photo_path: null },
    { id: 302, branch_id: 1, name: 'Morgan Assistant Coach', phone: '0123111111', coach_type: 'Assistant', hourly_rate: 80, status: 'Active', photo_path: null },
  ]
  const classes = [{ id: 401, branch_id: 1, label: 'Elite Development Training With Long Name', day_of_week: day, start_time: '09:00:00', end_time: '10:30:00', coach_id: 301, coach: { id: 301, name: 'Jordan Head Coach' } }, { id: 402, branch_id: 1, label: 'Skills Lab', day_of_week: 'Saturday', start_time: '11:00:00', end_time: '12:00:00', coach_id: 301, coach: { id: 301, name: 'Jordan Head Coach' } }]
  const sessions = [{ id: 501, branch_id: 1, class_id: 401, session_date: today, notes: 'Bring both jerseys', coach_id: 301, class: { id: 401, label: classes[0].label, start_time: '09:00:00', end_time: '10:30:00' }, coach: { id: 301, name: 'Jordan Head Coach' } }]
  const enrollments = [{ id: 601, branch_id: 1, student_id: 201, class_id: 401, start_date: `${now.getFullYear()}-01-01`, end_date: null }]
  const payments = [{ id: 701, branch_id: 1, student_id: 201, fee_month: month, amount: 150, method: 'Bank Transfer', status: 'Paid', date_received: today, remarks: 'Monthly fee', reference_no: 'UX-001', coach_id: 301, commission_settled: false, coach_payment_id: null, receipt_path: null, student: { id: 201, name: students[0].name, monthly_fee: 150 }, coach: { id: 301, name: coaches[0].name } }]
  const attendance = [{ student_id: 201, session_id: 501, class_id: 401, branch_id: 1, attendance_date: today, status: 'Present', remarks: 'On time', is_trial: false }, { student_id: 202, session_id: 501, class_id: 401, branch_id: 1, attendance_date: today, status: 'Present', remarks: 'First visit', is_trial: true }]
  const reportAttendance = [...attendance.map((record) => { const student = students.find((item) => item.id === record.student_id)!; return { ...record, student: { id: student.id, name: student.name, status: student.status, gender: student.gender, level: student.level }, class: { id: 401, label: classes[0].label } } }), { ...attendance[0], session_id: 502, class_id: 402, student: { id: students[0].id, name: students[0].name, status: students[0].status, gender: students[0].gender, level: students[0].level }, class: { id: 402, label: classes[1].label } }, { ...attendance[0], session_id: 503, attendance_date: comparisonMonthDate, student: { id: students[0].id, name: students[0].name, status: students[0].status, gender: students[0].gender, level: students[0].level }, class: { id: 401, label: classes[0].label } }, { ...attendance[0], session_id: 504, attendance_date: gapMonthDate, student: { id: students[0].id, name: students[0].name, status: students[0].status, gender: students[0].gender, level: students[0].level }, class: { id: 401, label: classes[0].label } }]
  const coachAttendance = [{ id: 801, branch_id: 1, session_id: 501, class_id: 401, attendance_date: today, coach_id: 302, hours: 1.5, coach_payment_id: null }]
  return { today, month, students, coaches, classes, sessions, enrollments, payments, attendance, reportAttendance, coachAttendance }
}

async function respond(route: Route, body: unknown, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } })
}

type BackendOptions = { failBootstrap?: boolean; failReport?: boolean; failSettings?: boolean; secondClass?: boolean; pastEnrollment?: boolean; multiBranch?: boolean; basic?: boolean }

async function mockAdminBackend(page: Page, options: BackendOptions = {}) {
  const data = fixtureData()
  if (options.pastEnrollment) {
    const now = new Date()
    const day = (offset: number) => { const value = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset); return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` }
    data.enrollments.push({ id: 603, branch_id: 1, student_id: 201, class_id: 402, start_date: day(10), end_date: day(9) })
  }
  if (options.secondClass) {
    data.students.push({ ...data.students[1], id: 203, name: 'Casey Saturday', status: 'Active' })
    Object.assign(data.classes[1], { short_label: 'LAB' })
    data.enrollments.push({ id: 602, branch_id: 1, student_id: 203, class_id: 402, start_date: data.enrollments[0].start_date, end_date: null })
  }
  if (options.multiBranch) {
    Object.assign(data.classes[0], { short_label: 'Sat' })
    data.classes.push({ ...data.classes[1], id: 403, branch_id: 2, label: 'North Training' })
    const names = ['Casey Partial', 'Devon Unpaid', 'Ellis Missing', 'Frankie Inactive']
    names.forEach((name, index) => {
      const id = 210 + index
      data.students.push({ ...data.students[0], id, branch_id: 2, name, status: index === 3 ? 'Inactive' : 'Active', photo_path: null })
      data.enrollments.push({ id: 610 + index, branch_id: 2, student_id: id, class_id: 403, start_date: data.month, end_date: null })
    })
    data.payments.push(
      { ...data.payments[0], id: 710, branch_id: 2, student_id: 210, status: 'Partial', amount: 50 },
      { ...data.payments[0], id: 711, branch_id: 2, student_id: 211, status: 'Unpaid', amount: 0 },
      { ...data.payments[0], id: 713, branch_id: 2, student_id: 213, status: 'Paid', amount: 0, remarks: 'Included in a multi-month payment' },
    )
  }
  let admin = false
  await page.route('http://127.0.0.1:54321/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const scoped = <T extends { branch_id: number }>(rows: T[]) => {
      const branch = url.searchParams.get('branch_id')
      return options.multiBranch && branch?.startsWith('eq.') ? rows.filter((item) => item.branch_id === Number(branch.slice(3))) : rows
    }
    if (url.pathname.includes('/storage/v1/object/public/student-photos/')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#f26522"/></svg>' })
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
    if (url.pathname === '/auth/v1/signup') return respond(route, { access_token: jwt(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'ux-refresh', user: { id: userId, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: { full_name: 'UX Admin' }, created_at: new Date().toISOString() } })
    if (url.pathname === '/rest/v1/rpc/login_with_shared_admin_password') { admin = true; return respond(route, { ok: true, profile: { id: userId, full_name: 'UX Admin', role: 'admin' } }) }
    if (url.pathname === '/rest/v1/rpc/login_as_basic') return respond(route, { id: userId, full_name: 'UX Staff', role: 'staff' })
    if (url.pathname === '/rest/v1/rpc/get_basic_bootstrap') {
      const branchId = request.postDataJSON().p_branch_id
      return respond(route, {
        students: data.students.filter((item) => item.branch_id === branchId).map((item) => ({ ...item, student_phone: '', parent_contact: '', monthly_fee: null })),
        coaches: [], classes: data.classes.filter((item) => item.branch_id === branchId),
        sessions: data.sessions.filter((item) => item.branch_id === branchId),
        enrollments: data.enrollments.filter((item) => item.branch_id === branchId), payments: [],
      })
    }
    if (url.pathname === '/rest/v1/rpc/get_walkin_directory') return respond(route, {
      students: data.students.map((item) => ({ ...item, student_phone: admin ? item.student_phone : '', parent_contact: admin ? item.parent_contact : '' })),
      branches: [{ id: 1, name: 'Main Academy Branch With A Long Name' }, { id: 2, name: 'Second Branch' }],
    })
    if (url.pathname === '/rest/v1/profiles') {
      const single = request.headers().accept?.includes('vnd.pgrst.object') || url.searchParams.has('id')
      return respond(route, single ? { id: userId, full_name: 'UX Admin', role: options.basic ? 'staff' : 'admin' } : [{ id: userId, full_name: 'UX Admin', role: 'admin' }])
    }
    if (url.pathname === '/rest/v1/branches') return respond(route, [{ id: 1, name: 'Main Academy Branch With A Long Name', subtitle: 'City Sports Centre', status: 'Active' }, { id: 2, name: 'Second Branch', subtitle: 'North Centre', status: 'Active' }])
    if (url.pathname === '/rest/v1/academy_settings') return respond(route, { academy_name: 'Titan Storm Basketball Academy', logo_path: null, default_branch_id: 1 })
    if (url.pathname === '/rest/v1/students') {
      if (request.method() === 'PATCH') {
        const studentId = Number(url.searchParams.get('id')?.replace('eq.', ''))
        const student = data.students.find((item) => item.id === studentId)!
        Object.assign(student, request.postDataJSON())
        return respond(route, student)
      }
      return options.failBootstrap ? respond(route, { message: 'Bootstrap unavailable' }, 500) : respond(route, admin ? scoped(data.students) : [])
    }
    if (url.pathname === '/rest/v1/coaches') return respond(route, data.coaches)
    if (url.pathname === '/rest/v1/classes') return respond(route, scoped(data.classes))
    if (url.pathname === '/rest/v1/sessions') return respond(route, request.method() === 'GET' ? data.sessions : data.sessions[0])
    if (url.pathname === '/rest/v1/enrollments') return respond(route, scoped(data.enrollments))
    if (url.pathname === '/rest/v1/payments') return respond(route, scoped(data.payments))
    if (url.pathname === '/rest/v1/attendance') {
      if (request.method() === 'DELETE') {
        const studentId = Number(url.searchParams.get('student_id')?.replace('eq.', ''))
        const sessionId = Number(url.searchParams.get('session_id')?.replace('eq.', ''))
        data.attendance = data.attendance.filter((item) => item.student_id !== studentId || item.session_id !== sessionId)
        return respond(route, null)
      }
      if (options.failReport && url.searchParams.get('select')?.includes('student:students')) return respond(route, { message: 'Report unavailable' }, 500)
      if (url.searchParams.get('select')?.includes('student:students')) return respond(route, data.reportAttendance)
      if (url.searchParams.get('select')?.includes('class:classes')) {
        const studentId = Number(url.searchParams.get('student_id')?.replace('eq.', ''))
        return respond(route, data.attendance.filter((record) => !studentId || record.student_id === studentId).map((record) => ({ ...record, class: { id: record.class_id, label: data.classes.find((item) => item.id === record.class_id)?.label || 'Class' } })))
      }
      return respond(route, data.attendance.filter((item) =>
        (!url.searchParams.has('session_id') || `eq.${item.session_id}` === url.searchParams.get('session_id'))
        && (!url.searchParams.has('status') || `eq.${item.status}` === url.searchParams.get('status'))))
    }
    if (url.pathname === '/rest/v1/student_month_remarks') {
      if (request.method() === 'POST') return respond(route, { id: 1001, branch_id: 1, ...request.postDataJSON() })
      return options.failReport ? respond(route, { message: 'Ledger unavailable' }, 500) : respond(route, [])
    }
    if (url.pathname === '/rest/v1/coach_attendance') return respond(route, data.coachAttendance)
    if (url.pathname === '/rest/v1/head_coach_rates') return options.failSettings ? respond(route, { message: 'Settings unavailable' }, 500) : respond(route, [{ id: 901, min_students: 1, max_students: 49, min_fee: 0, max_fee: 99999, payout: 30 }])
    if (url.pathname === '/rest/v1/branch_memberships') return options.failSettings ? respond(route, { message: 'Settings unavailable' }, 500) : respond(route, [])
    if (url.pathname === '/rest/v1/coach_payroll_months') return respond(route, null)
    if (url.pathname === '/rest/v1/coach_payments') return respond(route, [])
    if (url.pathname === '/rest/v1/rpc/record_student_payment') {
      const input = request.postDataJSON() as { p_student_id: number; p_fee_months: string[]; p_amount: number; p_status: string }
      const student = data.students.find((item) => item.id === input.p_student_id)!
      data.payments.push({ ...data.payments[0], id: 799, branch_id: student.branch_id, student_id: student.id, fee_month: input.p_fee_months[0], amount: input.p_amount, status: input.p_status })
      return respond(route, [799])
    }
    if (url.pathname === '/rest/v1/rpc/remove_enrollment') {
      const input = request.postDataJSON() as { p_enrollment_id: number }
      data.enrollments = data.enrollments.filter((item) => item.id !== input.p_enrollment_id)
      return respond(route, null)
    }
    if (url.pathname === '/rest/v1/rpc/save_student_with_enrollments') {
      const input = request.postDataJSON() as { p_student: { id: number } }
      const student = data.students.find((item) => item.id === input.p_student.id)!
      Object.assign(student, input.p_student)
      return respond(route, student)
    }
    if (url.pathname === '/rest/v1/rpc/set_attendance_trial') {
      const input = request.postDataJSON() as { p_student_id: number; p_is_trial: boolean }
      const record = data.attendance.find((item) => item.student_id === input.p_student_id)!
      record.is_trial = input.p_is_trial
      const reportRecord = data.reportAttendance.find((item) => item.student_id === input.p_student_id)!
      if (reportRecord) reportRecord.is_trial = input.p_is_trial
      return respond(route, record)
    }
    if (['/rest/v1/rpc/set_attendance_status', '/rest/v1/rpc/set_attendance_remark'].includes(url.pathname)) {
      const input = request.postDataJSON()
      let record = data.attendance.find((item) => item.student_id === input.p_student_id && item.session_id === input.p_session_id)
      if (!record) {
        const session = data.sessions.find((item) => item.id === input.p_session_id)!
        record = { student_id: input.p_student_id, session_id: session.id, class_id: session.class_id, branch_id: session.branch_id, attendance_date: session.session_date, status: '', remarks: '', is_trial: data.students.find((item) => item.id === input.p_student_id)?.status === 'Trial' }
        data.attendance.push(record)
      }
      if (input.p_status !== undefined) record.status = input.p_status
      if (input.p_remarks !== undefined) record.remarks = input.p_remarks
      return respond(route, record)
    }
    if (url.pathname === '/rest/v1/rpc/get_head_coach_commission') return respond(route, { type: 'Head', units: 1, students: 1, commission: 30, unmatched: 0, items: [{ paymentId: 701, studentId: 201, studentName: data.students[0].name, feeMonth: data.month.slice(0, 7), dateReceived: data.today, receivedMonth: data.month.slice(0, 7), fee: 150, payout: 30 }] })
    if (url.pathname === '/rest/v1/rpc/get_assistant_pay') return respond(route, { type: 'Assistant', month: data.month.slice(0, 7), hours: 1.5, hourlyRate: 80, total: 120, sessions: [{ date: data.today, className: data.classes[0].label, hours: 1.5 }] })
    return respond(route, [])
  })
  return data
}

async function loginAdmin(page: Page, options: BackendOptions = {}) {
  const data = await mockAdminBackend(page, options)
  await page.goto('/')
  await page.getByLabel('Your name').fill('UX Admin')
  if (!options.basic) await page.getByLabel(/Password/).fill('shared-password')
  await page.getByRole('button', { name: 'Enter' }).click()
  if (!options.failBootstrap) await expect(page.getByRole('heading', { name: /Good .* team/ })).toBeVisible()
  return data
}

async function navigate(page: Page, isMobile: boolean, label: string, heading: string | RegExp) {
  const primary = page.getByRole('navigation', { name: isMobile ? 'Primary navigation' : 'Full navigation' })
  if (isMobile && !['Overview', 'Attendance', 'Students'].includes(label)) {
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('navigation', { name: 'Full navigation' }).getByText(label, { exact: true }).click()
  } else {
    await primary.getByText(label, { exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: heading })).toBeVisible()
}

function currentMonthCell(page: Page) {
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date())
  return page.getByRole('button', { name: new RegExp(`^Avery Basketball Student With A Long Name, ${monthName}:`) })
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflowing = await page.evaluate(() => {
    const root = document.querySelector('.app-main') || document.body
    const bounds = root.getBoundingClientRect()
    return [...root.querySelectorAll('*')].filter((element) => {
      const style = getComputedStyle(element)
      if (!element.checkVisibility() || style.position === 'fixed' || style.position === 'absolute' || element.closest('[class*="mantine-TableScrollContainer"]') || element.closest('.ledger-scroll') || element.closest('[class*="mantine-Grid"]')) return false
      const rect = element.getBoundingClientRect()
      return rect.left < bounds.left - 2 || rect.right > bounds.right + 2
    }).map((element) => ({ tag: element.tagName, className: element.className, text: element.textContent?.slice(0, 60) }))
  })
  expect(overflowing).toEqual([])
}

const screens = [
  { label: 'Overview', heading: /Good .* team/ },
  { label: 'Attendance', heading: 'Attendance' },
  { label: 'Students', heading: 'Students' },
  { label: 'Classes & sessions', heading: 'Classes' },
  { label: 'Coaches', heading: 'Coach payroll' },
  { label: 'Reports', heading: 'Reports' },
  { label: 'Settings', heading: 'Settings' },
]

test('branch registration saves its connection separately and provides setup instructions', async ({ page, isMobile }, testInfo) => {
  await loginAdmin(page)
  let connection: Record<string, unknown> | null = null
  let branchWrites = 0
  page.on('request', (request) => {
    if (request.url().includes('/rest/v1/branches') && request.method() !== 'GET') branchWrites++
  })
  await page.route('**/rest/v1/branch_registration_forms?**', (route) => respond(route, connection))
  await page.route('**/rest/v1/rpc/configure_registration_form', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_branch_id: 1, p_form_url: 'https://docs.google.com/forms/d/test-form/edit' })
    connection = { branch_id: 1, form_url: 'https://docs.google.com/forms/d/test-form/edit', form_id: 'test-form', enabled: true, last_imported_at: null }
    await respond(route, 'test-connection-key')
  })
  await page.route('**/rest/v1/rpc/disable_registration_form', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_branch_id: 1 })
    connection = { ...connection, enabled: false }
    await respond(route, null)
  })
  await navigate(page, Boolean(isMobile), 'Settings', 'Settings')
  await page.getByRole('button', { name: 'Edit Main Academy Branch With A Long Name' }).click()
  await expect(page.getByLabel('Google Form editor link')).toBeVisible()
  await page.getByLabel('Google Form editor link').fill('https://example.com/form')
  await page.getByRole('button', { name: 'Save connection & generate key' }).click()
  await expect(page.getByText(/Paste the full Google Forms editor link/)).toBeVisible()
  await page.getByLabel('Google Form editor link').fill('https://docs.google.com/forms/d/test-form/edit')
  await page.getByRole('button', { name: 'Save connection & generate key' }).click()
  await expect(page.getByText('Connection enabled', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Connection key — copy before closing')).toHaveValue('test-connection-key')
  await expect(page.getByRole('button', { name: 'Copy Google Forms setup code' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(await page.getByRole('dialog', { name: 'Edit branch' }).evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  const bounds = await page.getByRole('dialog', { name: 'Edit branch' }).evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { left: rect.left, right: rect.right, viewportWidth: visualViewport?.width || innerWidth }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(-1)
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth + 1)
  await page.screenshot({ path: testInfo.outputPath('branch-registration.png') })
  await page.getByRole('button', { name: 'Copy Google Forms setup code' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('branch-registration-setup.png') })
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Disable imports' }).click()
  await expect(page.getByText('Not enabled', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Connection key — copy before closing')).toHaveCount(0)
  expect(branchWrites).toBe(0)
})

test('registration settings failure does not prevent editing branch details', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await page.route('**/rest/v1/branch_registration_forms?**', (route) => respond(route, { message: 'Migration missing' }, 404))
  await navigate(page, Boolean(isMobile), 'Settings', 'Settings')
  await page.getByRole('button', { name: 'Edit Main Academy Branch With A Long Name' }).click()
  await expect(page.getByText(/Could not load registration settings/)).toBeVisible()
  await expect(page.getByLabel('Branch name')).toBeEnabled()
  await expect(page.getByRole('dialog', { name: 'Edit branch' }).getByRole('button', { name: 'Save branch', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Save connection & generate key' })).toHaveCount(0)
})

test('overview prioritizes monthly pulse, birthdays, and fee collection status', async ({ page }) => {
  await loginAdmin(page)
  await expect(page.getByRole('heading', { name: 'Monthly pulse' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Birthday babies' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Today’s schedule' })).toHaveCount(0)
  await expect(page.getByText('Active students', { exact: true })).toHaveCount(0)
  await expect(page.locator('.fee-collection-cell').filter({ has: page.getByText('Total students', { exact: true }) })).toContainText('1')
  await expect(page.locator('.fee-collection-cell').filter({ has: page.getByText('Paid', { exact: true }) })).toContainText('1')
  await expect(page.locator('.fee-collection-cell').filter({ has: page.getByText('Unpaid', { exact: true }) })).toContainText('0')
  const iconColors = await page.locator('.monthly-pulse-panel .mantine-ThemeIcon-root').evaluateAll((icons) => [...new Set(icons.map((icon) => getComputedStyle(icon).color))])
  expect(iconColors.length).toBeGreaterThanOrEqual(3)
})

test('student summary shows attendance, payment status, and the simplified payment flow', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await page.getByRole('button', { name: /Avery Basketball Student/ }).click()
  await expect(page.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Last attendance')).toBeVisible()
  await expect(page.getByText('On time')).toBeVisible()
  await expect(page.getByText('Report summary')).toBeVisible()
  await expect(page.getByText('1 / 4')).toBeVisible()
  await expect(page.getByText('attended · 3 sessions below target')).toBeVisible()
  await expect(page.getByText(/Elite Development Training With Long Name: 1 attended/)).toBeVisible()
  await expect(page.getByText('Paid', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Update payment' }).click()
  await expect(page.getByRole('dialog', { name: /Record payment/ })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Fee month(s)' })).toBeVisible()
  await expect(page.getByLabel('Total amount received (RM)')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Payment method' })).toHaveValue('Bank Transfer')
})

test('past attendance defaults to this month and groups dates newest first', async ({ page, isMobile }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T12:00:00'))
  await loginAdmin(page)
  const template = fixtureData().sessions[0]
  await page.route('**/rest/v1/sessions?**', (route) => respond(route, [
    { ...template, id: 511, session_date: '2026-11-07' },
    { ...template, id: 512, session_date: '2026-11-21' },
    { ...template, id: 513, session_date: '2026-12-05' },
    { ...template, id: 514, session_date: '2026-12-12' },
  ]))
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training.*View/ }).click()
  const month = page.getByRole('textbox', { name: 'Month', exact: true })
  const pills = page.locator('.attendance-date-pills button')
  await expect(month).toHaveValue('December 2026')
  await expect(pills).toHaveText(['12 Dec 2026', '5 Dec 2026'])
  await expect(pills.first()).toHaveAttribute('aria-pressed', 'true')
  await month.click()
  await page.getByRole('option', { name: 'November 2026' }).click()
  await expect(pills).toHaveText(['21 Nov 2026', '7 Nov 2026'])
  await pills.last().click()
  await expect(pills.last()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.attendance-date-pills')).toHaveCSS('flex-wrap', 'wrap')
})

test('attendance photos open student details for enrolled students and walk-ins', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  for (const name of ['Avery Basketball Student With A Long Name', 'Blake Trial']) {
    await page.getByRole('button', { name: `View photo of ${name}`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name, exact: true })
    await expect(dialog.getByRole('tab', { name: 'Summary', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(dialog.getByText('Last attendance', { exact: true })).toBeVisible()
    await dialog.getByRole('tab', { name: 'Profile', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
  }
  await expect(page.locator('.attendance-summary-card.present')).toBeVisible()
})

test('walk-in picker excludes recorded students and allows re-adding only after removal', async ({ page, isMobile }) => {
  await loginAdmin(page, { secondClass: true })
  const fixture = fixtureData()
  let records = [...fixture.attendance]
  await page.route('**/rest/v1/attendance?**', async (route) => {
    if (route.request().method() === 'DELETE') {
      const url = new URL(route.request().url())
      expect(url.searchParams.get('session_id')).toBe('eq.501')
      const studentId = Number(url.searchParams.get('student_id')?.replace('eq.', ''))
      records = records.filter((record) => record.student_id !== studentId)
      return respond(route, null)
    }
    return respond(route, records)
  })
  await page.route('**/rest/v1/rpc/set_attendance_status', async (route) => {
    const input = route.request().postDataJSON() as { p_student_id: number; p_session_id: number; p_status: string }
    expect(input.p_session_id).toBe(501)
    const saved = { ...fixture.attendance[1], student_id: input.p_student_id, status: input.p_status }
    records = [...records.filter((record) => record.student_id !== saved.student_id), saved]
    return respond(route, saved)
  })
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  const picker = page.getByRole('dialog', { name: 'Add walk-in', exact: true })
  const blakeOption = picker.getByRole('button', { name: /Blake Trial/ })
  await page.getByRole('button', { name: 'Add walk-in', exact: true }).click()
  await expect(blakeOption).toHaveCount(0)
  await expect(picker.getByRole('button', { name: /Avery Basketball Student/ })).toHaveCount(0)
  await expect(picker.getByRole('button', { name: /Casey Saturday/ })).toBeVisible()
  await picker.getByLabel('Search walk-in students').fill('Blake')
  await expect(blakeOption).toHaveCount(0)
  await expect(picker.getByRole('button', { name: 'Add selected student' })).toBeDisabled()
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click()

  await page.getByRole('button', { name: 'Remove Blake Trial', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove Blake Trial', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Add walk-in', exact: true }).click()
  await blakeOption.click()
  await picker.getByRole('button', { name: 'Add selected student' }).click()
  await expect(picker).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Blake Trial', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add walk-in', exact: true }).click()
  await expect(blakeOption).toHaveCount(0)
  await picker.getByRole('button', { name: 'Cancel', exact: true }).click()

  await page.getByRole('button', { name: 'Mark Blake Trial not present', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Mark Blake Trial present', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add walk-in', exact: true }).click()
  await expect(blakeOption).toHaveCount(0)
  await expect(picker.getByRole('button', { name: /Casey Saturday/ })).toBeVisible()
})

for (const basic of [false, true]) {
  test(`${basic ? 'basic staff' : 'admin'} can add cross-branch walk-ins and retain their attendance`, async ({ page, isMobile }, testInfo) => {
    test.setTimeout(60_000)
    const fixture = await loginAdmin(page, { multiBranch: true, basic })
    await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
    await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
    await page.getByRole('button', { name: 'Add walk-in', exact: true }).click()
    const picker = page.getByRole('dialog', { name: 'Add walk-in', exact: true })
    await expect(picker.getByLabel('Student branch')).toHaveValue('Main Academy Branch With A Long Name')
    await expect(picker.getByRole('button', { name: /Casey Partial/ })).toHaveCount(0)
    await picker.getByLabel('Student branch').click()
    await page.getByRole('option', { name: 'Second Branch', exact: true }).click()
    await expect(picker.getByRole('button', { name: /Frankie Inactive/ })).toHaveCount(0)
    await picker.getByRole('button', { name: /Casey Partial/ }).click()
    await picker.getByLabel('Student branch').click()
    await page.getByRole('option', { name: 'Main Academy Branch With A Long Name', exact: true }).click()
    await expect(picker.getByRole('button', { name: 'Add selected student' })).toBeDisabled()
    await picker.getByLabel('Student branch').click()
    await page.getByRole('option', { name: 'Second Branch', exact: true }).click()
    await picker.getByLabel('Search walk-in students').fill('Casey')
    await picker.getByRole('button', { name: /Casey Partial/ }).click()
    await expect.poll(() => picker.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return rect.left >= -1 && rect.right <= (visualViewport?.width || innerWidth) + 1
    })).toBe(true)
    if (!basic && ['chromium', 'narrow'].includes(testInfo.project.name)) await page.screenshot({ path: testInfo.outputPath('walkin-branch-filter.png') })
    await picker.getByRole('button', { name: 'Add selected student' }).click()
    const summary = page.locator('.attendance-summary-card.present')
    await expect(summary).toContainText('Regular 2')
    await expect(summary.getByLabel('Present students by level')).toContainText('Intermediate 2')
    expect(fixture.attendance.filter((item) => item.student_id === 210)).toHaveLength(1)
    expect(fixture.attendance.find((item) => item.student_id === 210)).toMatchObject({ branch_id: 1, session_id: 501, is_trial: false })
    expect(fixture.students.find((item) => item.id === 210)?.branch_id).toBe(2)

    const remark = page.getByLabel('Remarks for Casey Partial')
    await remark.fill('Replacement from last month')
    await remark.press('Tab')
    await expect.poll(() => fixture.attendance.find((item) => item.student_id === 210)?.remarks).toBe('Replacement from last month')
    await page.getByRole('button', { name: 'Mark Casey Partial as a trial session' }).click()
    await expect(summary).toContainText('Regular 1')
    await page.reload()
    await expect(page.getByRole('button', { name: 'Remove trial tag from Casey Partial' })).toBeVisible()
    await expect(remark).toHaveValue('Replacement from last month')
    await page.getByRole('button', { name: 'Remove trial tag from Casey Partial' }).click()
    await expect(summary).toContainText('Regular 2')
    await page.getByRole('button', { name: 'Add walk-in', exact: true }).click()
    await picker.getByLabel('Student branch').click()
    await page.getByRole('option', { name: 'Second Branch', exact: true }).click()
    await expect(picker.getByRole('button', { name: /Casey Partial/ })).toHaveCount(0)
    await picker.getByRole('button', { name: 'Cancel', exact: true }).click()

    if (!basic) {
      await page.getByRole('button', { name: 'View photo of Casey Partial', exact: true }).click()
      const details = page.getByRole('dialog')
      await expect(details.getByText('1 / 4', { exact: true })).toBeVisible()
      await details.getByRole('tab', { name: 'Profile', exact: true }).click()
      await expect(details.getByText('North Training', { exact: true }).first()).toBeVisible()
      await details.getByRole('textbox', { name: 'Full name', exact: true }).fill('Casey Updated')
      const save = page.waitForRequest((request) => request.url().includes('/rpc/save_student_with_enrollments') && request.method() === 'POST')
      await details.getByRole('button', { name: 'Save student', exact: true }).click()
      expect((await save).postDataJSON()).toMatchObject({ p_branch_id: 2, p_student: { id: 210 } })
      await expect(page.getByRole('button', { name: 'Remove Casey Updated', exact: true })).toBeVisible()
      await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
      const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date())
      await expect(page.getByRole('button', { name: new RegExp(`^Casey Updated, ${month}:`) })).toHaveAccessibleName(/Partial, attended 1 of 4$/)
      await page.getByRole('textbox', { name: 'Filter reports by branch' }).click()
      await page.getByRole('option', { name: 'Second Branch', exact: true }).click()
      await expect(page.getByRole('button', { name: new RegExp(`^Casey Updated, ${month}:`) })).toHaveAccessibleName(/attended 1 of 4$/)
      await page.getByRole('textbox', { name: 'Filter reports by branch' }).click()
      await page.getByRole('option', { name: 'Main Academy Branch With A Long Name', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Open Casey Updated details', exact: true })).toHaveCount(0)
    }
  })
}

test('walk-in ledger counts 3/4 and 5/4 as 8/8 and excludes trials and unmarked visits', async ({ page, isMobile }) => {
  await page.clock.setFixedTime(new Date('2026-03-15T12:00:00'))
  const fixture = await loginAdmin(page, { multiBranch: true })
  fixture.enrollments[0].start_date = '2026-01-01'
  fixture.enrollments[0].end_date = '2026-02-28'
  fixture.attendance = [
    ...[1, 8, 15].map((day, index) => ({ ...fixture.attendance[0], session_id: 800 + index, attendance_date: `2026-01-${String(day).padStart(2, '0')}` })),
    ...[1, 8, 15, 22, 25].map((day, index) => ({ ...fixture.attendance[0], session_id: 810 + index, class_id: index === 4 ? 403 : index === 3 ? 402 : 401, branch_id: index === 4 ? 2 : 1, attendance_date: `2026-02-${String(day).padStart(2, '0')}` })),
    { ...fixture.attendance[0], session_id: 820, class_id: 403, branch_id: 2, attendance_date: '2026-02-26', is_trial: true },
    { ...fixture.attendance[0], session_id: 821, class_id: 403, branch_id: 2, attendance_date: '2026-02-27', status: '' },
  ]
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(page.getByRole('button', { name: /^Avery Basketball Student With A Long Name, January:/ })).toHaveAccessibleName(/attended 3 of 4$/)
  await expect(page.getByRole('button', { name: /^Avery Basketball Student With A Long Name, February:/ })).toHaveAccessibleName(/attended 5 of 4$/)
  await expect(page.locator('.ledger-attendance-total').filter({ hasText: '8 / 8' }).first()).toBeVisible()
  await page.getByRole('textbox', { name: 'Filter reports by branch' }).click()
  await page.getByRole('option', { name: 'Main Academy Branch With A Long Name', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Avery Basketball Student With A Long Name, February:/ })).toHaveAccessibleName(/attended 5 of 4$/)
})

test('walk-in directory failures show a retry without hiding visiting students silently', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await page.route('**/rest/v1/rpc/get_walkin_directory', (route) => respond(route, { message: 'Directory unavailable' }, 500))
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  await expect(page.getByText('Could not load attendance')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add walk-in', exact: true })).toHaveCount(0)
  await page.unroute('**/rest/v1/rpc/get_walkin_directory')
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add walk-in', exact: true })).toBeVisible()
})

test('all present only submits enrolled students and retains walk-in attendance', async ({ page, isMobile }) => {
  await loginAdmin(page, { secondClass: true })
  let submitted = false
  await page.route('**/rest/v1/rpc/mark_all_present', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: 501, p_student_ids: [201] })
    submitted = true
    return respond(route, fixtureData().attendance)
  })
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  await page.getByRole('button', { name: 'All present', exact: true }).click()
  await expect(page.locator('.attendance-summary-card.present')).toContainText('Regular 1')
  await expect(page.getByRole('button', { name: 'Remove Blake Trial', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove trial tag from Blake Trial' })).toBeVisible()
  expect(submitted).toBe(true)
})

test('trial attendance is tagged and excluded from counted report sessions', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  const attendanceSummary = page.locator('.attendance-summary-card.present')
  await expect(attendanceSummary).toContainText('2')
  await expect(attendanceSummary).toContainText('Regular 1')
  await expect(attendanceSummary).toContainText('Trial 1')
  const levelBreakdown = attendanceSummary.getByLabel('Present students by level')
  await expect(levelBreakdown).toContainText('Beginner 1')
  await expect(levelBreakdown).toContainText('Intermediate 1')
  await expect(levelBreakdown).toContainText('Advanced 0')
  await expectNoHorizontalOverflow(page)
  const enrolledCard = page.locator('.attendance-student-card').filter({ hasText: 'Avery Basketball Student' })
  await expect(enrolledCard.getByRole('button', { name: /trial/i })).toHaveCount(0)
  const trialCard = page.locator('.attendance-student-card').filter({ hasText: 'Blake Trial' })
  const trialToggle = trialCard.getByRole('button', { name: 'Remove trial tag from Blake Trial' })
  await expect(trialToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(trialToggle).toHaveText('Trial session ✓')
  await trialToggle.click()
  const markTrial = trialCard.getByRole('button', { name: 'Mark Blake Trial as a trial session' })
  await expect(markTrial).toHaveText('Mark trial')
  await markTrial.click()
  await expect(trialToggle).toHaveText('Trial session ✓')
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(currentMonthCell(page)).toHaveAccessibleName(/Paid, attended 1 of 4$/)
  await expect(page.getByText('Blake Trial')).toHaveCount(0)
})

test('reopening restores the active attendance detail', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  await expect(page).toHaveURL(/attendanceClass=401/)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Elite Development Training With Long Name' })).toBeVisible()
  await expect(page).toHaveURL(/attendanceClass=401/)
})

test('student photo lightbox stays contained on phone screens', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Mobile photo lightbox behavior')
  await loginAdmin(page)
  await navigate(page, true, 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  await page.getByRole('button', { name: /View photo of Avery Basketball Student/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /View photo of Avery Basketball Student/ }).click()
  await expect(page.getByText('Avery Basketball Student With A Long Name', { exact: true }).last()).toBeVisible()
  const bounds = await page.locator('.photo-lightbox-content').evaluate((content) => {
    const contentRect = content.getBoundingClientRect()
    const imageRect = content.querySelector('img')!.getBoundingClientRect()
    return { top: contentRect.top, right: contentRect.right, bottom: contentRect.bottom, left: contentRect.left, imageTop: imageRect.top, imageRight: imageRect.right, imageBottom: imageRect.bottom, imageLeft: imageRect.left, viewportWidth: visualViewport?.width || innerWidth, viewportHeight: visualViewport?.height || innerHeight }
  })
  expect(bounds.top).toBeGreaterThanOrEqual(0)
  expect(bounds.left).toBeGreaterThanOrEqual(0)
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth)
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight)
  expect(bounds.imageTop).toBeGreaterThanOrEqual(bounds.top)
  expect(bounds.imageLeft).toBeGreaterThanOrEqual(bounds.left)
  expect(bounds.imageRight).toBeLessThanOrEqual(bounds.right)
  expect(bounds.imageBottom).toBeLessThanOrEqual(bounds.bottom)
})

test('report ledger can be filtered by student name and class', async ({ page, isMobile }) => {
  const classShortLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(new Date()).slice(0, 3)
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(currentMonthCell(page)).toBeVisible()
  await expect(page.locator('.ledger-card').getByText('1 student', { exact: true }).first()).toBeVisible()
  await page.getByLabel('Search ledger students by name').fill('blake')
  await expect(page.getByText('No student matches the selected filters.')).toBeVisible()
  await page.getByLabel('Search ledger students by name').fill('')
  await page.getByRole('textbox', { name: 'Filter ledger by class' }).click()
  await page.getByRole('option', { name: `${classShortLabel} · Main Academy Branch With A Long Name`, exact: true }).click()
  await expect(currentMonthCell(page)).toBeVisible()
  await expect(page.locator('.ledger-class-chip').first()).toHaveText(classShortLabel)
})

test('report ledger month opens payment and note panel', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await currentMonthCell(page).click()
  await expect(page.getByText('1 of 4 sessions attended')).toBeVisible()
  await expect(page.getByText('UX-001', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add another payment' })).toBeVisible()
  await page.getByLabel('Month note').fill('Replacement class next week')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByText('Note saved')).toBeVisible()
  await expect(currentMonthCell(page)).toHaveAccessibleName(/has note$/)
  await expectNoHorizontalOverflow(page)
})

test('report ledger period filter shows rolling month ranges', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  const monthCells = page.getByRole('button', { name: /^Avery Basketball Student With A Long Name, / })
  await expect(monthCells).toHaveCount(12)
  for (const [label, count] of [['3 months', 3], ['6 months', 6], ['12 months', 12]] as const) {
    await page.getByRole('textbox', { name: 'Report period' }).click()
    await page.getByRole('option', { name: label, exact: true }).click()
    await expect(page.getByRole('textbox', { name: 'Report year' })).toHaveCount(0)
    await expect(monthCells).toHaveCount(count)
    await expect(currentMonthCell(page)).toHaveAccessibleName(/Paid, attended 1 of 4$/)
  }
  await expectNoHorizontalOverflow(page)
})

test('report ledger payment popover stays inside short desktop viewports', async ({ page, isMobile }) => {
  test.skip(Boolean(isMobile), 'Desktop popover placement')
  await page.setViewportSize({ width: 1536, height: 655 })
  await loginAdmin(page)
  await navigate(page, false, 'Reports', 'Reports')
  await page.getByRole('textbox', { name: 'Report period' }).click()
  await page.getByRole('option', { name: '3 months', exact: true }).click()
  const previousMonth = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1))
  await page.getByRole('button', { name: new RegExp(`^Avery Basketball Student With A Long Name, ${previousMonth}:`) }).click()
  const popover = page.locator('.ledger-popover')
  await expect(popover).toBeVisible()
  const box = (await popover.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(655)
  const save = popover.getByRole('button', { name: 'Save payment' })
  await save.scrollIntoViewIfNeeded()
  const saveBox = (await save.boundingBox())!
  expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(655)
})

test('report ledger summarises paid students per class each month', async ({ page, isMobile }) => {
  const now = new Date()
  const classShortLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now).slice(0, 3)
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(now)
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await page.getByRole('textbox', { name: 'Filter reports by branch' }).click()
  await page.getByRole('option', { name: 'Main Academy Branch With A Long Name' }).click()
  await expect(page.locator(`.ledger-summary-cell[title^="All classes, ${monthLabel}:"]`)).toHaveText(/1\/1$/)
  await expect(page.locator(`.ledger-summary-cell[title^="All classes, ${monthLabel}:"]`)).toHaveAttribute('data-complete', 'true')
  if (now.getMonth() > 0) {
    const previousLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date(now.getFullYear(), now.getMonth() - 1, 1))
    await expect(page.locator(`.ledger-summary-cell[title^="All classes, ${previousLabel}:"]`)).toHaveText(/0\/1$/)
  }
  await page.getByRole('button', { name: `All classes, ${monthLabel}: 1 of 1 students paid. Show payment breakdown` }).click()
  await expect(page.locator('.ledger-breakdown').getByText(classShortLabel, { exact: true })).toBeVisible()
  await expect(page.locator('.ledger-breakdown').getByText('Recorded amount')).toBeVisible()
  await page.keyboard.press('Escape')
  await expectNoHorizontalOverflow(page)
})

test('report ledger total row opens a class breakdown for the month', async ({ page, isMobile }) => {
  const now = new Date()
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(now)
  const dayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now).slice(0, 3)
  await loginAdmin(page, { secondClass: true })
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await page.getByRole('textbox', { name: 'Filter reports by branch' }).click()
  await page.getByRole('option', { name: 'Main Academy Branch With A Long Name' }).click()
  await expect(page.locator('.ledger-summary-cell[title^="LAB,"]')).toHaveCount(0)
  const totalCell = page.getByRole('button', { name: `All classes, ${monthLabel}: 1 of 2 students paid. Show payment breakdown` })
  await expect(totalCell).toHaveText(/1\/2$/)
  await totalCell.click()
  const breakdown = page.locator('.ledger-breakdown')
  await expect(breakdown).toBeVisible()
  await expect(breakdown.getByText('50% of students paid')).toBeVisible()
  await expect(breakdown.locator('.ledger-breakdown-row').filter({ hasText: 'LAB' })).toContainText('No record: 1')
  await expect(breakdown.locator('.ledger-breakdown-row').filter({ hasText: dayLabel })).toContainText('1/1 · all paid')
  await page.keyboard.press('Escape')
  await expect(breakdown).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
})

test('report overview combines branches, amounts and follow-up without changing other pages', async ({ page, isMobile }, testInfo) => {
  await loginAdmin(page, { multiBranch: true })
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  const overview = page.locator('.report-overview')
  await expect(page.getByRole('textbox', { name: 'Filter reports by branch' })).toHaveValue('All branches')
  await expect(overview.getByText('RM 200.00', { exact: true })).toBeVisible()
  await expect(overview.getByText('2/5', { exact: true })).toBeVisible()
  await expect(overview.getByRole('button', { name: 'Partial: 1', exact: true })).toBeEnabled()
  await expect(overview.getByRole('button', { name: 'Unpaid: 1', exact: true })).toBeEnabled()
  await expect(overview.getByRole('button', { name: 'No payment record: 1', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Open Frankie Inactive details' })).toBeVisible()
  await expect(page.locator('.ledger-student-branch').filter({ hasText: 'Second Branch' })).toHaveCount(4)
  await page.getByLabel('Search ledger students by name').fill('Casey')
  await expect(overview.getByText('RM 200.00', { exact: true })).toBeVisible()
  await expect(page.locator('.ledger-student-button')).toHaveCount(1)
  await page.getByLabel('Search ledger students by name').fill('')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('reports-all-branches.png'), fullPage: true })
  await overview.getByRole('button', { name: 'Partial: 1', exact: true }).click()
  await expect(page.locator('.ledger-student-button')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Open Casey Partial details' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear follow-up' }).click()
  await overview.getByRole('button', { name: 'View Second Branch payment follow-up' }).click()
  await expect(page.getByRole('textbox', { name: 'Filter reports by branch' })).toHaveValue('Second Branch')
  await expect(page.locator('.ledger-student-button')).toHaveCount(3)
  await expect(page.locator('.ledger-student-branch')).toHaveCount(0)
  await expect(overview.getByText('1/4', { exact: true })).toBeVisible()
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await expect(page.getByText('Avery Basketball Student With A Long Name', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Casey Partial', { exact: true })).toHaveCount(0)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(page.getByRole('textbox', { name: 'Filter reports by branch' })).toHaveValue('All branches')
})

test('report branch drilldown and note saving use the student branch', async ({ page, isMobile }, testInfo) => {
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date())
  const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date())
  await loginAdmin(page, { multiBranch: true })
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await page.getByRole('button', { name: `All branches, ${monthLabel}: 2 of 5 students paid. Show payment breakdown` }).click()
  const breakdown = page.locator('.ledger-breakdown')
  await expect(breakdown.getByText('RM 200.00', { exact: true })).toBeVisible()
  await breakdown.getByRole('button', { name: 'Show Second Branch class breakdown' }).click()
  await expect(page.getByRole('textbox', { name: 'Filter reports by branch' })).toHaveValue('Second Branch')
  await expect(breakdown.getByText('Second Branch · By class group')).toBeVisible()
  await expect(breakdown.locator('.ledger-breakdown-row')).toHaveCount(1)
  await expect(breakdown.locator('.ledger-breakdown-row')).toContainText('RM 50.00')
  await page.screenshot({ path: testInfo.outputPath('reports-month-breakdown.png'), fullPage: true })
  await breakdown.getByRole('button', { name: 'View Sat payment follow-up', exact: true }).click()
  await expect(breakdown).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Filter ledger by class' })).toHaveValue('Sat · Second Branch')
  await expect(page.locator('.ledger-student-button')).toHaveCount(3)
  await page.getByRole('button', { name: new RegExp(`Casey Partial, ${month}: Partial`) }).click()
  await page.getByLabel('Month note', { exact: true }).fill('North branch follow-up')
  const save = page.waitForRequest((request) => request.url().includes('/student_month_remarks') && request.method() === 'POST')
  await page.getByRole('button', { name: 'Save note', exact: true }).click()
  expect((await save).postDataJSON()).toMatchObject({ branch_id: 2, student_id: 210, remark: 'North branch follow-up' })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Open Casey Partial details' }).click()
  const profile = page.getByRole('dialog', { name: 'Casey Partial', exact: true })
  await expect(profile).toBeVisible()
  await profile.getByRole('tab', { name: 'Profile', exact: true }).click()
  await expect(profile.getByRole('checkbox', { name: /North Training/ })).toBeChecked()
  await expect(profile.getByRole('checkbox', { name: /Elite Development/ })).toHaveCount(0)
})

test('report class filter distinguishes matching class labels from different branches', async ({ page, isMobile }) => {
  await loginAdmin(page, { multiBranch: true })
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  const filter = page.getByRole('textbox', { name: 'Filter ledger by class' })
  await expect(page.locator('.ledger-student-button')).toHaveCount(5)
  await filter.click()
  await expect(page.getByRole('option', { name: 'Sat · Main Academy Branch With A Long Name', exact: true })).toBeVisible()
  await page.getByRole('option', { name: 'Sat · Second Branch', exact: true }).click()
  await expect(page.locator('.ledger-student-button')).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'Open Avery Basketball Student With A Long Name details' })).toHaveCount(0)
  await expect(page.locator('.report-overview').getByText('1/4', { exact: true })).toBeVisible()
  await filter.click()
  await page.getByRole('option', { name: 'Sat · Main Academy Branch With A Long Name', exact: true }).click()
  await expect(page.locator('.ledger-student-button')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Open Avery Basketball Student With A Long Name details' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Filter reports by branch' })).toHaveValue('All branches')
  await expectNoHorizontalOverflow(page)
})

async function selectAppBranch(page: Page, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(page.getByRole('textbox', { name: 'Active branch' })).toBeInViewport()
  await page.getByRole('textbox', { name: 'Active branch' }).click()
  await page.getByRole('option', { name, exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Active branch' })).toHaveValue(name)
  await expect(page.getByRole('heading', { name: /Good .* team/ })).toBeVisible()
}

test('report payment saving refreshes academy totals and the affected branch cache', async ({ page, isMobile }) => {
  // Keep cached queries fresh throughout the test so expiry cannot mask a missing invalidation.
  await page.clock.setFixedTime(new Date())
  const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date())
  await loginAdmin(page, { multiBranch: true })
  await selectAppBranch(page, 'Second Branch')
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await expect(page.getByRole('button', { name: /Ellis Missing/ })).toBeVisible()
  await selectAppBranch(page, 'Main Academy Branch With A Long Name')
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(page.locator('.report-overview').getByText('RM 200.00', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: new RegExp(`Ellis Missing, ${month}: Outstanding`) }).click()
  const save = page.waitForRequest((request) => request.url().includes('/rpc/record_student_payment') && request.method() === 'POST')
  await page.getByRole('button', { name: 'Save payment', exact: true }).click()
  expect((await save).postDataJSON()).toMatchObject({ p_student_id: 212, p_amount: 150, p_status: 'Paid' })
  await expect(page.locator('.report-overview').getByText('RM 350.00', { exact: true })).toBeVisible()
  await expect(page.locator('.report-overview').getByText('3/5', { exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Filter reports by branch' })).toHaveValue('All branches')
  await expect(page.getByRole('textbox', { name: 'Active branch' })).toHaveValue('Main Academy Branch With A Long Name')
  await selectAppBranch(page, 'Second Branch')
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await page.getByRole('button', { name: /Ellis Missing/ }).click()
  const due = page.getByRole('dialog').locator('.student-summary-card').filter({ hasText: 'Payment due' })
  await expect(due.getByText('RM 0', { exact: true })).toBeVisible()
  await expect(due).toContainText('No outstanding fee months')
})

test('report profile saving refreshes the affected branch cache', async ({ page, isMobile }) => {
  await page.clock.setFixedTime(new Date())
  await loginAdmin(page, { multiBranch: true })
  await selectAppBranch(page, 'Second Branch')
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await expect(page.getByRole('button', { name: /Ellis Missing/ })).toBeVisible()
  await selectAppBranch(page, 'Main Academy Branch With A Long Name')
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await page.getByRole('button', { name: 'Open Ellis Missing details', exact: true }).click()
  await page.getByRole('tab', { name: 'Profile', exact: true }).click()
  await page.getByRole('textbox', { name: 'Full name', exact: true }).fill('Ellis Updated')
  const save = page.waitForRequest((request) => request.url().includes('/rpc/save_student_with_enrollments') && request.method() === 'POST')
  await page.getByRole('button', { name: 'Save student', exact: true }).click()
  expect((await save).postDataJSON()).toMatchObject({ p_branch_id: 2, p_student: { id: 212, name: 'Ellis Updated' } })
  await expect(page.getByRole('button', { name: 'Open Ellis Updated details', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Active branch' })).toHaveValue('Main Academy Branch With A Long Name')
  await selectAppBranch(page, 'Second Branch')
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await expect(page.getByRole('button', { name: /Ellis Updated/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Ellis Missing/ })).toHaveCount(0)
})

test('report copy includes financial definitions, branch totals and student branches', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { (window as unknown as { reportCopy: string }).reportCopy = text } } })
  })
  await loginAdmin(page, { multiBranch: true })
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(page.locator('.report-overview').getByText('RM 200.00', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  const copied = await page.evaluate(() => (window as unknown as { reportCopy: string }).reportCopy)
  expect(copied).toContain('All branches')
  expect(copied).toContain('Recorded RM 200.00')
  expect(copied).toContain('Partial 1 · Unpaid 1 · No payment record 1')
  expect(copied).toContain('Multi-month payments store the full amount in the latest fee month')
  expect(copied).toMatch(/Second Branch\t[^\t]+\tCasey Partial/)
})

test('report ledger student opens the student details dialog', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await page.getByRole('button', { name: 'Open Avery Basketball Student With A Long Name details' }).click()
  await expect(page.getByRole('dialog', { name: 'Avery Basketball Student With A Long Name' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog', { name: 'Avery Basketball Student With A Long Name' })).toHaveCount(0)
})

test('an enrollment added by mistake can be removed instead of withdrawn', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await page.getByRole('button', { name: /Avery Basketball Student/ }).click()
  await page.getByRole('tab', { name: 'Profile' }).click()
  await page.getByRole('checkbox', { name: /Elite Development Training/ }).uncheck()
  await expect(page.getByLabel('Final enrolled date')).toBeVisible()
  await page.getByRole('radiogroup', { name: /How to remove Elite Development Training/ }).getByText('Added by mistake').click()
  await expect(page.getByLabel('Final enrolled date')).toHaveCount(0)
  await expect(page.getByText('This enrollment will be deleted when you save')).toBeVisible()
  let confirmation = ''
  page.once('dialog', (dialog) => { confirmation = dialog.message(); void dialog.accept() })
  const removeRequest = page.waitForRequest((request) => request.url().includes('/rpc/remove_enrollment'))
  const saveRequest = page.waitForRequest((request) => request.url().includes('/rpc/save_student_with_enrollments'))
  await page.getByRole('button', { name: 'Save student' }).click()
  expect((await removeRequest).postDataJSON()).toEqual({ p_enrollment_id: 601 })
  expect((await saveRequest).postDataJSON()).toMatchObject({ p_enrollments: [], p_withdrawals: [] })
  expect(confirmation).toContain('Elite Development Training With Long Name')
  expect(confirmation).toContain('1 attendance record will be kept as walk-in')
})

test('past enrollments added by mistake can be removed from the student profile', async ({ page, isMobile }) => {
  await loginAdmin(page, { pastEnrollment: true })
  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await page.getByRole('button', { name: /Avery Basketball Student/ }).click()
  await page.getByRole('tab', { name: 'Profile' }).click()
  await expect(page.getByText('Past enrollments')).toBeVisible()
  page.once('dialog', (dialog) => void dialog.accept())
  const removeRequest = page.waitForRequest((request) => request.url().includes('/rpc/remove_enrollment'))
  await page.getByRole('button', { name: 'Remove past enrollment Skills Lab' }).click()
  expect((await removeRequest).postDataJSON()).toEqual({ p_enrollment_id: 603 })
  await expect(page.getByText('Enrollment removed')).toBeVisible()
  await expect(page.getByText('Past enrollments')).toHaveCount(0)
})

test('returning to the browser tab keeps the current screen state', async ({ page, isMobile }) => {
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  const search = page.getByLabel('Search ledger students by name')
  await search.fill('avery')
  for (const state of ['hidden', 'visible']) {
    await page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    }, state)
  }
  await page.waitForTimeout(1500)
  await expect(page.getByText('Completing sign-in…')).toHaveCount(0)
  await expect(search).toHaveValue('avery')
})

test('refreshing keeps administrators on admin-only pages', async ({ page, isMobile }) => {
  await loginAdmin(page)
  for (const screen of [{ label: 'Reports', heading: 'Reports' }, { label: 'Classes & sessions', heading: 'Classes' }]) {
    await navigate(page, Boolean(isMobile), screen.label, screen.heading)
    await page.reload()
    await expect(page.getByRole('heading', { name: screen.heading, exact: true })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`page=${screen.label === 'Reports' ? 'reports' : 'classes'}`))
  }
})

test('bootstrap failures show a retry action instead of an endless skeleton', async ({ page }) => {
  await loginAdmin(page, { failBootstrap: true })
  await expect(page.getByText('Could not load academy data')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
})

test('report and settings failures remain visible with retry actions', async ({ page, isMobile }) => {
  await loginAdmin(page, { failReport: true, failSettings: true })
  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(page.getByText('Could not load ledger')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy' })).toBeDisabled()
  await navigate(page, Boolean(isMobile), 'Settings', 'Settings')
  await expect(page.getByText('Could not load team access')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
})

test('every admin screen renders without horizontal overflow in light and dark mode', async ({ page, isMobile }) => {
  test.setTimeout(90_000)
  await loginAdmin(page)
  for (const screen of screens) {
    if (screen.label !== 'Overview') await navigate(page, Boolean(isMobile), screen.label, screen.heading)
    await expectNoHorizontalOverflow(page)
  }
  await page.getByRole('button', { name: 'Use dark mode' }).click()
  for (const screen of screens) {
    await navigate(page, Boolean(isMobile), screen.label, screen.heading)
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark')
    await expectNoHorizontalOverflow(page)
  }
})

test('primary interaction on every admin screen is reachable', async ({ page, isMobile }) => {
  test.setTimeout(90_000)
  await loginAdmin(page)
  await navigate(page, Boolean(isMobile), 'Attendance', 'Attendance')
  await page.getByRole('button', { name: /Elite Development Training/ }).first().click()
  await expect(page.getByRole('button', { name: 'Back to attendance' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to attendance' }).click()

  await navigate(page, Boolean(isMobile), 'Students', 'Students')
  await page.getByRole('button', { name: /Avery Basketball Student/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()

  await navigate(page, Boolean(isMobile), 'Classes & sessions', 'Classes')
  await page.getByRole('button', { name: 'Add class' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()

  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await currentMonthCell(page).click()
  await expect(page.getByRole('button', { name: 'Save note' })).toBeVisible()
  await page.keyboard.press('Escape')

  await navigate(page, Boolean(isMobile), 'Coaches', 'Coach payroll')
  await page.getByRole('button', { name: 'Add coach profile' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()

  await navigate(page, Boolean(isMobile), 'Reports', 'Reports')
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible()

  await navigate(page, Boolean(isMobile), 'Settings', 'Settings')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
})

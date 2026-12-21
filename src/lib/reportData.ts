import dayjs from 'dayjs'
import { supabase } from './supabase'
import type { Attendance, BootstrapData, Branch, StudentMonthRemark } from '../types/models'

// Reports owns its academy-wide reads. Other pages keep their branch-scoped bootstrap.
async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = []
  const size = 1000
  for (let from = 0; ; from += size) {
    const result = await query(from, from + size - 1)
    if (result.error) throw new Error(result.error.message)
    const page = result.data || []
    rows.push(...page)
    if (page.length < size) return rows
  }
}

export async function getReportsData(start: string, end: string) {
  const [branches, students, coaches, classes, sessions, enrollments, payments, attendance, remarks] = await Promise.all([
    allRows<Branch>((from, to) => supabase.from('branches').select('id,name,subtitle,status').order('name').order('id').range(from, to)),
    allRows<BootstrapData['students'][number]>((from, to) => supabase.from('students').select('*').order('id').range(from, to)),
    allRows<BootstrapData['coaches'][number]>((from, to) => supabase.from('coaches').select('*').order('id').range(from, to)),
    allRows<BootstrapData['classes'][number]>((from, to) => supabase.from('classes').select('*,coach:coaches(id,name)').order('id').range(from, to)),
    allRows<BootstrapData['sessions'][number]>((from, to) => supabase.from('sessions').select('*,class:classes(id,label,start_time,end_time),coach:coaches(id,name)').gte('session_date', dayjs().subtract(12, 'month').format('YYYY-MM-DD')).lte('session_date', dayjs().add(12, 'month').format('YYYY-MM-DD')).order('id').range(from, to)),
    allRows<BootstrapData['enrollments'][number]>((from, to) => supabase.from('enrollments').select('*').order('id').range(from, to)),
    allRows<BootstrapData['payments'][number]>((from, to) => supabase.from('payments').select('*,student:students(id,name,monthly_fee),coach:coaches(id,name)').order('fee_month', { ascending: false }).order('id').range(from, to)),
    allRows<Pick<Attendance, 'student_id' | 'session_id' | 'class_id' | 'attendance_date' | 'is_trial'>>((from, to) => supabase.from('attendance').select('student_id,session_id,class_id,attendance_date,is_trial').eq('status', 'Present').gte('attendance_date', start).lte('attendance_date', end).order('attendance_date').order('student_id').order('session_id').range(from, to)),
    allRows<StudentMonthRemark>((from, to) => supabase.from('student_month_remarks').select('id,branch_id,student_id,month,remark').gte('month', start).lte('month', end).order('id').range(from, to)),
  ])
  return { branches, data: { students, coaches, classes, sessions, enrollments, payments }, ledger: { attendance, remarks } }
}

export function reportBranchData(data: BootstrapData, branchId: number): BootstrapData {
  return {
    students: data.students.filter((item) => item.branch_id === branchId),
    coaches: data.coaches.filter((item) => item.branch_id === branchId),
    classes: data.classes.filter((item) => item.branch_id === branchId),
    sessions: data.sessions.filter((item) => item.branch_id === branchId),
    enrollments: data.enrollments.filter((item) => item.branch_id === branchId),
    payments: data.payments.filter((item) => item.branch_id === branchId),
  }
}

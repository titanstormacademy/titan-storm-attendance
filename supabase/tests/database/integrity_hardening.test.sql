begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'admin@example.test');
select is((select role::text from public.profiles where id = '00000000-0000-4000-8000-000000000001'), 'staff', 'new accounts always start as staff');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

insert into public.students (id, branch_id, name, status, monthly_fee) values
  (9001, 1, 'Temporal Student', 'Active', 150),
  (9002, 1, 'Inactive Student', 'Inactive', 150),
  (9003, 1, 'Trial Student', 'Trial', 150),
  (9004, 1, 'Enrolled Trial Student', 'Trial', 150);
insert into public.coaches (id, branch_id, name, coach_type, hourly_rate) values
  (9001, 1, 'Head Coach', 'Head', 0),
  (9002, 1, 'Assistant Coach', 'Assistant', 100);
insert into public.classes (id, branch_id, label, day_of_week, start_time, end_time, coach_id)
values (9001, 1, 'Integrity Class', trim(to_char(current_date, 'Day')), '09:00', '10:30', 9001);
insert into public.sessions (id, branch_id, class_id, session_date, coach_id) values (9001, 1, 9001, current_date, 9001);

select lives_ok(
  $$select public.save_student_with_enrollments(1, '{"id":9001,"name":"Temporal Student","status":"Active","monthly_fee":150,"age":0}'::jsonb, '[]'::jsonb, '[]'::jsonb)$$,
  'manual student age can be saved'
);
select is((select age::integer from public.students where id = 9001), 0, 'manual age preserves zero');
select lives_ok(
  $$select public.save_student_with_enrollments(1, '{"id":9001,"name":"Temporal Student","status":"Active","monthly_fee":150,"age":12,"date_of_birth":"2015-08-01"}'::jsonb, '[]'::jsonb, '[]'::jsonb)$$,
  'date of birth can replace manual age'
);
select is((select age::integer from public.students where id = 9001), null, 'date of birth clears stored manual age');
select throws_ok(
  format($$select public.save_student_with_enrollments(1, '{"id":9001,"name":"Temporal Student","status":"Active","date_of_birth":"%s"}'::jsonb, '[]'::jsonb, '[]'::jsonb)$$, (current_date + 1)::text),
  'P0001',
  'Date of birth cannot be in the future',
  'future date of birth is rejected'
);

select lives_ok(
  $$select public.reconcile_student_enrollments(9001, '[{"class_id":9001,"start_date":"2026-01-01"}]'::jsonb, '[]'::jsonb)$$,
  'student can be enrolled'
);
select lives_ok(
  $$select public.reconcile_student_enrollments(9001, '[]'::jsonb, '[{"class_id":9001,"end_date":"2026-03-31"}]'::jsonb)$$,
  'withdrawal closes rather than deletes an enrollment'
);
select is((select count(*)::integer from public.enrollments where student_id = 9001 and class_id = 9001), 1, 'withdrawal preserves the historical row');
select is((select end_date::text from public.enrollments where student_id = 9001 and class_id = 9001), '2026-03-31', 'chosen withdrawal date is preserved');
select lives_ok(
  $$select public.reconcile_student_enrollments(9001, '[{"class_id":9001,"start_date":"2026-05-01"}]'::jsonb, '[]'::jsonb)$$,
  'student can re-enroll after a closed period'
);
select is((select count(*)::integer from public.enrollments where student_id = 9001 and class_id = 9001), 2, 're-enrollment creates a second period');
select throws_ok(
  format($$select public.reconcile_student_enrollments(9001, '[]'::jsonb, '[{"class_id":9001,"end_date":"%s"}]'::jsonb)$$, (current_date + 1)::text),
  'P0001',
  'Every withdrawal requires a valid same-branch class and end date no later than today',
  'future withdrawals are rejected'
);
select throws_ok(
  $$select public.save_student_with_enrollments(1, '{"id":9001,"name":"Should Roll Back","status":"Active"}'::jsonb, '[]'::jsonb, '[{"class_id":9001,"end_date":"2025-01-01"}]'::jsonb)$$,
  'P0001',
  'Withdrawal date cannot be before the enrollment start date',
  'student and enrollment changes fail in one transaction'
);
select is((select name from public.students where id = 9001), 'Temporal Student', 'failed enrollment reconciliation rolls back the student update');
select throws_ok(
  $$insert into public.enrollments (branch_id, student_id, class_id, start_date, end_date) values (1, 9001, 9001, '2026-02-01', '2026-02-15')$$,
  '23P01',
  null,
  'overlapping enrollment periods are rejected'
);

select throws_ok(
  $$insert into public.payments (branch_id, student_id, fee_month, amount, status, coach_id) values (1, 9001, '2026-01-01', 150, 'Paid', 9002)$$,
  'P0001',
  'Only head coaches can receive student-payment commission',
  'assistant coach cannot be assigned payment commission'
);

insert into public.enrollments (branch_id, student_id, class_id, start_date) values (1, 9004, 9001, current_date);
select lives_ok($$select public.set_attendance_remark(9001, 9001, 'Arrived early')$$, 'attendance remark can be saved independently');
select lives_ok($$select public.set_attendance_status(9001, 9001, 'Present')$$, 'attendance status can be saved independently');
select is((select remarks from public.attendance where student_id = 9001 and session_id = 9001), 'Arrived early', 'status update does not overwrite remarks');
select lives_ok($$select public.set_attendance_status(9003, 9001, 'Present')$$, 'trial student attendance can be marked present');
select is((select is_trial from public.attendance where student_id = 9003 and session_id = 9001), true, 'trial student attendance defaults to trial');
select lives_ok($$select public.set_attendance_trial(9003, 9001, false)$$, 'coach can correct the trial identifier');
select is((select is_trial from public.attendance where student_id = 9003 and session_id = 9001), false, 'corrected attendance is counted normally');
select lives_ok($$select public.set_attendance_status(9003, 9001, 'Present')$$, 'repeated marking remains valid');
select is((select count(*)::integer from public.attendance where student_id = 9003 and session_id = 9001), 1, 'repeated marking does not duplicate attendance');
select is((select is_trial from public.attendance where student_id = 9003 and session_id = 9001), false, 'status update preserves a corrected trial tag');
select lives_ok($$select public.set_attendance_remark(9003, 9001, 'Replacement')$$, 'walk-in remark can be updated');
select is((select status::text from public.attendance where student_id = 9003 and session_id = 9001), 'Present', 'remark update preserves present status');
select is((select is_trial from public.attendance where student_id = 9003 and session_id = 9001), false, 'remark update preserves a corrected trial tag');
select lives_ok($$select public.set_attendance_status(9004, 9001, 'Present')$$, 'enrolled trial student attendance can be marked present');
select is((select is_trial from public.attendance where student_id = 9004 and session_id = 9001), false, 'enrolled trial student attendance is counted normally');
select lives_ok(
  $$select * from public.mark_all_present(9001, array[9004]::bigint[])$$,
  'all-present accepts enrolled students whose profile is Trial'
);
select is((select is_trial from public.attendance where student_id = 9004 and session_id = 9001), false, 'all-present keeps enrolled trial-profile students counted normally');
select throws_ok(
  $$select public.set_attendance_trial(9004, 9001, true)$$,
  'P0001',
  'Only walk-in attendance can be marked as trial',
  'enrolled attendance cannot be changed to trial'
);
select throws_ok(
  $$update public.attendance set is_trial = true where student_id = 9004 and session_id = 9001$$,
  'P0001',
  'Only walk-in attendance can be marked as trial',
  'direct attendance updates cannot bypass the walk-in trial rule'
);
select throws_ok(
  $$select * from public.mark_all_present(9001, array[9002]::bigint[])$$,
  'P0001',
  'All-present contains an ineligible student',
  'all-present rejects inactive or unenrolled students'
);

select lives_ok($test$
do $checks$
declare
  v_directory jsonb;
  v_student jsonb;
  v_denied boolean;
  v_sql text;
begin
  insert into public.branches (id, name) values (9002, 'Visiting student home branch');
  insert into public.students (id, branch_id, name, status, student_phone, parent_contact, nric, monthly_fee) values
    (9005, 9002, 'Visiting Active', 'Active', '0123456789', '0198765432', 'PRIVATE', 150),
    (9006, 9002, 'Visiting Trial', 'Trial', '', '', '', null),
    (9007, 9002, 'Visiting Inactive', 'Inactive', '', '', '', null);
  insert into public.classes (id, branch_id, label, day_of_week)
  values (9002, 9002, 'Home class', 'Saturday');
  insert into public.enrollments (branch_id, student_id, class_id, start_date)
  values (9002, 9005, 9002, current_date);
  insert into public.sessions (id, branch_id, class_id, session_date) values
    (9002, 1, 9001, current_date - 1), (9003, 9002, 9002, current_date);

  perform public.set_attendance_status(9005, 9001, 'Present');
  perform public.set_attendance_remark(9005, 9001, 'Replacement from last month');
  perform public.set_attendance_status(9005, 9001, 'Present');
  assert (select count(*) = 1 from public.attendance where student_id = 9005 and session_id = 9001), 'same visit is not duplicated';
  assert (select branch_id = 1 and class_id = 9001 and attendance_date = current_date and not is_trial and remarks = 'Replacement from last month'
    from public.attendance where student_id = 9005 and session_id = 9001), 'attendance belongs to receiving session and preserves remarks';
  assert (select branch_id = 9002 from public.students where id = 9005), 'home branch is unchanged';
  assert (select count(*) = 1 and min(class_id) = 9002 from public.enrollments where student_id = 9005), 'enrollment stays in home class';
  assert not exists(select 1 from public.payments where student_id = 9005), 'attendance creates no payment';
  perform public.set_attendance_status(9006, 9001, 'Present');
  assert (select is_trial from public.attendance where student_id = 9006 and session_id = 9001), 'cross-branch Trial student defaults to a trial visit';
  perform public.set_attendance_trial(9006, 9001, false);
  perform public.set_attendance_status(9006, 9001, 'Present');
  perform public.set_attendance_remark(9006, 9001, 'Corrected');
  assert (select not is_trial from public.attendance where student_id = 9006 and session_id = 9001), 'trial correction survives subsequent status and remark writes';
  v_directory := public.get_walkin_directory(9001);
  select value into strict v_student from jsonb_array_elements(v_directory->'students') where (value->>'id')::bigint = 9005;
  assert v_student->>'student_phone' = '0123456789', 'admin can search by phone';
  assert not (v_student ? 'nric') and not (v_student ? 'monthly_fee'), 'directory does not return unrelated profile fields';
  assert not exists(select 1 from jsonb_array_elements(v_directory->'students') where (value->>'id')::bigint = 9007), 'inactive students are not offered';
  update public.students set status = 'Inactive' where id = 9005;
  assert exists(select 1 from jsonb_array_elements(public.get_walkin_directory(9001)->'students') where (value->>'id')::bigint = 9005), 'recorded visitors remain available after becoming inactive';
  update public.students set status = 'Active' where id = 9005;

  insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000002', 'walkin-staff@example.test');
  insert into public.branch_memberships (user_id, branch_id) values ('00000000-0000-4000-8000-000000000002', 1);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  set local role authenticated;
  v_directory := public.get_walkin_directory(9001);
  select value into strict v_student from jsonb_array_elements(v_directory->'students') where (value->>'id')::bigint = 9005;
  assert v_student->>'student_phone' = '' and v_student->>'parent_contact' = '', 'staff lookup masks contact details';
  assert not (v_student ? 'nric') and not (v_student ? 'monthly_fee'), 'staff lookup omits private details';
  assert not exists(select 1 from public.students where id = 9005), 'lookup does not grant profile access';
  assert exists(select 1 from jsonb_array_elements(v_directory->'branches') where (value->>'id')::bigint = 9002), 'staff can filter by a visitor home branch';
  perform public.set_attendance_status(9005, 9001, '');
  perform public.set_attendance_status(9005, 9001, 'Present');
  perform public.set_attendance_remark(9005, 9001, 'Staff update');
  perform public.set_attendance_trial(9005, 9001, true);
  assert (select is_trial and remarks = 'Staff update' from public.attendance where student_id = 9005 and session_id = 9001), 'assigned staff can update visiting attendance today';

  foreach v_sql in array array[
    'select public.get_walkin_directory(9002)',
    'select public.get_walkin_directory(9003)',
    'select public.set_attendance_status(9005, 9002, ''Present'')',
    'select public.set_attendance_status(9005, 9003, ''Present'')',
    'select public.set_attendance_remark(9005, 9002, ''Denied'')',
    'select public.set_attendance_remark(9005, 9003, ''Denied'')',
    'select public.set_attendance_trial(9005, 9002, true)',
    'select public.set_attendance_trial(9005, 9003, true)'
  ] loop
    v_denied := false;
    begin
      execute v_sql;
    exception when raise_exception then
      assert sqlerrm = 'Attendance access is limited to administrators or assigned staff for today';
      v_denied := true;
    end;
    assert v_denied, 'staff cannot read or write historical or unassigned sessions';
  end loop;
  v_denied := false;
  begin
    perform public.mark_all_present(9001, array[9005]::bigint[]);
  exception when raise_exception then
    assert sqlerrm = 'All-present contains an ineligible student';
    v_denied := true;
  end;
  assert v_denied, 'all present still rejects visiting students';
  v_denied := false;
  begin
    insert into public.attendance (student_id, session_id, branch_id, class_id, attendance_date, status)
    values (9005, 9003, 1, 9001, current_date, 'Present');
  exception when insufficient_privilege or no_data_found then v_denied := true;
  end;
  assert v_denied, 'spoofing a permitted branch cannot bypass receiving-session access';
  delete from public.attendance where student_id = 9005 and session_id = 9001;
  assert not exists(select 1 from public.attendance where student_id = 9005 and session_id = 9001), 'assigned staff can remove today''s visitor';
  reset role;
  assert not has_function_privilege('anon', 'public.get_walkin_directory(bigint)', 'EXECUTE'), 'anonymous role has no directory access';
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform public.set_attendance_status(9005, 9002, 'Present');
  assert (select attendance_date = current_date - 1 from public.attendance where student_id = 9005 and session_id = 9002), 'admins retain historical attendance access';
end;
$checks$;
$test$, 'cross-branch walk-ins preserve ownership, trial behavior, duplicate protection and session permissions');

insert into public.coach_attendance (branch_id, session_id, class_id, attendance_date, coach_id, hours)
values (1, 9001, 9001, current_date, 9002, 1.5);
select lives_ok(
  format($$select public.record_coach_payout(9002, 150, 1.5, 100, 0, current_date, '', %L::date)$$, date_trunc('month', current_date)::date),
  'assistant payout settles the month once'
);
select throws_ok(
  format($$select public.record_coach_payout(9002, 150, 1.5, 100, 0, current_date, '', %L::date)$$, date_trunc('month', current_date)::date),
  'P0001',
  'This assistant month is already settled',
  'duplicate assistant month payout is rejected'
);
select ok(exists(select 1 from pg_policies where schemaname = 'public' and tablename = 'attendance' and policyname = 'attendance_today_delete'), 'basic users have a current-day attendance delete policy');
select ok(exists(select 1 from pg_policies where schemaname = 'public' and tablename = 'sessions' and policyname = 'sessions_today_read'), 'non-admin session reads are limited to today');
select ok(exists(select 1 from pg_policies where schemaname = 'public' and tablename = 'attendance' and policyname = 'attendance_today_read'), 'non-admin attendance reads are limited to today');
select ok(exists(select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_attendance' and policyname = 'coach_attendance_today_read'), 'non-admin coach attendance reads are limited to today');
select ok(not exists(select 1 from pg_indexes where schemaname = 'public' and indexname = 'payments_one_paid_student_month_idx'), 'upgrade does not require historical paid rows to already be unique');
select ok(exists(select 1 from pg_trigger where tgname = 'payments_prevent_duplicate_paid_month' and not tgisinternal), 'future duplicate paid student-month rows are blocked by a trigger');

select * from finish();
rollback;

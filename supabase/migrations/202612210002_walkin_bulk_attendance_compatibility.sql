-- Keep older hosted bulk-marking functions compatible with walk-in-only trials.
-- Enrolled students count normally, matching individual attendance marking.
create or replace function public.mark_all_present(p_session_id bigint, p_student_ids bigint[])
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
begin
  select * into strict v_session from public.sessions where id = p_session_id;
  if not public.is_admin() and (v_session.session_date <> current_date or not public.can_access_branch(v_session.branch_id)) then
    raise exception 'Attendance access is limited to administrators or assigned staff for today';
  end if;
  if exists(
    select 1 from unnest(coalesce(p_student_ids, '{}'::bigint[])) requested(student_id)
    left join public.students s on s.id = requested.student_id
    where s.id is null or s.branch_id <> v_session.branch_id or s.status = 'Inactive'
      or not exists(
        select 1 from public.enrollments e
        where e.student_id = requested.student_id and e.class_id = v_session.class_id
          and e.start_date <= v_session.session_date and (e.end_date is null or e.end_date >= v_session.session_date)
      )
  ) then raise exception 'All-present contains an ineligible student'; end if;
  insert into public.attendance (student_id, session_id, class_id, branch_id, attendance_date, status, remarks, is_trial)
  select requested.student_id, v_session.id, v_session.class_id, v_session.branch_id, v_session.session_date, 'Present', '', false
  from unnest(coalesce(p_student_ids, '{}'::bigint[])) requested(student_id)
  join public.students s on s.id = requested.student_id
  on conflict (student_id, session_id) do update set status = 'Present', is_trial = false;
  return query select * from public.attendance where session_id = p_session_id;
end;
$$;

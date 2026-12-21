-- Student ownership stays with the home branch; attendance belongs to its session.
create or replace function public.sync_attendance_fields()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_session_branch bigint;
  v_class_id bigint;
  v_date date;
begin
  select branch_id, class_id, session_date into strict v_session_branch, v_class_id, v_date
  from public.sessions where id = new.session_id;
  if coalesce(new.is_trial, false) and exists(
    select 1 from public.enrollments e
    where e.student_id = new.student_id and e.class_id = v_class_id
      and e.start_date <= v_date and (e.end_date is null or e.end_date >= v_date)
  ) then raise exception 'Only walk-in attendance can be marked as trial'; end if;
  new.branch_id = v_session_branch;
  new.class_id = v_class_id;
  new.attendance_date = v_date;
  new.recorded_by = auth.uid();
  new.recorded_at = now();
  return new;
end;
$$;

create or replace function public.set_attendance_status(p_student_id bigint, p_session_id bigint, p_status text)
returns public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
  v_student_status public.record_status;
  v_walkin boolean;
  v_result public.attendance%rowtype;
begin
  if p_status not in ('', 'Present') then raise exception 'Invalid attendance status'; end if;
  select * into strict v_session from public.sessions where id = p_session_id;
  if auth.uid() is null or (not public.is_admin() and (v_session.session_date <> current_date or not public.can_access_branch(v_session.branch_id))) then
    raise exception 'Attendance access is limited to administrators or assigned staff for today';
  end if;
  select status into strict v_student_status from public.students where id = p_student_id;
  v_walkin = not exists(
    select 1 from public.enrollments e
    where e.student_id = p_student_id and e.class_id = v_session.class_id
      and e.start_date <= v_session.session_date and (e.end_date is null or e.end_date >= v_session.session_date)
  );
  insert into public.attendance (student_id, session_id, class_id, branch_id, attendance_date, status, remarks, is_trial)
  values (p_student_id, p_session_id, v_session.class_id, v_session.branch_id, v_session.session_date, p_status, '', v_walkin and v_student_status = 'Trial')
  on conflict (student_id, session_id) do update set
    status = excluded.status,
    is_trial = case when v_walkin then attendance.is_trial else false end
  returning * into v_result;
  return v_result;
end;
$$;

create or replace function public.set_attendance_remark(p_student_id bigint, p_session_id bigint, p_remarks text)
returns public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
  v_student_status public.record_status;
  v_walkin boolean;
  v_result public.attendance%rowtype;
begin
  select * into strict v_session from public.sessions where id = p_session_id;
  if auth.uid() is null or (not public.is_admin() and (v_session.session_date <> current_date or not public.can_access_branch(v_session.branch_id))) then
    raise exception 'Attendance access is limited to administrators or assigned staff for today';
  end if;
  select status into strict v_student_status from public.students where id = p_student_id;
  v_walkin = not exists(
    select 1 from public.enrollments e
    where e.student_id = p_student_id and e.class_id = v_session.class_id
      and e.start_date <= v_session.session_date and (e.end_date is null or e.end_date >= v_session.session_date)
  );
  insert into public.attendance (student_id, session_id, class_id, branch_id, attendance_date, status, remarks, is_trial)
  values (p_student_id, p_session_id, v_session.class_id, v_session.branch_id, v_session.session_date, '', coalesce(p_remarks, ''), v_walkin and v_student_status = 'Trial')
  on conflict (student_id, session_id) do update set
    remarks = excluded.remarks,
    is_trial = case when v_walkin then attendance.is_trial else false end
  returning * into v_result;
  return v_result;
end;
$$;

-- This directory is attendance-only. It does not grant access to other branches'
-- profiles, enrollments, payments, or sessions.
create or replace function public.get_walkin_directory(p_session_id bigint)
returns jsonb
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
  v_admin boolean := public.is_admin();
begin
  select * into strict v_session from public.sessions where id = p_session_id;
  if auth.uid() is null or (not v_admin and (v_session.session_date <> current_date or not public.can_access_branch(v_session.branch_id))) then
    raise exception 'Attendance access is limited to administrators or assigned staff for today';
  end if;
  return jsonb_build_object(
    'branches', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name, b.id), '[]'::jsonb) from public.branches b),
    'students', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'branch_id', s.branch_id, 'name', s.name,
        'status', s.status, 'level', s.level, 'photo_path', s.photo_path,
        'student_phone', case when v_admin then s.student_phone else '' end,
        'parent_contact', case when v_admin then s.parent_contact else '' end
      ) order by s.name, s.id), '[]'::jsonb)
      from public.students s
      where s.status <> 'Inactive' or exists(
        select 1 from public.attendance a where a.session_id = p_session_id and a.student_id = s.id
      )
    )
  );
end;
$$;

revoke all on function public.get_walkin_directory(bigint) from public, anon;
grant execute on function public.get_walkin_directory(bigint) to authenticated;

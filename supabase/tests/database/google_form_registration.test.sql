-- Transactional assertions with TAP output, runnable via supabase test db.
begin;
select '1..1';
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000009101', 'form-admin@example.test');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-000000009101';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000009101","role":"authenticated"}', true);
insert into public.branches (id, name) values (9101, 'Form branch A'), (9102, 'Form branch B');

do $$
declare
  v_key text;
  v_next_key text;
  v_result jsonb;
  v_student public.students%rowtype;
  v_failed boolean;
begin
  v_failed := false;
  begin
    set local role anon;
    insert into public.students (branch_id, name) values (9101, 'Unauthorized');
  exception when others then v_failed := true;
  end;
  reset role;
  assert v_failed, 'anonymous callers cannot insert students directly';
  assert not has_column_privilege('authenticated', 'public.branch_registration_forms', 'key_hash', 'SELECT'), 'key hashes are private';
  assert not has_table_privilege('anon', 'public.google_form_imports', 'SELECT'), 'import history is private';
  assert not has_function_privilege('anon', 'public.configure_registration_form(bigint,text)', 'EXECUTE'), 'anonymous callers cannot configure forms';
  assert has_function_privilege('anon', 'public.import_google_form_student(text,text,text,text,integer,text,text)', 'EXECUTE'), 'form endpoint is available';

  v_key := public.configure_registration_form(9101, 'https://docs.google.com/forms/d/test-form-a/edit');
  v_failed := false;
  begin
    perform public.import_google_form_student(repeat('x', 64), 'test-form-a', 'r1', 'Student', 12, 'Parent', '+60123456789');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'wrong key must fail';
  v_failed := false;
  begin
    perform public.import_google_form_student(v_key, 'test-form-b', 'r1', 'Student', 12, 'Parent', '+60123456789');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'key cannot be used for another form';
  v_failed := false;
  begin
    perform public.import_google_form_student(v_key, 'test-form-a', 'r1', 'Student', 121, 'Parent', '+60123456789');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'invalid age must fail';
  assert not exists (select 1 from public.students where branch_id = 9101), 'failed imports create no student';

  -- Exercise the function under the actual endpoint role.
  set local role anon;
  v_result := public.import_google_form_student(v_key, 'test-form-a', 'r1', '  Student  ', 12, 'Parent', '+60123456789');
  assert v_result = '{"ok":true,"already_imported":false}'::jsonb;
  v_result := public.import_google_form_student(v_key, 'test-form-a', 'r1', 'Changed name', 10, 'Changed parent', '000');
  assert v_result = '{"ok":true,"already_imported":true}'::jsonb;
  reset role;
  select * into strict v_student from public.students where branch_id = 9101;
  assert v_student.name = 'Student' and v_student.age = 12 and v_student.parent_name = 'Parent' and v_student.parent_contact = '+60123456789', 'four fields preserved and retry does not overwrite';
  assert v_student.status = 'Active' and v_student.date_of_birth is null and v_student.monthly_fee is null, 'existing student defaults preserved';
  assert not exists (select 1 from public.enrollments where student_id = v_student.id), 'no enrolment created';
  assert (select last_imported_at is not null from public.branch_registration_forms where branch_id = 9101), 'successful import recorded';

  v_next_key := public.configure_registration_form(9101, 'https://docs.google.com/forms/d/test-form-a/edit');
  v_failed := false;
  begin
    perform public.import_google_form_student(v_key, 'test-form-a', 'r2', 'Student', 12, 'Parent', '0123');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'rotated key is revoked';
  perform public.import_google_form_student(v_next_key, 'test-form-a', 'r1', 'Student', 12, 'Parent', '0123');
  assert (select count(*) = 1 from public.students where branch_id = 9101), 'rotation preserves response deduplication';
  perform public.disable_registration_form(9101);
  v_failed := false;
  begin
    perform public.import_google_form_student(v_next_key, 'test-form-a', 'r2', 'Student', 12, 'Parent', '0123');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'disabled imports fail';
  v_next_key := public.configure_registration_form(9101, 'https://docs.google.com/forms/d/test-form-a/edit');
  update public.branches set status = 'Inactive' where id = 9101;
  v_failed := false;
  begin
    perform public.import_google_form_student(v_next_key, 'test-form-a', 'r2', 'Student', 12, 'Parent', '0123');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'inactive branches reject imports';
  update public.branches set status = 'Active' where id = 9101;
  perform public.configure_registration_form(9101, 'https://docs.google.com/forms/d/replacement-form/edit');
  v_failed := false;
  begin
    perform public.configure_registration_form(9102, 'https://docs.google.com/forms/d/test-form-a/edit');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'a previously used form cannot switch branches';
  perform set_config('request.jwt.claims', '{}', true);
  v_failed := false;
  begin
    perform public.configure_registration_form(9102, 'https://docs.google.com/forms/d/test-form-b/edit');
  exception when others then v_failed := true;
  end;
  assert v_failed, 'non-admin configuration rejected';
end;
$$;
select 'ok 1 - registration authorization, validation, isolation, retries, defaults and revocation';
rollback;

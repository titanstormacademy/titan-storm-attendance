-- Separate, opt-in configuration: existing branch and student APIs are unchanged.
create table public.branch_registration_forms (
  branch_id bigint primary key references public.branches(id) on delete cascade,
  form_url text not null,
  form_id text not null unique,
  key_hash bytea not null,
  enabled boolean not null default true,
  last_imported_at timestamptz
);
create table public.google_form_imports (
  form_id text not null,
  response_id text not null,
  branch_id bigint not null references public.branches(id) on delete restrict,
  student_id bigint references public.students(id) on delete set null,
  imported_at timestamptz not null default now(),
  primary key (form_id, response_id)
);
alter table public.branch_registration_forms enable row level security;
alter table public.google_form_imports enable row level security;
revoke all on public.branch_registration_forms, public.google_form_imports from anon, authenticated;
grant select (branch_id, form_url, form_id, enabled, last_imported_at)
  on public.branch_registration_forms to authenticated;
create policy registration_forms_admin_read on public.branch_registration_forms
  for select to authenticated using (public.is_admin());

create function public.configure_registration_form(p_branch_id bigint, p_form_url text)
returns text language plpgsql security definer set search_path = public
as $$
declare
  v_form_id text;
  v_key text;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if not exists (select 1 from public.branches where id = p_branch_id and status = 'Active') then
    raise exception 'Select an active branch';
  end if;
  v_form_id := substring(btrim(p_form_url) from '^https://docs[.]google[.]com/forms/d/([A-Za-z0-9_-]+)/(?:edit|viewform)(?:[?][^[:space:]]*)?$');
  if v_form_id is null then raise exception 'Use the full Google Forms editor link (ending in /edit)'; end if;
  -- A form cannot silently move between branches, including after reconfiguration.
  if exists (select 1 from public.google_form_imports where form_id = v_form_id and branch_id <> p_branch_id) then
    raise exception 'This form has already imported students into another branch';
  end if;
  v_key := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.branch_registration_forms (branch_id, form_url, form_id, key_hash)
    values (p_branch_id, btrim(p_form_url), v_form_id, sha256(convert_to(v_key, 'UTF8')))
  on conflict (branch_id) do update set form_url = excluded.form_url, form_id = excluded.form_id,
    key_hash = excluded.key_hash, enabled = true,
    last_imported_at = case when branch_registration_forms.form_id = excluded.form_id
      then branch_registration_forms.last_imported_at else null end;
  return v_key;
end;
$$;

create function public.disable_registration_form(p_branch_id bigint)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  update public.branch_registration_forms set enabled = false where branch_id = p_branch_id;
end;
$$;

create function public.import_google_form_student(
  p_key text, p_form_id text, p_response_id text,
  p_name text, p_age integer, p_parent_name text, p_parent_contact text
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_config public.branch_registration_forms%rowtype;
  v_student_id bigint;
begin
  if p_key is null or length(p_key) <> 64 then raise exception 'Invalid form connection'; end if;
  -- Lock serializes submissions/retries and key rotation for this form.
  select * into v_config from public.branch_registration_forms
    where form_id = p_form_id and key_hash = sha256(convert_to(p_key, 'UTF8')) and enabled
    for update;
  if not found then raise exception 'Invalid form connection'; end if;
  perform 1 from public.branches where id = v_config.branch_id and status = 'Active' for share;
  if not found then raise exception 'Branch is inactive'; end if;
  if p_response_id is null or length(btrim(p_response_id)) not between 1 and 256 then
    raise exception 'Google response ID is required';
  end if;
  if exists (select 1 from public.google_form_imports where form_id = p_form_id and response_id = p_response_id) then
    return jsonb_build_object('ok', true, 'already_imported', true);
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 200
    or p_parent_name is null or length(btrim(p_parent_name)) not between 1 and 200
    or p_parent_contact is null or length(btrim(p_parent_contact)) not between 1 and 100 then
    raise exception 'Student name, parent name and parent phone are required (maximum 200, 200 and 100 characters)';
  end if;
  if p_age is null or p_age < 0 or p_age > 120 then raise exception 'Age must be a whole number between 0 and 120'; end if;
  insert into public.students (branch_id, name, age, parent_name, parent_contact)
    values (v_config.branch_id, btrim(p_name), p_age, btrim(p_parent_name), btrim(p_parent_contact))
    returning id into v_student_id;
  insert into public.google_form_imports (form_id, response_id, branch_id, student_id)
    values (p_form_id, p_response_id, v_config.branch_id, v_student_id);
  update public.branch_registration_forms set last_imported_at = now() where branch_id = v_config.branch_id;
  return jsonb_build_object('ok', true, 'already_imported', false);
end;
$$;

revoke all on function public.configure_registration_form(bigint, text),
  public.disable_registration_form(bigint),
  public.import_google_form_student(text, text, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.configure_registration_form(bigint, text),
  public.disable_registration_form(bigint) to authenticated;
-- This endpoint authenticates its narrowly scoped form key, not an admin session.
grant execute on function public.import_google_form_student(text, text, text, text, integer, text, text) to anon;

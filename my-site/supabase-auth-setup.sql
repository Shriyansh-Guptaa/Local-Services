-- Expected schema for the React app's profile writes.
-- If your tables already exist, compare their columns and adjust this function.
-- Run this in Supabase Dashboard > SQL Editor.

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'phone',
    coalesce(new.raw_user_meta_data ->> 'role', 'customer')
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = excluded.phone,
    role = excluded.role;

  if new.raw_user_meta_data ->> 'role' = 'worker' then
    insert into public.worker_profiles
      (id, skills, experience, pricing, area, availability, approval_status)
    values (
      new.id,
      coalesce(array(select jsonb_array_elements_text(new.raw_user_meta_data -> 'skills')), '{}'),
      coalesce((new.raw_user_meta_data ->> 'experience')::integer, 0),
      nullif(new.raw_user_meta_data ->> 'pricing', '')::numeric,
      new.raw_user_meta_data ->> 'area',
      new.raw_user_meta_data ->> 'availability',
      'pending'
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

-- RLS policies for a user to read and edit their own basic profile.
alter table public.profiles enable row level security;
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Workers can read their own record and edit it while awaiting approval.
-- approval_status is set to 'pending' by the trusted auth trigger above.
alter table public.worker_profiles enable row level security;
drop policy if exists "Workers can read own worker profile" on public.worker_profiles;
create policy "Workers can read own worker profile" on public.worker_profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "Workers can insert own pending profile" on public.worker_profiles;
create policy "Workers can insert own pending profile" on public.worker_profiles
  for insert to authenticated with check (
    (select auth.uid()) = id and approval_status = 'pending'
  );
drop policy if exists "Workers can update own pending profile" on public.worker_profiles;
create policy "Workers can update own pending profile" on public.worker_profiles
  for update to authenticated using (
    (select auth.uid()) = id and approval_status = 'pending'
  ) with check (
    (select auth.uid()) = id and approval_status = 'pending'
  );

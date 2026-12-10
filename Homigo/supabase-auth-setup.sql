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
grant select, insert, update on public.profiles to authenticated;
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
grant select, insert, update on public.worker_profiles to authenticated;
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

-- Customer job requests. Matching requests are visible to approved workers
-- whose registered area includes the request city and whose skills match.
create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  service text not null,
  description text not null,
  area text not null,
  city text,
  urgency text not null check (urgency in ('normal', 'scheduled', 'sameday', 'emergency')),
  scheduled_date date,
  status text not null default 'open' check (status in ('open', 'accepted', 'completed', 'cancelled')),
  accepted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.service_requests add column if not exists status text not null default 'open';
alter table public.service_requests add column if not exists accepted_by uuid references public.profiles(id) on delete set null;
alter table public.service_requests add column if not exists city text;

alter table public.service_requests enable row level security;
grant select, insert on public.service_requests to authenticated;
drop policy if exists "Customers can create own service requests" on public.service_requests;
create policy "Customers can create own service requests" on public.service_requests
  for insert to authenticated with check (
    customer_id = (select auth.uid())
    and nullif(btrim(city), '') is not null
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'customer'
    )
  );
drop policy if exists "Customers and matching workers can view requests" on public.service_requests;
create policy "Customers and matching workers can view requests" on public.service_requests
  for select to authenticated using (
    customer_id = (select auth.uid())
    or exists (
      select 1 from public.worker_profiles wp
      where wp.id = (select auth.uid())
        and wp.approval_status = 'approved'
        and exists (
          select 1
          from unnest(string_to_array(coalesce(wp.area, ''), ',')) as worker_city(name)
          where lower(btrim(worker_city.name)) = lower(btrim(service_requests.city))
        )
        and (
          coalesce(cardinality(wp.skills), 0) = 0
          or exists (
            select 1 from unnest(wp.skills) as worker_skill(skill)
            where lower(btrim(worker_skill.skill)) = lower(btrim(service_requests.service))
          )
        )
        and (service_requests.status = 'open' or service_requests.accepted_by = (select auth.uid()))
    )
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'service_requests'
     ) then
    execute 'alter publication supabase_realtime add table public.service_requests';
  end if;
end;
$$;

-- Each nearby worker records their own response to a request.
create table if not exists public.worker_request_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('accepted', 'counteroffer', 'rejected')),
  offer_price numeric check (offer_price is null or offer_price > 0),
  message text,
  updated_at timestamptz not null default now(),
  unique (request_id, worker_id),
  check ((status = 'counteroffer' and offer_price is not null) or status <> 'counteroffer')
);

alter table public.worker_request_responses enable row level security;
grant select, insert, update on public.worker_request_responses to authenticated;
drop policy if exists "Workers can read own responses and customers can read request responses" on public.worker_request_responses;
create policy "Workers can read own responses and customers can read request responses" on public.worker_request_responses
  for select to authenticated using (
    worker_id = (select auth.uid())
    or exists (
      select 1 from public.service_requests sr
      where sr.id = worker_request_responses.request_id
        and sr.customer_id = (select auth.uid())
    )
  );
drop policy if exists "Approved workers can respond to matching requests" on public.worker_request_responses;
create policy "Approved workers can respond to matching requests" on public.worker_request_responses
  for insert to authenticated with check (
    worker_id = (select auth.uid())
    and exists (
      select 1
      from public.worker_profiles wp
      join public.service_requests sr on true
      where wp.id = (select auth.uid())
        and wp.approval_status = 'approved'
        and sr.id = worker_request_responses.request_id
        and exists (
          select 1
          from unnest(string_to_array(coalesce(wp.area, ''), ',')) as worker_city(name)
          where lower(btrim(worker_city.name)) = lower(btrim(sr.city))
        )
        and (
          coalesce(cardinality(wp.skills), 0) = 0
          or exists (
            select 1 from unnest(wp.skills) as worker_skill(skill)
            where lower(btrim(worker_skill.skill)) = lower(btrim(sr.service))
          )
        )
    )
  );
drop policy if exists "Workers can update own matching responses" on public.worker_request_responses;
create policy "Workers can update own matching responses" on public.worker_request_responses
  for update to authenticated using (
    worker_id = (select auth.uid())
  ) with check (
    worker_id = (select auth.uid())
    and exists (
      select 1
      from public.worker_profiles wp
      join public.service_requests sr on true
      where wp.id = (select auth.uid())
        and wp.approval_status = 'approved'
        and sr.id = worker_request_responses.request_id
        and exists (
          select 1
          from unnest(string_to_array(coalesce(wp.area, ''), ',')) as worker_city(name)
          where lower(btrim(worker_city.name)) = lower(btrim(sr.city))
        )
        and (
          coalesce(cardinality(wp.skills), 0) = 0
          or exists (
            select 1 from unnest(wp.skills) as worker_skill(skill)
            where lower(btrim(worker_skill.skill)) = lower(btrim(sr.service))
          )
        )
    )
  );

-- Atomically assign an open request to one approved worker.
create or replace function public.accept_service_request(p_request_id uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_worker_id uuid := auth.uid();
begin
  if v_worker_id is null then
    raise exception 'You must be signed in to accept a request.';
  end if;

  update public.service_requests sr
  set status = 'accepted', accepted_by = v_worker_id
  where sr.id = p_request_id
    and sr.status = 'open'
    and exists (
      select 1 from public.worker_profiles wp
      where wp.id = v_worker_id
        and wp.approval_status = 'approved'
        and exists (
          select 1
          from unnest(string_to_array(coalesce(wp.area, ''), ',')) as worker_city(name)
          where lower(btrim(worker_city.name)) = lower(btrim(sr.city))
        )
        and (
          coalesce(cardinality(wp.skills), 0) = 0
          or exists (
            select 1 from unnest(wp.skills) as worker_skill(skill)
            where lower(btrim(worker_skill.skill)) = lower(btrim(sr.service))
          )
        )
    );

  if not found then
    raise exception 'This request is no longer open or is outside your approved work area.';
  end if;

  insert into public.worker_request_responses (request_id, worker_id, status, updated_at)
  values (p_request_id, v_worker_id, 'accepted', now())
  on conflict (request_id, worker_id) do update
    set status = 'accepted', offer_price = null, message = null, updated_at = now();
end;
$$;

revoke all on function public.accept_service_request(uuid) from public;
grant execute on function public.accept_service_request(uuid) to authenticated;

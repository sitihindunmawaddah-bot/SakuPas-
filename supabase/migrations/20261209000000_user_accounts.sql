create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 80),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_transactions (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  type text not null check (type in ('income', 'expense')),
  category text not null check (char_length(category) between 1 and 40),
  amount numeric(14, 2) not null check (amount > 0),
  transaction_date date not null,
  description text not null default '' check (char_length(description) <= 80),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.finance_budgets (
  user_id uuid not null references auth.users (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  category text not null check (char_length(category) between 1 and 40),
  amount numeric(14, 2) not null check (amount > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month, category)
);

create table if not exists public.finance_goals (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  name text not null check (char_length(name) between 1 and 50),
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0
    check (current_amount >= 0 and current_amount <= target_amount),
  deadline date,
  kind text not null check (kind in ('savings', 'emergency')),
  primary key (user_id, id)
);

create table if not exists public.finance_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(settings) = 'object'),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);

alter table public.finance_settings
  add column if not exists revision bigint not null default 0;

create index if not exists finance_transactions_user_date_idx
  on public.finance_transactions (user_id, transaction_date desc);
create index if not exists finance_budgets_user_month_idx
  on public.finance_budgets (user_id, month);

alter table public.profiles enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.finance_budgets enable row level security;
alter table public.finance_goals enable row level security;
alter table public.finance_settings enable row level security;

create or replace function public.is_verified_sakupas_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as auth_user
    where auth_user.id = (select auth.uid())
      and auth_user.email_confirmed_at is not null
  );
$$;

revoke all on function public.is_verified_sakupas_user() from public, anon;
grant execute on function public.is_verified_sakupas_user() to authenticated;

drop policy if exists "Users manage their own profile" on public.profiles;
create policy "Users manage their own profile"
  on public.profiles for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()))
  with check (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()));

drop policy if exists "Users manage their own transactions" on public.finance_transactions;
create policy "Users manage their own transactions"
  on public.finance_transactions for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()))
  with check (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()));

drop policy if exists "Users manage their own budgets" on public.finance_budgets;
create policy "Users manage their own budgets"
  on public.finance_budgets for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()))
  with check (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()));

drop policy if exists "Users manage their own goals" on public.finance_goals;
create policy "Users manage their own goals"
  on public.finance_goals for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()))
  with check (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()));

drop policy if exists "Users manage their own settings" on public.finance_settings;
create policy "Users manage their own settings"
  on public.finance_settings for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()))
  with check (user_id = (select auth.uid()) and (select public.is_verified_sakupas_user()));

revoke all on public.profiles, public.finance_transactions, public.finance_budgets,
  public.finance_goals, public.finance_settings from public, anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.finance_transactions,
  public.finance_budgets, public.finance_goals, public.finance_settings to authenticated;

create or replace function public.handle_new_sakupas_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, full_name)
  values (
    new.id,
    coalesce(
      nullif(left(trim(new.raw_user_meta_data ->> 'full_name'), 80), ''),
      'Pengguna SakuPas'
    )
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_sakupas_auth_user_created on auth.users;
create trigger on_sakupas_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_sakupas_user();

insert into public.profiles (user_id, full_name)
select
  users.id,
  coalesce(
    nullif(left(trim(users.raw_user_meta_data ->> 'full_name'), 80), ''),
    'Pengguna SakuPas'
  )
from auth.users as users
on conflict (user_id) do nothing;

create or replace function public.get_finance_data()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'transactions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', finance_row.id,
          'type', finance_row.type,
          'category', finance_row.category,
          'amount', finance_row.amount,
          'date', finance_row.transaction_date,
          'description', finance_row.description
        ) order by finance_row.transaction_date, finance_row.id
      )
      from public.finance_transactions as finance_row
      where finance_row.user_id = (select auth.uid())
    ), '[]'::jsonb),
    'budgets', coalesce((
      select jsonb_object_agg(grouped.month, grouped.categories)
      from (
        select
          budget.month,
          jsonb_object_agg(budget.category, budget.amount) as categories
        from public.finance_budgets as budget
        where budget.user_id = (select auth.uid())
        group by budget.month
      ) as grouped
    ), '{}'::jsonb),
    'goals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', goal.id,
          'name', goal.name,
          'targetAmount', goal.target_amount,
          'currentAmount', goal.current_amount,
          'deadline', coalesce(goal.deadline::text, ''),
          'kind', goal.kind
        ) order by goal.id
      )
      from public.finance_goals as goal
      where goal.user_id = (select auth.uid())
    ), '[]'::jsonb),
    'settings', coalesce((
      select settings.settings
      from public.finance_settings as settings
      where settings.user_id = (select auth.uid())
    ), '{}'::jsonb),
    'revision', coalesce((
      select settings.revision
      from public.finance_settings as settings
      where settings.user_id = (select auth.uid())
    ), 0)
  );
$$;

create or replace function public.sync_finance_data(
  p_transactions jsonb,
  p_budgets jsonb,
  p_goals jsonb,
  p_settings jsonb,
  p_expected_revision bigint
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  actual_revision bigint;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if jsonb_typeof(coalesce(p_transactions, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_budgets, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_goals, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_settings, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid finance data';
  end if;

  insert into public.finance_settings (user_id, settings, revision)
  values (current_user_id, '{}'::jsonb, 0)
  on conflict (user_id) do nothing;

  select settings.revision into actual_revision
  from public.finance_settings as settings
  where settings.user_id = current_user_id
  for update;

  if actual_revision <> coalesce(p_expected_revision, -1) then
    raise exception 'FINANCE_DATA_CONFLICT' using errcode = '40001';
  end if;

  delete from public.finance_transactions where user_id = current_user_id;
  delete from public.finance_budgets where user_id = current_user_id;
  delete from public.finance_goals where user_id = current_user_id;

  insert into public.finance_transactions (
    user_id, id, type, category, amount, transaction_date, description
  )
  select
    current_user_id, row_data.id, row_data.type, row_data.category,
    row_data.amount, row_data.transaction_date, coalesce(row_data.description, '')
  from jsonb_to_recordset(coalesce(p_transactions, '[]'::jsonb)) as row_data(
    id text, type text, category text, amount numeric,
    transaction_date date, description text
  );

  insert into public.finance_budgets (user_id, month, category, amount)
  select current_user_id, row_data.month, row_data.category, row_data.amount
  from jsonb_to_recordset(coalesce(p_budgets, '[]'::jsonb)) as row_data(
    month text, category text, amount numeric
  );

  insert into public.finance_goals (
    user_id, id, name, target_amount, current_amount, deadline, kind
  )
  select
    current_user_id, row_data.id, row_data.name, row_data.target_amount,
    coalesce(row_data.current_amount, 0), nullif(row_data.deadline, '')::date,
    row_data.kind
  from jsonb_to_recordset(coalesce(p_goals, '[]'::jsonb)) as row_data(
    id text, name text, target_amount numeric, current_amount numeric,
    deadline text, kind text
  );

  update public.finance_settings
  set settings = coalesce(p_settings, '{}'::jsonb),
      revision = actual_revision + 1,
      updated_at = now()
  where user_id = current_user_id;

  return actual_revision + 1;
end;
$$;

revoke all on function public.get_finance_data() from public, anon;
revoke all on function public.sync_finance_data(jsonb, jsonb, jsonb, jsonb, bigint) from public, anon;
grant execute on function public.get_finance_data() to authenticated;
grant execute on function public.sync_finance_data(jsonb, jsonb, jsonb, jsonb, bigint) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sakupas-avatars',
  'SakuPas profile photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users manage their own SakuPas avatars" on storage.objects;
create policy "Users manage their own SakuPas avatars"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'sakupas-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.is_verified_sakupas_user())
  )
  with check (
    bucket_id = 'sakupas-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.is_verified_sakupas_user())
  );

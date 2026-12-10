-- ============================================================================
--  STUDIO HQ — schéma Supabase complet (idempotent : peut être rejoué)
--  Supabase → SQL Editor → coller ce fichier → Run
-- ============================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Réglages du studio
-- ---------------------------------------------------------------------------
create table if not exists public.studio_settings (
  id          int primary key default 1 check (id = 1),
  studio_name text not null default 'Le Studio',
  currency    text not null default 'CHF',
  welcome_msg text not null default 'Bienvenue au studio !'
);
insert into public.studio_settings (id) values (1) on conflict do nothing;

-- Secrets : jeton du QR code mural + code d'invitation (jamais lisibles en direct)
create table if not exists public.studio_secrets (
  id          int primary key default 1 check (id = 1),
  qr_token    text not null default replace(gen_random_uuid()::text, '-', ''),
  invite_code text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
);
insert into public.studio_secrets (id) values (1) on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Profils (avatar, couleur, humeur, rôle)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id              uuid primary key references auth.users on delete cascade,
  display_name    text not null default 'Nouveau',
  avatar          text not null default '',  -- '' = initiales · 'img:<url>' = photo · 'gen:<style>:<graine>' = illustration
  color           text not null default '#ff6b6b',
  mood_emoji      text,
  mood_text       text,
  mood_updated_at timestamptz,
  role            text not null default 'member' check (role in ('member', 'admin', 'kiosk')),
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid();
$$;

-- Inscription libre : le 1er compte devient admin, les suivants sont membres
-- (un admin peut désactiver un compte dans Administration → Membres)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_first boolean;
begin
  select not exists (select 1 from profiles) into v_first;
  insert into profiles (id, display_name, avatar, color, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'avatar', ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'color', ''), '#ff6b6b'),
    case when v_first then 'admin' else 'member' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Un membre ne peut pas changer son propre rôle / statut actif
create or replace function public.protect_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.active is distinct from old.active)
     and not public.is_admin() then
    raise exception 'Seul un admin peut changer le rôle';
  end if;
  if new.mood_emoji is distinct from old.mood_emoji or new.mood_text is distinct from old.mood_text then
    new.mood_updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_role();

alter table public.profiles enable row level security;
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

alter table public.studio_settings enable row level security;
drop policy if exists settings_select on public.studio_settings;
create policy settings_select on public.studio_settings for select to authenticated using (true);
drop policy if exists settings_update on public.studio_settings;
create policy settings_update on public.studio_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

alter table public.studio_secrets enable row level security; -- aucune policy : accès via RPC

create or replace function public.get_invite_code() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is null then raise exception 'Non autorisé'; end if;
  return (select invite_code from studio_secrets where id = 1);
end $$;

create or replace function public.get_qr_token() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') not in ('admin', 'kiosk') then raise exception 'Réservé admin / écran'; end if;
  return (select qr_token from studio_secrets where id = 1);
end $$;

create or replace function public.rotate_secret(p_which text) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not public.is_admin() then raise exception 'Réservé admin'; end if;
  if p_which = 'qr' then
    update studio_secrets set qr_token = replace(gen_random_uuid()::text, '-', '') where id = 1 returning qr_token into v;
  elsif p_which = 'invite' then
    update studio_secrets set invite_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)) where id = 1 returning invite_code into v;
  else
    raise exception 'Secret inconnu';
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Badgeuse
-- ---------------------------------------------------------------------------
create table if not exists public.checkins (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references public.profiles on delete cascade,
  day            date not null default (now() at time zone 'Europe/Zurich')::date,
  checked_in_at  timestamptz not null default now(),
  checked_out_at timestamptz,
  method         text not null check (method in ('qr', 'app')),
  points         int not null default 0,
  bonuses        text[] not null default '{}'
);
create unique index if not exists checkins_one_open on public.checkins (user_id) where checked_out_at is null;
create index if not exists checkins_day on public.checkins (day);

alter table public.checkins enable row level security;
drop policy if exists checkins_select on public.checkins;
create policy checkins_select on public.checkins for select to authenticated using (true);
drop policy if exists checkins_admin on public.checkins;
create policy checkins_admin on public.checkins for delete to authenticated using (public.is_admin());

-- Ferme les sessions oubliées des jours précédents (max 8 h, jamais après minuit)
create or replace function public.close_stale_checkins() returns void
language sql security definer set search_path = public as $$
  update checkins
     set checked_out_at = least(checked_in_at + interval '8 hours',
                                ((day + 1)::timestamp at time zone 'Europe/Zurich'))
   where checked_out_at is null
     and day < (now() at time zone 'Europe/Zurich')::date;
$$;

-- Barème : QR = 10 pts, appli = 5 pts, premier arrivé du jour +5, avant 9h +3.
-- Seul le 1er badge de la journée rapporte des points.
create or replace function public.badge_in(p_token text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  v_method  text := 'app';
  v_local   timestamp := now() at time zone 'Europe/Zurich';
  v_day     date := (now() at time zone 'Europe/Zurich')::date;
  v_open    checkins;
  v_points  int := 0;
  v_bonuses text[] := '{}';
  v_role    text;
begin
  if v_uid is null then raise exception 'Non connecté'; end if;
  v_role := public.my_role();
  if v_role is null or v_role = 'kiosk' then raise exception 'Ce compte ne peut pas badger'; end if;

  if coalesce(p_token, '') <> '' then
    if not exists (select 1 from studio_secrets where qr_token = p_token) then
      raise exception 'QR code invalide (il a peut-être été régénéré)';
    end if;
    v_method := 'qr';
  end if;

  perform public.close_stale_checkins();
  perform pg_advisory_xact_lock(hashtext('badge_in'));

  select * into v_open from checkins where user_id = v_uid and checked_out_at is null;
  if found then
    -- Déjà là : un scan QR "certifie" une présence badgée depuis l'appli
    if v_method = 'qr' and v_open.method = 'app' then
      update checkins set method = 'qr',
             points = points + case when points > 0 then 5 else 0 end,
             bonuses = bonuses || array['QR certifié']
       where id = v_open.id;
      return json_build_object('status', 'upgraded', 'points', case when v_open.points > 0 then 5 else 0 end,
                               'bonuses', array['QR certifié'], 'method', 'qr');
    end if;
    return json_build_object('status', 'already', 'since', v_open.checked_in_at, 'method', v_open.method);
  end if;

  if not exists (select 1 from checkins where user_id = v_uid and day = v_day) then
    v_points := case when v_method = 'qr' then 10 else 5 end;
    if not exists (select 1 from checkins where day = v_day) then
      v_points := v_points + 5; v_bonuses := v_bonuses || array['Premier arrivé'];
    end if;
    if v_local::time < time '09:00' then
      v_points := v_points + 3; v_bonuses := v_bonuses || array['Avant 9h'];
    end if;
  end if;

  insert into checkins (user_id, day, method, points, bonuses)
  values (v_uid, v_day, v_method, v_points, v_bonuses);

  return json_build_object('status', 'in', 'points', v_points, 'bonuses', v_bonuses, 'method', v_method);
end $$;

create or replace function public.badge_out() returns json
language plpgsql security definer set search_path = public as $$
declare v_row checkins;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  update checkins set checked_out_at = now()
   where user_id = auth.uid() and checked_out_at is null
   returning * into v_row;
  if not found then return json_build_object('status', 'not_in'); end if;
  return json_build_object('status', 'out',
                           'minutes', floor(extract(epoch from (v_row.checked_out_at - v_row.checked_in_at)) / 60));
end $$;

-- Classement d'un mois (p_month = n'importe quel jour du mois)
create or replace function public.leaderboard(p_month date default current_date)
returns table (user_id uuid, points bigint, days bigint, minutes bigint, qr_days bigint, first_arrivals bigint)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(sum(c.points), 0)::bigint,
         count(distinct c.day)::bigint,
         coalesce(sum(floor(extract(epoch from (coalesce(c.checked_out_at, least(now(), c.checked_in_at + interval '8 hours')) - c.checked_in_at)) / 60)), 0)::bigint,
         count(distinct c.day) filter (where c.method = 'qr')::bigint,
         count(*) filter (where 'Premier arrivé' = any (c.bonuses))::bigint
    from profiles p
    left join checkins c
      on c.user_id = p.id
     and c.day >= date_trunc('month', p_month)::date
     and c.day < (date_trunc('month', p_month) + interval '1 month')::date
   where p.role <> 'kiosk' and p.active and auth.uid() is not null
   group by p.id
   order by 2 desc, 4 desc;
$$;

-- ---------------------------------------------------------------------------
-- Planning : qui vient quand
-- ---------------------------------------------------------------------------
create table if not exists public.presence_plans (
  user_id uuid not null references public.profiles on delete cascade,
  day     date not null,
  slot    text not null default 'journee' check (slot in ('journee', 'matin', 'aprem', 'soir')),
  note    text,
  primary key (user_id, day)
);
alter table public.presence_plans enable row level security;
drop policy if exists plans_select on public.presence_plans;
create policy plans_select on public.presence_plans for select to authenticated using (true);
drop policy if exists plans_write on public.presence_plans;
create policy plans_write on public.presence_plans for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Réservations : salles & matos (aucun chevauchement possible)
-- ---------------------------------------------------------------------------
create table if not exists public.resources (
  id     bigint generated always as identity primary key,
  name   text not null,
  kind   text not null default 'salle' check (kind in ('salle', 'matos')),
  emoji  text not null default '',
  color  text not null default '#7c5cff',
  active boolean not null default true
);
alter table public.resources enable row level security;
drop policy if exists resources_select on public.resources;
create policy resources_select on public.resources for select to authenticated using (true);
drop policy if exists resources_admin on public.resources;
create policy resources_admin on public.resources for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create table if not exists public.bookings (
  id          bigint generated always as identity primary key,
  resource_id bigint not null references public.resources on delete cascade,
  user_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  title       text,
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);
-- Sessions : artiste / client et type de créneau
alter table public.bookings add column if not exists artist text;
alter table public.bookings add column if not exists category text not null default 'session';
do $$ begin
  alter table public.bookings add constraint bookings_category_check
    check (category in ('session', 'reunion', 'shooting', 'autre'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.bookings add constraint bookings_no_overlap
    exclude using gist (resource_id with =, tstzrange(starts_at, ends_at) with &&);
exception when duplicate_object or duplicate_table then null; end $$;

alter table public.bookings enable row level security;
drop policy if exists bookings_select on public.bookings;
create policy bookings_select on public.bookings for select to authenticated using (true);
drop policy if exists bookings_insert on public.bookings;
create policy bookings_insert on public.bookings for insert to authenticated with check (user_id = auth.uid());
drop policy if exists bookings_modify on public.bookings;
create policy bookings_modify on public.bookings for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
drop policy if exists bookings_delete on public.bookings;
create policy bookings_delete on public.bookings for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------------
-- Dépenses partagées (façon Tricount)
--   kind = 'expense'  : une dépense, payée par paid_by, répartie entre les participants
--   kind = 'transfer' : un remboursement de paid_by vers l'unique participant
--   Solde d'une personne = ce qu'elle a payé − sa part de tout
-- ---------------------------------------------------------------------------
create table if not exists public.expenses (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'expense' check (kind in ('expense', 'transfer')),
  title        text not null,
  amount_cents int not null check (amount_cents > 0),
  paid_by      uuid not null references public.profiles,
  spent_on     date not null default current_date,
  category     text not null default 'autre',
  note         text,
  receipt_path text,
  split_mode   text not null default 'equal' check (split_mode in ('equal', 'shares', 'amounts')),
  recurring_id uuid,
  created_by   uuid references public.profiles default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists expenses_spent_on on public.expenses (spent_on desc);
create unique index if not exists expenses_recurring_once on public.expenses (recurring_id, spent_on)
  where recurring_id is not null;

create table if not exists public.expense_shares (
  expense_id   uuid not null references public.expenses on delete cascade,
  user_id      uuid not null references public.profiles,
  weight       numeric not null default 1 check (weight >= 0),
  amount_cents int not null check (amount_cents >= 0),
  primary key (expense_id, user_id)
);
create index if not exists expense_shares_user on public.expense_shares (user_id);

alter table public.expenses enable row level security;
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated using (true);
drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses for delete to authenticated
  using (created_by = auth.uid() or paid_by = auth.uid() or public.is_admin());

alter table public.expense_shares enable row level security;
drop policy if exists shares_select on public.expense_shares;
create policy shares_select on public.expense_shares for select to authenticated using (true);

-- Création / modification d'une dépense : la répartition est calculée côté serveur,
-- au centime près (les centimes restants sont distribués un par un).
-- p = { id?, kind?, title, amount_cents, paid_by, spent_on?, category?, note?, receipt_path?,
--       split_mode, recurring_id?, participants: [{ user_id, weight?, amount_cents? }] }
create or replace function public.save_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_amount int  := (p ->> 'amount_cents')::int;
  v_mode   text := coalesce(nullif(p ->> 'split_mode', ''), 'equal');
  v_kind   text := coalesce(nullif(p ->> 'kind', ''), 'expense');
  v_parts  jsonb := coalesce(p -> 'participants', '[]'::jsonb);
  v_total  numeric;
  v_sum    int;
  v_rest   int;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Montant invalide'; end if;
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception 'Titre obligatoire'; end if;
  if jsonb_array_length(v_parts) = 0 then raise exception 'Il faut au moins un participant'; end if;
  if v_kind = 'transfer' then
    v_mode := 'amounts';
    if jsonb_array_length(v_parts) <> 1 then raise exception 'Un remboursement a un seul destinataire'; end if;
    v_parts := jsonb_build_array(jsonb_build_object('user_id', v_parts -> 0 ->> 'user_id', 'amount_cents', v_amount));
    if (v_parts -> 0 ->> 'user_id') = (p ->> 'paid_by') then raise exception 'On ne se rembourse pas soi-même'; end if;
  end if;

  if v_id is not null then
    if not exists (select 1 from expenses where id = v_id
                   and (created_by = auth.uid() or paid_by = auth.uid() or public.is_admin())) then
      raise exception 'Tu ne peux pas modifier cette dépense';
    end if;
    update expenses set
      kind = v_kind, title = trim(p ->> 'title'), amount_cents = v_amount,
      paid_by = (p ->> 'paid_by')::uuid,
      spent_on = coalesce(nullif(p ->> 'spent_on', '')::date, spent_on),
      category = coalesce(nullif(p ->> 'category', ''), category),
      note = nullif(trim(coalesce(p ->> 'note', '')), ''),
      receipt_path = case when p ? 'receipt_path' then nullif(p ->> 'receipt_path', '') else receipt_path end,
      split_mode = v_mode, updated_at = now()
    where id = v_id;
    delete from expense_shares where expense_id = v_id;
  else
    insert into expenses (kind, title, amount_cents, paid_by, spent_on, category, note, receipt_path, split_mode, recurring_id)
    values (v_kind, trim(p ->> 'title'), v_amount, (p ->> 'paid_by')::uuid,
            coalesce(nullif(p ->> 'spent_on', '')::date, (now() at time zone 'Europe/Zurich')::date),
            coalesce(nullif(p ->> 'category', ''), case when v_kind = 'transfer' then 'remboursement' else 'autre' end),
            nullif(trim(coalesce(p ->> 'note', '')), ''), nullif(p ->> 'receipt_path', ''), v_mode,
            nullif(p ->> 'recurring_id', '')::uuid)
    returning id into v_id;
  end if;

  if v_mode = 'amounts' then
    insert into expense_shares (expense_id, user_id, weight, amount_cents)
    select v_id, (e ->> 'user_id')::uuid, 1, coalesce((e ->> 'amount_cents')::int, 0)
      from jsonb_array_elements(v_parts) e
     where coalesce((e ->> 'amount_cents')::int, 0) > 0;
    select coalesce(sum(amount_cents), 0) into v_sum from expense_shares where expense_id = v_id;
    if v_sum <> v_amount then
      raise exception 'La somme des parts (% cts) ne correspond pas au montant (% cts)', v_sum, v_amount;
    end if;
  else
    select sum(case when v_mode = 'shares' then coalesce((e ->> 'weight')::numeric, 1) else 1 end)
      into v_total from jsonb_array_elements(v_parts) e;
    if coalesce(v_total, 0) <= 0 then raise exception 'Parts invalides'; end if;

    insert into expense_shares (expense_id, user_id, weight, amount_cents)
    select v_id, x.uid, x.w, floor(v_amount * x.w / v_total)::int
      from (select (e ->> 'user_id')::uuid as uid,
                   case when v_mode = 'shares' then coalesce((e ->> 'weight')::numeric, 1) else 1 end as w
              from jsonb_array_elements(v_parts) e) x
     where x.w > 0;

    select v_amount - coalesce(sum(amount_cents), 0) into v_rest from expense_shares where expense_id = v_id;
    update expense_shares s set amount_cents = amount_cents + 1
     where s.expense_id = v_id
       and s.user_id in (select user_id from expense_shares where expense_id = v_id
                          order by weight desc, user_id limit v_rest);
  end if;

  return v_id;
end $$;

-- Soldes de chacun (positif = on lui doit de l'argent)
create or replace view public.balances with (security_invoker = true) as
select p.id as user_id,
       coalesce((select sum(e.amount_cents) from public.expenses e where e.paid_by = p.id), 0)::bigint as paid_cents,
       coalesce((select sum(s.amount_cents) from public.expense_shares s where s.user_id = p.id), 0)::bigint as owed_cents,
       (coalesce((select sum(e.amount_cents) from public.expenses e where e.paid_by = p.id), 0)
        - coalesce((select sum(s.amount_cents) from public.expense_shares s where s.user_id = p.id), 0))::bigint as balance_cents
  from public.profiles p
 where p.role <> 'kiosk';

-- Dépenses récurrentes (loyer, internet, abonnements…) — générées automatiquement
create table if not exists public.recurring_expenses (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  amount_cents int not null check (amount_cents > 0),
  paid_by      uuid not null references public.profiles,
  category     text not null default 'loyer',
  split_mode   text not null default 'equal' check (split_mode in ('equal', 'shares', 'amounts')),
  participants jsonb not null,
  day_of_month int not null default 1 check (day_of_month between 1 and 28),
  next_date    date not null,
  active       boolean not null default true,
  created_by   uuid references public.profiles default auth.uid(),
  created_at   timestamptz not null default now()
);
alter table public.recurring_expenses enable row level security;
drop policy if exists recurring_select on public.recurring_expenses;
create policy recurring_select on public.recurring_expenses for select to authenticated using (true);
drop policy if exists recurring_write on public.recurring_expenses;
create policy recurring_write on public.recurring_expenses for all to authenticated
  using (created_by = auth.uid() or paid_by = auth.uid() or public.is_admin())
  with check (auth.uid() is not null);

-- Crée les dépenses récurrentes échues (appelée à l'ouverture de l'appli, idempotente)
create or replace function public.generate_recurring() returns int
language plpgsql security definer set search_path = public as $$
declare
  r     recurring_expenses;
  v_n   int := 0;
  today date := (now() at time zone 'Europe/Zurich')::date;
begin
  if auth.uid() is null then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('generate_recurring'));
  for r in select * from recurring_expenses where active and next_date <= today for update loop
    while r.next_date <= today loop
      if not exists (select 1 from expenses where recurring_id = r.id and spent_on = r.next_date) then
        perform public.save_expense(jsonb_build_object(
          'title', r.title, 'amount_cents', r.amount_cents, 'paid_by', r.paid_by,
          'spent_on', r.next_date, 'category', r.category, 'split_mode', r.split_mode,
          'participants', r.participants, 'recurring_id', r.id, 'note', 'Dépense récurrente'));
        v_n := v_n + 1;
      end if;
      r.next_date := (r.next_date + interval '1 month')::date;
    end loop;
    update recurring_expenses set next_date = r.next_date where id = r.id;
  end loop;
  return v_n;
end $$;

-- Liste de courses du studio
create table if not exists public.shopping_items (
  id         bigint generated always as identity primary key,
  label      text not null,
  qty        text,
  added_by   uuid references public.profiles default auth.uid(),
  done_by    uuid references public.profiles,
  done_at    timestamptz,
  created_at timestamptz not null default now()
);
alter table public.shopping_items enable row level security;
drop policy if exists shopping_all on public.shopping_items;
create policy shopping_all on public.shopping_items for all to authenticated using (true) with check (true);

-- ---------------------------------------------------------------------------
-- Stockage des tickets / factures (photos)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false)
on conflict (id) do nothing;
drop policy if exists receipts_read on storage.objects;
create policy receipts_read on storage.objects for select to authenticated using (bucket_id = 'receipts');
drop policy if exists receipts_insert on storage.objects;
create policy receipts_insert on storage.objects for insert to authenticated with check (bucket_id = 'receipts');
drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and owner = auth.uid());

-- Photos de profil (bucket public, chacun n'écrit que dans son dossier <uid>/)
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do nothing;
drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists avatars_insert on storage.objects;
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_update on storage.objects;
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_delete on storage.objects;
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- Bot WhatsApp
--   Chaque membre lie son compte WhatsApp avec un code à usage unique
--   (Profil → Lier WhatsApp), puis le bot agit en son nom via bot_exec().
--   Les fonctions bot_* ne sont exécutables qu'avec la clé service_role (serveur du bot).
-- ---------------------------------------------------------------------------
create table if not exists public.whatsapp_links (
  jid        text primary key,  -- identifiant WhatsApp (numéro ou identifiant anonyme « LID »)
  user_id    uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.whatsapp_links enable row level security;
drop policy if exists wa_links_select on public.whatsapp_links;
create policy wa_links_select on public.whatsapp_links for select to authenticated using (user_id = auth.uid());
drop policy if exists wa_links_delete on public.whatsapp_links;
create policy wa_links_delete on public.whatsapp_links for delete to authenticated using (user_id = auth.uid());

create table if not exists public.whatsapp_link_codes (
  code       text primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  expires_at timestamptz not null
);
alter table public.whatsapp_link_codes enable row level security; -- aucune policy : accès via RPC

create or replace function public.create_whatsapp_link_code() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  delete from whatsapp_link_codes where user_id = auth.uid() or expires_at < now();
  loop
    v_code := lpad(floor(random() * 1000000)::int::text, 6, '0');
    insert into whatsapp_link_codes (code, user_id, expires_at)
    values (v_code, auth.uid(), now() + interval '15 minutes')
    on conflict do nothing;
    exit when found;
  end loop;
  return v_code;
end $$;

create or replace function public.bot_link_whatsapp(p_jids text[], p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_uid uuid;
begin
  select user_id into v_uid from whatsapp_link_codes where code = trim(p_code) and expires_at > now();
  if v_uid is null then raise exception 'Code invalide ou expiré'; end if;
  insert into whatsapp_links (jid, user_id)
  select distinct j, v_uid from unnest(p_jids) j where coalesce(j, '') <> ''
  on conflict (jid) do update set user_id = excluded.user_id;
  delete from whatsapp_link_codes where code = trim(p_code);
  return (select json_build_object('user_id', id, 'display_name', display_name) from profiles where id = v_uid);
end $$;

-- Exécute une action au nom d'un membre : les règles habituelles s'appliquent
-- (auth.uid() = ce membre pendant l'appel).
create or replace function public.bot_exec(p_user uuid, p_action text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_res jsonb;
  v_id  bigint;
begin
  if not exists (select 1 from profiles where id = p_user and active and role <> 'kiosk') then
    raise exception 'Membre inconnu ou désactivé';
  end if;
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('studio.via', 'whatsapp', true); -- déjà confirmé dans la discussion : pas d'annonce en double

  case p_action
    when 'badge_in' then
      v_res := to_jsonb(public.badge_in(null));
    when 'badge_out' then
      v_res := to_jsonb(public.badge_out());
    when 'booking_create' then
      insert into bookings (resource_id, user_id, starts_at, ends_at, title, artist, category)
      values ((p_args ->> 'resource_id')::bigint, p_user, (p_args ->> 'starts_at')::timestamptz,
              (p_args ->> 'ends_at')::timestamptz, nullif(trim(coalesce(p_args ->> 'title', '')), ''),
              nullif(trim(coalesce(p_args ->> 'artist', '')), ''), coalesce(nullif(p_args ->> 'category', ''), 'session'))
      returning id into v_id;
      v_res := jsonb_build_object('booking_id', v_id);
    when 'booking_update' then
      update bookings set
        starts_at = coalesce((p_args ->> 'starts_at')::timestamptz, starts_at),
        ends_at   = coalesce((p_args ->> 'ends_at')::timestamptz, ends_at),
        artist    = case when p_args ? 'artist' then nullif(trim(coalesce(p_args ->> 'artist', '')), '') else artist end,
        title     = case when p_args ? 'title' then nullif(trim(coalesce(p_args ->> 'title', '')), '') else title end,
        category  = coalesce(nullif(p_args ->> 'category', ''), category)
       where id = (p_args ->> 'booking_id')::bigint and (user_id = p_user or public.is_admin())
      returning id into v_id;
      if v_id is null then raise exception 'Session introuvable ou appartenant à quelqu''un d''autre'; end if;
      v_res := jsonb_build_object('updated', v_id);
    when 'booking_cancel' then
      delete from bookings where id = (p_args ->> 'booking_id')::bigint and (user_id = p_user or public.is_admin())
      returning id into v_id;
      if v_id is null then raise exception 'Réservation introuvable ou appartenant à quelqu''un d''autre'; end if;
      v_res := jsonb_build_object('cancelled', v_id);
    when 'expense_save' then
      v_res := jsonb_build_object('expense_id', public.save_expense(p_args));
    when 'expense_delete' then
      delete from expenses
       where id = (p_args ->> 'expense_id')::uuid
         and (created_by = p_user or paid_by = p_user or public.is_admin())
      returning 1 into v_id;
      if v_id is null then raise exception 'Dépense introuvable, ou tu n''es ni son auteur ni celui qui a payé'; end if;
      v_res := jsonb_build_object('deleted', true);
    when 'plan_set' then
      if coalesce(p_args ->> 'slot', '') = '' then
        delete from presence_plans where user_id = p_user and day = (p_args ->> 'day')::date;
      else
        insert into presence_plans (user_id, day, slot) values (p_user, (p_args ->> 'day')::date, p_args ->> 'slot')
        on conflict (user_id, day) do update set slot = excluded.slot;
      end if;
      v_res := jsonb_build_object('ok', true);
    when 'shopping_add' then
      insert into shopping_items (label, added_by) values (trim(p_args ->> 'label'), p_user) returning id into v_id;
      v_res := jsonb_build_object('item_id', v_id);
    when 'shopping_done' then
      update shopping_items set done_at = now(), done_by = p_user
       where id = (p_args ->> 'item_id')::bigint and done_at is null returning id into v_id;
      if v_id is null then raise exception 'Article introuvable ou déjà acheté'; end if;
      v_res := jsonb_build_object('ok', true);
    else
      raise exception 'Action inconnue : %', p_action;
  end case;
  return v_res;
end $$;

revoke execute on function public.bot_link_whatsapp(text[], text) from public, anon, authenticated;
revoke execute on function public.bot_exec(uuid, text, jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.bot_link_whatsapp(text[], text) to service_role;
    grant execute on function public.bot_exec(uuid, text, jsonb) to service_role;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Annonces WhatsApp : chaque événement (session, dépense…) fait depuis le site est mis
-- dans une file d'attente que le bot publie dans le groupe du studio.
-- ---------------------------------------------------------------------------
alter table public.studio_settings add column if not exists whatsapp_group text;  -- groupe où le bot publie

create table if not exists public.bot_outbox (
  id         bigint generated always as identity primary key,
  kind       text not null,
  payload    jsonb not null,
  actor      uuid,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists bot_outbox_pending on public.bot_outbox (id) where sent_at is null;
alter table public.bot_outbox enable row level security; -- aucune policy : lu uniquement par le bot (service_role)

create or replace function public.queue_bot_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_kind    text;
  v_payload jsonb;
begin
  if coalesce(current_setting('studio.via', true), '') = 'whatsapp' then return null; end if;

  if tg_table_name = 'bookings' then
    if tg_op = 'INSERT' then
      v_kind := 'booking_created'; v_payload := to_jsonb(new);
    elsif tg_op = 'UPDATE' then
      if new.starts_at = old.starts_at and new.ends_at = old.ends_at
         and new.artist is not distinct from old.artist and new.category = old.category then
        return null;
      end if;
      v_kind := 'booking_updated'; v_payload := jsonb_build_object('new', to_jsonb(new), 'old', to_jsonb(old));
    else
      v_kind := 'booking_deleted'; v_payload := to_jsonb(old);
    end if;
  elsif tg_table_name = 'expenses' then
    if tg_op = 'INSERT' then
      v_kind := case when new.kind = 'transfer' then 'transfer_created'
                     when new.recurring_id is not null then 'recurring_created'
                     else 'expense_created' end;
      v_payload := to_jsonb(new);
    elsif tg_op = 'UPDATE' then
      if new.amount_cents = old.amount_cents and new.title = old.title and new.paid_by = old.paid_by then
        return null;
      end if;
      v_kind := 'expense_updated'; v_payload := jsonb_build_object('new', to_jsonb(new), 'old', to_jsonb(old));
    else
      v_kind := case when old.kind = 'transfer' then 'transfer_deleted' else 'expense_deleted' end;
      v_payload := to_jsonb(old);
    end if;
  else
    return null;
  end if;

  insert into bot_outbox (kind, payload, actor) values (v_kind, v_payload, auth.uid());
  return null;
end $$;

drop trigger if exists bookings_bot_event on public.bookings;
create trigger bookings_bot_event after insert or update or delete on public.bookings
  for each row execute function public.queue_bot_event();
drop trigger if exists expenses_bot_event on public.expenses;
create trigger expenses_bot_event after insert or update or delete on public.expenses
  for each row execute function public.queue_bot_event();
revoke execute on function public.queue_bot_event() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Droits d'exécution : fonctions de l'appli réservées aux membres connectés,
-- fonctions internes (triggers, maintenance) inaccessibles depuis l'API.
-- ---------------------------------------------------------------------------
revoke execute on function public.badge_in(text), public.badge_out(), public.create_whatsapp_link_code(),
  public.generate_recurring(), public.get_invite_code(), public.get_qr_token(), public.is_admin(),
  public.leaderboard(date), public.my_role(), public.rotate_secret(text), public.save_expense(jsonb)
  from public, anon;
grant execute on function public.badge_in(text), public.badge_out(), public.create_whatsapp_link_code(),
  public.generate_recurring(), public.get_invite_code(), public.get_qr_token(), public.is_admin(),
  public.leaderboard(date), public.my_role(), public.rotate_secret(text), public.save_expense(jsonb)
  to authenticated;
revoke execute on function public.handle_new_user(), public.protect_profile_role(), public.close_stale_checkins()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Temps réel
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles', 'checkins', 'presence_plans', 'bookings', 'expenses', 'shopping_items'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Exemples de ressources (à adapter dans l'onglet Admin)
insert into public.resources (name, kind, color)
select * from (values ('Studio', 'salle', '#4f46e5')) v(name, kind, color)
where not exists (select 1 from public.resources);

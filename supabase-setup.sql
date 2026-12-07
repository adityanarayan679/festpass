-- =====================================================================
-- FestPass database setup. Run ONCE in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to re-run.
--
-- Security model:
--   * The public (anon) can NOT read or write the registrations table directly.
--   * The public can only call 3 functions: register_pass, get_pass, seats_taken.
--   * Only users listed in the `admins` table can read/update registrations or check people in.
-- =====================================================================

-- ---------- tables ----------
create table if not exists public.events (
  id        text primary key,
  title     text not null,
  price     int  not null check (price > 0),
  capacity  int  not null check (capacity > 0)
);

insert into public.events (id, title, price, capacity) values
  ('evt-codesprint', 'CodeSprint DSA Arena',          100, 150),
  ('evt-webcraft',   'WebCraft UI/UX Buildathon',     100, 120),
  ('evt-aijam',      'AI & ML Model Jam',             100, 140),
  ('evt-ctf',        'CyberShield CTF',               100, 100),
  ('evt-debugwars',  'Debug Wars & System Quiz',      100, 200)
on conflict (id) do nothing;

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.registrations (
  id            uuid primary key default gen_random_uuid(),
  ticket_code   text not null unique,
  name          text not null check (char_length(name) between 2 and 80),
  email         text not null check (char_length(email) <= 120),
  roll_no       text not null check (char_length(roll_no) between 2 and 30),
  events        text[] not null check (array_length(events, 1) between 1 and 5),
  amount        int  not null check (amount > 0),
  utr           text,                     -- optional: attendees may add it to speed up checking
  status        text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  checked_in    boolean not null default false,
  checked_in_at timestamptz,
  verified_at   timestamptz,
  created_at    timestamptz not null default now()
);

-- older installs: make the UTR optional
alter table public.registrations alter column utr drop not null;

-- one transaction id can only be used once (many rows may have no UTR)
create unique index if not exists registrations_utr_key on public.registrations (utr);

-- ---------- lock the tables down ----------
alter table public.events        enable row level security;
alter table public.admins        enable row level security;
alter table public.registrations enable row level security;

revoke all on public.registrations from anon, authenticated;
revoke all on public.admins        from anon, authenticated;
revoke all on public.events        from anon, authenticated;
grant select on public.events to anon, authenticated;
grant select, update on public.registrations to authenticated;   -- still limited to admins by the policies below

-- helper: is the logged-in user an admin?
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

drop policy if exists "anyone can read events"      on public.events;
drop policy if exists "admins can read registrations"   on public.registrations;
drop policy if exists "admins can update registrations" on public.registrations;

create policy "anyone can read events" on public.events
  for select to anon, authenticated using (true);

create policy "admins can read registrations" on public.registrations
  for select to authenticated using (public.is_admin());

create policy "admins can update registrations" on public.registrations
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- public function: submit a registration ----------
create or replace function public.register_pass(
  p_name text, p_email text, p_roll text, p_events text[], p_utr text
) returns json language plpgsql security definer set search_path = public as $$
declare
  v_utr    text := nullif(upper(trim(coalesce(p_utr, ''))), '');
  v_name   text := trim(coalesce(p_name, ''));
  v_email  text := lower(trim(coalesce(p_email, '')));
  v_roll   text := upper(trim(coalesce(p_roll, '')));
  v_events text[];
  v_amount int;
  v_code   text;
  v_h      text;
  v_con    text;
  v_ev     text;
begin
  if v_utr is not null and v_utr !~ '^[0-9]{12}$' then raise exception 'bad_utr'; end if;
  if char_length(v_name) not between 2 and 80
     or char_length(v_roll) not between 2 and 30
     or char_length(v_email) > 120
     or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'bad_input';
  end if;

  select array_agg(distinct x) into v_events from unnest(coalesce(p_events, '{}')) as x;
  if v_events is null
     or (select count(*) from public.events where id = any (v_events)) <> array_length(v_events, 1) then
    raise exception 'bad_events';
  end if;

  perform pg_advisory_xact_lock(727);   -- one registration at a time, so seat counts stay exact

  foreach v_ev in array v_events loop
    if (select count(*) from public.registrations r
         where r.status <> 'rejected' and v_ev = any (r.events))
       >= (select capacity from public.events where id = v_ev) then
      raise exception 'sold_out';
    end if;
  end loop;

  select sum(price) into v_amount from public.events where id = any (v_events);

  loop
    v_h    := upper(replace(gen_random_uuid()::text, '-', ''));
    v_code := 'FP-' || substr(v_h, 1, 4) || '-' || substr(v_h, 5, 4) || '-' || substr(v_h, 9, 4);
    begin
      insert into public.registrations (ticket_code, name, email, roll_no, events, amount, utr)
      values (v_code, v_name, v_email, v_roll, v_events, v_amount, v_utr);
      exit;
    exception when unique_violation then
      get stacked diagnostics v_con = constraint_name;
      if v_con = 'registrations_utr_key' then raise exception 'utr_taken'; end if;
      -- otherwise the ticket code collided: loop and generate a new one
    end;
  end loop;

  return json_build_object('ticket_code', v_code, 'amount', v_amount);
end $$;

-- ---------- public function: look up one ticket by its secret code ----------
create or replace function public.get_pass(p_code text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'ticket_code', r.ticket_code, 'name', r.name, 'roll_no', r.roll_no, 'events', r.events,
    'amount', r.amount, 'status', r.status, 'checked_in', r.checked_in, 'checked_in_at', r.checked_in_at)
  from public.registrations r
  where r.ticket_code = upper(trim(coalesce(p_code, '')));
$$;

-- ---------- public function: how many seats are taken per event ----------
create or replace function public.seats_taken()
returns table (event_id text, taken int) language sql stable security definer set search_path = public as $$
  select e.id, count(r.id)::int
  from public.events e
  left join public.registrations r on r.status <> 'rejected' and e.id = any (r.events)
  group by e.id;
$$;

-- ---------- admin-only function: check someone in (atomic, so no double entry) ----------
-- With p_confirm_payment = true, a still-pending ticket is marked paid first. That is what the
-- gate volunteer does after seeing the money arrive in the organiser's UPI app.
drop function if exists public.check_in_ticket(text);

create or replace function public.check_in_ticket(p_code text, p_confirm_payment boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  r public.registrations;
  v_confirmed int := 0;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;

  if p_confirm_payment then
    update public.registrations set status = 'paid', verified_at = now()
     where ticket_code = v_code and status = 'pending';
    get diagnostics v_confirmed = row_count;
  end if;

  update public.registrations
     set checked_in = true, checked_in_at = now()
   where ticket_code = v_code and status = 'paid' and checked_in = false
  returning * into r;

  if found then
    return json_build_object('result', 'ok', 'name', r.name, 'roll_no', r.roll_no, 'events', r.events,
                             'ticket_code', r.ticket_code, 'amount', r.amount, 'confirmed_now', v_confirmed > 0);
  end if;

  select * into r from public.registrations where ticket_code = v_code;
  if not found then return json_build_object('result', 'notfound'); end if;

  return json_build_object(
    'result', case when r.status = 'pending' then 'pending'
                   when r.status = 'rejected' then 'rejected'
                   else 'already' end,
    'name', r.name, 'roll_no', r.roll_no, 'events', r.events, 'amount', r.amount,
    'ticket_code', r.ticket_code, 'checked_in_at', r.checked_in_at);
end $$;

-- ---------- who may call what ----------
revoke execute on function public.register_pass(text, text, text, text[], text) from public;
revoke execute on function public.get_pass(text)      from public;
revoke execute on function public.seats_taken()       from public;
revoke execute on function public.check_in_ticket(text, boolean) from public;
revoke execute on function public.is_admin()          from public;

grant execute on function public.register_pass(text, text, text, text[], text) to anon, authenticated;
grant execute on function public.get_pass(text)        to anon, authenticated;
grant execute on function public.seats_taken()         to anon, authenticated;
grant execute on function public.check_in_ticket(text, boolean) to authenticated;
grant execute on function public.is_admin()            to authenticated;

-- ---------- AFTER you create your admin user in Supabase (Authentication -> Users), run this,
-- ---------- replacing the email with the one you used:
-- insert into public.admins (user_id) select id from auth.users where email = 'you@example.com';

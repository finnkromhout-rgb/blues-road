-- Blues Road: tabellen voor het leaderboard en aanmoedigingen.
-- Plak dit in Supabase → SQL Editor → New query, en klik op Run.

create table if not exists players (
  id          text primary key,
  name        text not null,
  token_hash  text,
  stats       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists subs (
  endpoint    text primary key,
  player      text not null references players(id) on delete cascade,
  sub         jsonb not null,
  created_at  timestamptz not null default now()
);

create table if not exists nudges (
  id          bigserial primary key,
  from_player text not null references players(id) on delete cascade,
  to_player   text not null references players(id) on delete cascade,
  msg         text not null,
  day         date not null,
  created_at  timestamptz not null default now()
);

create table if not exists sent (
  key         text primary key,
  created_at  timestamptz not null default now()
);

-- Beveiliging: niemand mag rechtstreeks in de tabellen. Alleen de functie "api" (met de geheime sleutel) mag erbij.
alter table players enable row level security;
alter table subs    enable row level security;
alter table nudges  enable row level security;
alter table sent    enable row level security;

revoke all on players, subs, nudges, sent from anon, authenticated;
grant usage on schema public to service_role;
grant all on players, subs, nudges, sent to service_role;
grant usage, select on sequence nudges_id_seq to service_role;

insert into players (id, name) values
  ('finn',  'Finn'),
  ('jozef', 'Jozef de tweede')
on conflict (id) do nothing;

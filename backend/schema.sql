-- Supabase SQL Editor에 그대로 붙여 넣고 실행하세요.
create table if not exists events (
  id text primary key, title text not null, date text, days text not null default '',
  start_at text not null, end_at text not null, place text not null default '',
  prep integer not null default 10
);
create table if not exists goals (
  id text primary key, title text not null, category text not null,
  priority integer not null default 2, difficulty integer not null default 2,
  places text not null default '', due text, source text not null default 'rule',
  created_at text not null
);
create table if not exists steps (
  id text primary key, goal_id text not null references goals(id) on delete cascade,
  position integer not null, title text not null, minutes integer not null,
  mobile integer not null default 0, energy integer not null default 2, done integer not null default 0,
  done_on text
);
create table if not exists records (
  id text primary key, title text not null, category text not null, step_id text,
  planned integer not null, actual integer not null, completed integer not null,
  rating integer, started_at text not null
);
create table if not exists settings (
  id text primary key, name text not null default '', day_end text not null default '23:00',
  tone text not null default '', quota integer not null default 3
);
-- 하루 할당량을 채운 날. id는 날짜(2026-12-28)
create table if not exists stamps (
  id text primary key, count integer not null, quota integer not null
);
-- 퍼즐을 완성하면 나에게 줄 선물. id는 몇 번째 퍼즐인지(1, 2, ...)
create table if not exists rewards (
  id text primary key, title text not null, claimed integer not null default 0, claimed_on text
);
-- 서버의 secret(service_role) 키로만 접근하도록 외부 접근을 모두 막습니다.
alter table events enable row level security;
alter table goals enable row level security;
alter table steps enable row level security;
alter table records enable row level security;
alter table settings enable row level security;
alter table stamps enable row level security;
alter table rewards enable row level security;
-- 예전 버전의 표가 이미 있을 때 새 항목을 더합니다.
alter table goals add column if not exists difficulty integer not null default 2;
alter table goals add column if not exists places text not null default '';
alter table steps add column if not exists done_on text;
alter table settings add column if not exists tone text not null default '';
alter table settings add column if not exists quota integer not null default 3;

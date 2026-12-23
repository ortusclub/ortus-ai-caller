-- Ortus AI Caller schema. Idempotent: safe to re-run (npm run db:migrate).

create extension if not exists pgcrypto;

create table if not exists campaigns (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  event_name       text not null,
  event_venue      text not null default '',
  event_city       text not null default '',
  event_date       date not null,
  event_format     text not null default '',
  gd_name          text not null,
  gd_email         text not null,
  target_audience  text not null default '',
  event_context    text not null default '',
  created_by       text not null,
  created_at       timestamptz not null default now(),

  -- draft | running | paused | completed | stopped
  status           text not null default 'draft',
  status_note      text not null default '',
  round            int  not null default 0,

  -- launch settings (set when calling starts)
  assistant_id     text,
  assistant_name   text,
  timezone         text,
  concurrency      int  not null default 1,
  sms_enabled      boolean not null default true,
  sms_template     text not null default '',
  calls_this_run   int  not null default 0,
  started_at       timestamptz,
  started_by       text,

  -- short lease so only one dispatcher places calls for a campaign at a time
  dispatch_lock    timestamptz
);

create table if not exists leads (
  id                   uuid primary key default gen_random_uuid(),
  campaign_id          uuid not null references campaigns(id) on delete cascade,
  position             int  not null,
  first_name           text not null default '',
  phone                text not null,
  email                text not null default '',

  -- Pending | Queued | Calling... | Voicemail | No Answer | Spoke to Human | AI Gatekeeper
  -- | Number Failed | Hung Up (≤30s) | Cancelled | Error | Skipped
  status               text not null default 'Pending',
  status_detail        text not null default '',
  call_id              text,
  call_attempt         int  not null default 0,
  voicemail_left_count int  not null default 0,
  started_at           timestamptz,
  ended_at             timestamptz,
  ended_reason         text,
  summary              text not null default '',
  transcript           text not null default '',
  recording_url        text not null default '',
  cost                 numeric(10,4) not null default 0,
  lead_quality         text not null default '',
  corrected_email      text not null default '',
  callback_when        text not null default '',

  sms_status           text not null default '',
  sms_body             text not null default '',
  sms_sent_at          timestamptz,
  last_reply           text not null default '',
  last_reply_at        timestamptz,
  updated_at           timestamptz not null default now()
);

create index if not exists leads_campaign_idx on leads (campaign_id, position);
create index if not exists leads_status_idx on leads (campaign_id, status);
create unique index if not exists leads_call_id_idx on leads (call_id) where call_id is not null;
create index if not exists leads_phone_idx on leads (phone);

create table if not exists sms_messages (
  id          uuid primary key default gen_random_uuid(),
  twilio_sid  text unique,
  direction   text not null,          -- outbound | inbound
  phone       text not null,          -- the lead's number (E.164)
  body        text not null,
  lead_id     uuid references leads(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists sms_phone_idx on sms_messages (phone, created_at desc);

create table if not exists kv (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

-- 2026-09-22: GD pronouns (host_pronouns) + optional CSV columns carried to the sheet-style export
alter table campaigns add column if not exists gd_pronouns text not null default 'They/Them';
alter table leads add column if not exists record_id text not null default '';
alter table leads add column if not exists email_verification text not null default '';

-- 2026-09-22: event time (HH:MM, 24h, local to the event) -> event_time
alter table campaigns add column if not exists event_time text not null default '';

-- 2026-09-24: extra assistant variables filled in by the GD
alter table campaigns add column if not exists expected_guests text not null default '';
alter table campaigns add column if not exists client_name text not null default '';

-- 2026-09-30: 'ai' = Vapi assistant call, 'missed_call' = Twilio ring-and-hang-up + text
alter table campaigns add column if not exists call_mode text not null default 'ai';

-- 2026-09-30: two-way SMS
alter table campaigns add column if not exists sms_from_number text not null default '';
alter table sms_messages add column if not exists sent_by text not null default '';
alter table sms_messages add column if not exists status text not null default '';
alter table sms_messages add column if not exists from_number text not null default '';
create index if not exists sms_lead_idx on sms_messages (lead_id, created_at);

-- 2026-09-30: replies inbox. A thread is "closed" once someone marks it done; a new
-- inbound message after that timestamp reopens it.
alter table leads add column if not exists reply_closed_at timestamptz;

-- 2026-11-09: optional timezone of the event (e.g. for virtual events); venue/city may now be ''
alter table campaigns add column if not exists event_timezone text not null default '';

-- The call plan (21 Dec 2026): what happens when someone does not pick up. Defaults = one call, no further calls.
alter table campaigns add column if not exists voicemail_enabled boolean not null default true;
alter table campaigns add column if not exists tries_before int not null default 1;
alter table campaigns add column if not exists tries_after int not null default 0;
alter table campaigns add column if not exists retry_gap_minutes int not null default 1440;
alter table leads add column if not exists next_try_at timestamptz;
alter table leads add column if not exists followed_up_at timestamptz;

alter table campaigns add column if not exists voicemail_drop boolean not null default false;

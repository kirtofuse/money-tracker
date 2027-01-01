-- Run in Supabase SQL Editor for a fresh project. Records are isolated by auth.uid().
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  description text not null check (char_length(trim(description)) between 1 and 120),
  category text not null check (char_length(trim(category)) between 1 and 80),
  entry_date date not null,
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_date_idx on public.transactions (user_id, entry_date desc);
alter table public.transactions enable row level security;
revoke all on public.transactions from anon;
grant select, insert, update, delete on public.transactions to authenticated;
drop policy if exists "Read own records" on public.transactions;
create policy "Read own records" on public.transactions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Insert own records" on public.transactions;
create policy "Insert own records" on public.transactions for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Update own records" on public.transactions;
create policy "Update own records" on public.transactions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Delete own records" on public.transactions;
create policy "Delete own records" on public.transactions for delete to authenticated using ((select auth.uid()) = user_id);

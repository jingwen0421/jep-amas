-- Boss request: a customer (lead) can have several paper bill numbers (单号).
-- Additive only; existing leads start with no bill numbers.
alter table public.crm_leads
  add column if not exists bill_numbers text[] not null default '{}';
create index if not exists crm_leads_bill_numbers_idx on public.crm_leads using gin (bill_numbers);

create table if not exists public.ai_citation_checks (
  id uuid primary key default gen_random_uuid(),
  checked_month date not null,
  checked_at timestamptz not null,
  provider text not null check (provider in ('gemini', 'openai', 'perplexity')),
  model text not null,
  prompt_id text not null,
  prompt text not null,
  cited_site boolean not null default false,
  citations jsonb not null default '[]'::jsonb,
  error text,
  constraint ai_citation_checks_month_provider_prompt_key
    unique (checked_month, provider, prompt_id)
);

create index if not exists idx_ai_citation_checks_checked_at
  on public.ai_citation_checks (checked_at desc);

alter table public.ai_citation_checks enable row level security;

-- Exécuter ce script dans Supabase -> SQL Editor -> Run
create table if not exists public.property_scans (
  id text primary key,
  title text not null,
  neighborhood text not null,
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null default now(),
  profile text not null default 'standard',
  custom_note text,
  solar jsonb not null,
  acoustic jsonb not null,
  wall jsonb not null,
  network jsonb not null,
  amenities jsonb not null default '[]'::jsonb,
  health_match jsonb not null
);

-- Accès public anonyme (aucune donnée personnelle médicale stockée - conformité Loi 09-08)
alter table public.property_scans enable row level security;

drop policy if exists "Lecture publique scans" on public.property_scans;
create policy "Lecture publique scans"
  on public.property_scans for select using (true);

drop policy if exists "Insertion publique scans" on public.property_scans;
create policy "Insertion publique scans"
  on public.property_scans for insert with check (true);

drop policy if exists "Mise a jour publique scans" on public.property_scans;
create policy "Mise a jour publique scans"
  on public.property_scans for update using (true);

-- Active le Realtime pour la mise à jour en direct de la carte /explore
alter publication supabase_realtime add table public.property_scans;

-- =========================================================
-- Performance Covers Australia — database setup
-- Paste ALL of this into Supabase → SQL Editor → New query → Run.
-- Run it ONCE on a brand-new project.
-- =========================================================

-- ---------- Admins (who can see orders) ----------
create table public.admins (
  email text primary key
);
insert into public.admins (email) values ('perfromanceproductsaus@gmail.com');

create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

alter table public.admins enable row level security;
-- No policies on admins: nobody can read or change it from the website.
-- Add or remove admins here in the SQL editor or Table Editor only.

-- ---------- Sizes & prices ----------
-- PLACEHOLDER PRICES: change these on the website's admin page (Prices tab)
-- before taking real orders.
create table public.sizes (
  id text primary key,
  label text not null,
  description text,
  indoor_price_cents integer not null check (indoor_price_cents >= 100),
  outdoor_price_cents integer not null check (outdoor_price_cents >= 100),
  sort integer not null default 0,
  active boolean not null default true
);

insert into public.sizes (id, label, description, indoor_price_cents, outdoor_price_cents, sort) values
  ('small',  'Small',      'Hatchbacks and small cars, e.g. Mazda 2, VW Golf, Toyota Yaris', 24900, 29900, 1),
  ('medium', 'Medium',     'Sedans and coupes, e.g. Toyota Corolla, Subaru WRX, Ford Mustang', 29900, 34900, 2),
  ('large',  'Large',      'Large sedans and wagons, e.g. Holden Commodore, Ford Falcon, BMW 5 Series', 34900, 39900, 3),
  ('suv',    'SUV / 4WD',  'e.g. Toyota RAV4, Mazda CX-5, Toyota Prado, Nissan Patrol', 39900, 44900, 4),
  ('ute',    'Ute',        'e.g. Toyota HiLux, Ford Ranger, Holden Ute, Isuzu D-MAX', 39900, 44900, 5);

alter table public.sizes enable row level security;

create policy "Anyone can see active sizes"
  on public.sizes for select
  to anon, authenticated
  using (active or public.is_admin());

create policy "Admins can change sizes"
  on public.sizes for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke insert, update, delete on public.sizes from anon, authenticated;
grant update (label, description, indoor_price_cents, outdoor_price_cents, active) on public.sizes to authenticated;

-- ---------- Orders ----------
create sequence public.order_number_seq start 1001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('PCA-' || nextval('public.order_number_seq')),
  created_at timestamptz not null default now(),
  status text not null default 'awaiting_payment'
    check (status in ('awaiting_payment', 'paid', 'in_production', 'shipped', 'cancelled')),

  customer_name text not null,
  email text not null,
  phone text not null,
  address_line1 text not null,
  address_line2 text,
  suburb text not null,
  state text not null,
  postcode text not null,

  car_make text not null,
  car_model text not null,
  car_year text not null,
  size_id text not null references public.sizes (id),
  cover_type text not null check (cover_type in ('indoor', 'outdoor')),
  logo_path text,
  notes text,

  amount_cents integer not null,
  stripe_session_id text unique,
  stripe_payment_intent text,
  paid_at timestamptz
);

create index orders_created_at_idx on public.orders (created_at desc);

alter table public.orders enable row level security;

-- Orders are only CREATED by the "create-checkout" function and only marked PAID
-- by the "stripe-webhook" function (both use the secret service key, which skips
-- these rules). From the website, only admins can read orders and change status.
create policy "Admins can read orders"
  on public.orders for select
  to authenticated
  using (public.is_admin());

create policy "Admins can update order status"
  on public.orders for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke insert, update, delete on public.orders from anon, authenticated;
revoke select on public.orders from anon;
grant update (status) on public.orders to authenticated;

-- ---------- Logo storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

-- Customers can upload a logo into the "uploads" folder (they cannot see or
-- change anyone else's files).
create policy "Customers can upload logos"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'logos' and (storage.foldername(name))[1] = 'uploads');

-- Only admins can open logos.
create policy "Admins can view logos"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'logos' and public.is_admin());

create extension if not exists "uuid-ossp";

create table products (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users(id) on delete cascade not null,
  url text not null,
  name text not null,
  current_price numeric(10,2) not null,
  currency text not null default 'USD',
  image_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (user_id, url)
);

create table price_history (
  id uuid primary key default uuid_generate_v4(),
  product_id uuid references products(id) on delete cascade not null,
  price numeric(10,2) not null,
  currency text not null,
  checked_at timestamptz default now()
);

alter table products enable row level security;
alter table price_history enable row level security;

create policy "select own products" on products
  for select using (auth.uid() = user_id);
create policy "insert own products" on products
  for insert with check (auth.uid() = user_id);
create policy "update own products" on products
  for update using (auth.uid() = user_id);
create policy "delete own products" on products
  for delete using (auth.uid() = user_id);
create policy "select own history" on price_history
  for select using (exists (select 1 from products p
    where p.id = price_history.product_id and p.user_id = auth.uid()));
create policy "insert own history" on price_history
  for insert with check (exists (select 1 from products p
    where p.id = price_history.product_id and p.user_id = auth.uid()));

grant select, insert, update, delete on table public.products to authenticated, service_role;
grant select, insert on table public.price_history to authenticated, service_role;

create index on products (user_id);
create index on price_history (product_id);
create index on price_history (checked_at desc);
alter table public.products
  add column target_price numeric(10,2)
    check (target_price is null or target_price > 0),
  add column target_price_alerted_at timestamptz;
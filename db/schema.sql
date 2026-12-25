drop table if exists orders, confirmations, cart_items, api_tokens, dishes, restaurants, users cascade;
create table users (id uuid primary key default gen_random_uuid(), email text unique, password_hash text,
  diet text not null check (diet in ('veg','jain','eggetarian','nonveg')), allergens text[] not null default '{}',
  city text, address text, lat float8, lng float8, budget int);
create table api_tokens (token_hash text primary key, user_id uuid not null references users);
create table restaurants (id text primary key, name text, city text, cuisine text, description text,
  lat float8, lng float8, rating float8, open_hours text, is_open bool not null, price_band int);
create table dishes (id text primary key, restaurant_id text not null references restaurants, name text,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')), jain_friendly bool not null, spice_level int,
  allergens text[] not null, price int not null, prep_minutes int not null, rating float8);
create table cart_items (user_id uuid references users, dish_id text references dishes,
  qty int not null check (qty between 1 and 20), primary key (user_id, dish_id));
create table confirmations (id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  cart_hash text not null, total int not null, expires_at timestamptz not null, used_at timestamptz);
create table orders (id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  items jsonb not null, total int not null, placed_at timestamptz not null default now(), cancelled_at timestamptz);

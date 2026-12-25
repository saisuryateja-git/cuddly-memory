create table users (id uuid primary key default gen_random_uuid(), email text unique, password_hash text,
  diet text not null check (diet in ('veg','jain','eggetarian','nonveg')), allergens text[] not null default '{}',
  city text, address text, lat float8, lon float8, budget int);
create table api_tokens (token_hash text primary key, user_id uuid not null references users);
create table restaurants (id text primary key, name text not null, city text not null, cuisine text,
  rating numeric, lat float8, lon float8, opens text, closes text, description text);
create table dishes (id text primary key, restaurant_id text not null references restaurants, name text not null,
  price int not null, is_veg bool not null, is_egg bool not null default false, jain_friendly bool not null,
  spice int, allergens text[] not null default '{}', prep_min int);
create table cart_items (user_id uuid references users, dish_id text references dishes,
  qty int not null check (qty between 1 and 20), primary key (user_id, dish_id));
create table confirmations (id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  cart_hash text not null, total int not null, expires_at timestamptz not null, used_at timestamptz);
create table orders (id uuid primary key default gen_random_uuid(), user_id uuid not null references users,
  items jsonb not null, total int not null, placed_at timestamptz not null default now(), cancelled_at timestamptz);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cartwala-spiral-private', 'cartwala-spiral-private', false, 50331648,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/json'])
on conflict (id) do nothing;

create table public.cartwala_spiral_sessions (
  id uuid primary key,
  token_hash text not null unique,
  requester_hash text not null,
  created_at timestamptz not null default now(),
  spec jsonb not null,
  file_sizes jsonb not null default '{}'::jsonb,
  sealed_at timestamptz
);
alter table public.cartwala_spiral_sessions enable row level security;
revoke all on public.cartwala_spiral_sessions from public, anon, authenticated;
grant select, update, delete, insert on public.cartwala_spiral_sessions to service_role;
create index cartwala_spiral_sessions_created_idx on public.cartwala_spiral_sessions (created_at);

create function public.cartwala_spiral_create_session(book_id uuid, upload_hash text, requester text, book_spec jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(774241561);
  if (select count(*) from public.cartwala_spiral_sessions where created_at >= now() - interval '1 hour') >= 30
    or (select count(*) from public.cartwala_spiral_sessions
        where requester_hash = requester and created_at >= now() - interval '1 hour') >= 5 then
    return false;
  end if;
  insert into public.cartwala_spiral_sessions(id, token_hash, requester_hash, spec)
  values (book_id, upload_hash, requester, book_spec);
  return true;
end;
$$;
revoke all on function public.cartwala_spiral_create_session(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.cartwala_spiral_create_session(uuid, text, text, jsonb) to service_role;

create function public.cartwala_spiral_reserve_file(book_id uuid, file_name text, file_bytes integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  reserved jsonb;
  total bigint;
begin
  select file_sizes into reserved from public.cartwala_spiral_sessions
    where id = book_id and sealed_at is null for update;
  if not found or file_bytes <= 0 or file_bytes > 50331648 then return false; end if;
  if reserved ? file_name then return (reserved ->> file_name)::integer = file_bytes; end if;
  select coalesce(sum(value::bigint),0) into total from jsonb_each_text(reserved);
  if total + file_bytes > 314572800 then return false; end if;
  update public.cartwala_spiral_sessions
  set file_sizes = file_sizes || jsonb_build_object(file_name, file_bytes)
  where id = book_id;
  return true;
end;
$$;
revoke all on function public.cartwala_spiral_reserve_file(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.cartwala_spiral_reserve_file(uuid, text, integer) to service_role;

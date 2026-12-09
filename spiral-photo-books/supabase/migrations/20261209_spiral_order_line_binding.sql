-- Creator sessions expire before finalization. A finalized cart identity remains immutable.
begin;
create table public.cartwala_spiral_order_bindings (
  book_id uuid primary key references public.cartwala_spiral_sessions(id),
  manifest_sha text not null check (manifest_sha ~ '^[0-9a-f]{64}$'),
  cart_sha text not null check (cart_sha ~ '^[0-9a-f]{64}$'),
  variant_gid text not null check (variant_gid ~ '^gid://shopify/ProductVariant/[1-9][0-9]*$'),
  finalized_at timestamptz not null default clock_timestamp(),
  bound_order text,
  bound_line text unique,
  bound_at_order_time timestamptz,
  check (num_nonnulls(bound_order,bound_line,bound_at_order_time) in (0,3))
);
alter table public.cartwala_spiral_order_bindings enable row level security;
revoke all on public.cartwala_spiral_order_bindings from public, anon, authenticated, service_role;

create function public.cartwala_spiral_finalize(book uuid, owner_hash text, manifest_digest text, cart_digest text, variant text)
returns boolean language plpgsql strict security definer set search_path = '' as $$
begin
  if manifest_digest !~ '^[0-9a-f]{64}$' or cart_digest !~ '^[0-9a-f]{64}$'
     or owner_hash !~ '^[0-9a-f]{64}$' or variant !~ '^gid://shopify/ProductVariant/[1-9][0-9]*$' then return false; end if;
  perform 1 from public.cartwala_spiral_sessions s
    where s.id=book and s.token_hash=owner_hash and s.sealed_at <= clock_timestamp()
      and s.created_at >= clock_timestamp() - interval '2 hours' for update;
  if not found then return false; end if;
  insert into public.cartwala_spiral_order_bindings(book_id,manifest_sha,cart_sha,variant_gid)
    values(book,manifest_digest,cart_digest,variant) on conflict(book_id) do nothing;
  return exists (select 1 from public.cartwala_spiral_order_bindings b where b.book_id=book
    and b.manifest_sha=manifest_digest and b.cart_sha=cart_digest and b.variant_gid=variant
    and b.bound_line is null);
end $$;

create function public.cartwala_spiral_redeem(book uuid, manifest_digest text, cart_digest text, shop text,
  product text, variant text, order_gid text, line_gid text, ordered_at timestamptz)
returns boolean language plpgsql strict security definer set search_path = '' as $$
begin
  if shop <> '0k9icg-ns.myshopify.com' or product <> 'gid://shopify/Product/15688706523321'
     or order_gid !~ '^gid://shopify/Order/[1-9][0-9]*$' or line_gid !~ '^gid://shopify/LineItem/[1-9][0-9]*$'
     or ordered_at > clock_timestamp() then return false; end if;
  update public.cartwala_spiral_order_bindings b
    set bound_order=order_gid, bound_line=line_gid, bound_at_order_time=ordered_at
    where b.book_id=book and b.manifest_sha=manifest_digest and b.cart_sha=cart_digest and b.variant_gid=variant
      and ordered_at >= date_trunc('second',b.finalized_at)
      and (b.bound_line is null or (b.bound_order=order_gid and b.bound_line=line_gid and b.bound_at_order_time=ordered_at));
  return found;
exception when unique_violation then return false;
end $$;
revoke all on function public.cartwala_spiral_finalize(uuid,text,text,text,text),
  public.cartwala_spiral_redeem(uuid,text,text,text,text,text,text,text,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cartwala_spiral_finalize(uuid,text,text,text,text),
  public.cartwala_spiral_redeem(uuid,text,text,text,text,text,text,text,timestamptz) to service_role;
commit;

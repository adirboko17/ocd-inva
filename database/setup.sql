-- Substitute the SHA-256 hex digest of the server token during provisioning.
create schema inva;
revoke all on schema inva from public,anon,authenticated;
grant usage on schema inva to anon;
create function inva.is_server() returns boolean language sql stable set search_path='' as $$
 select encode(sha256(convert_to(current_setting('request.headers',true)::json->>'x-inva-token','UTF8')),'hex')='SERVER_DIGEST'
$$;
revoke all on function inva.is_server() from public,authenticated;
grant execute on function inva.is_server() to anon;

create table public.inva_products(
 id text primary key, position integer unique not null, name text not null,
 barcode text not null, original numeric, supplier_id text, supplier text, price1 text, price2 text);
create table public.inva_template(id smallint primary key check(id=1), compressed text not null);
create table public.inva_counts(
 id text primary key references public.inva_products(id), qty numeric(16,4) check(qty>=0),
 worker text check(length(worker) between 1 and 60), revision int not null default 0,
 changed_at timestamptz);
create table public.inva_history(
 id text references public.inva_products(id), revision int, qty numeric, worker text not null,
 changed_at timestamptz not null, primary key(id,revision));
create table public.inva_signal(id boolean primary key check(id), nonce uuid not null default gen_random_uuid());
insert into public.inva_signal(id) values(true);
alter publication supabase_realtime add table public.inva_signal;

do $$
declare t text;
begin
 foreach t in array array['inva_products','inva_template','inva_counts','inva_history','inva_signal'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
 foreach t in array array['inva_products','inva_template','inva_counts'] loop
 execute format('grant select on public.%I to anon',t);
 execute format('create policy server_read on public.%I for select to anon using ((select inva.is_server()))',t);
 end loop;
end $$;
grant select on public.inva_signal to anon;
create policy pulse on public.inva_signal for select to anon using(true);
grant update(nonce) on public.inva_signal to anon;
create policy notify on public.inva_signal for update to anon using ((select inva.is_server())) with check ((select inva.is_server()));
grant insert on public.inva_history to anon;
create policy audit on public.inva_history for insert to anon with check ((select inva.is_server()));
grant update(qty,worker) on public.inva_counts to anon;
create policy count_write on public.inva_counts for update to anon using ((select inva.is_server())) with check ((select inva.is_server()));

create function inva.record_count() returns trigger language plpgsql set search_path='' as $$
begin
 new.revision=old.revision+1;
 new.changed_at=clock_timestamp();
 insert into public.inva_history values(new.id,new.revision,new.qty,new.worker,new.changed_at);
 update public.inva_signal set nonce=gen_random_uuid() where id=true;
 return new;
end $$;
revoke all on function inva.record_count() from public,authenticated,anon;
create trigger record_count before update on public.inva_counts for each row execute function inva.record_count();


create function public.inva_snapshot() returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
  from public.inva_counts c where c.revision>0
  having (select inva.is_server())
$$;
revoke all on function public.inva_snapshot() from public,authenticated;
grant execute on function public.inva_snapshot() to anon;

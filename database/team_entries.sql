-- Apply once after barcodes.sql. Existing counts and history are left intact.
begin;
create table inva.entries (
 request_id uuid primary key, generation integer not null,
 product text references public.inva_products(id), revision integer,
 barcode text, title text, actor text not null check(length(actor) between 1 and 60),
 amount numeric(16,4) not null, correction boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),
 unique(product,revision),
 check ((product is not null and revision is not null and barcode is null and title is null)
     or (product is null and revision is null and barcode is not null and title is not null
         and barcode ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$' and length(title) between 1 and 160 and amount>=0))
);
create index inva_entries_round on inva.entries(generation,barcode);
alter table inva.entries enable row level security;
revoke all on inva.entries from public,anon,authenticated;
grant select,insert on inva.entries to anon;
create policy read_entries on inva.entries for select to anon using ((select inva.is_server()));
create policy add_entries on inva.entries for insert to anon with check ((select inva.is_server()));

-- A locked row serializes additions. A replacement additionally requires the
-- revision seen by the manager. A cancelled count breaks the revision chain.
create function public.inva_contribute(rid uuid, round_id integer, sku text, actor_name text,
 units numeric, replace_revision integer default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.inva_counts; delta numeric;
begin
 if inva.is_server() is not true then raise insufficient_privilege; end if;
 if units is null or units<0 or units<>round(units,4) then raise invalid_parameter_value; end if;
 select * into c from public.inva_counts where id=sku for update;
 if not found or round_id is distinct from (select generation from public.inva_signal where id) then return null; end if;
 if exists(select 1 from inva.entries where request_id=rid and product=sku) then return to_jsonb(c); end if;
 if replace_revision is not null and replace_revision<>c.revision then return null; end if;
 delta=case when replace_revision is null then units else units-coalesce(c.qty,0) end;
 update public.inva_counts set qty=coalesce(qty,0)+delta,worker=actor_name where id=sku returning * into c;
 insert into inva.entries(request_id,generation,product,revision,actor,amount,correction)
 values(rid,round_id,sku,c.revision,actor_name,delta,replace_revision is not null);
 return to_jsonb(c);
end $$;

create function public.inva_report_missing(rid uuid, round_id integer, code text, variants text[],
 title_text text, actor_name text, units numeric)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if inva.is_server() is not true then raise insufficient_privilege; end if;
 if round_id is distinct from (select generation from public.inva_signal where id for update)
    or exists(select 1 from public.inva_products where id=code or barcode=code or barcode=any(variants))
 then return false; end if;
 insert into inva.entries(request_id,generation,barcode,title,actor,amount)
 values(rid,round_id,code,btrim(title_text),actor_name,units) on conflict(request_id) do nothing;
 if found then update public.inva_signal set nonce=gen_random_uuid() where id; end if;
 return true;
end $$;

-- Only attribute consecutive entries ending at the current revision.
-- Earlier totals or legacy client overwrites have no reliable attribution.
create function public.inva_review() returns jsonb language sql stable security invoker set search_path='' as $$
 with state as (select public.inva_state() as value),
 history as (
   select e.*,c.revision as latest,row_number() over(partition by e.product order by e.revision desc) as n
   from inva.entries e join public.inva_counts c on c.id=e.product
   where e.generation=(select generation from public.inva_signal where id) and c.qty is not null
 ), parts as (
   select product,actor,correction,sum(amount) as qty from history where latest-revision=n-1
   group by product,actor,correction
 ), totals as (
   select p.product,c.revision,c.qty-sum(p.qty) as base,
     jsonb_agg(jsonb_build_object('worker',actor,'qty',p.qty::text,'correction',correction) order by correction,actor) as workers
   from parts p join public.inva_counts c on c.id=p.product group by p.product,c.revision,c.qty
 ), reports as (
   select barcode,title,actor,sum(amount) as qty,max(created_at) as stamp from inva.entries
   where product is null and generation=(select generation from public.inva_signal where id)
   group by barcode,title,actor
 )
 select value || jsonb_build_object(
   'parts',coalesce((select jsonb_object_agg(product,jsonb_build_object('revision',revision,'base',base::text,'workers',workers)) from totals),'{}'::jsonb),
   'missing',coalesce((select jsonb_agg(jsonb_build_object('barcode',barcode,'name',title,'worker',actor,'qty',qty::text) order by stamp desc) from reports),'[]'::jsonb))
 from state where (select inva.is_server())
$$;
revoke all on function public.inva_contribute(uuid,integer,text,text,numeric,integer),
 public.inva_report_missing(uuid,integer,text,text[],text,text,numeric),public.inva_review() from public,authenticated;
grant execute on function public.inva_contribute(uuid,integer,text,text,numeric,integer),
 public.inva_report_missing(uuid,integer,text,text[],text,text,numeric),public.inva_review() to anon;
notify pgrst,'reload schema';
commit;

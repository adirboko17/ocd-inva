-- After missing_corrections.sql. Archive exactly the reports seen by the manager.
begin;
create table inva.archived_reports (
 entry_id uuid primary key references inva.entries(request_id),
 archived_by text not null check(length(btrim(archived_by)) between 1 and 60),
 archived_at timestamptz not null default statement_timestamp()
);
alter table inva.archived_reports enable row level security;
revoke all on inva.archived_reports from public,anon,authenticated;
grant select,insert on inva.archived_reports to anon;
create policy read_archives on inva.archived_reports for select to anon using ((select inva.is_server()));
create policy archive_reports on inva.archived_reports for insert to anon with check ((select inva.is_server()));

create function public.inva_archive_missing(round_id integer, code text, actor_name text, expected_revision bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if inva.is_server() is not true then raise insufficient_privilege; end if;
 if round_id is distinct from (select generation from public.inva_signal where id for update)
 then return false; end if;
 -- Count archived rows too so a recreated barcode never reuses a revision.
 if expected_revision is distinct from (select count(*) from inva.entries
   where generation=round_id and product is null and barcode=code) then return false; end if;
 insert into inva.archived_reports(entry_id,archived_by)
 select request_id,actor_name from inva.entries
 where generation=round_id and product is null and barcode=code
 on conflict(entry_id) do nothing;
 if not found then return false; end if;
 update public.inva_signal set nonce=gen_random_uuid() where id;
 return true;
end $$;
revoke all on function public.inva_archive_missing(integer,text,text,bigint) from public,authenticated;
grant execute on function public.inva_archive_missing(integer,text,text,bigint) to anon;

-- Existing reports must still be active when the addition obtains the lock.
create function public.inva_append_missing(rid uuid, round_id integer, code text, variants text[],
 title_text text, actor_name text, units numeric, seen_revision bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if inva.is_server() is not true then raise insufficient_privilege; end if;
 if round_id is distinct from (select generation from public.inva_signal where id for update)
 then return false; end if;
 if not exists(select 1 from inva.entries e where generation=round_id and barcode=code and product is null
  and not exists(select 1 from inva.archived_reports where entry_id=e.request_id))
  or seen_revision <= (select count(*) from inva.entries e join inva.archived_reports a on a.entry_id=e.request_id
    where e.generation=round_id and e.barcode=code) then return false; end if;
 return public.inva_report_missing(rid,round_id,code,variants,title_text,actor_name,units);
end $$;
revoke all on function public.inva_append_missing(uuid,integer,text,text[],text,text,numeric,bigint) from public,authenticated;
grant execute on function public.inva_append_missing(uuid,integer,text,text[],text,text,numeric,bigint) to anon;
create or replace function public.inva_correct_missing(rid uuid, round_id integer, code text,
 actor_name text, units numeric, expected_revision bigint, change_total boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare reported numeric; total numeric; delta numeric; label text; version_seen bigint;
begin
 if inva.is_server() is not true then raise insufficient_privilege; end if;
 if units is null or units<0 or units<>round(units,4) or change_total is null then
   raise invalid_parameter_value;
 end if;
 -- Same lock as report_missing and reset, so concurrent edits cannot overwrite additions.
 if round_id is distinct from (select generation from public.inva_signal where id for update)
 then return false; end if;
 if exists(select 1 from inva.entries where request_id=rid and generation=round_id
   and barcode=code and actor=actor_name and adjustment is not null) then return true; end if;
 select (select count(*) from inva.entries where generation=round_id and barcode=code and product is null),min(title),sum(coalesce(adjustment,amount)),
   sum(coalesce(adjustment,amount)) filter(where actor=actor_name and not correction)
 into version_seen,label,total,reported from inva.entries
 where generation=round_id and barcode=code and product is null and not exists(select 1 from inva.archived_reports where entry_id=request_id);
 if label is null or expected_revision is distinct from version_seen
   or (not change_total and reported is null) then return false; end if;
 delta=units-case when change_total then total else reported end;
 if total+delta<0 then return false; end if;
 insert into inva.entries(request_id,generation,barcode,title,actor,amount,correction,adjustment)
 values(rid,round_id,code,label,actor_name,0,change_total,delta);
 update public.inva_signal set nonce=gen_random_uuid() where id;
 return true;
end $$;
revoke all on function public.inva_correct_missing(uuid,integer,text,text,numeric,bigint,boolean) from public,authenticated;
grant execute on function public.inva_correct_missing(uuid,integer,text,text,numeric,bigint,boolean) to anon;
create or replace function public.inva_review() returns jsonb language sql stable security invoker set search_path='' as $$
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
   select barcode,title,actor,correction,count(*) as edits,max(version_seen) as revision,sum(coalesce(adjustment,amount)) as qty,max(created_at) as stamp from (select e.*,count(*) over (partition by barcode) as version_seen from inva.entries e
   where product is null and generation=(select generation from public.inva_signal where id)
   ) active where not exists(select 1 from inva.archived_reports where entry_id=active.request_id) group by barcode,title,actor,correction
 )
 select value || jsonb_build_object(
   'parts',coalesce((select jsonb_object_agg(product,jsonb_build_object('revision',revision,'base',base::text,'workers',workers)) from totals),'{}'::jsonb),
   'missing',coalesce((select jsonb_agg(jsonb_build_object('barcode',barcode,'name',title,'worker',actor,'correction',correction,'edits',edits,'revision',revision,'qty',qty::text) order by stamp desc) from reports),'[]'::jsonb))
 from state where (select inva.is_server())
$$;

notify pgrst,'reload schema'; commit;

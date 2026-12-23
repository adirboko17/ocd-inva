-- Provision both digests with private server configuration, never with a plain PIN.
create function public.inva_manager_login(proof text) returns boolean
language sql stable security invoker set search_path='' as $$
 select inva.is_server() and encode(sha256(convert_to(proof,'UTF8')),'hex')='LOGIN_DIGEST'
$$;
revoke all on function public.inva_manager_login(text) from public,authenticated;
grant execute on function public.inva_manager_login(text) to anon;

alter table public.inva_signal add column generation integer not null default 0;
grant update(generation) on public.inva_signal to anon;
alter table public.inva_history add column generation integer not null default 0;

-- Keep per-item revisions monotonic even for untouched products, so stale
-- editors cannot write a previous count into a new round.
create or replace function inva.record_count() returns trigger language plpgsql set search_path='' as $$
begin
 new.revision=old.revision+1;
 if old.qty is null and new.qty is null then
   new.worker=null;
   new.changed_at=null;
   return new;
 end if;
 new.changed_at=clock_timestamp();
 insert into public.inva_history(id,revision,qty,worker,changed_at,generation)
 values(new.id,new.revision,new.qty,new.worker,new.changed_at,(select generation from public.inva_signal where id));
 return new;
end $$;

create function inva.signal_change() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from changed_rows) then
   update public.inva_signal set nonce=gen_random_uuid() where id;
 end if;
 return null;
end $$;
revoke all on function inva.signal_change() from public,anon,authenticated;
create trigger notify_counts after update on public.inva_counts referencing new table as changed_rows
for each statement execute function inva.signal_change();

create function public.inva_state() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('generation',s.generation,'rows',
   coalesce((select jsonb_agg(to_jsonb(c)) from public.inva_counts c where c.revision>s.generation),'[]'::jsonb))
 from public.inva_signal s where s.id and (select inva.is_server())
$$;
revoke all on function public.inva_state() from public,authenticated;
grant execute on function public.inva_state() to anon;

create function public.inva_reset(proof text,actor text,expected_generation integer,expected_changes bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
declare current_generation integer;
begin
 if inva.is_server() is not true or
    encode(sha256(convert_to(proof,'UTF8')),'hex') is distinct from 'RESET_DIGEST'
    or nullif(trim(actor),'') is null then
   raise insufficient_privilege;
 end if;
 perform id from public.inva_counts order by id for update;
 select generation into current_generation from public.inva_signal where id;
 if current_generation is distinct from expected_generation or
    (select sum(revision-current_generation) from public.inva_counts) is distinct from expected_changes or
    not exists(select 1 from public.inva_counts where qty is not null) then
   return false;
 end if;
 update public.inva_counts set qty=null, worker=actor
 where id in (select id from public.inva_products);
 update public.inva_signal set generation=generation+1 where id;
 return true;
end $$;
revoke all on function public.inva_reset(text,text,integer,bigint) from public,authenticated;
grant execute on function public.inva_reset(text,text,integer,bigint) to anon;

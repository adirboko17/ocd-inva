-- Run after reset.sql. Replace the quoted placeholder with the digest of the server's barcode authorization proof.
create unique index inva_barcode_unique on public.inva_products (btrim(barcode)) where btrim(barcode)<>'';
alter table public.inva_products add column barcode_assigned_by text;
grant update(barcode,barcode_assigned_by) on public.inva_products to anon;
create policy assign_missing_barcode on public.inva_products for update to anon
using (btrim(barcode)='' and (select inva.is_server()) and
 (select encode(sha256(convert_to(current_setting('request.headers',true)::json->>'x-inva-barcode','UTF8')),'hex'))='BARCODE_DIGEST')
with check ((select inva.is_server()) and barcode ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$'
 and barcode_assigned_by is not null and length(barcode_assigned_by) between 1 and 60);
create trigger notify_barcodes after update on public.inva_products referencing new table as changed_rows
for each statement execute function inva.signal_change();

create or replace function public.inva_state() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('generation',s.generation,'rows',
   coalesce((select jsonb_agg(to_jsonb(c)) from public.inva_counts c where c.revision>s.generation),'[]'::jsonb),
   'barcodes',coalesce((select jsonb_object_agg(p.id,p.barcode) from public.inva_products p
     where p.barcode_assigned_by is not null),'{}'::jsonb))
 from public.inva_signal s where s.id and (select inva.is_server())
$$;


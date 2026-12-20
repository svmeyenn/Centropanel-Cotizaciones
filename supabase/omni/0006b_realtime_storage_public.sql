-- Realtime, Storage y cron de producción (public). Aplicar DESPUÉS de 0001-0004 en public.
create policy omni_escuchar_public on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'omni:public:v:' || coalesce(public.mi_id_vendedor()::text, '-'));
insert into storage.buckets (id, name, public, file_size_limit) values
  ('omni-adjuntos', 'omni-adjuntos', false, 26214400) on conflict (id) do nothing;
create policy omni_adj_leer_public on storage.objects for select to authenticated using (
  case when bucket_id = 'omni-adjuntos'
       then public.omni_ve_conversacion(((storage.foldername(name))[1])::uuid) else false end);
create policy omni_adj_subir_public on storage.objects for insert to authenticated with check (
  case when bucket_id = 'omni-adjuntos'
       then public.puede_editar() and public.omni_ve_conversacion(((storage.foldername(name))[1])::uuid) else false end);

create extension if not exists pg_cron;
-- Solo lo que ya existe: liberar envíos vencidos. Pendientes (no se agendan todavía):
--   omni_anotar_tramos() -> cuando se aplique WP-S5 (0005)
--   omni_tick (pg_net)   -> cuando exista /api/omni/tick (WP-C6) y Stephan guarde el secreto en Vault
select cron.schedule('omni_liberar_public',  '* * * * *', $$select public.omni_liberar_vencidos();$$);
select cron.schedule('omni_liberar_sandbox', '* * * * *', $$select sandbox.omni_liberar_vencidos();$$);

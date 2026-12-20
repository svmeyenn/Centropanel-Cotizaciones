-- Realtime y Storage de la copia sandbox (se aplica solo en sandbox).
create policy omni_escuchar_sandbox on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'omni:sandbox:v:' || coalesce(sandbox.mi_id_vendedor()::text, '-'));
insert into storage.buckets (id, name, public, file_size_limit) values
  ('omni-adjuntos-sandbox', 'omni-adjuntos-sandbox', false, 26214400) on conflict (id) do nothing;
-- CASE: el cast a uuid solo se evalúa dentro de este bucket (no rompe lecturas de los otros).
create policy omni_adj_leer_sandbox on storage.objects for select to authenticated using (
  case when bucket_id = 'omni-adjuntos-sandbox'
       then sandbox.omni_ve_conversacion(((storage.foldername(name))[1])::uuid) else false end);
create policy omni_adj_subir_sandbox on storage.objects for insert to authenticated with check (
  case when bucket_id = 'omni-adjuntos-sandbox'
       then sandbox.puede_editar() and sandbox.omni_ve_conversacion(((storage.foldername(name))[1])::uuid) else false end);

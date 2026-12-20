select cron.unschedule('omni_liberar_public');
select cron.unschedule('omni_liberar_sandbox');
drop policy if exists omni_escuchar_public on realtime.messages;
drop policy if exists omni_escuchar_sandbox on realtime.messages;
drop policy if exists omni_adj_leer_public on storage.objects;
drop policy if exists omni_adj_subir_public on storage.objects;
drop policy if exists omni_adj_leer_sandbox on storage.objects;
drop policy if exists omni_adj_subir_sandbox on storage.objects;
-- los buckets se dejan (vacíos no cuestan); pg_cron/pg_net se dejan instalados.

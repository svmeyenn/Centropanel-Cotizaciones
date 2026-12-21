# Bandeja omnicanal: SQL

Plan: `WA Schedule/docs/planes/02-plan-omnicanal-cotizador.md`. `__ESQ__` = `sandbox` | `public`.
Se aplica con `apply_migration` (nombre `omni_<n>_<esquema>`), primero sandbox.

| Archivo | Paquete | sandbox | public |
|---|---|---|---|
| 0001_base.sql | WP-S1 | aplicada | aplicada 20-12 (omni_0001_public) |
| 0002_identidad_rls.sql | WP-S2 | aplicada | aplicada 20-12 (omni_0002_public, incluye permisos de 0002b) |
| 0002b_permisos.sql | privilegios de tabla (hallazgo) | aplicada | aplicada 21-12 (omni_0002b_permisos_public; en public además se revoca insert/update/delete a authenticated y todo a anon, porque public concede por defecto) |
| 0003_rpc.sql | WP-S3 | aplicada (+ `0003b` bitacora y `0003c` search_path ya incorporados al archivo) | aplicada 20-12 (omni_0003_public) |
| 0004_triggers.sql | WP-S4 | aplicada | aplicada 21-12 (omni_0004_public + omni_0004b_revocar_internas_public: omni_destinatarios y omni_tr_* no ejecutables por authenticated) |
| 0006a_realtime_storage_sandbox.sql | WP-S6 (sandbox) | aplicada | n/a |
| 0006b_realtime_storage_public.sql | WP-S6 (public + cron) | n/a | aplicada 20-12 (omni_0006b_realtime_storage_cron_public); cron liberar_vencidos activo |
| 0005_anotar.sql | WP-S5 | aplicada (omni_0005_sandbox + omni_0005b_marca_envio_sandbox) | aplicada 21-12 (omni_0005_anotar_public + cron omni_anotar_public; inerte con flag apagado) |
| 0007_vistas.sql | WP-S7 | aplicada (omni_0007_sandbox) | aplicada 21-12 (omni_0007_vistas_public) |
| 0008_plan3.sql | WP-S8 | aplicada (omni_0008_sandbox) | aplicada 21-12 (omni_0008_plan3_public) |

Cada `*.down.sql` es la reversa. Desviaciones del plan: ver `NOTAS.md`.

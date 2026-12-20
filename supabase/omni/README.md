# Bandeja omnicanal: SQL

Plan: `WA Schedule/docs/planes/02-plan-omnicanal-cotizador.md`. `__ESQ__` = `sandbox` | `public`.
Se aplica con `apply_migration` (nombre `omni_<n>_<esquema>`), primero sandbox.

| Archivo | Paquete | sandbox | public |
|---|---|---|---|
| 0001_base.sql | WP-S1 | aplicada | PENDIENTE |
| 0002_identidad_rls.sql | WP-S2 | aplicada | PENDIENTE |
| 0002b_permisos.sql | privilegios de tabla (hallazgo) | aplicada | PENDIENTE |
| 0003_rpc.sql | WP-S3 | aplicada (+ `0003b` bitacora y `0003c` search_path ya incorporados al archivo) | PENDIENTE |
| 0004_triggers.sql | WP-S4 | aplicada | PENDIENTE |
| 0006a_realtime_storage_sandbox.sql | WP-S6 (sandbox) | aplicada | n/a |
| 0006b_realtime_storage_public.sql | WP-S6 (public + cron) | n/a | PENDIENTE |

Cada `*.down.sql` es la reversa. Desviaciones del plan: ver `NOTAS.md`.

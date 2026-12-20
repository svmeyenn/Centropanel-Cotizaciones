# Desviaciones del plan y hallazgos (2026-12-20)

1. `bitacora.accion` solo admite `creado|modificado|borrado`: las funciones usan esos valores y dejan la acción real en `cambios->>'omni_accion'`.
2. `omni_rango_estado` llevaba `search_path` mutable (alerta del asesor): fijado a `pg_catalog`.
3. `sandbox` no concede privilegios de tabla por defecto: se agrega `0002b_permisos.sql` (select a authenticated, todo a service_role).
4. El bloque de permisos de 0004 re-concede `execute` a `authenticated` en todas las `omni_*`; 0004 repite los `revoke` de las funciones internas.
5. Políticas de Storage con `CASE` (el cast a uuid solo se evalúa en el bucket omni; sin eso podría romper lecturas de otros buckets). Se separan por esquema (0006a/0006b) porque `public.omni_ve_conversacion` aún no existe en sandbox-first.
6. Cron: solo `omni_liberar_*`. `omni_anotar_tramos` espera WP-S5 y `omni_tick` espera WP-C6 y el secreto en Vault (no se agenda un POST a una ruta que no existe).
7. `realtime.messages` no tiene particiones en este proyecto (nunca se usó Broadcast privado): `realtime.send` falla en silencio (captura el error). Verificar con una suscripción real antes de confiar en el aviso en vivo; si no se crean solas, hay que activarlo desde el panel de Realtime.
8. Verificación obligatoria del plan: `lead_registrar_envio` acepta la identidad simulada con `set_config('request.jwt.claims')` desde un trigger (probado en sandbox: OK).

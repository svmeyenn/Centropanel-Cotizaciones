# Desviaciones del plan y hallazgos (2026-12-20)

1. `bitacora.accion` solo admite `creado|modificado|borrado`: las funciones usan esos valores y dejan la acción real en `cambios->>'omni_accion'`.
2. `omni_rango_estado` llevaba `search_path` mutable (alerta del asesor): fijado a `pg_catalog`.
3. `sandbox` no concede privilegios de tabla por defecto: se agrega `0002b_permisos.sql` (select a authenticated, todo a service_role).
4. El bloque de permisos de 0004 re-concede `execute` a `authenticated` en todas las `omni_*`; 0004 repite los `revoke` de las funciones internas.
5. Políticas de Storage con `CASE` (el cast a uuid solo se evalúa en el bucket omni; sin eso podría romper lecturas de otros buckets). Se separan por esquema (0006a/0006b) porque `public.omni_ve_conversacion` aún no existe en sandbox-first.
6. Cron: solo `omni_liberar_*`. `omni_anotar_tramos` espera WP-S5 y `omni_tick` espera WP-C6 y el secreto en Vault (no se agenda un POST a una ruta que no existe).
7. `realtime.messages` no tiene particiones en este proyecto (nunca se usó Broadcast privado): `realtime.send` falla en silencio (captura el error). Verificar con una suscripción real antes de confiar en el aviso en vivo; si no se crean solas, hay que activarlo desde el panel de Realtime.
8. Verificación obligatoria del plan: `lead_registrar_envio` acepta la identidad simulada con `set_config('request.jwt.claims')` desde un trigger (probado en sandbox: OK).

## 21-12: verificación posterior
- Se aplicó en paralelo desde dos sesiones (0003 figura dos veces en `list_migrations`; es `create or replace`, sin efecto). No repetir.
- La aplicación de 0004 en public dejó `omni_destinatarios` y las 5 `omni_tr_*` ejecutables por `authenticated`; se cerró con `omni_0004b_revocar_internas_public` (0 internas ejecutables por usuarios, 0 funciones omni para anon).
- Humo solo lectura: 9 tablas con RLS y 1 política cada una, authenticated solo SELECT, anon sin acceso, 11 claves en `omni_config` y ningún flag en true, 0 filas en omni_mensajes/conversaciones/canales, `clientify_contactos` intacto (6997), cron `omni_liberar_*` activo.
- Pendiente (sin cambio): Realtime sin particiones y sin prueba extremo a extremo; `omni-contrato.mjs` sin usuario de prueba.

## 20-12: aplicado en public
Advisors de seguridad tras aplicar: solo el aviso esperado authenticated_security_definer_function_executable (RPC omni_* que los usuarios deben llamar). 9 tablas, 41 funciones, flags en false, 0 mensajes: producción se comporta igual que antes.

## 21-12: S5, S7, S8 (sandbox)
9. `lead_actividad` tiene un guardia (`fn_lead_actividad_marca_envio`): `canal_envio` solo se puede poner con `<esquema>.registrando_envio = 'on'`. `omni_anotar_tramos` (0005) lo enciende y apaga alrededor de su insert, igual que `lead_registrar_envio`. El texto del plan no lo traia; sin esto el insert falla. En sandbox se aplico como `omni_0005b_marca_envio_sandbox`; en el archivo ya esta incorporado.
10. Pruebas en sandbox (con rollback): S5.1 flag apagado devuelve 0; S5.2 tarea "Responder WhatsApp" para hoy y los 3 mensajes anotados; S5.3 segunda corrida no duplica; seguimiento a 2 dias habiles si el ultimo es nuestro; S5.4 lead "cold-lead" pasa a "warm-lead" con mensaje nuestro (via `lead_fijar_estado` con la identidad simulada: funciona, no hizo falta el reemplazo). S7: linea de tiempo sin duplicar tramos (2 mensajes + 1 registro manual; el tramo anotado no aparece aparte) y un Vendedor de Chile no ve el lead de Peru ni sus metricas. S8: `lead_crear_desde_canal` devuelve el id (lead_crear devuelve `{"id": n}`), rechaza el duplicado, el trigger `omni_tr_propietario` mueve la conversacion abierta al nuevo dueno y `v_posventa_whatsapp` consulta (columnas y firmas verificadas).
11. 0008 agrega un trigger sobre `clientify_contactos` (`omni_tr_propietario`, solo cuando cambia `propietario_email`; escribe solo en `omni_conversaciones`). Es la unica pieza que toca una tabla existente.
12. Cron de `omni_anotar_tramos` (plan: `omni_anotar_public`/`_sandbox` cada minuto) NO esta agendado todavia: se agenda cuando 0005 este en public. Con `flag.anotar_servidor` apagado la funcion devuelve 0.
13. 21-12: 0005, 0007 y 0008 quedaron aplicadas en public (otra sesion las aplico en paralelo; mi segundo intento solo repitio objetos con `create or replace`, y el trigger omni_tr_propietario ya existia). Verificado: 0 flags en true, 0 filas omni, 0 permisos para anon, `omni_anotar_tramos` y `omni_tr_propietario` no ejecutables por authenticated, cron omni_anotar_public/sandbox y omni_liberar_* activos, `omni_anotar_tramos()` devuelve 0, clientify_contactos intacto (6997).

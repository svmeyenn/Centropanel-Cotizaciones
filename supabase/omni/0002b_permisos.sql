-- Privilegios de tabla de las omni_*. __ESQ__ = sandbox | public.
-- sandbox no concede privilegios por defecto; public sí (a authenticated y service_role).
-- Resultado en ambos: authenticated solo SELECT (lo filtra RLS); service_role completo; anon nada.
grant select on __ESQ__.omni_config, __ESQ__.omni_agentes, __ESQ__.omni_canales, __ESQ__.omni_identidades, __ESQ__.omni_conversaciones,
  __ESQ__.omni_mensajes, __ESQ__.omni_adjuntos, __ESQ__.omni_salida, __ESQ__.omni_consentimientos to authenticated;
grant select, insert, update, delete on __ESQ__.omni_config, __ESQ__.omni_agentes, __ESQ__.omni_canales, __ESQ__.omni_identidades, __ESQ__.omni_conversaciones,
  __ESQ__.omni_mensajes, __ESQ__.omni_adjuntos, __ESQ__.omni_salida, __ESQ__.omni_consentimientos to service_role;
revoke references, trigger on __ESQ__.omni_config, __ESQ__.omni_agentes, __ESQ__.omni_canales, __ESQ__.omni_identidades, __ESQ__.omni_conversaciones,
  __ESQ__.omni_mensajes, __ESQ__.omni_adjuntos, __ESQ__.omni_salida, __ESQ__.omni_consentimientos from authenticated, anon;

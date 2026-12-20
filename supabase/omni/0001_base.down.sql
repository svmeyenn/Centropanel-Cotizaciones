-- Reversa de 0001 (y de lo que cuelga). __ESQ__ = sandbox | public. Las tablas están vacías al revertir antes de encender flags.
alter table __ESQ__.mensajes_programados drop column if exists id_mensaje_omni;
drop table if exists __ESQ__.omni_salida, __ESQ__.omni_adjuntos, __ESQ__.omni_consentimientos, __ESQ__.omni_mensajes,
  __ESQ__.omni_conversaciones, __ESQ__.omni_identidades, __ESQ__.omni_canales, __ESQ__.omni_agentes, __ESQ__.omni_config cascade;

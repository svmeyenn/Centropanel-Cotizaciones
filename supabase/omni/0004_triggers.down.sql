drop trigger if exists omni_tr_programado on __ESQ__.omni_mensajes;
drop trigger if exists omni_tr_mensaje on __ESQ__.omni_mensajes;
drop trigger if exists omni_tr_conversacion on __ESQ__.omni_conversaciones;
drop trigger if exists omni_tr_salida on __ESQ__.omni_salida;
drop trigger if exists omni_tr_fusion on __ESQ__.lead_fusiones;
drop function if exists __ESQ__.omni_tr_programado(), __ESQ__.omni_tr_mensaje(), __ESQ__.omni_tr_conversacion(),
  __ESQ__.omni_tr_salida(), __ESQ__.omni_tr_fusion(), __ESQ__.omni_destinatarios(uuid);

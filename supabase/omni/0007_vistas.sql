-- Línea de tiempo única por lead: mensajes de todos los canales + conversaciones/compromisos + actividad de cotizaciones + programados.
create or replace view __ESQ__.v_omni_linea_tiempo with (security_invoker = true) as
  select c.id_clientify, m.ocurrido_en as cuando, 'mensaje'::text as clase, k.tipo as canal, m.direccion, m.tipo,
         m.cuerpo as texto, m.estado, m.id::text as ref, c.id::text as ref_conversacion, m.id_autor
    from __ESQ__.omni_mensajes m join __ESQ__.omni_conversaciones c on c.id = m.id_conversacion join __ESQ__.omni_canales k on k.id = c.id_canal
   where c.id_clientify is not null and m.estado <> 'borrador'
  union all
  select a.id_clientify, a.fecha_registro, case when a.proxima_accion is not null then 'compromiso' else 'actividad' end, coalesce(a.canal_envio, 'manual'),
         null, null, a.comentario, case when a.ejecutada_en is not null then 'hecha' when a.revocada_en is not null or a.caducada_en is not null then 'cerrada' else 'abierta' end,
         a.id::text, null, a.id_vendedor
    from __ESQ__.lead_actividad a
   where not exists (select 1 from __ESQ__.omni_mensajes m where m.id_lead_actividad = a.id)  -- los tramos ya se ven como mensajes
  union all
  select p.id_clientify, p.programado_para, 'programado', p.canal, 'saliente', 'texto', p.cuerpo, p.estado, p.id::text, null, p.id_vendedor
    from __ESQ__.mensajes_programados p where p.id_mensaje_omni is null;

-- Métricas por conversación (para /bandeja/metricas).
create or replace view __ESQ__.v_omni_metricas with (security_invoker = true) as
  select c.id, c.id_canal, k.tipo as canal, c.id_asignado, c.id_pais, c.estado, c.creado_en,
         (select min(ocurrido_en) from __ESQ__.omni_mensajes where id_conversacion = c.id and direccion = 'entrante') as primer_entrante,
         c.primera_respuesta_en,
         extract(epoch from c.primera_respuesta_en - (select min(ocurrido_en) from __ESQ__.omni_mensajes where id_conversacion = c.id and direccion = 'entrante')) / 60 as minutos_primera_respuesta,
         (select count(*) from __ESQ__.omni_mensajes where id_conversacion = c.id and direccion = 'entrante') as entrantes,
         (select count(*) from __ESQ__.omni_mensajes where id_conversacion = c.id and direccion = 'saliente' and estado in ('enviado','entregado','leido')) as salientes,
         (select count(*) from __ESQ__.omni_mensajes where id_conversacion = c.id and estado = 'fallido') as fallidos
    from __ESQ__.omni_conversaciones c join __ESQ__.omni_canales k on k.id = c.id_canal;

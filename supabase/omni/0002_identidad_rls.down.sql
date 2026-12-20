-- Reversa de 0002_identidad_rls.sql (generada)
drop policy if exists omni_config_ver on __ESQ__.omni_config;
drop policy if exists omni_agentes_ver on __ESQ__.omni_agentes;
drop policy if exists omni_canales_ver on __ESQ__.omni_canales;
drop policy if exists omni_identidades_ver on __ESQ__.omni_identidades;
drop policy if exists omni_conv_ver on __ESQ__.omni_conversaciones;
drop policy if exists omni_msg_ver on __ESQ__.omni_mensajes;
drop policy if exists omni_adj_ver on __ESQ__.omni_adjuntos;
drop policy if exists omni_salida_ver on __ESQ__.omni_salida;
drop policy if exists omni_consent_ver on __ESQ__.omni_consentimientos;
drop function if exists __ESQ__.omni_normalizar_telefono(text, text);
drop function if exists __ESQ__.omni_leads_por_valor(text, text);
drop function if exists __ESQ__.omni_resolver_identidad(text, text, text);
drop function if exists __ESQ__.omni_ve_conversacion(uuid);
drop function if exists __ESQ__.omni_puede_operar_canal(uuid);
drop function if exists __ESQ__.omni_dio_de_baja(uuid, bigint, text);
drop function if exists __ESQ__.omni_es_baja(text);

-- supabase/omni/0001_base.sql  ·  aplicar con __ESQ__ = sandbox, luego public
-- Omnicanal: canales, agentes, identidades, conversaciones, mensajes, adjuntos, salida, consentimientos.

create table __ESQ__.omni_config (
  clave text primary key,
  valor jsonb not null,
  actualizado_en timestamptz not null default now(),
  id_actualizo bigint references __ESQ__.vendedores(id)
);
insert into __ESQ__.omni_config (clave, valor) values
  ('flag.ingesta_escritorio', 'false'),      -- WAS sube mensajes
  ('flag.anotar_servidor',    'false'),      -- la base escribe los tramos en lead_actividad (WAS deja de hacerlo)
  ('flag.bandeja_web',        'false'),      -- se ve /bandeja
  ('flag.salida_web',         'false'),      -- se puede escribir desde la web (sale por el agente o la Cloud API)
  ('flag.cloud_api',          'false'),
  ('flag.meta_dm',            'false'),      -- Messenger e Instagram: guardar todos los mensajes y responder
  ('flag.correo_entrante',    'false'),
  ('asignacion.por_defecto',  'null'),       -- id de vendedor; null = el administrador de menor id
  ('anotar.quieto_min',       '5'),
  ('meta.human_agent',        'false'),      -- true cuando Meta apruebe el permiso human_agent (responder hasta 7 días)
  ('retencion.meses',         '24');

create table __ESQ__.omni_agentes (
  id uuid primary key default gen_random_uuid(),
  id_vendedor bigint not null references __ESQ__.vendedores(id),
  equipo text not null check (length(equipo) between 1 and 80),
  version text not null check (length(version) <= 20),
  ultimo_latido timestamptz not null default now(),
  creado_en timestamptz not null default now(),
  revocado_en timestamptz
);

create table __ESQ__.omni_canales (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('whatsapp_escritorio','whatsapp_cloud','correo','messenger','instagram',
                                     'formulario_meta','formulario_web','llamada','nota')),
  nombre text not null check (length(nombre) between 1 and 60),
  identificador text not null,               -- whatsapp: dígitos E.164 sin +; correo: dirección; meta: id de página / cuenta IG; manuales: 'manual'
  id_pais bigint not null references __ESQ__.paises(id),
  id_vendedor_dueno bigint references __ESQ__.vendedores(id),
  compartido boolean not null default false,
  captura_desconocidos boolean not null default false,  -- guarda contenido de quien no es lead (solo canales comerciales)
  id_agente uuid references __ESQ__.omni_agentes(id) on delete set null,
  externo jsonb not null default '{}',       -- ids del proveedor (phone_number_id, waba_id, page_id). NUNCA secretos.
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (tipo, identificador),
  check (compartido or id_vendedor_dueno is not null)
);

create table __ESQ__.omni_identidades (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('telefono','email','psid','igsid')),
  valor text not null check (length(valor) between 3 and 200),
  id_clientify bigint,                        -- null: aún sin lead
  estado text not null default 'sin_lead' check (estado in ('resuelta','ambigua','sin_lead')),
  candidatos bigint[] not null default '{}',
  nombre_visible text check (length(nombre_visible) <= 120),
  decidido_por bigint references __ESQ__.vendedores(id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (tipo, valor)
);
create index omni_identidades_lead on __ESQ__.omni_identidades (id_clientify) where id_clientify is not null;

create table __ESQ__.omni_conversaciones (
  id uuid primary key default gen_random_uuid(),
  id_canal uuid not null references __ESQ__.omni_canales(id),
  id_identidad uuid not null references __ESQ__.omni_identidades(id),
  id_clientify bigint,
  id_pais bigint not null references __ESQ__.paises(id),
  estado text not null default 'abierta' check (estado in ('abierta','pendiente','resuelta','pospuesta')),
  pospuesta_hasta timestamptz,
  id_asignado bigint references __ESQ__.vendedores(id),
  ultimo_mensaje_en timestamptz,
  ultimo_entrante_en timestamptz,             -- abre la ventana de 24 h (Cloud API, Messenger, Instagram)
  ultimo_saliente_en timestamptz,
  primera_respuesta_en timestamptz,           -- primera salida humana después del primer entrante sin responder
  no_leidos int not null default 0 check (no_leidos >= 0),
  anotado_hasta timestamptz,                  -- hasta qué mensaje quedó escrito en lead_actividad
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (id_canal, id_identidad),
  check (estado <> 'pospuesta' or pospuesta_hasta is not null)
);
create index omni_conv_lead on __ESQ__.omni_conversaciones (id_clientify);
create index omni_conv_bandeja on __ESQ__.omni_conversaciones (id_asignado, estado, ultimo_mensaje_en desc);
create index omni_conv_pais on __ESQ__.omni_conversaciones (id_pais, estado, ultimo_mensaje_en desc);

create table __ESQ__.omni_mensajes (
  id uuid primary key default gen_random_uuid(),
  id_conversacion uuid not null references __ESQ__.omni_conversaciones(id) on delete cascade,
  clave text not null unique,                 -- idempotencia: '<id_canal>:<id_externo>' o 'web:<uuid del navegador>'
  id_externo text,                            -- id del proveedor (Baileys key.id, wamid, mid, Gmail id)
  direccion text not null check (direccion in ('entrante','saliente','interno')),
  tipo text not null check (tipo in ('texto','imagen','video','audio','documento','sticker','ubicacion','contacto',
                                     'plantilla','reaccion','formulario','llamada','nota','sistema')),
  cuerpo text check (length(cuerpo) <= 8000),
  autor_tipo text not null check (autor_tipo in ('cliente','vendedor','asistente','sistema')),
  id_autor bigint references __ESQ__.vendedores(id),
  estado text not null check (estado in ('recibido','borrador','en_cola','enviado','entregado','leido','fallido','desconocido','cancelado')),
  error text check (length(error) <= 500),
  plantilla text,                             -- nombre de la plantilla (local o de Meta)
  ids_cotizacion bigint[] not null default '{}',
  id_programado bigint references __ESQ__.mensajes_programados(id),
  id_lead_actividad bigint,                   -- tramo en que quedó anotado
  responde_a uuid references __ESQ__.omni_mensajes(id),
  ocurrido_en timestamptz not null,
  creado_en timestamptz not null default now(),
  meta jsonb not null default '{}'            -- p. ej. {"via":"Ventas (+56 9 ...)", "etiqueta_meta":"HUMAN_AGENT"}
);
create index omni_msg_conv on __ESQ__.omni_mensajes (id_conversacion, ocurrido_en desc);
create unique index omni_msg_externo on __ESQ__.omni_mensajes (id_conversacion, id_externo) where id_externo is not null;
create index omni_msg_sin_anotar on __ESQ__.omni_mensajes (id_conversacion, ocurrido_en) where id_lead_actividad is null and direccion <> 'interno';

create table __ESQ__.omni_adjuntos (
  id uuid primary key default gen_random_uuid(),
  id_mensaje uuid not null references __ESQ__.omni_mensajes(id) on delete cascade,
  nombre text not null check (length(nombre) <= 200),
  mime text not null default 'application/octet-stream',
  tamano bigint check (tamano >= 0),
  bucket text,                                -- 'omni-adjuntos' | 'omni-adjuntos-sandbox'; null = todavía en el equipo
  ruta text,                                  -- '<id_conversacion>/<id_mensaje>/<nombre>'
  miniatura text check (length(miniatura) <= 16000),  -- base64 jpeg pequeño (la que trae WhatsApp)
  origen text not null default 'canal' check (origen in ('canal','cotizacion','lead_archivo','documento')),
  id_origen bigint,                           -- id de cotización / lead_archivos / documentos_comerciales
  creado_en timestamptz not null default now()
);
create index omni_adj_msg on __ESQ__.omni_adjuntos (id_mensaje);

create table __ESQ__.omni_salida (
  id uuid primary key default gen_random_uuid(),
  id_mensaje uuid not null unique references __ESQ__.omni_mensajes(id) on delete cascade,
  id_canal uuid not null references __ESQ__.omni_canales(id),
  estado text not null default 'en_cola' check (estado in ('en_cola','tomado','enviado','fallido','cancelado')),
  no_antes_de timestamptz not null default now(),
  intentos smallint not null default 0,
  max_intentos smallint not null default 5,
  tomado_por uuid references __ESQ__.omni_agentes(id),
  lease_hasta timestamptz,
  ultimo_error text check (length(ultimo_error) <= 500),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index omni_salida_cola on __ESQ__.omni_salida (id_canal, no_antes_de) where estado = 'en_cola';

create table __ESQ__.omni_consentimientos (
  id bigint generated always as identity primary key,
  id_identidad uuid references __ESQ__.omni_identidades(id),
  id_clientify bigint,
  canal text not null check (canal in ('whatsapp','correo','messenger','instagram','todos')),
  estado text not null check (estado in ('optin','optout')),
  fuente text not null check (fuente in ('cliente_pidio','vendedor','formulario','importado_escritorio','sistema')),
  evidencia text check (length(evidencia) <= 500),
  id_vendedor bigint references __ESQ__.vendedores(id),
  registrado_en timestamptz not null default now(),
  check (id_identidad is not null or id_clientify is not null)
);
create index omni_consent_ident on __ESQ__.omni_consentimientos (id_identidad, canal, registrado_en desc);
create index omni_consent_lead on __ESQ__.omni_consentimientos (id_clientify, canal, registrado_en desc);

-- Vínculo de compatibilidad con lo que ya programa el cotizador.
alter table __ESQ__.mensajes_programados add column if not exists id_mensaje_omni uuid references __ESQ__.omni_mensajes(id);

-- Aplicado el 28-12-2026 en sandbox y public (reemplazar "public" por "sandbox" para pruebas).
-- 1. Funciones internas: solo las llaman otras funciones SECURITY DEFINER.
-- 2. Rendiciones y cuenta del rendidor: la vista aplica la misma regla que la tabla.
-- Se ejecuta una sola vez: repetirlo vuelve a envolver las vistas (inofensivo, pero innecesario).
do $$
declare f text; def text;
begin
  set local search_path = public;
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('_asiento','_linea','_fusionar_fichas') loop
    execute 'revoke execute on function public.'||f||' from public, anon, authenticated';
  end loop;

  def := rtrim(pg_get_viewdef('public.v_rendiciones'::regclass), ';');
  execute 'create or replace view public.v_rendiciones as select q.* from ('||def||') q where public.fin_puede_ver_rendicion(q.id_rendicion)';

  def := rtrim(pg_get_viewdef('public.v_cuenta_rendidor'::regclass), ';');
  execute 'create or replace view public.v_cuenta_rendidor as select q.* from ('||def||') q where q.id_pais in (select public.paises_visibles()) and (public.fin_pagar_gastos() or (public.fin_rendir_gastos() and q.id_interlocutor = (select m.id_interlocutor from public.mi_vendedor() m)))';
end $$;

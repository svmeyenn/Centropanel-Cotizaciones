-- El administrador asigna la clave que el escriba (ya no solo una generada) y decide si se
-- pide cambiarla al entrar. Los accesos son los mismos en produccion y en pruebas, por eso las
-- reglas miran siempre la ficha de public:
--   * solo cambia claves ajenas quien es Administrador activo tambien en produccion;
--   * la clave de un super administrador (perfil 1) solo la cambia otro super administrador.
-- Aplicada en sandbox y en public (29-12-2026). Para public, cambiar 'sandbox' por 'public' en s.
do $mig$
declare
  s text := 'sandbox';
begin
  execute replace($q$
    drop function if exists #.blanquear_clave(bigint, text);
    create or replace function #.blanquear_clave(p_vendedor bigint, p_clave text, p_forzar boolean default true)
    returns jsonb language plpgsql security definer set search_path to '#', 'public', 'extensions' as $f$
    declare v_user uuid; v_nombre text;
    begin
      if not coalesce(#.es_admin_usuarios(), false) or not exists (
        select 1 from public.vendedores where user_id = auth.uid() and activo and rol = 'Administrador') then
        raise exception 'Solo un administrador del sistema puede asignar claves.' using errcode = 'check_violation';
      end if;
      if p_clave is null or length(p_clave) < 8 then
        raise exception 'La clave debe tener al menos 8 caracteres.' using errcode = 'check_violation';
      end if;

      select user_id, nombre into v_user, v_nombre from #.vendedores where id = p_vendedor;
      if v_user is null then
        raise exception 'Ese usuario no tiene acceso creado.' using errcode = 'check_violation';
      end if;
      if v_user = auth.uid() then
        raise exception 'Su propia clave se cambia en "Cambiar mi clave".' using errcode = 'check_violation';
      end if;
      if (exists (select 1 from public.vendedores where user_id = v_user and id_perfil = 1)
          or exists (select 1 from #.vendedores where user_id = v_user and id_perfil = 1))
         and not exists (select 1 from public.vendedores where user_id = auth.uid() and activo and id_perfil = 1) then
        raise exception 'La clave de un super administrador solo la cambia otro super administrador.'
          using errcode = 'check_violation';
      end if;

      update auth.users
      set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf')),
          email_confirmed_at = coalesce(email_confirmed_at, now()),
          updated_at = now()
      where id = v_user;
      delete from auth.sessions where user_id = v_user;
      update #.vendedores set debe_cambiar_password = coalesce(p_forzar, true) where id = p_vendedor;

      return jsonb_build_object('ok', true, 'nombre', v_nombre);
    end;
    $f$;
    revoke all on function #.blanquear_clave(bigint, text, boolean) from public, anon;
    grant execute on function #.blanquear_clave(bigint, text, boolean) to authenticated, service_role;
  $q$, '#', s);
  notify pgrst, 'reload schema';
end $mig$;

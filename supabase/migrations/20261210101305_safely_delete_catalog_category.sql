-- A permanent deletion must never cascade to subcategories, even if a
-- subcategory is being added by another administrator at the same time.
alter table public.categories
  drop constraint categories_parent_id_fkey,
  add constraint categories_parent_id_fkey
    foreign key (parent_id) references public.categories(id) on delete restrict;

create function public.delete_catalog_category(actor_id uuid, category_id uuid)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  removed_image_path text;
begin
  if not exists (select 1 from public.admin_permissions where user_id = actor_id) then
    raise sqlstate 'PT403' using message = 'Acceso reservado al equipo de CoachConnect';
  end if;

  delete from public.categories where id = category_id
    returning image_path into removed_image_path;
  if not found then
    raise sqlstate 'PT404' using message = 'Categoría no encontrada';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id)
    values (actor_id, 'category.deleted', 'category', category_id::text);
  return jsonb_build_object('image_path', removed_image_path);
exception when foreign_key_violation then
  raise sqlstate 'PT409' using message = 'La categoría tiene subcategorías o servicios asociados. Puedes archivarla o quitar esas asociaciones antes de eliminarla.';
end;
$$;

revoke all on function public.delete_catalog_category(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_catalog_category(uuid, uuid) to service_role;

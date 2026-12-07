alter table public.categories
  add column image_path text,
  add column image_hidden boolean not null default false,
  add column icon_key text check (icon_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(icon_key) <= 64),
  add constraint category_image_only_on_root check (
    image_path is null or (parent_id is null and not image_hidden)
  );

-- These files are served on the public homepage. Only the API can write,
-- list, or delete objects in the bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('category-images', 'category-images', true, 3145728, array['image/jpeg', 'image/png', 'image/webp']);

create function public.set_category_image(actor_id uuid, category_id uuid, object_path text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  category public.categories;
  previous_path text;
begin
  if not exists (select 1 from public.admin_permissions where user_id = actor_id) then
    raise sqlstate 'PT403' using message = 'Acceso reservado al equipo de CoachConnect';
  end if;
  select * into category from public.categories where id = category_id for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Categoría no encontrada';
  end if;
  if category.parent_id is not null then
    raise sqlstate 'PT422' using message = 'Solo las categorías principales pueden tener imagen';
  end if;
  if object_path is not null and object_path !~ (
    '^' || category_id::text || '/[0-9a-f]{32}\.(jpg|png|webp)$'
  ) then
    raise sqlstate 'PT422' using message = 'Ruta de imagen no válida';
  end if;

  previous_path := category.image_path;
  if object_path is distinct from previous_path or category.image_hidden is distinct from (object_path is null) then
    update public.categories set image_path = object_path, image_hidden = (object_path is null)
      where id = category_id returning * into category;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id)
      values (actor_id, case when object_path is null then 'category.image.removed' else 'category.image.updated' end,
        'category', category_id::text);
  end if;
  return jsonb_build_object('category', to_jsonb(category), 'previous_path', previous_path);
end;
$$;
revoke all on function public.set_category_image(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_category_image(uuid, uuid, text) to service_role;

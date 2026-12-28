-- Ejecutar únicamente en una base descartable con las migraciones aplicadas.
begin;
insert into auth.users (id,email) values
 ('00000000-0000-4000-a000-000000000151','instagram-admin@example.invalid'),
 ('00000000-0000-4000-a000-000000000152','instagram-user@example.invalid');
insert into public.landing_admin_users (user_id,is_active) values
 ('00000000-0000-4000-a000-000000000151',true),
 ('00000000-0000-4000-a000-000000000152',false);
insert into public.landing_instagram_posts (title,post_url,image_path,status,sort_order) values
 ('Primera','https://www.instagram.com/p/abc/','instagram/00000000-0000-4000-a000-000000000151.webp','published',0),
 ('Segunda','https://www.instagram.com/reel/def/','instagram/00000000-0000-4000-a000-000000000152.webp','published',2),
 ('Oculta','https://www.instagram.com/p/ghi/','instagram/00000000-0000-4000-a000-000000000153.webp','draft',1);
set local role anon;
do $$
begin
 if (select array_agg(title order by sort_order,id) from public.landing_instagram_posts)
    is distinct from array['Primera','Segunda'] then raise exception 'Visibilidad u orden incorrecto'; end if;
 begin
  delete from public.landing_instagram_posts;
  raise exception 'Anónimo pudo eliminar';
 exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000152","user_metadata":{"is_admin":true}}';
do $$
begin
 if (select count(*) from public.landing_instagram_posts) <> 2 then raise exception 'Lectura privada no autorizada'; end if;
 update public.landing_instagram_posts set status='paused';
 if found then raise exception 'Usuario sin permiso pudo editar'; end if;
 delete from public.landing_instagram_posts;
 if found then raise exception 'Usuario sin permiso pudo borrar'; end if;
 begin
  insert into public.landing_instagram_posts(title,post_url,image_path)
    values('No autorizada','https://www.instagram.com/p/test/','instagram/00000000-0000-4000-a000-000000000154.webp');
  raise exception 'Usuario sin permiso pudo crear';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000151"}';
do $$
declare entry_id uuid;
begin
 if (select count(*) from public.landing_instagram_posts) <> 3 then raise exception 'Admin no ve borradores'; end if;
 if not exists (select 1 from public.landing_instagram_posts
    where title='Primera' and image_path='instagram/00000000-0000-4000-a000-000000000151.webp')
    then raise exception 'La publicación anterior perdió su ruta de imagen'; end if;
 insert into public.landing_instagram_posts(title,post_url)
   values('Nueva','https://www.instagram.com/p/test/')
   returning id into entry_id;
 if not exists (select 1 from public.landing_instagram_posts where id=entry_id and image_path is null)
    then raise exception 'No se guardó la publicación sin imagen'; end if;
 update public.landing_instagram_posts set status='published' where id=entry_id;
 if not found then raise exception 'Admin no pudo publicar'; end if;
 update public.landing_instagram_posts set status='paused' where id=entry_id;
 if not found then raise exception 'Admin no pudo despublicar'; end if;
 begin
  update public.landing_instagram_posts set post_url='https://instagram.com.evil.test/p/a/' where id=entry_id;
  raise exception 'Enlace externo aceptado';
 exception when check_violation then null; end;
 begin
  update public.landing_instagram_posts set image_path='news/00000000-0000-4000-a000-000000000154.webp' where id=entry_id;
  raise exception 'Ruta ajena aceptada';
 exception when check_violation then null; end;
 delete from public.landing_instagram_posts where id=entry_id;
 if not found then raise exception 'Admin no pudo borrar'; end if;
end $$;
rollback;

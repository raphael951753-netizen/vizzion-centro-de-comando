-- Armazenamento privado para anexos usados em publicacoes agendadas.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vizzion-post-media',
  'vizzion-post-media',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/mp4',
    'text/csv',
    'text/plain',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]::text[]
)
on conflict (id) do nothing;

alter table public.vizzion_post_schedules
  add column if not exists media_path text,
  add column if not exists media_mime_type text,
  add column if not exists media_name text;

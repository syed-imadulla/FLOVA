/**
 * Minimal local-only Supabase schema stubs (auth + storage) for PGlite tests.
 * Never used in production; lets all forward-only migrations execute cleanly in WASM Postgres.
 */
export async function setupPgliteSupabaseStubs(db) {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;

    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb default '{}'::jsonb
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;

    create schema storage;
    create table storage.buckets (
      id text primary key,
      name text not null,
      public boolean not null default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text references storage.buckets (id),
      name text not null,
      owner uuid,
      created_at timestamptz not null default now()
    );
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select case
        when position('/' in name) > 0 then string_to_array(regexp_replace(name, '/[^/]*$', ''), '/')
        else array[]::text[]
      end
    $$;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, update, delete on storage.objects to authenticated;
    grant execute on function storage.foldername(text) to authenticated, anon;
  `);
}

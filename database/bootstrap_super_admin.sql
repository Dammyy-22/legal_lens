-- One-time secure Super Admin bootstrap template.
-- Run ONLY in Supabase Dashboard -> SQL Editor (trusted owner context)
-- AFTER applying database/super_admin_rbac_migration.sql.
-- Replace 'owner@your-domain.example' with the verified owner account email.
-- NEVER commit real administrator emails, passwords, or tokens to source control.

do $$
declare
    v_owner_email text := 'owner@your-domain.example';
    v_user_id uuid;
    v_role_id uuid;
begin
    select id into v_user_id
    from auth.users
    where lower(email) = lower(v_owner_email)
    limit 1;

    if v_user_id is null then
        raise exception 'Owner account % not found in auth.users. Sign up first before bootstrapping.', v_owner_email;
    end if;

    select id into v_role_id
    from public.admin_roles
    where key = 'super_admin'
    limit 1;

    if v_role_id is null then
        raise exception 'super_admin role missing. Apply database/super_admin_rbac_migration.sql first.';
    end if;

    insert into public.admin_user_roles (user_id, role_id, assigned_by, reason)
    values (v_user_id, v_role_id, v_user_id, 'Initial platform owner bootstrap')
    on conflict do nothing;

    insert into public.admin_audit_events (
        actor_id, actor_email, actor_roles, action, target_type, target_id, outcome, reason
    )
    values (
        v_user_id,
        v_owner_email,
        array['super_admin'],
        'rbac.bootstrap_super_admin',
        'user',
        v_user_id::text,
        'success',
        'Initial platform owner bootstrap via SQL Editor'
    );
end $$;

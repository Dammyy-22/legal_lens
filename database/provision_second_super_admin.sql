-- Secure Second Super Admin Provisioning Template (P1)
-- Run ONLY in Supabase Dashboard -> SQL Editor (trusted owner context)
-- AFTER:
--   1. database/super_admin_rbac_migration.sql is applied
--   2. First Super Admin is bootstrapped via database/bootstrap_super_admin.sql
--   3. Second administrator has signed up via normal Auth flow and enabled strong password + MFA
--
-- NEVER commit real administrator emails, passwords, recovery codes, or tokens to source control.

do $$
declare
    v_primary_email text := 'primary-owner@your-domain.example';
    v_second_email  text := 'second-super-admin@your-domain.example';
    v_primary_id    uuid;
    v_second_id     uuid;
    v_role_id       uuid;
    v_active_count  integer;
begin
    if lower(v_primary_email) = lower(v_second_email) then
        raise exception 'Second Super Admin must use a distinct email identity from the primary owner.';
    end if;

    select id into v_primary_id from auth.users where lower(email) = lower(v_primary_email) limit 1;
    select id into v_second_id from auth.users where lower(email) = lower(v_second_email) limit 1;

    if v_primary_id is null then
        raise exception 'Primary Super Admin % not found in auth.users.', v_primary_email;
    end if;
    if v_second_id is null then
        raise exception 'Second Super Admin account % not found in auth.users. Complete signup first.', v_second_email;
    end if;

    select id into v_role_id from public.admin_roles where key = 'super_admin' limit 1;
    if v_role_id is null then
        raise exception 'super_admin role not found. Apply database/super_admin_rbac_migration.sql first.';
    end if;

    insert into public.admin_user_roles (user_id, role_id, assigned_by, reason)
    values (v_second_id, v_role_id, v_primary_id, 'Provisioned independent second Super Admin for dual control & recovery')
    on conflict do nothing;

    insert into public.admin_audit_events (
        actor_id, actor_email, actor_roles, action, target_type, target_id, outcome, reason
    ) values (
        v_primary_id,
        v_primary_email,
        array['super_admin'],
        'rbac.provision_second_super_admin',
        'user',
        v_second_id::text,
        'success',
        'Independent second Super Admin provisioned for two-person approvals and lockout resilience'
    );

    select count(distinct aur.user_id) into v_active_count
    from public.admin_user_roles aur
    join public.admin_roles r on r.id = aur.role_id
    where r.key = 'super_admin'
      and aur.revoked_at is null
      and (aur.expires_at is null or aur.expires_at > now());

    if v_active_count < 2 then
        raise exception 'Expected at least 2 active Super Admin accounts, found %', v_active_count;
    end if;

    raise notice 'Verified % active independent Super Admin accounts.', v_active_count;
end $$;

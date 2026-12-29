-- Automated PostgreSQL RBAC & security invariant tests for Super Admin Console.
-- Run in CI / local Postgres after database/super_admin_rbac_migration.sql.
-- Note: To verify non-destructive rollback in CI, seed unrelated public.legal_sources
-- or public.conversations rows before running database/rollbacks/super_admin_rbac_rollback.sql,
-- confirm those rows remain intact after rollback, then re-apply the migration and re-run this file.

do $$
declare
    v_user_a uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    v_user_b uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    v_user_c uuid := 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    v_super_role uuid;
    v_support_role uuid;
    v_audit_id uuid;
    v_sec_id uuid;
    v_note_id uuid;
    v_approval_id uuid;
    v_row_count integer;
    v_blocked boolean;
begin
    -- Ensure synthetic auth users exist for FK checks.
    insert into auth.users (id, email)
    values
        (v_user_a, 'super@test.local'),
        (v_user_b, 'support@test.local'),
        (v_user_c, 'member@test.local')
    on conflict (id) do nothing;

    select id into v_super_role from public.admin_roles where key = 'super_admin';
    select id into v_support_role from public.admin_roles where key = 'support_admin';

    if v_super_role is null or v_support_role is null then
        raise exception 'FAIL: Seeded admin_roles (super_admin/support_admin) missing';
    end if;

    -- 1. Seed single Super Admin and Support Admin.
    insert into public.admin_user_roles (user_id, role_id, reason)
    values (v_user_a, v_super_role, 'test'), (v_user_b, v_support_role, 'test')
    on conflict do nothing;

    -- 2. Verify last active Super Admin cannot be revoked.
    v_blocked := false;
    begin
        update public.admin_user_roles
           set revoked_at = now()
         where user_id = v_user_a and role_id = v_super_role and revoked_at is null;
    exception when check_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Last active Super Admin revocation was allowed';
    end if;

    -- 3. Verify protected super_admin role cannot be deleted.
    v_blocked := false;
    begin
        delete from public.admin_roles where id = v_super_role;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Protected super_admin role deletion was allowed';
    end if;

    -- 4. Verify audit log immutability (UPDATE & DELETE must fail).
    insert into public.admin_audit_events (actor_id, action, target_type, target_id, outcome)
    values (v_user_a, 'test.immutable', 'system', 'self', 'success')
    returning id into v_audit_id;

    insert into public.security_events (severity, event_type, actor_id, action_attempted, outcome)
    values ('low', 'test_event', v_user_a, 'test.check', 'detected')
    returning id into v_sec_id;

    insert into public.admin_internal_notes (subject_user_id, author_id, note, category)
    values (v_user_c, v_user_a, 'Synthetic internal test note', 'general')
    returning id into v_note_id;

    insert into public.admin_approval_requests (
        action_type, target_resource, reason, requester_id, status
    ) values (
        'modify_root_permissions', 'role:test', 'Synthetic pending approval test record', v_user_a, 'pending'
    ) returning id into v_approval_id;

    v_blocked := false;
    begin
        update public.admin_audit_events set outcome = 'denied' where id = v_audit_id;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: admin_audit_events UPDATE was allowed';
    end if;

    v_blocked := false;
    begin
        delete from public.admin_audit_events where id = v_audit_id;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: admin_audit_events DELETE was allowed';
    end if;

    -- 5. Verify two-person approval rejects self-approval.
    v_blocked := false;
    begin
        insert into public.admin_approval_requests (
            action_type, target_resource, reason, requester_id, approver_id, status
        ) values (
            'modify_root_permissions', 'role:super_admin', 'Self approval negative test payload',
            v_user_a, v_user_a, 'approved'
        );
    exception when check_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Self-approval was allowed on admin_approval_requests';
    end if;

    -- 6. Verify secret keys are rejected by platform_settings CHECK constraint.
    v_blocked := false;
    begin
        insert into public.platform_settings (key, category, value)
        values ('openrouter_api_key', 'ai_limits', '"sk-test"'::jsonb);
    exception when check_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Secret-like key was accepted in platform_settings';
    end if;

    -- 7. Verify support_admin role permission checks and direct write denial under simulated JWT.
    perform set_config('request.jwt.claim.sub', v_user_b::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
    set local role authenticated;

    if not public.has_admin_permission('support.manage') then
        raise exception 'FAIL: support_admin should hold support.manage';
    end if;
    if public.has_admin_permission('permissions.manage') then
        raise exception 'FAIL: support_admin must NOT hold permissions.manage';
    end if;
    if public.has_admin_permission('billing.manage') then
        raise exception 'FAIL: support_admin must NOT hold billing.manage';
    end if;
    if public.has_admin_permission('legal_content.publish') then
        raise exception 'FAIL: support_admin must NOT hold legal_content.publish';
    end if;

    v_blocked := false;
    begin
        update public.admin_roles set name = 'Tampered Role' where key = 'support_admin';
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: support_admin must NOT directly UPDATE admin_roles';
    end if;

    v_blocked := false;
    begin
        insert into public.admin_role_permissions (role_id, permission_key)
        values (v_support_role, 'permissions.manage');
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: support_admin must NOT directly INSERT into admin_role_permissions';
    end if;

    reset role;

    -- 8. Verify ordinary authenticated user isolation & privilege-escalation denial.
    perform set_config('request.jwt.claim.sub', v_user_c::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_user_c::text, 'role', 'authenticated')::text, true);
    set local role authenticated;

    if public.is_any_admin() then
        raise exception 'FAIL: ordinary user must NOT satisfy is_any_admin()';
    end if;

    select count(*) into v_row_count from public.admin_audit_events;
    if v_row_count <> 0 then
        raise exception 'FAIL: ordinary user saw % rows in admin_audit_events', v_row_count;
    end if;

    select count(*) into v_row_count from public.security_events;
    if v_row_count <> 0 then
        raise exception 'FAIL: ordinary user saw % rows in security_events', v_row_count;
    end if;

    select count(*) into v_row_count from public.admin_internal_notes;
    if v_row_count <> 0 then
        raise exception 'FAIL: ordinary user saw % rows in admin_internal_notes', v_row_count;
    end if;

    select count(*) into v_row_count from public.admin_approval_requests;
    if v_row_count <> 0 then
        raise exception 'FAIL: ordinary user saw % rows in admin_approval_requests', v_row_count;
    end if;

    v_blocked := false;
    begin
        insert into public.admin_user_roles (user_id, role_id, reason)
        values (v_user_c, v_super_role, 'Self escalation attempt');
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: ordinary user INSERT into admin_user_roles was allowed';
    end if;

    v_blocked := false;
    begin
        update public.platform_settings set value = 'true'::jsonb where key = 'maintenance_mode';
        get diagnostics v_row_count = row_count;
        if v_row_count = 0 then v_blocked := true; end if;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: ordinary user UPDATE on platform_settings was allowed';
    end if;

    v_blocked := false;
    begin
        update public.feature_flags set enabled = false where key = 'ai_assistant';
        get diagnostics v_row_count = row_count;
        if v_row_count = 0 then v_blocked := true; end if;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: ordinary user UPDATE on feature_flags was allowed';
    end if;

    reset role;

    -- 9. Clean up synthetic approval test row? Keep or clean strictly as service_role/postgres.
    delete from public.admin_approval_requests where id = v_approval_id;
    delete from public.admin_internal_notes where id = v_note_id;
    delete from public.security_events where id = v_sec_id;

    raise notice 'ALL super_admin_rbac_test CHECKS PASSED';
end $$;

-- Automated PostgreSQL security & constraint tests for Super Admin Secure Access Gateway.
-- Run after database/super_admin_rbac_migration.sql and database/admin_gateway_migration.sql.

do $$
declare
    v_user_a uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    v_user_c uuid := 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    v_blocked boolean;
begin
    insert into auth.users (id, email)
    values (v_user_a, 'gw-admin@test.local'), (v_user_c, 'gw-member@test.local')
    on conflict (id) do nothing;

    -- 1. Verify valid gateway session creation and unique token_hash constraint.
    insert into public.admin_gateway_sessions (
        token_hash, user_id, puzzle_verified_at, password_verified_at,
        question_verified_at, mfa_verified_at, mfa_method, expires_at
    ) values (
        repeat('b', 64), v_user_a, now(), now(), now(), now(), 'totp', now() + interval '2 hours'
    );

    v_blocked := false;
    begin
        insert into public.admin_gateway_sessions (
            token_hash, user_id, puzzle_verified_at, password_verified_at,
            question_verified_at, mfa_verified_at, mfa_method, expires_at
        ) values (
            repeat('b', 64), v_user_a, now(), now(), now(), now(), 'totp', now() + interval '2 hours'
        );
    exception when unique_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Duplicate admin_gateway_sessions.token_hash was allowed';
    end if;

    -- 2. Verify invalid mfa_method CHECK constraint.
    v_blocked := false;
    begin
        insert into public.admin_gateway_sessions (
            token_hash, user_id, puzzle_verified_at, password_verified_at,
            question_verified_at, mfa_verified_at, mfa_method, expires_at
        ) values (
            repeat('c', 64), v_user_a, now(), now(), now(), now(), 'sms_weak', now() + interval '2 hours'
        );
    exception when check_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Invalid mfa_method was allowed';
    end if;

    -- 3. Verify short predictable question_prompt CHECK constraint.
    v_blocked := false;
    begin
        insert into public.admin_security_questions (user_id, question_prompt, answer_hash)
        values (v_user_a, 'Pet?', repeat('d', 40));
    exception when check_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Overly short question_prompt was allowed';
    end if;

    -- 4. Verify authenticated ordinary user is completely denied access to all 5 tables.
    perform set_config('request.jwt.claim.sub', v_user_c::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_user_c::text, 'role', 'authenticated')::text, true);
    set local role authenticated;

    v_blocked := false;
    begin
        perform 1 from public.admin_gateway_challenges limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then raise exception 'FAIL: authenticated read admin_gateway_challenges'; end if;

    v_blocked := false;
    begin
        perform 1 from public.admin_security_questions limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then raise exception 'FAIL: authenticated read admin_security_questions'; end if;

    v_blocked := false;
    begin
        perform 1 from public.admin_email_otps limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then raise exception 'FAIL: authenticated read admin_email_otps'; end if;

    v_blocked := false;
    begin
        perform 1 from public.admin_recovery_codes limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then raise exception 'FAIL: authenticated read admin_recovery_codes'; end if;

    v_blocked := false;
    begin
        perform 1 from public.admin_gateway_sessions limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then raise exception 'FAIL: authenticated read admin_gateway_sessions'; end if;

    v_blocked := false;
    begin
        insert into public.admin_gateway_sessions (
            token_hash, user_id, puzzle_verified_at, password_verified_at,
            question_verified_at, mfa_verified_at, mfa_method, expires_at
        ) values (
            repeat('f', 64), v_user_c, now(), now(), now(), now(), 'totp', now() + interval '2 hours'
        );
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then raise exception 'FAIL: authenticated inserted admin_gateway_sessions'; end if;

    reset role;

    delete from public.admin_gateway_sessions where token_hash = repeat('b', 64);

    raise notice 'ALL admin_gateway_test CHECKS PASSED';
end $$;

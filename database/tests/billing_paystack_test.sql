-- Automated PostgreSQL RLS, integrity & idempotency tests for Paystack billing schema.
-- Run after database/billing_paystack_migration.sql.

do $$
declare
    v_user_a uuid := '11111111-1111-1111-1111-111111111111';
    v_user_b uuid := '22222222-2222-2222-2222-222222222222';
    v_plan_id uuid;
    v_sub_a uuid;
    v_tx_a uuid;
    v_count integer;
    v_blocked boolean;
begin
    insert into auth.users (id, email)
    values (v_user_a, 'billing-a@test.local'), (v_user_b, 'billing-b@test.local')
    on conflict (id) do nothing;

    select id into v_plan_id from public.subscription_plans where code = 'individual_monthly';
    if v_plan_id is null then
        raise exception 'FAIL: individual_monthly plan seed missing';
    end if;

    insert into public.user_subscriptions (user_id, plan_id, status)
    values (v_user_a, v_plan_id, 'active')
    returning id into v_sub_a;

    insert into public.payment_transactions (
        user_id, subscription_id, plan_id, reference, amount_kobo, currency, status
    ) values (
        v_user_a, v_sub_a, v_plan_id, 'LL-TEST-REF-0001', 500000, 'NGN', 'success'
    ) returning id into v_tx_a;

    -- 1. Negative transaction amount must fail CHECK constraint.
    v_blocked := false;
    begin
        insert into public.payment_transactions (
            user_id, plan_id, reference, amount_kobo, currency, status
        ) values (
            v_user_a, v_plan_id, 'LL-TEST-NEG-0001', -100, 'NGN', 'failed'
        );
    exception when check_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Negative amount_kobo was allowed';
    end if;

    -- 2. Duplicate webhook event_id must fail UNIQUE constraint.
    insert into public.payment_webhook_events (provider, event_id, event_type, payload_hash, signature_valid, processing_status)
    values ('paystack', 'evt_test_dup_0001', 'charge.success', repeat('a', 64), true, 'processed');

    v_blocked := false;
    begin
        insert into public.payment_webhook_events (provider, event_id, event_type, payload_hash, signature_valid, processing_status)
        values ('paystack', 'evt_test_dup_0001', 'charge.success', repeat('a', 64), true, 'received');
    exception when unique_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Duplicate webhook event_id was allowed';
    end if;

    -- 3. Duplicate active refund on same transaction must fail partial unique index.
    insert into public.payment_refunds (transaction_id, amount_kobo, currency, reason, status)
    values (v_tx_a, 500000, 'NGN', 'Test duplicate refund guard', 'pending');

    v_blocked := false;
    begin
        insert into public.payment_refunds (transaction_id, amount_kobo, currency, reason, status)
        values (v_tx_a, 100000, 'NGN', 'Second concurrent refund', 'processing');
    exception when unique_violation then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Duplicate active refund on same transaction was allowed';
    end if;

    -- 4. User B must NOT see User A's subscription or transaction, and cannot write directly.
    perform set_config('request.jwt.claim.sub', v_user_b::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
    set local role authenticated;

    select count(*) into v_count from public.user_subscriptions where id = v_sub_a;
    if v_count <> 0 then
        raise exception 'FAIL: User B saw User A subscription';
    end if;

    select count(*) into v_count from public.payment_transactions where id = v_tx_a;
    if v_count <> 0 then
        raise exception 'FAIL: User B saw User A transaction';
    end if;

    v_blocked := false;
    begin
        insert into public.payment_transactions (user_id, plan_id, reference, amount_kobo, currency, status)
        values (v_user_b, v_plan_id, 'LL-FORGED-0001', 500000, 'NGN', 'success');
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Authenticated user directly inserted payment_transaction';
    end if;

    v_blocked := false;
    begin
        perform 1 from public.payment_webhook_events limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Authenticated user read payment_webhook_events';
    end if;

    v_blocked := false;
    begin
        perform 1 from public.payment_refunds limit 1;
    exception when insufficient_privilege then
        v_blocked := true;
    end;
    if not v_blocked then
        raise exception 'FAIL: Authenticated user read payment_refunds';
    end if;

    reset role;

    -- Cleanup synthetic test rows
    delete from public.payment_refunds where transaction_id = v_tx_a;
    delete from public.payment_webhook_events where event_id = 'evt_test_dup_0001';
    delete from public.payment_transactions where id = v_tx_a;
    delete from public.user_subscriptions where id = v_sub_a;

    raise notice 'ALL billing_paystack_test CHECKS PASSED';
end $$;

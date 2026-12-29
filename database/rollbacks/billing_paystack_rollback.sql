-- Reversible rollback for database/billing_paystack_migration.sql.
-- NOTE: Export financial ledger records (payment_transactions, payment_refunds, payment_webhook_events)
-- before rolling back in staging or production. Does NOT touch unrelated user/corpus/RBAC tables.

drop table if exists public.payment_webhook_events;
drop table if exists public.payment_refunds;
drop table if exists public.payment_transactions;
drop table if exists public.user_subscriptions;
drop table if exists public.subscription_plans;

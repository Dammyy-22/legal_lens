-- Reversible rollback for database/admin_gateway_migration.sql.
-- NOTE: Does NOT drop admin RBAC roles, audit logs, users, or legal corpus tables.
-- Dropping these tables immediately invalidates all active Super Admin gateway sessions.

drop table if exists public.admin_gateway_sessions;
drop table if exists public.admin_recovery_codes;
drop table if exists public.admin_email_otps;
drop table if exists public.admin_security_questions;
drop table if exists public.admin_gateway_challenges;

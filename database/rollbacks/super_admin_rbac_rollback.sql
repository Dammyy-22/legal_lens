-- Reversible rollback for database/super_admin_rbac_migration.sql.
-- Review carefully before running on any shared environment.
-- NOTE: Dropping these tables permanently removes admin RBAC assignments and audit logs.
-- Export admin_audit_events before rolling back in staging or production.

drop function if exists public.get_my_admin_access();
drop function if exists public.is_any_admin();
drop function if exists public.has_admin_permission(text);

drop trigger if exists trg_prevent_last_super_admin_removal on public.admin_user_roles;
drop function if exists public.prevent_last_super_admin_removal();

drop trigger if exists trg_protect_super_admin_role on public.admin_roles;
drop function if exists public.protect_super_admin_role();

drop trigger if exists trg_prevent_admin_audit_mutation on public.admin_audit_events;
drop function if exists public.prevent_admin_audit_mutation();

drop table if exists public.backup_verification_logs;
drop table if exists public.privacy_requests;
drop table if exists public.admin_approval_requests;
drop table if exists public.ai_agent_configs;
drop table if exists public.ai_provider_configs;
drop table if exists public.admin_setting_history;
drop table if exists public.feature_flags;
drop table if exists public.platform_settings;
drop table if exists public.support_ticket_messages;
drop table if exists public.support_tickets;
drop table if exists public.admin_internal_notes;
drop table if exists public.security_events;
drop table if exists public.admin_audit_events;
drop table if exists public.admin_user_roles;
drop table if exists public.admin_role_permissions;
drop table if exists public.admin_permissions;
drop table if exists public.admin_roles;

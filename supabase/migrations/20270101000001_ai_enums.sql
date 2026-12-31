-- T001 R11 audit vocabulary (specs/011-ai-connections/data-model.md). Own migration: enum values must be
-- committed before functions use them.

alter type public.audit_action add value if not exists 'ai_connected';
alter type public.audit_action add value if not exists 'ai_disconnected';
alter type public.audit_action add value if not exists 'ai_recording_changed';
alter type public.audit_action add value if not exists 'ai_report_saved';
alter type public.audit_action add value if not exists 'ai_report_deleted';

alter table public.audit_events drop constraint audit_events_target_type_check;
alter table public.audit_events add constraint audit_events_target_type_check
  check (target_type in ('user', 'invitation', 'preferences', 'session', 'account', 'account_group',
                         'category', 'tag', 'payee', 'transaction', 'person_rate', 'plan_item', 'plan_month',
                         'template', 'attachment', 'ai_connection', 'ai_report'));

-- Allow the exclusion events (SPEC 5) in the append-only ticket log.
alter table public.ticket_events drop constraint ticket_events_event_type_check;
alter table public.ticket_events add constraint ticket_events_event_type_check check (event_type in (
  'created', 'edited', 'acknowledged', 'status_changed', 'comment',
  'attachment_added', 'closure_requested', 'closure_approved', 'closure_rejected',
  'exclusion_requested', 'exclusion_approved', 'exclusion_rejected',
  'escalated', 'followup_sent', 'verification_overdue', 'cancelled'));

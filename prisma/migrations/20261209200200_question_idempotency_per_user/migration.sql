-- A retried first question has no conversation id yet, so the idempotency
-- key must be unique per user, not per conversation: otherwise the retry
-- would open a second conversation and pay for a second answer.
drop index public.messages_conversation_id_idempotency_key_key;
create unique index messages_user_id_idempotency_key_key
  on public.messages (user_id, idempotency_key);

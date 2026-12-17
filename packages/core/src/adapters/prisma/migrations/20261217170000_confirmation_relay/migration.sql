ALTER TABLE confirmation_send_keys
  ADD COLUMN call_id uuid,
  ADD COLUMN deadline timestamptz(3),
  ADD COLUMN next_message_id text,
  ADD COLUMN next_question_id uuid;

ALTER TABLE confirmation_send_keys
  ADD COLUMN answer_message_id text,
  ADD COLUMN answer_option bigint,
  ADD COLUMN answer_had_note boolean,
  ADD CONSTRAINT confirmation_send_key_answer CHECK (
    (answer_message_id IS NULL AND answer_option IS NULL AND answer_had_note IS NULL)
    OR (answer_message_id IS NOT NULL AND answer_option IS NOT NULL AND answer_had_note IS NOT NULL)
  );
CREATE INDEX confirmation_send_keys_question_idx
  ON confirmation_send_keys (fleet_id, question_id)
  WHERE question_id IS NOT NULL;
CREATE INDEX confirmation_send_keys_answer_message_idx
  ON confirmation_send_keys (fleet_id, answer_message_id)
  WHERE answer_message_id IS NOT NULL;

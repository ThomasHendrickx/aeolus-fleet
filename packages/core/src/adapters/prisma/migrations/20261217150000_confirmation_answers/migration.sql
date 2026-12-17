ALTER TABLE confirmation_send_keys ADD COLUMN answer_message_id text;
CREATE INDEX confirmation_send_keys_question_idx
  ON confirmation_send_keys (fleet_id, question_id)
  WHERE question_id IS NOT NULL;
CREATE INDEX confirmation_send_keys_answer_message_idx
  ON confirmation_send_keys (fleet_id, answer_message_id)
  WHERE answer_message_id IS NOT NULL;

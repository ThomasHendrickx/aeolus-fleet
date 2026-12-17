CREATE TABLE confirmation_send_keys (
  fleet_id text NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  sender_ship_id text NOT NULL,
  idempotency_key text NOT NULL,
  message_id text,
  question_id uuid,
  request_hash text,
  PRIMARY KEY (fleet_id, sender_ship_id, idempotency_key),
  CONSTRAINT confirmation_send_key_identity CHECK (
    (message_id IS NULL AND question_id IS NULL AND request_hash IS NULL)
    OR (message_id IS NOT NULL AND question_id IS NOT NULL AND request_hash IS NOT NULL)
  )
);

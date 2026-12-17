ALTER TABLE confirmation_send_keys
  ADD COLUMN recipient_ship_id text,
  ADD COLUMN is_withdrawn boolean NOT NULL DEFAULT false,
  ADD COLUMN withdrawal_message_id text;

UPDATE confirmation_send_keys AS k
SET recipient_ship_id = m.selector_ship_id
FROM messages AS m
WHERE m.fleet_id = k.fleet_id AND m.id = k.message_id;

CREATE UNIQUE INDEX confirmation_send_keys_sender_message_key
  ON confirmation_send_keys (fleet_id, sender_ship_id, message_id);

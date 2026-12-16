CREATE TABLE outside_calls (
  fleet_id text NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  proxy_ship_id text NOT NULL,
  call_id uuid NOT NULL,
  delivery_id text NOT NULL,
  calling_ship_id text NOT NULL,
  PRIMARY KEY (fleet_id, proxy_ship_id, call_id)
);

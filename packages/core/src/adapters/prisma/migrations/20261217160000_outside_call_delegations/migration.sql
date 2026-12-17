CREATE TABLE outside_call_delegations (
  fleet_id text NOT NULL,
  proxy_ship_id text NOT NULL,
  call_id uuid NOT NULL,
  agent_ship_id text NOT NULL,
  grantor_ship_id text NOT NULL,
  PRIMARY KEY (fleet_id, proxy_ship_id, call_id, agent_ship_id, grantor_ship_id),
  FOREIGN KEY (fleet_id, proxy_ship_id, call_id)
    REFERENCES outside_calls (fleet_id, proxy_ship_id, call_id) ON DELETE CASCADE
);

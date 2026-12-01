-- The last release report of each ship (docs/design/guard, section 8).
CREATE TABLE "release_reports" (
    "fleet_id" TEXT NOT NULL,
    "ship_id" TEXT NOT NULL,
    "reported_at" TIMESTAMPTZ(3) NOT NULL,
    "outcome" JSONB NOT NULL,

    CONSTRAINT "release_reports_pkey" PRIMARY KEY ("fleet_id","ship_id")
);

ALTER TABLE "release_reports" ADD CONSTRAINT "release_reports_fleet_id_fkey" FOREIGN KEY ("fleet_id") REFERENCES "fleets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "release_reports" ADD CONSTRAINT "release_reports_fleet_id_ship_id_fkey" FOREIGN KEY ("fleet_id", "ship_id") REFERENCES "ships"("fleet_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

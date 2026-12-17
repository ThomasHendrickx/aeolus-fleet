import { idSchema, type FleetId } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { OutsideCallDelegationKey, OutsideCallDelegations } from '../../domain/messaging/change-outside-call-delegation.js';
import type { Db } from './client.js';
import { Prisma } from './generated/client.js';

export function outsideCallDelegationStatement(fleetId: FleetId, key: OutsideCallDelegationKey): Prisma.Sql {
  return Prisma.sql`
    SELECT grantor_ship_id AS "grantorShipId"
    FROM outside_call_delegations
    WHERE fleet_id = ${fleetId} AND proxy_ship_id = ${key.proxyShipId}
      AND call_id = ${key.callId}::uuid AND agent_ship_id = ${key.agentShipId}
      AND grantor_ship_id = ${key.grantorShipId}
  `;
}

const grantsSchema = z.array(z.object({ grantorShipId: idSchema('ship') }));

export function createPrismaOutsideCallDelegations(db: Db): OutsideCallDelegations {
  return {
    async hasGrant(fleetId, key) {
      const [grant] = grantsSchema.parse(await db.$queryRaw(outsideCallDelegationStatement(fleetId, key)));
      return grant !== undefined;
    },
    async grant(fleetId, key) {
      await db.outsideCallDelegation.create({ data: { fleetId, ...key } });
    },
    async revoke(fleetId, key) {
      await db.outsideCallDelegation.deleteMany({ where: { fleetId, ...key } });
    },
  };
}

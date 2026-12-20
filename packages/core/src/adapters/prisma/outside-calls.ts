import { idSchema, type FleetId, type ShipId } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { DeliveryRepository, MessageRepository } from '../../domain/messaging/ports.js';
import type { OutsideCallRepository, ReadOutsideCall } from '../../domain/messaging/register-outside-call.js';
import type { Db } from './client.js';
import { Prisma } from './generated/client.js';

const originIdsSchema = z.array(z.object({
  deliveryId: idSchema('delivery'),
  callingShipId: idSchema('ship'),
}));

export function outsideCallByIdStatement(fleetId: FleetId, key: { proxyShipId: ShipId; callId: string }): Prisma.Sql {
  const { proxyShipId, callId } = key;
  return Prisma.sql`
    SELECT delivery_id AS "deliveryId", calling_ship_id AS "callingShipId"
    FROM outside_calls
    WHERE fleet_id = ${fleetId} AND proxy_ship_id = ${proxyShipId} AND call_id = ${callId}::uuid
  `;
}

export function createPrismaOutsideCallRepository(db: Db, origin: {
  deliveries: Pick<DeliveryRepository, 'findForUpdate'>;
  messages: Pick<MessageRepository, 'find'>;
}): OutsideCallRepository & ReadOutsideCall {
  const find: ReadOutsideCall['find'] = async (fleetId, key) => {
    const [registered] = originIdsSchema.parse(await db.$queryRaw(outsideCallByIdStatement(fleetId, key)));
    return registered && { ...registered, fleetId, proxyShipId: key.proxyShipId, callId: key.callId };
  };
  return {
    find,
    async findForUpdate(fleetId, key) {
      const { proxyShipId, callId } = key;
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${fleetId}), hashtext(${`outside-call:${proxyShipId}:${callId}`}))`;
      return find(fleetId, key);
    },

    async findOriginForUpdate(fleetId, deliveryId) {
      const delivery = await origin.deliveries.findForUpdate(fleetId, deliveryId);
      const message = delivery && await origin.messages.find(fleetId, delivery.messageId);
      return delivery && message ? { delivery, message } : undefined;
    },

    async create(call) {
      await db.$executeRaw`
        INSERT INTO outside_calls (fleet_id, proxy_ship_id, call_id, delivery_id, calling_ship_id)
        VALUES (${call.fleetId}, ${call.proxyShipId}, ${call.callId}::uuid, ${call.deliveryId}, ${call.callingShipId})
      `;
    },
  };
}

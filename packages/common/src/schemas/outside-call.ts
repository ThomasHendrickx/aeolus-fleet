import { z } from 'zod';

import { idSchema } from '../ids/index.js';

export const registerOutsideCallInputSchema = z.object({
  callId: z.uuid(),
  deliveryId: idSchema('delivery'),
  callingShipId: idSchema('ship'),
});

export const registerOutsideCallOutputSchema = registerOutsideCallInputSchema.pick({ callId: true });

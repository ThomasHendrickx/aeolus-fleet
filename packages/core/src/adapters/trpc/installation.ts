import {
  installationFleetPageInputSchema,
  installationFleetPageOutputSchema,
  installationFleetChangesOutputSchema,
  idSchema,
  installationAccountsCutOffInputSchema,
  installationAccountsCutOffOutputSchema,
  installationAccountsSignOutInputSchema,
  installationAccountsSignOutOutputSchema,
  FEATURE_FLAGS,
  installationFeatureFlagsListOutputSchema,
  installationFleetSchema,
  installationFleetsSetFeatureFlagInputSchema,
  installationFleetsSetFeatureFlagOutputSchema,
  installationFleetsCreateInputSchema,
  installationFleetsCreateOutputSchema,
  installationFleetsDeleteInputSchema,
  installationFleetsDeleteOutputSchema,
  installationFleetsGetInputSchema,
  installationFleetsListOutputSchema,
  installationFleetLimitsSchema,
  installationFleetsSetLimitsInputSchema,
  installationOperatorsIssueSignInTicketInputSchema,
  installationOperatorsIssueSignInTicketOutputSchema,
  installationSettingsSchema,
  guideOutputSchema,
  noticesOutputSchema,
  setGuideInputSchema,
  setNoticesInputSchema,
} from '@aeolus-fleet/common';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import type { Guide, GuideStep } from '../../domain/identity/guide.js';
import type { Notice } from '../../domain/identity/notice.js';
import type { InstallationFleet } from '../../domain/registry/installation-fleet.js';
import type { InstallationFleetStep } from '../../domain/registry/get-installation-fleet.js';
import { INSTALLATION_TOKEN_HEADER, isInstallationToken } from './installation-token.js';
import { okOrThrow, publicProcedure, router } from './trpc.js';
import { describedHealth } from './health.js';


/**
 * A procedure of the installation (docs/architecture.md, "Installation"):
 * off without a configured installation token, where it answers as a path the
 * server does not serve, so a self-hosted server shows nothing new; with one,
 * only a request presenting that token passes. Never a crew token or console
 * session: the caller is the installation, not a ship.
 */
const installationProcedure = publicProcedure.use(({ ctx, next }) => {
  const { configured, presented } = ctx.installation;
  if (configured === undefined) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'No such procedure' });
  }
  if (!isInstallationToken({ configured, presented })) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: `Call with the installation token in ${INSTALLATION_TOKEN_HEADER}` });
  }
  return next();
});

function described(fleet: InstallationFleet) {
  const { oldestPendingAt, oldestInFlightAt, stuck, stuckPerHour, acknowledged, ...figures } = fleet.health;
  return {
    ...fleet,
    createdAt: fleet.createdAt.toISOString(),
    lastActivityAt: fleet.lastActivityAt?.toISOString() ?? null,
    health: {
      ...figures,
      oldestPendingAt: oldestPendingAt?.toISOString() ?? null,
      oldestInFlightAt: oldestInFlightAt?.toISOString() ?? null,
      ...describedHealth({ stuck, stuckPerHour, acknowledged }),
    },
  };
}

const pagePositionSchema = z.object({ createdAt: z.iso.datetime(), fleetId: idSchema('fleet') });

function pagePosition(cursor: string | undefined) {
  if (cursor === undefined) return undefined;
  try {
    const position = pagePositionSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    return { ...position, createdAt: new Date(position.createdAt) };
  } catch {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Use the fleet page cursor returned by core' });
  }
}

function changePosition(cursor: string | undefined): bigint {
  if (cursor === undefined) return 0n;
  if (!/^[0-9]{1,19}$/.test(cursor)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Use the fleet changes cursor returned by core' });
  const position = BigInt(cursor);
  if (position > 9223372036854775807n) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid fleet changes cursor' });
  return position;
}

/** A guide's steps as the API answers them. */
export function guideStepsOutputOf(steps: readonly GuideStep[]): GuideStep[] {
  return steps.map((step) => ({ ...step }));
}

/** The guide as the API answers it, or null. */
function guideOutputOf(guide: Guide | null): { guide: (Omit<Guide, 'steps'> & { steps: GuideStep[] }) | null } {
  return { guide: guide === null ? null : { ...guide, steps: guideStepsOutputOf(guide.steps) } };
}

/** A notice as the API answers it. */
export function noticeOutputOf(notice: Notice): Notice & { links: Notice['links'][number][] } {
  return { ...notice, links: [...notice.links] };
}

/** The installation's fleets: what a service hosting many fleets on this server calls, never a ship. */
export const installationRouter = router({
  settings: router({
    /** The default ship, daily message, schedule and media storage limits and retention for fleets and the cap on fleets; null is none. */
    get: installationProcedure.output(installationSettingsSchema).query(({ ctx }) => ctx.useCases.getInstallationSettings()),

    /** Sets them all; a change to a default applies at once to every fleet that follows it. */
    set: installationProcedure
      .input(installationSettingsSchema)
      .output(installationSettingsSchema)
      .mutation(async ({ ctx, input }) => {
        const settings = okOrThrow(await ctx.useCases.setInstallationSettings(input));
        ctx.log.info({ ...settings }, 'installation settings set');
        return settings;
      }),
  }),
  accounts: router({
    /**
     * Cuts off an account the account app disabled (decision 0058): every token of it
     * issued until now is refused in every fleet here, before it ends. Kept
     * 11 minutes, past the longest such token. The account named only by its id.
     */
    cutOff: installationProcedure.input(installationAccountsCutOffInputSchema).output(installationAccountsCutOffOutputSchema).mutation(async ({ ctx, input }) => {
      await ctx.useCases.cutOffAccount(input);
      ctx.log.info({ accountId: input.accountId }, 'account cut off');
      return {};
    }),
    /** Ends every console sign-in as argo of an account that signed out in the account app: sign-out anywhere is sign-out everywhere. Its tokens stay good. */
    signOut: installationProcedure.input(installationAccountsSignOutInputSchema).output(installationAccountsSignOutOutputSchema).mutation(async ({ ctx, input }) => {
      await ctx.useCases.signOutAccount(input);
      ctx.log.info({ accountId: input.accountId }, 'account signed out');
      return {};
    }),
  }),
  guide: router({
    /** The guide the console shows (decision 0024), or null. */
    get: installationProcedure.output(guideOutputSchema).query(async ({ ctx }) => guideOutputOf(await ctx.useCases.getGuide())),

    /** Replaces the guide with this one; null clears it. */
    set: installationProcedure
      .input(setGuideInputSchema)
      .output(guideOutputSchema)
      .mutation(async ({ ctx, input }) => {
        const guide = await ctx.useCases.setGuide(input);
        ctx.log.info({ guide: guide === null ? null : { audience: guide.audience, steps: guide.steps.length } }, 'installation guide set');
        return guideOutputOf(guide);
      }),
  }),

  notices: router({
    /** The notices the console shows (decision 0023), in their order. */
    get: installationProcedure.output(noticesOutputSchema).query(async ({ ctx }) => ({ notices: (await ctx.useCases.getNotices()).map(noticeOutputOf) })),

    /** Replaces every notice with these, in this order; an empty list clears them. */
    set: installationProcedure
      .input(setNoticesInputSchema)
      .output(noticesOutputSchema)
      .mutation(async ({ ctx, input }) => {
        const notices = await ctx.useCases.setNotices(input);
        ctx.log.info({ notices: notices.map(({ id, audience }) => ({ id, audience })) }, 'installation notices set');
        return { notices: notices.map(noticeOutputOf) };
      }),
  }),
  featureFlags: router({
    /** The feature flags core names (decision 0069), each with what it turns on and the line shown while a fleet uses it. */
    list: installationProcedure.output(installationFeatureFlagsListOutputSchema).query(() => FEATURE_FLAGS.map((flag) => ({ ...flag }))),
  }),
  fleets: router({
    /** Compact fleet resources, twenty at a time, for the hosting service's reconciliation. */
    page: installationProcedure.input(installationFleetPageInputSchema).output(installationFleetPageOutputSchema).query(async ({ ctx, input }) => {
      const { next, ...page } = await ctx.useCases.installationJourneys.page(pagePosition(input.cursor));
      return { ...page, nextCursor: next ? Buffer.from(JSON.stringify({ ...next, createdAt: next.createdAt.toISOString() })).toString('base64url') : null };
    }),
    /** Current changed summaries and durable deletion tombstones, ordered by commit cursor. */
    changes: installationProcedure.input(installationFleetPageInputSchema).output(installationFleetChangesOutputSchema).query(async ({ ctx, input }) => {
      const { next, ...page } = await ctx.useCases.installationJourneys.changes(changePosition(input.cursor));
      return { ...page, nextCursor: next.toString() };
    }),
    /**
     * Turns one feature flag on or off for one fleet (decision 0069); refused
     * FEATURE_FLAG_IN_USE, changing nothing, while the fleet uses its feature.
     */
    setFeatureFlag: installationProcedure
      .input(installationFleetsSetFeatureFlagInputSchema)
      .output(installationFleetsSetFeatureFlagOutputSchema)
      .mutation(async ({ ctx, input }) => {
        const flag = okOrThrow(await ctx.useCases.setFeatureFlag(input));
        ctx.log.info({ fleetId: input.fleetId, flag: flag.flag, isOn: flag.isOn }, 'installation set a feature flag');
        return flag;
      }),

    /** A fleet's limits and retention: how each is set and the limit or days that apply. */
    limits: installationProcedure
      .input(installationFleetsGetInputSchema)
      .output(installationFleetLimitsSchema)
      .query(async ({ ctx, input }) => okOrThrow(await ctx.useCases.getFleetLimits(input))),

    /** Sets any of a fleet's limits and its retention, to a number or to none for the fleet, or back to the default. */
    setLimits: installationProcedure
      .input(installationFleetsSetLimitsInputSchema)
      .output(installationFleetLimitsSchema)
      .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.setFleetLimits(input))),

    /** Creates a fleet, its argo and its operator without a password, with the feature flags asked for on; once per request id. */
    create: installationProcedure
      .input(installationFleetsCreateInputSchema)
      .output(installationFleetsCreateOutputSchema)
      .mutation(async ({ ctx, input }) => {
        const { viewer, ...fleet } = input;
        return okOrThrow(await ctx.useCases.createFleet({ ...fleet, hasViewer: viewer === true }));
      }),

    /** Every fleet, oldest first, with its operator, ships, messages of the last 7 days, last activity, media bytes and feature flags. */
    list: installationProcedure
      .output(installationFleetsListOutputSchema)
      .query(async ({ ctx }) => (await ctx.useCases.listInstallationFleets()).map(described)),

    /** One fleet, described as the list describes it. */
    get: installationProcedure
      .input(installationFleetsGetInputSchema)
      .output(installationFleetSchema)
      .query(async ({ ctx, input }) => {
        // At debug, each step once it answered: a fleets.get that never answers names its step (#1523).
        const stepTaken = (step: InstallationFleetStep, ms: number) => {
          ctx.log.debug({ fleetId: input.fleetId, step, ms }, 'installation read a step of a fleet');
        };
        return described(okOrThrow(await ctx.useCases.getInstallationFleet(input, stepTaken)));
      }),

    /**
     * Deletes a fleet and every record in it, for good; once per request id.
     * No event survives it, so the server logs it.
     */
    delete: installationProcedure
      .input(installationFleetsDeleteInputSchema)
      .output(installationFleetsDeleteOutputSchema)
      .mutation(async ({ ctx, input }) => {
        const deleted = okOrThrow(await ctx.useCases.deleteFleet(input));
        if (!deleted.isReplay) {
          const { fleetId, name, operatorEmail } = deleted;
          ctx.log.info({ requestId: input.requestId, fleetId, name, operatorEmail }, 'installation deleted a fleet');
        }
        return {};
      }),
  }),
  operators: router({
    /** A one-time sign-in ticket for the fleet's operator, or for a viewer through its viewer ship: single use, valid 2 minutes, redeemed in the console. */
    issueSignInTicket: installationProcedure
      .input(installationOperatorsIssueSignInTicketInputSchema)
      .output(installationOperatorsIssueSignInTicketOutputSchema)
      .mutation(async ({ ctx, input }) => okOrThrow(await ctx.useCases.issueSignInTicket(input))),
  }),
});

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';

import { MessageDeliveries } from './message-deliveries';
import { MessageSheet } from './message-sheet';
import {
  DIRECT_MESSAGE,
  HANDED_NOT_CONFIRMED_MESSAGE,
  LABEL_DELIVERIES,
  LABEL_MESSAGE,
  LEASE_ENDED_MESSAGE,
  MAC_HOST_1,
  NOT_HANDLED_MESSAGE,
  NOW,
  PENDING_BUSY_MESSAGE,
  PING_WAITING_MESSAGE,
  PUSHED_HANDLED_MESSAGE,
  RECEIVED_RESTARTING_MESSAGE,
  RETURNED_HISTORY,
  TYPE_MESSAGE,
  UNDELIVERABLE_HISTORY,
  UNKNOWN_MESSAGE_ID,
  minutesAgo,
} from '../../../../lib/fixtures/ship-page.fixtures';

const meta = {
  title: 'Organisms/MessageSheet',
  component: MessageSheet,
  args: { message: TYPE_MESSAGE, state: 'ready', isOpen: true, onOpenChange: fn(), onOpenMessage: fn(), now: NOW },
} satisfies Meta<typeof MessageSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TypeAddressed: Story = {};
export const Direct: Story = { args: { message: DIRECT_MESSAGE } };
/** Reply answers the sender as argo, through Compose. */
export const WithReply: Story = { args: { message: DIRECT_MESSAGE, onReply: fn() } };
export const Undeliverable: Story = {
  args: {
    message: {
      ...DIRECT_MESSAGE,
      delivery: { ...DIRECT_MESSAGE.delivery, state: 'undeliverable', attempts: 5, history: UNDELIVERABLE_HISTORY },
    },
  },
};
/** A pushed message's happy path (2b): every step with its offset, handled, the reply beneath it. */
export const PushedHandled: Story = { args: { message: PUSHED_HANDLED_MESSAGE } };
export const PushedHandledDark: Story = { args: { message: PUSHED_HANDLED_MESSAGE }, globals: { theme: 'dark' } };
/** Received by the trierarch on mac-host-1 while its session restarts (3.5). */
export const ReceivedRestarting: Story = { args: { message: RECEIVED_RESTARTING_MESSAGE } };
/** The trierarch on mac-host-1 went silent while it holds the message (3.1, 3.10). */
export const TrierarchSilent: Story = {
  args: { message: RECEIVED_RESTARTING_MESSAGE, machines: [{ shipId: MAC_HOST_1.id, isSilent: true, lastSeenAt: minutesAgo(7) }] },
};
/** Pending while the session is busy, argo told at 60 min (3.4). */
export const PendingSessionBusy: Story = { args: { message: PENDING_BUSY_MESSAGE } };
export const PendingSessionBusyDark: Story = { args: { message: PENDING_BUSY_MESSAGE }, globals: { theme: 'dark' } };
/** Handed twice, never confirmed, argo told at 10 min (3.8, 3.9). */
export const HandedNotConfirmed: Story = { args: { message: HANDED_NOT_CONFIRMED_MESSAGE } };
export const HandedNotConfirmedDark: Story = { args: { message: HANDED_NOT_CONFIRMED_MESSAGE }, globals: { theme: 'dark' } };
/** Handed once more after its turn died, and not handled when it died again (3.7). */
export const NotHandled: Story = { args: { message: NOT_HANDLED_MESSAGE } };
export const NotHandledDark: Story = { args: { message: NOT_HANDLED_MESSAGE }, globals: { theme: 'dark' } };
/** Acknowledged, then its lease ended: handled unknown (3.11). */
export const HandledUnknown: Story = { args: { message: LEASE_ENDED_MESSAGE } };
/** Back to pending when its ship was released while it was handed (3.11). */
export const ReturnedAtRelease: Story = {
  args: {
    message: {
      ...PENDING_BUSY_MESSAGE,
      delivery: { ...PENDING_BUSY_MESSAGE.delivery, way: { ...PENDING_BUSY_MESSAGE.delivery.way, overdue: null, lease: null }, history: RETURNED_HISTORY },
    },
  },
};
/** A ping, handed, not answered yet (3.17). */
export const PingWaiting: Story = { args: { message: PING_WAITING_MESSAGE } };
export const Loading: Story = { args: { message: undefined, state: 'loading' } };
export const NotFound: Story = { args: { message: undefined, messageId: UNKNOWN_MESSAGE_ID, state: 'not-found' } };
export const Phone: Story = { globals: { viewport: { value: 'mobile1' } } };
export const PhonePushed: Story = { args: { message: HANDED_NOT_CONFIRMED_MESSAGE }, globals: { viewport: { value: 'mobile1' } } };
/** A send to a label (decision 0065): its deliveries a page at a time, each ship with its delivery's state, the selection by its texts. */
const labelDeliveries = <MessageDeliveries deliveries={LABEL_DELIVERIES} state="ready" now={NOW} />;
export const Label: Story = {
  args: { message: LABEL_MESSAGE, deliveries: labelDeliveries },
  play: async ({ canvasElement }) => {
    // The sheet renders in a portal on the body, outside the story's canvas.
    const sheet = within(canvasElement.ownerDocument.body);
    const rows = sheet.getAllByTestId('message-delivery');
    await expect(rows).toHaveLength(3);
    await expect(rows[0]).toHaveTextContent(/reviewer-01.*Acknowledged/);
    await expect(rows[1]).toHaveTextContent(/builder-core.*Handed(?! \(pulled\))/);
    await expect(rows[2]).toHaveTextContent(/reviewer-02.*Pending/);
    await expect(sheet.getByText('team=a')).toBeInTheDocument();
    await expect(sheet.getByText(/3 deliveries/)).toBeInTheDocument();
  },
};
export const LabelDark: Story = { args: { message: LABEL_MESSAGE, deliveries: labelDeliveries }, globals: { theme: 'dark' } };
export const LabelPhone: Story = { args: { message: LABEL_MESSAGE, deliveries: labelDeliveries }, globals: { viewport: { value: 'mobile1' } } };

/** A sealed fleet: the payload rendered as today, marked Sealed beside Formatted and Raw (decision 0068, N1). */
export const Sealed: Story = {
  args: { message: { ...TYPE_MESSAGE, isPayloadSealed: true } },
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement.ownerDocument.body);
    await expect(await sheet.findByTestId('message-sealed')).toHaveTextContent('Sealed');
    await expect(sheet.getByTestId('message-payload')).toBeInTheDocument();
  },
};
/** A sealed text payload, with no Formatted view. */
export const SealedText: Story = { args: { message: { ...DIRECT_MESSAGE, isPayloadSealed: true } } };
/** The company key cut off: the envelope and the delivery stay, a panel in the payload's place (scenario 25). */
export const KeyNotReachable: Story = {
  args: { message: { ...TYPE_MESSAGE, payload: '', isPayloadSealed: true, isPayloadUnreadable: true } },
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement.ownerDocument.body);
    await expect(await sheet.findByTestId('message-payload-not-reachable')).toHaveTextContent('Sealed, key not reachable');
    await expect(sheet.queryByTestId('message-payload')).toBeNull();
    await expect(sheet.getByRole('region', { name: 'Delivery' })).toBeInTheDocument();
    await expect(sheet.getByLabelText('Envelope')).toHaveTextContent('builder-core');
  },
};
export const KeyNotReachableDark: Story = { args: { message: { ...TYPE_MESSAGE, payload: '', isPayloadSealed: true, isPayloadUnreadable: true } }, globals: { theme: 'dark' } };
export const KeyNotReachablePhone: Story = { args: { message: { ...TYPE_MESSAGE, payload: '', isPayloadSealed: true, isPayloadUnreadable: true } }, globals: { viewport: { value: 'mobile1' } } };

/** Monitoring W2, the approved sent-message screen: delivery state and declared progress stay separate. */
const recipientProgress = { state: 'working', note: 'Drafting the guide', step: { at: 1, of: 4 }, reportChangedAt: minutesAgo(6) } as const;
const progressDeliveries = <MessageDeliveries deliveries={LABEL_DELIVERIES.map((delivery, index) => ({ ...delivery, progress: index === 0 ? recipientProgress : null }))} state="ready" now={NOW} />;
export const RecipientProgress: Story = {
  args: { message: LABEL_MESSAGE, deliveries: progressDeliveries },
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement.ownerDocument.body).getByTestId('message-sheet');
    await expect(within(sheet).getAllByTestId('message-recipient-progress')).toHaveLength(1);
    await expect(sheet).toHaveTextContent('step 1 of 4');
    await expect(sheet).toHaveTextContent('Drafting the guide');
    await expect(sheet).toHaveTextContent('changed 6 min ago');
  },
};
export const RecipientProgressPhone: Story = { ...RecipientProgress, globals: { viewport: { value: 'mobile1' } } };
export const RecipientProgressDark: Story = { ...RecipientProgress, globals: { theme: 'dark' } };
export const DirectRecipientProgress: Story = { args: { message: { ...DIRECT_MESSAGE, progress: recipientProgress } } };

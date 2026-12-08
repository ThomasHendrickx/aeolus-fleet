/**
 * The media transfers a server carries at once (decision 0076; the media
 * design, R15): a set number, so a small server stays small. A transfer past
 * it is refused before a byte is read, as a busy database is, and its caller
 * makes the same call again.
 */

/** How many media transfers a server carries at once unless its configuration says otherwise (MEDIA_TRANSFERS_AT_ONCE). */
export const DEFAULT_MEDIA_TRANSFERS_AT_ONCE = 8;

/** A transfer under way: it ends once, and frees its place. */
export interface MediaTransfer {
  end(): void;
}

export interface MediaTransfers {
  /** A place for one more transfer, or none while the server carries as many as it takes. */
  start(): MediaTransfer | undefined;
}

export function mediaTransfers(atOnce: number): MediaTransfers {
  let underWay = 0;
  return {
    start: () => {
      if (underWay >= atOnce) {
        return undefined;
      }
      underWay += 1;
      let hasEnded = false;
      return {
        end: () => {
          if (!hasEnded) {
            hasEnded = true;
            underWay -= 1;
          }
        },
      };
    },
  };
}

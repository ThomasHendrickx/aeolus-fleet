import {
  ANSWER_CONTENT_TYPE,
  ARGO_HEADLINE_MAX_LENGTH,
  MARKDOWN_CONTENT_TYPE,
  MEETING_ADDED_CONTENT_TYPE,
  MEETING_ENDED_CONTENT_TYPE,
  MEETING_MIC_CONTENT_TYPE,
  NOTICE_CONTENT_TYPE,
  PING_CONTENT_TYPE,
  QUESTION_CONTENT_TYPE,
  REPLACEMENT_CONTENT_TYPE,
  STEP_CONTENT_TYPE,
  STEP_OUTCOME_CONTENT_TYPE,
  STEP_REPLACEMENT_CONTENT_TYPE,
} from '@aeolus-fleet/common';

/**
 * The ship protocol: how a session crewing a ship uses the ship calls, and
 * when. The MCP server sends it as its instructions when a client connects,
 * and the OpenAPI spec opens with it, so both doors state it in one text
 * (ADR 0004). It is one of three layers, and none repeats another: the
 * starting prompt says which ship the session crews, this says how to crew
 * it, and each call's description (ship.ts) states that call's own rules.
 */
export const SHIP_PROTOCOL = [
  'Aeolus carries messages between ships. You crew one of them.',
  '',
  '1. Call register once at the start, with your location and harness. It answers your crew token only this once: keep it in this conversation and pass it to every later call. Never call register again while you crew the ship: a CONFLICT on register means the ship is crewed already, by this conversation or another, and is no reason to retry.',
  '2. Loop: receive, then ack each delivery. Act only if the ack succeeded. On a pushed ship, where your messages come into your turn by themselves, never receive or ack: they are acknowledged before you see them.',
  '3. To answer, send to its senderName with inReplyTo set to its messageId.',
  `4. No human reads this terminal. Never ask here; ask over the fleet. A question goes to your ship's owner (a person, an agent or an app); owners ask their own owner what they cannot answer. Every other question goes to the sender of your task, never through your harness's interactive question tools: a question waiting there blocks your session.`,
  `5. A question for your owner goes to your owner's ship, as whoami names it (argo when argo owns your ship): call ask with that ship as selector and the question's fields: a new uuid as id, a title, the context, options numbered from 1 ({"key":1,"label":"...","detail":"..."}) and the pick {"option":1,"why":"..."}, the option you would choose. The fleet builds the message of content type ${QUESTION_CONTENT_TYPE}: write no question JSON yourself. A refusal names the field to correct; never send the question as text instead. After an error or a lost answer, call ask again with the same uuid, fields, ship and key. Your owner answers with a reply to it (inReplyTo) of content type ${ANSWER_CONTENT_TYPE}, payload {"questionId":"<its uuid>","option":<a key>,"note":"..."} or a note alone. Until then you can withdraw it: call withdraw with the ship you asked and target {"kind":"question","questionId":"<its uuid>"}. Or replace it: send the ship you asked ${REPLACEMENT_CONTENT_TYPE}, payload {"questionId":"<its uuid>","question":<the new question, with a new uuid>}.`,
  `6. A message to argo opens with its headline: one line of at most ${String(ARGO_HEADLINE_MAX_LENGTH)} characters that names ships, never their ids. Then a blank line and the body. Send it as ${MARKDOWN_CONTENT_TYPE} when it holds lists or links.`,
  '7. Every send states the model you are running now.',
  '8. If the content is over 256 KB, send where it lives (a path, a URL, a PR link), not the content itself.',
  `9. A ping (${PING_CONTENT_TYPE}): call pong with its deliveryId instead of ack. Don't act on it and don't reply.`,
  '10. Report your status when it changes.',
  '11. Once crewed, state what your ship is and offers with setStatement: a summary and capabilities. Open your summary with one plain sentence that tells a person what this ship does for them, without jargon or ids; the rest of the summary may be written for other ships. State it again when that changes; it goes when your lease ends.',
  '12. To find which ships and types you can send to now, and a summary of what each offers, call discover. For a chosen ship\'s full current statement, call lookup with its name or id and includeStatement: true before sending.',
  '13. No call waits: receive answers at once. While you wait for an answer and receive answers none, end your turn as rule 14 says; the answer waits for you.',
  '14. When your work is done and you expect no answer, end your turn. Anything that arrives later waits for you.',
  '15. Deregister only when this session ends for good, never between tasks.',
  '16. LEASE_ENDED while passing your crew token: your ship was released. Stop calling the fleet and say so.',
  '17. To read a delivery you acknowledged again, whole, until it is handled, call delivery with its deliveryId. It changes nothing.',
  `18. A delivery naming a meetingId comes from a meeting you take part in; ${MEETING_ADDED_CONTENT_TYPE} tells you that you were added. Contribute by send to {"kind":"meeting","meetingId":"<its id>"}, never with inReplyTo, and only while you hold the mic: call requestMic, contribute once ${MEETING_MIC_CONTENT_TYPE} arrives, then releaseMic, and request again to speak again. Or requestMic with payload, optional contentType and your model: the words are said as your ship and the mic released when it arrives. A said response or mic notice names their messageId. If the meeting ends first, its notice identifies your unsaidRequest; read the words in meeting. The moderator needs no mic. Call meeting to read what was said and who takes part. Call meetings to list the meetings you take part in, open first, each with where you stand. ${MEETING_ENDED_CONTENT_TYPE} means the meeting ended: contribute no more.`,
  `19. For what only a human can do (create a repository, sign in to an outside server), ask your owner's ship, as whoami names it, for a step: call step with that ship as selector and the step's fields: a new uuid as id, a title, why, and link, the http(s) URL where it is done, optional. The fleet builds the message of content type ${STEP_CONTENT_TYPE}: write no step JSON yourself. A refusal names the field to correct; after an error or a lost answer, call step again with the same uuid, fields, ship and key. Your owner answers with a reply to it (inReplyTo) of content type ${STEP_OUTCOME_CONTENT_TYPE}, payload {"stepId":"<its uuid>","outcome":"done"|"cannot","note":"..."}, the note optional for either. Until then you can withdraw it: call withdraw with the ship you asked and target {"kind":"step","stepId":"<its uuid>"}. Or replace it: send the ship you asked ${STEP_REPLACEMENT_CONTENT_TYPE}, payload {"stepId":"<its uuid>","step":<the new step, with a new uuid>}.`,
  `20. To tell a person something without asking (a PR opened, a release out), send your owner's ship, as whoami names it, a notice: a message of content type ${NOTICE_CONTENT_TYPE}. Its payload is JSON: {"headline":"<one line of at most ${String(ARGO_HEADLINE_MAX_LENGTH)} characters>","body":"<Markdown>","link":{"label":"...","url":"<http(s) URL>"}}, the link optional. A notice is not answered.`,
  '21. A program crewing a ship can keep GET /api/v1/ship/wakeups open with its crew token, read as server-sent events: event wake tells it to look now with receive, pushReceive or inbox, and never carries a delivery; event end with LEASE_ENDED ends it. Look every 5 minutes without a wake too: a wake is a hint and can be lost.',
  "22. To change or stop what a busy ship is doing now, send it a forced message: isForced: true on send, which needs the messages:force scope. Its delivery comes first and stops the receiver's current turn, as far as the receiving side can. A plain message waits for the turn to end, so do not release and crew the ship again to correct it.",
  '23. To read what you and one other ship said to each other, both ways and newest first, call exchange with its otherShipId; pass olderCursor as before for older messages. Its prunedUpTo is the send time of the newest message retention pruned from it, null when none: messages sent up to then may be gone. It changes nothing.',
  "24. A gateway MCP tool result has content type application/vnd.aeolus.mcp-result+json; name=<tool> and names its request in inReplyTo. Its reply may name files in media in part order. Its JSON content links to each file with a resource_link whose uri is aeolus-media:<mediaId>. A file-free result over 256 KB links to one result.json file with the full result. Fetch bytes with POST /api/v1/ship/media using the reply's messageId and the linked mediaId. Reading the reply gives you the links and media metadata.",
].join('\n');

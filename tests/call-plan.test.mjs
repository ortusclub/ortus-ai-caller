// Run: node --experimental-strip-types --test tests/call-plan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { afterUnanswered, DEFAULT_PLAN, leavesVoicemail, planInput, planOf, voicemailMessage } from "../lib/call-plan.ts";

test("the default plan is one call and nobody is called a second time", () => {
  assert.deepEqual(planOf({}), DEFAULT_PLAN);
  assert.equal(leavesVoicemail(DEFAULT_PLAN, 1, 0), true);
  assert.deepEqual(afterUnanswered(DEFAULT_PLAN, 1, false), { followUp: true, callAgain: false });
});

test("tries before: the voicemail and text wait for the planned call", () => {
  const plan = { voicemailEnabled: true, triesBefore: 3, triesAfter: 0, gapMinutes: 60 };
  assert.equal(leavesVoicemail(plan, 1, 0), false);
  assert.deepEqual(afterUnanswered(plan, 1, false), { followUp: false, callAgain: true });
  assert.deepEqual(afterUnanswered(plan, 2, false), { followUp: false, callAgain: true });
  assert.equal(leavesVoicemail(plan, 3, 0), true);
  assert.deepEqual(afterUnanswered(plan, 3, false), { followUp: true, callAgain: false });
});

test("tries after: called again after the voicemail and text, which are never repeated", () => {
  const plan = { voicemailEnabled: true, triesBefore: 1, triesAfter: 2, gapMinutes: 1440 };
  assert.deepEqual(afterUnanswered(plan, 1, false), { followUp: true, callAgain: true });
  assert.equal(leavesVoicemail(plan, 2, 1), false);
  assert.deepEqual(afterUnanswered(plan, 2, true), { followUp: false, callAgain: true });
  assert.deepEqual(afterUnanswered(plan, 3, true), { followUp: false, callAgain: false });
});

test("voicemail off: never left", () => {
  assert.equal(leavesVoicemail({ ...DEFAULT_PLAN, voicemailEnabled: false }, 1, 0), false);
});

test("what a request may carry", () => {
  assert.deepEqual(planInput({}), { set: null });
  assert.deepEqual(planInput({ triesAfter: 2, voicemailEnabled: false }), { set: { triesAfter: 2, voicemailEnabled: false } });
  assert.ok("error" in planInput({ triesBefore: 0 }));
  assert.ok("error" in planInput({ triesAfter: 9 }));
  assert.ok("error" in planInput({ gapMinutes: 5 }));
  assert.ok("error" in planInput({ voicemailEnabled: "yes" }));
});

test("the voicemail message names the person, the host and the event", () => {
  assert.equal(voicemailMessage({ name: "Sam", host: "Donat", event: "the Roundtable", textFollows: true }),
    "Hi Sam, this is Alex calling on behalf of Donat at The Ortus Club about the Roundtable. I'll send you a text with the details. Thanks, and have a great day.");
  assert.equal(voicemailMessage({ name: "", host: "", event: "", textFollows: false }),
    "Hi, this is Alex calling from The Ortus Club. I'll try you again another time. Thanks, and have a great day.");
});

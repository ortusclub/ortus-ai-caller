// Run: node --experimental-strip-types --test tests/status.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { determineStatus, nobodySpoke, VOICEMAIL_SIGNOFF } from "../lib/status.ts";
import { VOICEMAIL_SIGNOFF as PLAN_SIGNOFF } from "../lib/call-plan.ts";

const ONLY_ALEX = "AI: Hi. This is Alex. I work with Sam at the Ortis Club. Am I speaking with Sam?\nAI: Are you still there?\nAI: Are you still there?\n";
const base = { structured: { callStatus: "" }, summary: "", durationSec: 70 };

test("a call where only Alex spoke is never 'Spoke to Human'", () => {
  assert.equal(nobodySpoke(ONLY_ALEX), true);
  assert.equal(determineStatus({ ...base, endedReason: "silence-timed-out", transcript: ONLY_ALEX }), "Voicemail");
  assert.equal(determineStatus({ ...base, structured: { callStatus: "Spoke to Human" }, endedReason: "silence-timed-out", transcript: ONLY_ALEX }), "Voicemail");
  assert.equal(determineStatus({ ...base, endedReason: "customer-ended-call", transcript: ONLY_ALEX }), "No Answer");
});

test("a call that ended on the voicemail message is a voicemail", () => {
  const left = "AI: Hi. This is Alex. Am I speaking with Sam?\nAI: Hi Sam, this is Alex calling on behalf of Sam at The Ortus Club about X. I'll send you a text with the details. Thanks, and have a great day.\n";
  assert.equal(determineStatus({ ...base, endedReason: "assistant-ended-call", transcript: left }), "Voicemail");
});

test("Alex ending a call nobody answered is a voicemail, even with the last word cut", () => {
  const cut = "AI: Hi. This is Alex. Am I speaking with Sam?\nAI: Are you still there?\nAI: Hi, Sam. This is Alex calling on behalf of Sam. I'll send you a text with the details. Thanks, and have a great\nAI: Goodbye.\n";
  assert.equal(determineStatus({ ...base, endedReason: "assistant-ended-call", transcript: cut }), "Voicemail");
});

test("a real conversation is unchanged", () => {
  const talk = ONLY_ALEX + "User: Yes this is Sam, what is this about? I am quite busy at the moment but go ahead and tell me more.\n";
  assert.equal(nobodySpoke(talk), false);
  assert.equal(determineStatus({ ...base, endedReason: "customer-ended-call", transcript: talk }), "Spoke to Human");
  assert.equal(nobodySpoke(""), false);
});

test("both files agree on how a voicemail message ends", () => { assert.equal(VOICEMAIL_SIGNOFF, PLAN_SIGNOFF); });

import { deliveryStatus } from "../lib/status.ts";
test("delivery report wording", () => {
  assert.equal(deliveryStatus("delivered", null, 1), "✅ SMS Delivered");
  assert.equal(deliveryStatus("undelivered", 30007, 1), "❌ Not delivered (Carrier blocked the message as spam)");
  assert.equal(deliveryStatus("failed", 12345, 1), "❌ Not delivered (Twilio error 12345)");
  assert.equal(deliveryStatus("sent", null, 2), null);
  assert.equal(deliveryStatus("sent", null, 31), "✅ SMS Sent (no delivery receipt)");
});

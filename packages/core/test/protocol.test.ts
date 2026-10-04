import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { autoApprovalChoice, type PendingRequest } from "../src/index";

test("automatic approval prefers one-time access and ignores non-approvals", () => {
  const request = (kind: PendingRequest["kind"], choices: PendingRequest["choices"]): PendingRequest => ({
    id: randomUUID(), kind, title: "Use tool?", expiresAt: Date.now() + 1000, choices, fields: [],
  });
  assert.equal(autoApprovalChoice(request("permission", [
    { id: "always", label: "Always", kind: "allow_always" },
    { id: "once", label: "Once", kind: "allow_once" },
  ])), "once");
  assert.equal(autoApprovalChoice(request("permission", [{ id: "deny", label: "Deny", kind: "reject_once" }])), undefined);
  assert.equal(autoApprovalChoice(request("question", [{ id: "yes", label: "Yes", kind: "allow_once" }])), undefined);
});

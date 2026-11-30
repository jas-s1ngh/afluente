// Afluente Layer 1 tests. Run with: npm test
// Uses only Node's built-in assert, so there is nothing extra to install.
import assert from "node:assert/strict";
import {
  findFieldByName,
  normalizeFieldValue,
  buildVendorJql,
  summarizePattern,
} from "../src/core/pattern.js";
import {
  CLASSIFICATION_CATEGORIES,
  listRules,
  matchRules,
} from "../src/core/rule-registry.js";

const CONFIG = {
  WINDOW_DAYS: 30,
  MIN_DISTINCT_CUSTOMERS: 3,
  EXCLUDED_RESOLUTIONS: ["Customer Error", "Declined"],
  MAX_ROWS_RETURNED: 25,
};

const FIELD = "customfield_10050";

// Small helper to build a fake Jira issue.
function issue(key, vendor, accountId, resolution = null) {
  return {
    key,
    fields: {
      summary: `Ticket ${key}`,
      created: "2026-11-20T10:00:00.000+0000",
      status: { name: "Open" },
      resolution: resolution ? { name: resolution } : null,
      reporter: accountId
        ? { accountId, displayName: `Customer ${accountId}` }
        : null,
      [FIELD]: vendor,
    },
  };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

// ---- findFieldByName ----
test("finds a single field by name, case-insensitive", () => {
  const r = findFieldByName(
    { customfield_10050: "vendor", summary: "Summary" },
    "Vendor",
  );
  assert.deepEqual(r, { id: "customfield_10050", ambiguous: false });
});
test("returns no id when the field is missing", () => {
  const r = findFieldByName({ summary: "Summary" }, "Vendor");
  assert.deepEqual(r, { id: null, ambiguous: false });
});
test("refuses to pick when two fields share the name", () => {
  const r = findFieldByName(
    { customfield_1: "Vendor", customfield_2: "Vendor" },
    "Vendor",
  );
  assert.deepEqual(r, { id: null, ambiguous: true });
});

// ---- normalizeFieldValue ----
test("normalizes plain text", () =>
  assert.equal(normalizeFieldValue("  Acme "), "Acme"));
test("normalizes select option objects", () =>
  assert.equal(normalizeFieldValue({ value: "Acme" }), "Acme"));
test("single-item array is accepted", () =>
  assert.equal(normalizeFieldValue([{ value: "Acme" }]), "Acme"));
test("multi-value arrays are ambiguous -> null", () =>
  assert.equal(normalizeFieldValue([{ value: "A" }, { value: "B" }]), null));
test("empty and null values -> null", () => {
  assert.equal(normalizeFieldValue(null), null);
  assert.equal(normalizeFieldValue("   "), null);
  assert.equal(normalizeFieldValue({}), null);
});

// ---- buildVendorJql ----
test("select fields use equals", () => {
  const jql = buildVendorJql({
    fieldId: FIELD,
    schemaType: "option",
    vendor: "Acme",
    windowDays: 30,
  });
  assert.equal(
    jql,
    'cf[10050] = "Acme" AND created >= -30d ORDER BY created DESC',
  );
});
test("text fields use phrase contains", () => {
  const jql = buildVendorJql({
    fieldId: FIELD,
    schemaType: "string",
    vendor: "Acme Corp",
    windowDays: 30,
  });
  assert.equal(
    jql,
    'cf[10050] ~ "\\"Acme Corp\\"" AND created >= -30d ORDER BY created DESC',
  );
});
test("quotes in vendor names are escaped", () => {
  const jql = buildVendorJql({
    fieldId: FIELD,
    schemaType: "option",
    vendor: 'Ac"me',
    windowDays: 30,
  });
  assert.ok(jql.includes('"Ac\\"me"'));
});
test("unsupported field types return null", () => {
  assert.equal(
    buildVendorJql({
      fieldId: FIELD,
      schemaType: "array",
      vendor: "Acme",
      windowDays: 30,
    }),
    null,
  );
});
test("bad field ids return null", () => {
  assert.equal(
    buildVendorJql({
      fieldId: "summary",
      schemaType: "string",
      vendor: "Acme",
      windowDays: 30,
    }),
    null,
  );
});

// ---- summarizePattern ----
test("3 distinct customers on the same vendor is a pattern", () => {
  const r = summarizePattern({
    issues: [
      issue("S-1", "Acme", "a"),
      issue("S-2", "Acme", "b"),
      issue("S-3", "Acme", "c"),
    ],
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-1",
    config: CONFIG,
  });
  assert.equal(r.level, "pattern");
  assert.equal(r.distinctCustomers, 3);
});
test("one customer filing 3 tickets counts once (isolated)", () => {
  const r = summarizePattern({
    issues: [
      issue("S-1", "Acme", "a"),
      issue("S-2", "Acme", "a"),
      issue("S-3", "Acme", "a"),
    ],
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-1",
    config: CONFIG,
  });
  assert.equal(r.level, "isolated");
  assert.equal(r.distinctCustomers, 1);
  assert.equal(r.ticketCount, 3);
});
test("two customers is below the threshold", () => {
  const r = summarizePattern({
    issues: [issue("S-1", "Acme", "a"), issue("S-2", "Acme", "b")],
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-1",
    config: CONFIG,
  });
  assert.equal(r.level, "below_threshold");
});
test("fuzzy JQL hits for other vendors are dropped", () => {
  const r = summarizePattern({
    issues: [
      issue("S-1", "Acme", "a"),
      issue("S-2", "Acme Corp", "b"),
      issue("S-3", "Acme", "c"),
    ],
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-1",
    config: CONFIG,
  });
  assert.equal(r.distinctCustomers, 2);
});
test("tickets resolved as customer error are excluded", () => {
  const r = summarizePattern({
    issues: [
      issue("S-1", "Acme", "a"),
      issue("S-2", "Acme", "b"),
      issue("S-3", "Acme", "c", "Customer Error"),
    ],
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-3",
    config: CONFIG,
  });
  assert.equal(r.level, "below_threshold");
  assert.equal(r.excludedCount, 1);
  assert.equal(r.currentExcluded, true);
  assert.equal(r.currentCounted, false);
});
test("tickets with no identifiable customer never count as customers", () => {
  const r = summarizePattern({
    issues: [
      issue("S-1", "Acme", null),
      issue("S-2", "Acme", null),
      issue("S-3", "Acme", null),
    ],
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-1",
    config: CONFIG,
  });
  assert.equal(r.level, "none");
  assert.equal(r.unattributedCount, 3);
});
test("rows are capped", () => {
  const many = Array.from({ length: 40 }, (_, i) =>
    issue(`S-${i}`, "Acme", `c${i}`),
  );
  const r = summarizePattern({
    issues: many,
    vendor: "Acme",
    fieldId: FIELD,
    currentKey: "S-0",
    config: CONFIG,
  });
  assert.equal(r.rows.length, 25);
  assert.equal(r.rowsTruncated, true);
  assert.equal(r.distinctCustomers, 40);
});

// ---- independent fulfillment case registry ----
test("Case 1 matches only the defective category", () => {
  assert.deepEqual(matchRules("defective"), [
    { id: "defective", caseNumber: 1, label: "Defective item" },
  ]);
});
test("Case 2 matches only the wrong item category", () => {
  assert.deepEqual(matchRules("wrong_item"), [
    { id: "wrong_item", caseNumber: 2, label: "Wrong item received" },
  ]);
});
test("Case 4 matches only the late category", () => {
  assert.deepEqual(matchRules("late"), [
    { id: "late", caseNumber: 4, label: "Late delivery" },
  ]);
});
test("customer error and other do not activate any of the implemented cases", () => {
  assert.deepEqual(matchRules("customer_error"), []);
  assert.deepEqual(matchRules("other"), []);
});
test("unknown and malformed categories do not activate a case", () => {
  assert.deepEqual(matchRules("defective "), []);
  assert.deepEqual(matchRules(null), []);
  assert.deepEqual(matchRules({ category: "defective" }), []);
});
test("the classifier category contract is explicit", () => {
  assert.deepEqual(CLASSIFICATION_CATEGORIES, [
    "defective",
    "wrong_item",
    "late",
    "customer_error",
    "other",
  ]);
});
test("rule registry exposes only independently implemented cases", () => {
  assert.deepEqual(
    listRules().map(({ caseNumber }) => caseNumber),
    [1, 2, 4],
  );
});

console.log(`\n${passed} tests passed`);

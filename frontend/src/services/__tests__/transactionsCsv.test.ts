import { test } from "node:test";
import assert from "node:assert/strict";
import { transactionsToCsv } from "../privacy";

test("CSV lists entries oldest first with plain headings", () => {
  const csv = transactionsToCsv([
    { transaction_date: "2026-12-20", type: "expense", amount: "80.00", category: "food", description: "lunch", expense_type: "living", ownership: "mine", source: "voice" },
    { transaction_date: "2026-12-19", type: "income", amount: "1500", category: "repair", ownership: "mine", source: "manual" },
  ]);
  const lines = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lines[0], "Date,Type,Amount (Rs),Category,Note,Living or work,Income kind,Paid by,Whose money,Added by");
  assert.ok(lines[1].startsWith("2026-12-19,Money in,1500.00,repair"));
  assert.ok(lines[2].startsWith("2026-12-20,Money out,80.00,food,lunch,living"));
});

test("CSV quotes commas and blocks spreadsheet formulas", () => {
  const csv = transactionsToCsv([
    { transaction_date: "2026-12-20", type: "expense", amount: 10, category: "x", description: '=HYPERLINK("bad"), "quoted"', ownership: "not_mine" },
  ]);
  assert.ok(csv.includes(`"'=HYPERLINK(""bad""), ""quoted"""`));
  assert.ok(csv.includes("Someone else's"));
});

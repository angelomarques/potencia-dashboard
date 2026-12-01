#!/usr/bin/env node
// Reads finance-import.local.json (gitignored) and creates rows through the MCP endpoint.
// The file is never committed. Example shape, with fake amounts:
// {
//   "transactions": [
//     {
//       "occurredOn": "2026-03-02",
//       "description": "Exemplo",
//       "type": "expense",
//       "amountCents": 1000,
//       "paymentMethod": "pix",
//       "status": "pending",
//       "categoryId": "cat_...",
//       "scope": "personal"
//     }
//   ]
// }
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const file = resolve(process.cwd(), process.argv[2] || "finance-import.local.json");
const token = process.env.FINANCE_MCP_TOKEN?.trim();
const url = process.env.FINANCE_MCP_URL?.trim() || "http://127.0.0.1:3000/api/finance/mcp";
if (!token) {
  console.error("Missing FINANCE_MCP_TOKEN");
  process.exit(1);
}

const raw = JSON.parse(await readFile(file, "utf8"));
const transactions = Array.isArray(raw.transactions) ? raw.transactions : [];
const transport = new StreamableHTTPClientTransport(new URL(url), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
const client = new Client({ name: "finance-import", version: "1.0.0" });
await client.connect(transport);
let created = 0;
for (const row of transactions) {
  const result = await client.callTool({ name: "create_transaction", arguments: row });
  if (result.isError) {
    const text = Array.isArray(result.content) ? result.content.map((part) => part.text || "").join(" ") : "";
    throw new Error(text || "create_transaction failed");
  }
  created += 1;
}
await client.close();
console.log(`Imported ${created} transactions from ${file}`);

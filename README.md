# cap-procurement-service

Purchase requisition approvals built on the **SAP Cloud Application Programming Model (CAP)**.
Requesters raise requisitions, the service prices them, routes them to the right approver by amount,
enforces segregation of duties, and keeps an audit trail of every status change. Suppliers come from
the **SAP S/4HANA Business Partner API**, and blocked partners can't be ordered from.

It's the kind of side-by-side extension companies build on SAP BTP instead of modifying the S/4HANA core.

![CI](https://github.com/Maheen-Joga/cap-procurement-service/actions/workflows/ci.yml/badge.svg)

`SAP CAP` · `CDS` · `OData V4` · `Node.js` · `SQLite` · `S/4HANA API_BUSINESS_PARTNER` · `Fiori elements annotations` · `GitHub Actions`

## What it does

```mermaid
flowchart LR
  R[Requester] -->|create, submit| S[ProcurementService<br/>OData V4]
  A[Approver / Director] -->|approve, reject| S
  B[Buyer] -->|importSuppliers| S
  S --> DB[(SQLite locally<br/>SAP HANA Cloud on BTP)]
  S -->|OData V2, paged| BP[S/4HANA<br/>API_BUSINESS_PARTNER]
```

| Total (EUR)        | Who approves                 |
|--------------------|------------------------------|
| below 1,000        | approved automatically on submit, logged as `system` |
| 1,000 to 24,999.99 | anyone with the `Approver` role |
| 25,000 and above   | `Director` only              |

The thresholds live in `package.json` under `cds.procurement`, so they change per tenant without
touching code.

**Rules the service enforces** (each one has a test in `test/service.test.js`):

- Requisitions are numbered from `10000001`, and line amounts and totals are calculated by the server. Clients can't send their own totals.
- **Segregation of duties:** nobody can approve or reject their own requisition, even with the right role.
- Only `Draft` and `Rejected` requisitions can be edited or deleted. Once submitted, a requisition is frozen.
- **Status changes use optimistic concurrency:** the update only matches while the row still has the status that was read. If two approvers click at the same moment, one wins and the other gets `409`, so nothing is approved twice.
- A rejection needs a comment. A rejected requisition can be fixed and submitted again.
- You can't submit without items, without a supplier, or with a supplier that S/4HANA marks as blocked.
- Requesters can only charge the cost centers in their user attributes (`costCenter`).
- Every transition writes an `ApprovalSteps` row (who, from, to, when, comment) that the API exposes read-only.

**Supplier import** (`POST /procurement/importSuppliers`, `Buyer` role only) reads organisations
(`BusinessPartnerCategory = '2'`) from `API_BUSINESS_PARTNER` in pages of 200, inserts new partners,
updates existing ones and carries the S/4HANA block flag over. Running it twice changes nothing new.

## Run it

```bash
npm install
npm run watch        # http://localhost:4004, S/4HANA API is mocked from test/data
npm test             # 20 tests: approval rules plus the full OData API
```

Mock users (password = user name):

| User  | Roles                  |
|-------|------------------------|
| alice | Requester (CC-1000)    |
| bob   | Requester, Approver    |
| carol | Approver, Director     |
| dave  | Buyer                  |

[`requests.http`](requests.http) walks through create, submit, approve and the audit trail.

### Against the real S/4HANA sandbox

The API model in `srv/external` keeps the real service's field names, so switching from the mock is
configuration only. Get an API key from [api.sap.com](https://api.sap.com) (free account), then put it
in `.cdsrc-private.json` (git-ignored):

```json
{ "requires": { "API_BUSINESS_PARTNER": { "[sandbox]": {
  "credentials": { "headers": { "APIKey": "<your key>" } } } } } }
```

```bash
npx cds watch --profile sandbox
```

## Design decisions

- **Rules are pure functions** (`srv/approval-rules.js`) with their own unit tests. The CAP handlers only load data, call the rules and write the result.
- **Money is rounded without float drift.** `1.005` rounds to `1.01`, not `1.00`. There's a test for it.
- **Authorization is declarative** (`@restrict` in the CDS model), and the checks that depend on data (own requisition, required role, cost center) are in the handlers.
- **The S/4HANA model is a small hand-written subset.** The full EDMX has hundreds of fields, but this app reads six. A small model is easier to review, and the mock data matches it field for field.

## Project layout

```
db/schema.cds                     domain model: requisitions, items, approval log, suppliers
srv/procurement-service.cds       OData V4 service, actions, @restrict rules
srv/procurement-service.js        handlers: pricing, workflow, concurrency, supplier import
srv/approval-rules.js             approval matrix and transitions, no CAP dependency
srv/annotations.cds               Fiori elements list report annotations
srv/external/                     S/4HANA API_BUSINESS_PARTNER subset
test/                             node:test suites, mock S/4HANA data
```

## Next

- Fiori elements UI on top of the existing annotations
- Cost-center budgets checked on submit
- Deployment to the SAP BTP trial (Cloud Foundry, SAP HANA Cloud, XSUAA role collections)

## License

MIT

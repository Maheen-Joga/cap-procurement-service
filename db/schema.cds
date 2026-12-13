namespace procure;

using { cuid, managed, Currency } from '@sap/cds/common';

/** Lifecycle of a purchase requisition. Transitions are enforced in srv/procurement-service.js. */
type Status : String(10) enum { Draft; Submitted; Approved; Rejected; Withdrawn }

/** Business partners that may be used as suppliers. Imported from S/4HANA or created locally. */
entity Suppliers : managed {
  key ID         : String(10);        // S/4HANA BusinessPartner number
      name       : String(81);
      category   : String(1);         // 1 = person, 2 = organisation
      blocked    : Boolean default false;
      source     : String(10) enum { S4; Manual } default 'Manual';
      lastSynced : Timestamp;
}

entity PurchaseRequisitions : cuid, managed {
  prNumber    : Integer @readonly;
  title       : String(80) @mandatory;
  costCenter  : String(10) @mandatory;
  supplier    : Association to Suppliers;
  currency    : Currency default 'EUR';
  totalAmount : Decimal(15,2) @readonly default 0;
  status      : Status @readonly default 'Draft';
  requiredApproverRole : String(20) @readonly;
  items       : Composition of many PurchaseRequisitionItems on items.parent = $self;
  approvals   : Composition of many ApprovalSteps on approvals.parent = $self;
}

entity PurchaseRequisitionItems : cuid {
  parent      : Association to PurchaseRequisitions;
  position    : Integer;
  description : String(120) @mandatory;
  quantity    : Decimal(13,3) @assert.range: [0.001, 1000000];
  unitPrice   : Decimal(15,2) @assert.range: [0, 10000000];
  netAmount   : Decimal(15,2) @readonly;
}

/** Audit trail: every status change is written here and never edited. */
entity ApprovalSteps : cuid {
  parent    : Association to PurchaseRequisitions;
  actor     : String(60);
  action    : String(12);   // submit, approve, reject, withdraw, auto-approve
  fromStatus: Status;
  toStatus  : Status;
  comment   : String(500);
  at        : Timestamp;
}

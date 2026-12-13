using { procure as db } from '../db/schema';

/**
 * Purchase requisitions for requesters and approvers.
 * Requesters see and edit only their own drafts; approvers see what waits for them.
 */
@path: '/procurement'
@requires: 'authenticated-user'
service ProcurementService {

  @restrict: [
    { grant: ['READ', 'CREATE'], to: 'Requester' },
    { grant: ['UPDATE', 'DELETE'], to: 'Requester', where: 'createdBy = $user' },
    { grant: ['submit', 'withdraw'], to: 'Requester' },
    { grant: 'READ', to: ['Approver', 'Director'] },
    { grant: ['approve', 'reject'], to: ['Approver', 'Director'] }
  ]
  entity PurchaseRequisitions as projection on db.PurchaseRequisitions actions {
    action submit()   returns PurchaseRequisitions;
    action withdraw() returns PurchaseRequisitions;
    action approve(comment: String)  returns PurchaseRequisitions;
    action reject(comment: String not null) returns PurchaseRequisitions;
  };

  @readonly entity ApprovalSteps as projection on db.ApprovalSteps;

  @readonly entity Suppliers as projection on db.Suppliers;

  /** Pulls organisations from S/4HANA and upserts them as suppliers. */
  @(requires: 'Buyer')
  action importSuppliers(maxPages: Integer) returns {
    read : Integer; created : Integer; updated : Integer; blocked : Integer; pages : Integer;
  };
}

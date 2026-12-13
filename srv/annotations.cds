using ProcurementService as srv from './procurement-service';

// Fiori elements list report and object page, ready for a generated UI.
annotate srv.PurchaseRequisitions with @(
  UI.HeaderInfo: { TypeName: 'Purchase Requisition', TypeNamePlural: 'Purchase Requisitions', Title: { Value: title } },
  UI.SelectionFields: [ status, costCenter, supplier_ID ],
  UI.LineItem: [
    { Value: prNumber, Label: 'PR' },
    { Value: title },
    { Value: supplier.name, Label: 'Supplier' },
    { Value: totalAmount, Label: 'Total' },
    { Value: status, Criticality: (status = 'Approved' ? 3 : (status = 'Rejected' ? 1 : 2)) },
    { $Type: 'UI.DataFieldForAction', Action: 'ProcurementService.submit', Label: 'Submit' },
    { $Type: 'UI.DataFieldForAction', Action: 'ProcurementService.approve', Label: 'Approve' },
    { $Type: 'UI.DataFieldForAction', Action: 'ProcurementService.reject', Label: 'Reject' }
  ]
);

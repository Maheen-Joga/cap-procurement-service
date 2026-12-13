/*
 * Minimal subset of the SAP S/4HANA Cloud OData V2 service API_BUSINESS_PARTNER
 * (https://api.sap.com/api/API_BUSINESS_PARTNER). Only the fields this app reads are
 * declared, so the model stays readable. Names match the real service one to one.
 */
@cds.external: true
@cds.persistence.skip
service API_BUSINESS_PARTNER {
  entity A_BusinessPartner {
    key BusinessPartner          : String(10);
        BusinessPartnerFullName  : String(81);
        BusinessPartnerCategory  : String(1);
        BusinessPartnerIsBlocked : Boolean;
        CreationDate             : Date;
        LastChangeDate           : Date;
  }
}

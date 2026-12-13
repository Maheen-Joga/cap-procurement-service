'use strict'
const cds = require('@sap/cds')
const { requiredRole, TRANSITIONS, canTransition, isEditable, lineAmount, money } = require('./approval-rules')

const LOG = cds.log('procurement')
const PAGE_SIZE = 200
const FIRST_PR_NUMBER = 10000001

module.exports = class ProcurementService extends cds.ApplicationService {
  async init() {
    const { PurchaseRequisitions: PRs, ApprovalSteps } = cds.entities('procure')
    const { PurchaseRequisitions } = this.entities
    const cfg = cds.env.procurement || {}

    // ---------- create and edit ----------

    this.before('CREATE', PurchaseRequisitions, async req => {
      const max = await SELECT.one.from(PRs).columns('max(prNumber) as n')
      req.data.prNumber = (max?.n || FIRST_PR_NUMBER - 1) + 1
      req.data.status = 'Draft'
      checkCostCenter(req, req.data.costCenter)
      priceItems(req.data)
    })

    this.before(['UPDATE', 'DELETE'], PurchaseRequisitions, async req => {
      const pr = await SELECT.one.from(PRs, req.params.at(-1)?.ID ?? req.params.at(-1)).columns('status')
      if (!pr) return req.reject(404, 'Purchase requisition not found')
      if (!isEditable(pr.status)) return req.reject(409, `A ${pr.status} requisition can no longer be changed`)
      if (req.event === 'UPDATE') {
        if (req.data.costCenter) checkCostCenter(req, req.data.costCenter)
        priceItems(req.data)
      }
    })

    this.after(['CREATE', 'UPDATE'], PurchaseRequisitions, async (result, req) => {
      const ID = result?.ID ?? req.data.ID
      if (ID) await recalcTotal(ID)
    })

    // ---------- actions ----------

    this.on('submit', PurchaseRequisitions, async req => {
      const pr = await load(req, true)
      if (pr.createdBy !== req.user.id) return req.reject(403, 'Only the requester can submit')
      assertTransition(req, 'submit', pr.status)

      const items = await SELECT.from(PRs.elements.items.target).where({ parent_ID: pr.ID })
      if (!items.length) return req.reject(400, 'Add at least one item before submitting')
      if (!pr.supplier_ID) return req.reject(400, 'Choose a supplier before submitting')
      const supplier = await SELECT.one.from('procure.Suppliers', pr.supplier_ID)
      if (!supplier) return req.reject(400, `Supplier ${pr.supplier_ID} does not exist`)
      if (supplier.blocked) return req.reject(400, `Supplier ${supplier.ID} is blocked in S/4HANA and cannot be ordered from`)

      const total = await recalcTotal(pr.ID)
      const role = requiredRole(total, cfg)
      await move(req, pr, 'submit', { requiredApproverRole: role })
      if (!role) await move(req, { ...pr, status: 'Submitted' }, 'approve', {}, 'auto-approve', 'system')
      return SELECT.one.from(PurchaseRequisitions, pr.ID)
    })

    this.on('withdraw', PurchaseRequisitions, async req => {
      const pr = await load(req)
      if (pr.createdBy !== req.user.id) return req.reject(403, 'Only the requester can withdraw')
      assertTransition(req, 'withdraw', pr.status)
      await move(req, pr, 'withdraw')
      return SELECT.one.from(PurchaseRequisitions, pr.ID)
    })

    this.on(['approve', 'reject'], PurchaseRequisitions, async req => {
      const pr = await load(req)
      assertTransition(req, req.event, pr.status)
      // Segregation of duties: nobody approves their own spend.
      if (pr.createdBy === req.user.id) return req.reject(403, 'You cannot approve or reject your own requisition')
      if (pr.requiredApproverRole && !req.user.is(pr.requiredApproverRole))
        return req.reject(403, `This requisition needs the ${pr.requiredApproverRole} role`)
      if (req.event === 'reject' && !req.data.comment?.trim()) return req.reject(400, 'A rejection needs a comment')
      await move(req, pr, req.event, {}, req.event, req.user.id, req.data.comment)
      return SELECT.one.from(PurchaseRequisitions, pr.ID)
    })

    // ---------- supplier import from S/4HANA ----------

    this.on('importSuppliers', async req => {
      const maxPages = Math.max(1, Math.min(Number(req.data.maxPages) || 10, 100))
      const bp = await cds.connect.to('API_BUSINESS_PARTNER')
      const { A_BusinessPartner } = bp.entities
      const { Suppliers } = cds.entities('procure')
      const stats = { read: 0, created: 0, updated: 0, blocked: 0, pages: 0 }
      const now = new Date().toISOString()

      for (let page = 0; page < maxPages; page++) {
        const rows = await bp.run(
          SELECT.from(A_BusinessPartner)
            .columns('BusinessPartner', 'BusinessPartnerFullName', 'BusinessPartnerCategory', 'BusinessPartnerIsBlocked')
            .where({ BusinessPartnerCategory: '2' })
            .orderBy('BusinessPartner')
            .limit(PAGE_SIZE, page * PAGE_SIZE)
        )
        stats.pages++
        if (!rows.length) break
        stats.read += rows.length

        const ids = rows.map(r => r.BusinessPartner)
        const existing = new Set((await SELECT.from(Suppliers).columns('ID').where({ ID: { in: ids } })).map(s => s.ID))
        for (const r of rows) {
          const row = {
            ID: r.BusinessPartner, name: r.BusinessPartnerFullName, category: r.BusinessPartnerCategory,
            blocked: !!r.BusinessPartnerIsBlocked, source: 'S4', lastSynced: now
          }
          if (existing.has(row.ID)) { await UPDATE(Suppliers, row.ID).with(row); stats.updated++ }
          else { await INSERT.into(Suppliers).entries(row); stats.created++ }
          if (row.blocked) stats.blocked++
        }
        if (rows.length < PAGE_SIZE) break
      }
      LOG.info('supplier import', stats)
      return stats
    })

    // ---------- helpers ----------

    async function load(req, forUpdate = false) {
      const ID = req.params.at(-1)?.ID ?? req.params.at(-1)
      const q = SELECT.one.from(PRs, ID)
      const pr = await (forUpdate ? q.forUpdate() : q)
      if (!pr) req.reject(404, 'Purchase requisition not found')
      return pr
    }

    function assertTransition(req, action, status) {
      if (!canTransition(action, status))
        req.reject(409, `Cannot ${action} a requisition that is ${status}`)
    }

    function checkCostCenter(req, costCenter) {
      const allowed = req.user.attr?.costCenter
      if (Array.isArray(allowed) && allowed.length && !allowed.includes(costCenter))
        req.reject(403, `You may not charge cost center ${costCenter}`)
    }

    function priceItems(data) {
      if (!Array.isArray(data.items)) return
      data.items.forEach((it, i) => {
        it.position ??= (i + 1) * 10
        it.netAmount = lineAmount(it.quantity, it.unitPrice)
      })
    }

    async function recalcTotal(ID) {
      const items = await SELECT.from(PRs.elements.items.target).columns('quantity', 'unitPrice').where({ parent_ID: ID })
      const total = money(items.reduce((s, it) => s + lineAmount(it.quantity, it.unitPrice), 0))
      await UPDATE(PRs, ID).with({ totalAmount: total })
      return total
    }

    /**
     * Status change with optimistic concurrency: the UPDATE only matches while the row
     * still has the status we read, so two approvers clicking at once cannot both win.
     */
    async function move(req, pr, action, extra = {}, logAction = action, actor = req.user.id, comment) {
      const to = TRANSITIONS[action].to
      const n = await UPDATE(PRs).set({ status: to, ...extra }).where({ ID: pr.ID, status: pr.status })
      if (n !== 1) return req.reject(409, 'The requisition was changed by someone else, reload and try again')
      await INSERT.into(ApprovalSteps).entries({
        parent_ID: pr.ID, actor, action: logAction, fromStatus: pr.status, toStatus: to, comment, at: new Date().toISOString()
      })
    }

    return super.init()
  }
}

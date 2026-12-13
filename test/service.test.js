'use strict'
const cds = require('@sap/cds')
const { describe, it, before } = require('node:test')
const assert = require('node:assert/strict')

const { GET, POST, PATCH, DELETE } = cds.test(__dirname + '/..', '--with-mocks')

const as = user => ({ auth: { username: user, password: user } })
const base = '/procurement/PurchaseRequisitions'

async function createPR(user, { items = [{ description: 'Laptop dock', quantity: 2, unitPrice: 189.5 }], supplier_ID = '10100001', costCenter = 'CC-1000', title = 'Office kit' } = {}) {
  const { data } = await POST(base, { title, costCenter, supplier_ID, items }, as(user))
  return data
}
const act = (id, action, user, body = {}) => POST(`${base}(${id})/ProcurementService.${action}`, body, as(user))
const status = e => (e.response?.status ?? e.status ?? e.code)

describe('purchase requisitions', () => {
  it('numbers new requisitions and prices their items', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Chair', quantity: 3, unitPrice: 19.99 }, { description: 'Desk', quantity: 1, unitPrice: 100 }] })
    assert.ok(pr.prNumber >= 10000001)
    assert.equal(pr.status, 'Draft')
    const { data } = await GET(`${base}(${pr.ID})?$expand=items`, as('alice'))
    assert.equal(Number(data.totalAmount), 159.97)
    assert.deepEqual(data.items.map(i => Number(i.netAmount)).sort((a, b) => a - b), [59.97, 100])
  })

  it('auto-approves small requisitions on submit and logs it', async () => {
    const pr = await createPR('alice')
    const { data } = await act(pr.ID, 'submit', 'alice')
    assert.equal(data.status, 'Approved')
    const { data: log } = await GET(`/procurement/ApprovalSteps?$filter=parent_ID eq ${pr.ID}&$orderby=at`, as('carol'))
    assert.deepEqual(log.value.map(s => s.action), ['submit', 'auto-approve'])
    assert.equal(log.value[1].actor, 'system')
  })

  it('routes mid-sized requisitions to an Approver', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Monitors', quantity: 10, unitPrice: 240 }] })
    const { data } = await act(pr.ID, 'submit', 'alice')
    assert.equal(data.status, 'Submitted')
    assert.equal(data.requiredApproverRole, 'Approver')
    const { data: ok } = await act(pr.ID, 'approve', 'bob', { comment: 'fine' })
    assert.equal(ok.status, 'Approved')
  })

  it('needs a Director from 25,000 EUR', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Forklift', quantity: 1, unitPrice: 31000 }] })
    await act(pr.ID, 'submit', 'alice')
    await assert.rejects(act(pr.ID, 'approve', 'bob'), e => status(e) === 403)
    const { data } = await act(pr.ID, 'approve', 'carol')
    assert.equal(data.status, 'Approved')
  })

  it('enforces segregation of duties', async () => {
    const pr = await createPR('bob', { items: [{ description: 'Scanner', quantity: 5, unitPrice: 400 }] })
    await act(pr.ID, 'submit', 'bob')
    await assert.rejects(act(pr.ID, 'approve', 'bob'), e => status(e) === 403)
  })

  it('rejects need a comment, and a rejected requisition can be fixed and resubmitted', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Tablets', quantity: 4, unitPrice: 600 }] })
    await act(pr.ID, 'submit', 'alice')
    await assert.rejects(act(pr.ID, 'reject', 'bob', { comment: '  ' }), e => status(e) === 400)
    const { data: rej } = await act(pr.ID, 'reject', 'bob', { comment: 'Use framework contract' })
    assert.equal(rej.status, 'Rejected')
    await PATCH(`${base}(${pr.ID})`, { title: 'Tablets via framework contract' }, as('alice'))
    const { data } = await act(pr.ID, 'submit', 'alice')
    assert.equal(data.status, 'Submitted')
  })

  it('refuses to change a submitted requisition', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Racks', quantity: 2, unitPrice: 900 }] })
    await act(pr.ID, 'submit', 'alice')
    await assert.rejects(PATCH(`${base}(${pr.ID})`, { title: 'sneaky' }, as('alice')), e => status(e) === 409)
    await assert.rejects(DELETE(`${base}(${pr.ID})`, as('alice')), e => status(e) === 409)
  })

  it('cannot approve twice', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Pallets', quantity: 50, unitPrice: 30 }] })
    await act(pr.ID, 'submit', 'alice')
    await act(pr.ID, 'approve', 'bob')
    await assert.rejects(act(pr.ID, 'approve', 'carol'), e => status(e) === 409)
  })

  it('blocks submitting without items or with a blocked supplier', async () => {
    const empty = await createPR('alice', { items: [] })
    await assert.rejects(act(empty.ID, 'submit', 'alice'), e => status(e) === 400)
    const blocked = await createPR('alice', { supplier_ID: '10100003' })
    await assert.rejects(act(blocked.ID, 'submit', 'alice'), e => status(e) === 400)
  })

  it('only the requester can submit or withdraw', async () => {
    const pr = await createPR('alice', { items: [{ description: 'Shelving', quantity: 3, unitPrice: 700 }] })
    await assert.rejects(act(pr.ID, 'submit', 'bob'), e => status(e) === 403)
    await act(pr.ID, 'submit', 'alice')
    await assert.rejects(act(pr.ID, 'withdraw', 'bob'), e => status(e) === 403)
    const { data } = await act(pr.ID, 'withdraw', 'alice')
    assert.equal(data.status, 'Withdrawn')
  })

  it('keeps requesters to their own cost centers', async () => {
    await assert.rejects(createPR('alice', { costCenter: 'CC-9999' }), e => status(e) === 403)
  })

  it('keeps users without a role out', async () => {
    await assert.rejects(GET(base, as('dave')), e => [401, 403].includes(status(e)))
    await assert.rejects(GET(base), e => status(e) === 401)
  })
})

describe('supplier import from S/4HANA (mocked API_BUSINESS_PARTNER)', () => {
  it('needs the Buyer role', async () => {
    await assert.rejects(POST('/procurement/importSuppliers', {}, as('alice')), e => status(e) === 403)
  })

  it('imports organisations only, updates existing ones and keeps blocks', async () => {
    const { data } = await POST('/procurement/importSuppliers', { maxPages: 5 }, as('dave'))
    assert.equal(data.read, 5) // the one person (category 1) is skipped
    assert.equal(data.updated, 2)
    assert.equal(data.created, 3)
    assert.equal(data.blocked, 2)
    const { data: s } = await GET("/procurement/Suppliers('10100001')", as('alice'))
    assert.equal(s.name, 'Berliner Bürobedarf GmbH & Co. KG')
    assert.equal(s.source, 'S4')
  })

  it('is idempotent', async () => {
    const { data } = await POST('/procurement/importSuppliers', {}, as('dave'))
    assert.equal(data.created, 0)
    assert.equal(data.updated, 5)
  })
})

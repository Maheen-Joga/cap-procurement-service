/**
 * Pure rules, kept apart from CAP so they can be unit tested without a server.
 */
'use strict'

const ROLE = { NONE: null, APPROVER: 'Approver', DIRECTOR: 'Director' }

/** Which role must approve a requisition of this total. null means it is approved on submit. */
function requiredRole(total, { autoApproveBelow = 1000, directorFrom = 25000 } = {}) {
  const t = Number(total)
  if (!Number.isFinite(t) || t < 0) throw new RangeError(`invalid total: ${total}`)
  if (t < autoApproveBelow) return ROLE.NONE
  if (t < directorFrom) return ROLE.APPROVER
  return ROLE.DIRECTOR
}

/** Allowed status transitions per action. */
const TRANSITIONS = {
  submit:   { from: ['Draft', 'Rejected'], to: 'Submitted' },
  withdraw: { from: ['Submitted'], to: 'Withdrawn' },
  approve:  { from: ['Submitted'], to: 'Approved' },
  reject:   { from: ['Submitted'], to: 'Rejected' }
}

function canTransition(action, status) {
  const t = TRANSITIONS[action]
  return !!t && t.from.includes(status)
}

const EDITABLE = ['Draft', 'Rejected']
const isEditable = status => EDITABLE.includes(status)

/** Round half away from zero to 2 decimals without float drift. */
function money(x) {
  const n = Number(x)
  if (!Number.isFinite(n)) return 0
  // shift by exponent string, not by multiplying, so 1.005 stays 1.005 and rounds to 1.01
  return Math.sign(n) * Math.round(Number(`${Math.abs(n)}e2`)) / 100
}

function lineAmount(quantity, unitPrice) {
  return money(Number(quantity || 0) * Number(unitPrice || 0))
}

module.exports = { ROLE, requiredRole, TRANSITIONS, canTransition, isEditable, money, lineAmount }

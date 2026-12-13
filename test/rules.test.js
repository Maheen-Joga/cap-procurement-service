'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { requiredRole, canTransition, isEditable, money, lineAmount } = require('../srv/approval-rules')

test('approval matrix boundaries', () => {
  assert.equal(requiredRole(0), null)
  assert.equal(requiredRole(999.99), null)
  assert.equal(requiredRole(1000), 'Approver')
  assert.equal(requiredRole(24999.99), 'Approver')
  assert.equal(requiredRole(25000), 'Director')
  assert.equal(requiredRole(500, { autoApproveBelow: 100, directorFrom: 400 }), 'Director')
})

test('approval matrix rejects nonsense totals', () => {
  assert.throws(() => requiredRole(-1), RangeError)
  assert.throws(() => requiredRole('abc'), RangeError)
})

test('status transitions', () => {
  assert.ok(canTransition('submit', 'Draft'))
  assert.ok(canTransition('submit', 'Rejected'))
  assert.ok(!canTransition('submit', 'Approved'))
  assert.ok(!canTransition('approve', 'Draft'))
  assert.ok(!canTransition('approve', 'Approved'))
  assert.ok(canTransition('withdraw', 'Submitted'))
  assert.ok(!canTransition('nonsense', 'Draft'))
})

test('only drafts and rejected requisitions are editable', () => {
  assert.ok(isEditable('Draft'))
  assert.ok(isEditable('Rejected'))
  for (const s of ['Submitted', 'Approved', 'Withdrawn']) assert.ok(!isEditable(s))
})

test('money is rounded to cents without float drift', () => {
  assert.equal(money(0.1 + 0.2), 0.3)
  assert.equal(money(1.005), 1.01)
  assert.equal(lineAmount(3, 19.99), 59.97)
  assert.equal(lineAmount('2.5', '4.10'), 10.25)
  assert.equal(lineAmount(undefined, 5), 0)
})

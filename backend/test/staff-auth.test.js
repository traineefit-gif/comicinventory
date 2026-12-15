import test from 'node:test'
import assert from 'node:assert/strict'
import { authorizedGoogleEmail, sessionProfile, staffAccountsFromSheet } from '../src/lib/staff-auth.js'
import { staffWorkbookFromSheets } from '../src/lib/staff-workbook.js'

const headers = ['ID_Staff', 'FullNameTH', 'Email', 'Status', 'Authority', 'NickName', 'JobTitle', 'Password']
const staffSheet = data => staffWorkbookFromSheets([{ sheet: 'MD_Staff', data }]).get('MD_Staff')

test('staff access follows workbook status and authority', () => {
  const accounts = staffAccountsFromSheet(staffSheet([
    headers,
    ['S1', 'Test Owner', ' Owner@EXAMPLE.com ', 'Available', ' Owner ', ' Test ', ' Manager ', 'unused'],
    ['S2', null, 'staff@example.com', 'Available', 'Non'],
    ['S3', 'Former Admin', 'former@example.com', 'Resigned', 'Admin'],
    ['S4', 'No Email', null, 'Available', 'Admin'],
  ]))
  const owner = accounts.get('owner@example.com')
  assert.deepEqual(owner, { name: 'Test Owner', role: 'admin', nickname: 'Test', jobTitle: 'Manager' })
  assert.deepEqual(sessionProfile(owner), { name: 'Test', jobTitle: 'Manager', role: 'admin' })
  const staff = accounts.get('staff@example.com')
  assert.equal(staff.name, 'S2')
  assert.deepEqual(sessionProfile(staff), { name: '', jobTitle: '', role: 'staff' })
  assert.equal(accounts.get('former@example.com'), null)
  assert.equal(accounts.size, 3)
})

test('duplicate emails cannot grant access by row order', () => {
  assert.throws(() => staffAccountsFromSheet(staffSheet([
    headers,
    ['S1', 'Former Admin', 'DUPLICATE@example.com', 'Resigned', 'Admin'],
    ['S2', 'Staff', 'duplicate@example.com', 'Available', 'Non'],
  ])), /duplicate email addresses/)
})

test('workbook retains staff fields and related sheets without the legacy password', () => {
  const workbook = staffWorkbookFromSheets([
    { sheet: 'MD_Staff', data: [['ID_Staff', ' Photo ', 'Password', 'Profile'], ['S1', 'photo-reference', 'unused'], [null, null]] },
    { sheet: 'MD_PersonInfo', data: [['ID_Staff', 'Regular_Break_Minutes'], ['S1', 0]] },
    { sheet: 'MD_StaffType', data: [['ID_Staff', 'Hiretype'], ['S1', 'Regular'], ['S1', 'Part time']] },
    { sheet: 'MD_DashboardAccess', data: [['Email', 'Removed'], ['staff@example.com', false]] },
    { sheet: 'MD_DashboardAccess_Activity', data: [['Details']] },
  ])
  assert.deepEqual(workbook.get('MD_Staff'), {
    columns: ['ID_Staff', 'Photo', 'Profile'], records: [{ ID_Staff: 'S1', Photo: 'photo-reference', Profile: null }],
  })
  assert.deepEqual(workbook.get('MD_PersonInfo').records, [{ ID_Staff: 'S1', Regular_Break_Minutes: 0 }])
  assert.equal(workbook.get('MD_StaffType').records.length, 2)
  assert.equal(workbook.get('MD_DashboardAccess').records[0].Removed, false)
  assert.deepEqual(workbook.get('MD_DashboardAccess_Activity').records, [])
})

test('verified emails must be managed by Google to match a staff record', () => {
  const google = { sub: 'account-id', email_verified: true }
  assert.equal(authorizedGoogleEmail({ ...google, email: 'Staff@GMAIL.com' }), 'staff@gmail.com')
  assert.equal(authorizedGoogleEmail({ ...google, email: 'staff@example.com', hd: 'example.com' }), 'staff@example.com')
  assert.equal(authorizedGoogleEmail({ ...google, email: 'staff@example.com' }), null)
  assert.equal(authorizedGoogleEmail({ ...google, email: 'staff@gmail.com', email_verified: false }), null)
})

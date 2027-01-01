const fs = require('fs');
const path = require('path');
const got = require('got');
const { expect } = require('chai');
const firebaseConfig = require('../../config/firebase');

// Judges ../firestore.rules with Google's own rules evaluator, against the
// test project. It only evaluates: nothing is published, and no data is read
// or written, so results do not depend on which rules the project has live.
// https://firebase.google.com/docs/reference/rules/rest/v1/projects/test
const RULES = fs.readFileSync(
  path.resolve(__dirname, '../../../firestore.rules'),
  'utf8'
);
const DOCS = '/databases/(default)/documents';
const MEMBER = 'member-uid';
const STRANGER = 'stranger-uid'; // signed in, but without a user record

const PROFILE = {
  firstName: 'Pat',
  lastName: 'Member',
  email: 'pat@example.com',
  admin: false,
  corporate: false,
  createdAt: 1600000000,
  properties: { 'property-1': true },
};

describe('Firestore Rules', function() {
  this.timeout(20000);

  it('keeps anyone without a user record out', async () => {
    await expectRules([
      deny('signed out read', null, 'get', 'properties/1'),
      deny('stranger read', STRANGER, 'get', 'properties/1'),
      deny('stranger write', STRANGER, 'create', 'properties/1', {}, {}),
      deny('stranger read of users', STRANGER, 'list', 'users/1'),
      deny(
        'stranger creating their own user record',
        STRANGER,
        'create',
        `users/${STRANGER}`,
        null,
        { admin: true }
      ),
    ]);
  });

  it('lets members use the collections the apps read and write', async () => {
    const tests = [];
    [
      'bids/1',
      'deficiencies/1',
      'inspections/1',
      'integrations/trello-1',
      'jobs/1',
      'notifications/1',
      'properties/1',
      `registrationTokens/${MEMBER}`,
      'teams/1',
      'templateCategories/1',
      'templates/1',
    ].forEach(doc => {
      tests.push(allow(`read ${doc}`, MEMBER, 'get', doc));
      tests.push(allow(`list ${doc}`, MEMBER, 'list', doc));
      tests.push(allow(`create ${doc}`, MEMBER, 'create', doc, null, { a: 1 }));
      tests.push(
        allow(`update ${doc}`, MEMBER, 'update', doc, { a: 1 }, { a: 2 })
      );
    });

    await expectRules(tests);
  });

  it('lets members read users and save their own profile settings', async () => {
    await expectRules([
      allow('read another user', MEMBER, 'get', 'users/other'),
      allow('list users', MEMBER, 'list', 'users/other'),
      allowOwnUpdate('rename', { firstName: 'Patricia', lastName: 'M' }),
      allowOwnUpdate('opt out of push', { pushOptOut: true }),
      allowOwnUpdate('sign in stamp', {
        lastSignInDate: 1790000000.5,
        lastUserAgent: 'Sparkle iOS',
      }),
      // Older iOS versions write the whole profile back, mostly unchanged
      allowOwnUpdate('whole profile write', {
        firstName: PROFILE.firstName,
        lastName: PROFILE.lastName,
        email: PROFILE.email,
        pushOptOut: false,
        lastSignInDate: 1790000000,
        lastUserAgent: 'Sparkle iOS',
      }),
    ]);
  });

  it('stops members changing their own access or identity', async () => {
    await expectRules([
      denyOwnUpdate('admin', { admin: true }),
      denyOwnUpdate('corporate', { corporate: true }),
      denyOwnUpdate('teams', { teams: { 'team-1': { 'property-2': true } } }),
      denyOwnUpdate('properties', { properties: { 'property-2': true } }),
      denyOwnUpdate('isDisabled', { isDisabled: false }),
      denyOwnUpdate('email', { email: 'admin@example.com' }),
      denyOwnUpdate('id', { id: 'admin-uid' }),
      denyOwnUpdate('admin hidden behind a name change', {
        firstName: 'Patricia',
        admin: true,
      }),
      deny('delete own record', MEMBER, 'delete', `users/${MEMBER}`, PROFILE),
    ]);
  });

  it("stops members writing anyone else's user record", async () => {
    const renamed = Object.assign({}, PROFILE, { firstName: 'Changed' });

    await expectRules([
      deny('update', MEMBER, 'update', 'users/other', PROFILE, renamed),
      deny('create', MEMBER, 'create', 'users/new', null, PROFILE),
      deny('delete', MEMBER, 'delete', 'users/other', PROFILE),
      deny('nested record', MEMBER, 'create', 'users/other/a/1', null, {}),
    ]);
  });

  it('keeps integration credentials away from every client', async () => {
    await expectRules([
      deny('read', MEMBER, 'get', 'system/slack'),
      deny('list', MEMBER, 'list', 'system/slack'),
      deny('update', MEMBER, 'update', 'system/slack', { a: 1 }, { a: 2 }),
      deny('nested record', MEMBER, 'get', 'system/slack/teams/1'),
    ]);
  });
});

function allow(...args) {
  return createTestCase('ALLOW', ...args);
}

function deny(...args) {
  return createTestCase('DENY', ...args);
}

function allowOwnUpdate(label, changes) {
  return allow(
    label,
    MEMBER,
    'update',
    `users/${MEMBER}`,
    PROFILE,
    Object.assign({}, PROFILE, changes)
  );
}

function denyOwnUpdate(label, changes) {
  return deny(
    label,
    MEMBER,
    'update',
    `users/${MEMBER}`,
    PROFILE,
    Object.assign({}, PROFILE, changes)
  );
}

/**
 * Describe one client request to the evaluator
 * @param  {String} expectation - ALLOW | DENY
 * @param  {String} label
 * @param  {String?} uid - null when signed out
 * @param  {String} method - get | list | create | update | delete
 * @param  {String} doc - path beneath the documents root
 * @param  {Object?} before - stored document
 * @param  {Object?} after - document as it would be once written
 * @return {Object}
 */
function createTestCase(expectation, label, uid, method, doc, before, after) {
  const request = {
    auth: uid ? { uid, token: {} } : null,
    method,
    path: `${DOCS}/${doc}`,
    time: new Date().toISOString(),
  };

  if (after) request.resource = { data: after };

  return {
    label,
    testCase: {
      expectation,
      request,
      resource: before ? { data: before } : null,
      functionMocks: [MEMBER, STRANGER].map(id => ({
        function: 'exists',
        args: [{ exactValue: `${DOCS}/users/${id}` }],
        result: { value: id === MEMBER },
      })),
    },
  };
}

/**
 * Evaluate every test case and name the ones that went the wrong way
 * @param  {Object[]} tests
 * @return {Promise}
 */
async function expectRules(tests) {
  const { projectId, credential } = firebaseConfig;

  if (`${projectId}`.search('test') === -1) {
    throw Error('Must only provide test project credentials to rules tests');
  }

  const token = await credential.getAccessToken();
  const { body } = await got.post(
    `https://firebaserules.googleapis.com/v1/projects/${projectId}:test`,
    {
      responseType: 'json',
      headers: { Authorization: `Bearer ${token.access_token}` },
      json: {
        source: { files: [{ name: 'firestore.rules', content: RULES }] },
        testSuite: { testCases: tests.map(({ testCase }) => testCase) },
      },
    }
  );

  // Rules that do not compile return issues and no results
  const errors = (body.issues || []).filter(i => i.severity === 'ERROR');
  expect(errors).to.deep.equal([]);
  expect(body.testResults).to.have.length(tests.length);

  const failures = body.testResults
    .map(({ state }, i) =>
      state === 'SUCCESS'
        ? null
        : `${tests[i].label}: expected ${tests[i].testCase.expectation}`
    )
    .filter(Boolean);
  expect(failures).to.deep.equal([]);
}

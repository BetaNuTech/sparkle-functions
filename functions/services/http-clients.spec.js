const nock = require('nock');
const { expect } = require('chai');
const trello = require('./trello');
const slack = require('./slack');

const CARD_DELETED = 'ERR_TRELLO_CARD_DELETED';
const TRELLO = 'https://api.trello.com';
const SLACK = 'https://slack.com';

// Requests as sent over the wire, which
// stubbing the service methods would not cover
describe('Services | HTTP Clients', () => {
  before(() => nock.disableNetConnect());
  afterEach(() => nock.cleanAll());
  after(() => nock.enableNetConnect());

  describe('Trello', () => {
    it('creates a card by POSTing its JSON', async () => {
      const payload = { name: 'card', desc: 'a & b' };
      const expected = { id: 'card-1', shortUrl: 'https://trello.com/c/1' };
      const scope = nock(TRELLO, {
        reqheaders: { 'content-type': 'application/json' },
      })
        .post('/1/cards', payload)
        .query({ idList: 'list', keyFromSource: 'all', key: 'k', token: 't' })
        .reply(200, expected);

      const actual = await trello.publishListCard('list', 't', 'k', payload);
      expect(actual).to.deep.equal(expected);
      scope.done();
    });

    it('archives a card by PUTing its JSON', async () => {
      const scope = nock(TRELLO, {
        reqheaders: { 'content-type': 'application/json' },
      })
        .put('/1/cards/card', { closed: true })
        .query({ key: 'k', token: 't' })
        .reply(200, { closed: true });

      const { body } = await trello.archiveTrelloCard('card', 't', 'k', true);
      expect(body).to.deep.equal({ closed: true });
      scope.done();
    });

    it('updates a card without a request body', async () => {
      const scope = nock(TRELLO)
        .put('/1/cards/card', '')
        .query({ key: 'k', token: 't', dueComplete: 'true' })
        .reply(200, { id: 'card' });

      const { body } = await trello.updateTrelloCard('card', 't', 'k', {
        dueComplete: true,
      });
      expect(body).to.deep.equal({ id: 'card' });
      scope.done();
    });

    it('resolves the IDs of published attachments', async () => {
      const scope = nock(TRELLO)
        .post('/1/cards/card/attachments', '')
        .query({ key: 'k', token: 't', url: 'https://img.test/1.jpg' })
        .reply(200, { id: 'attachment-1' });

      const actual = await trello.publishAllCardAttachments('card', 't', 'k', [
        'https://img.test/1.jpg',
      ]);
      expect(actual).to.deep.equal(['attachment-1']);
      scope.done();
    });

    [
      ['publishTrelloCardComment', ['card', 't', 'k', 'text']],
      ['publishCardAttachment', ['card', 't', 'k', 'https://img.test/1.jpg']],
      ['publishListCard', ['list', 't', 'k', { name: 'card' }]],
      ['updateTrelloCard', ['card', 't', 'k', { dueComplete: true }]],
      ['archiveTrelloCard', ['card', 't', 'k', true]],
    ].forEach(([method, args]) => {
      it(`${method} identifies a deleted card`, async () => {
        const interceptor = nock(TRELLO).persist();
        interceptor
          .post(/.*/)
          .reply(404, 'The requested resource was not found.');
        interceptor
          .put(/.*/)
          .reply(404, 'The requested resource was not found.');

        const err = await rejection(trello[method](...args));
        expect(err.code).to.equal(CARD_DELETED);
      });

      it(`${method} does not mistake other errors for a deleted card`, async () => {
        const interceptor = nock(TRELLO).persist();
        interceptor.post(/.*/).reply(401, 'invalid token');
        interceptor.put(/.*/).reply(401, 'invalid token');

        const err = await rejection(trello[method](...args));
        expect(err).to.be.an('error');
        expect(err.code).to.not.equal(CARD_DELETED);
      });
    });
  });

  describe('Slack', () => {
    it('publishes a channel message without a request body', async () => {
      const scope = nock(SLACK)
        .post('/api/chat.postMessage', '')
        .query({ token: 't', channel: 'general', text: 'hello' })
        .reply(200, { ok: true, ts: '1' });

      const actual = await slack.sendSlackChannelMessage(
        't',
        'general',
        'hello'
      );
      expect(actual).to.deep.equal({ ok: true, ts: '1' });
      scope.done();
    });

    it('rejects when Slack reports an error', async () => {
      nock(SLACK)
        .post('/api/chat.postMessage')
        .query(true)
        .reply(200, { ok: false, error: 'channel_not_found' });

      const err = await rejection(
        slack.sendSlackChannelMessage('t', 'general', 'hello')
      );
      expect(err.message).to.contain('channel_not_found');
    });
  });
});

function rejection(promise) {
  return promise.then(
    () => {
      throw Error('expected promise to reject');
    },
    err => err
  );
}

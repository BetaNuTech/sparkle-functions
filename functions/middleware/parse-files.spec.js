const { PassThrough } = require('stream');
const express = require('express');
const request = require('supertest');
const { expect } = require('chai');
const parseFiles = require('./parse-files');

const BOUNDARY = 'test-boundary';
const MULTIPART = `multipart/form-data; boundary=${BOUNDARY}`;

describe('Middleware | Parse Files', () => {
  it('adds an uploaded file to the request', async () => {
    const expected = Buffer.from([0xff, 0xd8, 0x00, 0x0d, 0x0a, 0xff]);
    const { body } = await request(createApp())
      .post('/')
      .attach('file', expected, {
        filename: 'phöto.jpg',
        contentType: 'image/jpeg',
      })
      .expect(200);

    expect(body.files).to.have.length(1);
    const [file] = body.files;
    expect(file.fieldname).to.equal('file');
    expect(file.originalname).to.equal('phöto.jpg');
    expect(file.mimetype).to.equal('image/jpeg');
    expect(file.data).to.equal(expected.toString('base64'));
  });

  it('adds multiple files and fields to the request', async () => {
    const { body } = await request(createApp())
      .put('/')
      .field('caption', 'kitchen sink')
      .attach('one', Buffer.from('1'), 'one.png')
      .attach('two', Buffer.from('2'), 'two.png')
      .expect(200);

    expect(body.fields).to.deep.equal({ caption: 'kitchen sink' });
    expect(body.files.map(({ fieldname }) => fieldname)).to.deep.equal([
      'one',
      'two',
    ]);
  });

  it('reads the body Cloud Functions already consumed', async () => {
    const rawBody = Buffer.from(
      [
        `--${BOUNDARY}`,
        'Content-Disposition: form-data; name="file"; filename="a.png"',
        'Content-Type: image/png',
        '',
        'image data',
        `--${BOUNDARY}--`,
        '',
      ].join('\r\n')
    );
    const { body } = await request(createApp({ rawBody }))
      .post('/')
      .set('Content-Type', MULTIPART)
      .expect(200);

    expect(body.files).to.have.length(1);
    expect(body.files[0].data).to.equal(
      Buffer.from('image data').toString('base64')
    );
  });

  // Each of these took down the process, or
  // never responded, with the previous parser
  [
    {
      msg: 'a truncated body',
      type: MULTIPART,
      body: `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\ndata`,
    },
    {
      msg: 'a malformed part header',
      type: MULTIPART,
      body: `--${BOUNDARY}\r\n: bad\r\n\r\n\r\n--${BOUNDARY}--\r\n`,
    },
    { msg: 'an empty body', type: MULTIPART, body: '' },
    { msg: 'a missing boundary', type: 'multipart/form-data', body: 'data' },
  ].forEach(({ msg, type, body }) => {
    it(`continues without any files for ${msg}`, async () => {
      const res = await request(createApp())
        .post('/')
        .set('Content-Type', type)
        .send(body)
        .expect(200);
      expect(res.body.files).to.deep.equal([]);
    });
  });

  // Invoked directly, as a client still sending its body
  // when the response arrives can fail with a broken pipe
  it('rejects a body over the size limit', async () => {
    const req = Object.assign(new PassThrough(), {
      method: 'POST',
      headers: { 'content-type': MULTIPART, 'content-length': '11534336' },
    });
    const err = await new Promise(resolve => parseFiles(req, {}, resolve));

    expect(err).to.be.an('error');
    expect(err.status).to.equal(413);
    expect(req).to.not.have.property('files');
  });

  it('ignores requests without multipart data', async () => {
    const { body } = await request(createApp())
      .post('/')
      .send({ a: 1 })
      .expect(200);
    expect(body).to.not.have.property('files');
  });
});

function createApp(reqAttrs = {}) {
  const app = express();
  app.use((req, res, next) => next(Object.assign(req, reqAttrs) && undefined));
  app.all('/', parseFiles, (req, res) => {
    res.send({
      fields: req.body,
      files:
        req.files &&
        req.files.map(({ buffer, ...file }) => ({
          ...file,
          data: buffer.toString('base64'),
        })),
    });
  });
  return app;
}

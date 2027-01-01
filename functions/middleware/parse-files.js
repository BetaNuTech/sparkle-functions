const busboy = require('busboy');
const getRawBody = require('raw-body');
const log = require('../utils/logger');

const PREFIX = 'middleware: parse-files:';
const MAX_BODY_SIZE = '10mb';
const ALLOWED_METHODS = ['POST', 'PUT'];

/**
 * Parse multipart/form-data requests, adding
 * uploads to `req.files` and fields to `req.body`.
 * Cloud Functions has already consumed the request
 * and provides it as `req.rawBody`, anywhere else
 * the body is read from the request itself
 * @param  {Object} req Express req
 * @param  {Object} res Express res
 * @param  {Function} next Express next middleware
 * @return {Promise<void>}
 */
module.exports = async function parseFiles(req, res, next) {
  const type = req.headers['content-type'] || '';

  if (
    !ALLOWED_METHODS.includes(req.method) ||
    !type.startsWith('multipart/form-data')
  ) {
    return next();
  }

  if (req.rawBody === undefined) {
    try {
      req.rawBody = await getRawBody(req, {
        length: req.headers['content-length'],
        limit: MAX_BODY_SIZE,
      });
    } catch (err) {
      return next(err); // ie 413 when body is too large
    }
  }

  req.files = [];

  try {
    const { files, fields } = await parseMultipart(req.headers, req.rawBody);
    req.files = files;
    req.body = Object.assign(req.body || {}, fields);
  } catch (err) {
    // Endpoints already respond to a request
    // without a file with their own 400 error
    log.warn(`${PREFIX} invalid multipart body: ${err}`);
  }

  next();
};

/**
 * Read all files and fields from a multipart body
 * @param  {Object} headers
 * @param  {Buffer} rawBody
 * @return {Promise} - resolves {Object} files & fields
 */
function parseMultipart(headers, rawBody) {
  return new Promise((resolve, reject) => {
    const files = [];
    const fields = {};
    let parser = null;

    try {
      parser = busboy({ headers, defParamCharset: 'utf8' });
    } catch (err) {
      return reject(err); // ie missing boundary
    }

    parser.on('field', (name, value) => {
      fields[name] = value;
    });

    parser.on('file', (fieldname, stream, info) => {
      const chunks = [];
      stream.on('data', chunk => chunks.push(chunk));
      stream.on('error', () => {}); // also emitted by the parser
      stream.on('end', () =>
        files.push({
          fieldname,
          originalname: info.filename,
          encoding: info.encoding,
          mimetype: info.mimeType,
          buffer: Buffer.concat(chunks),
        })
      );
    });

    parser.on('error', reject);
    parser.on('close', () => resolve({ files, fields }));
    parser.end(rawBody);
  });
}

const { Jimp, JimpMime } = require('jimp');
const assert = require('assert');

const PREFIX = 'utils: images:';
const MIME_TYPES = [JimpMime.png, JimpMime.jpeg, JimpMime.gif];

module.exports = {
  /**
   * Discover the valid/support mime type
   * @param  {String} mimeType
   * @return {Sting}
   */
  getMimeType(mimeType) {
    assert(mimeType && typeof mimeType === 'string', 'has mime type');

    const src = mimeType.toLowerCase();
    const isJpg = src.search(/jpg|jpeg/g) > -1;
    const isPng = src.search(/png/g) > -1;
    const isGif = src.search(/gif/g) > -1;

    if (isJpg) {
      return JimpMime.jpeg;
    }

    if (isPng) {
      return JimpMime.png;
    }

    if (isGif) {
      return JimpMime.gif;
    }

    return '';
  },

  /**
   * Create a JIMP image instance from a file buffer
   * @param  {Buffer} fileBuffer
   * @return {Promise} - resolves {JimpImage}
   */
  async createImage(fileBuffer) {
    assert(fileBuffer instanceof Buffer, 'has file buffer');

    try {
      return await Jimp.read(fileBuffer, { exifRotate: false });
    } catch (err) {
      throw Error(`${PREFIX} createImage: error reading file: ${err}`);
    }
  },

  /**
   * Optimize a JIMP image with
   * pre-configured settings and return
   * the updated buffer of the image
   * @param  {JimpImage} image
   * @param  {String} mimeType
   * @return {Promise} - resolves {Buffer}
   */
  async optimizeImage(image, mimeType) {
    assert(
      image && typeof image.resize === 'function',
      'has JIMP image instance'
    );
    assert(MIME_TYPES.includes(mimeType), 'has supported mime type');

    try {
      return await image
        .resize({ w: 1500 }) // maintains aspect ratio
        .getBuffer(mimeType, mimeType === JimpMime.jpeg ? { quality: 76 } : {});
    } catch (err) {
      throw Error(`${PREFIX} optimizeImage: error optimizing file: ${err}`);
    }
  },
};

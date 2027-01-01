const { Jimp, JimpMime } = require('jimp');
const assert = require('assert');

/**
 * Request an image from a URL and base64 encode it
 * @param  {String} imgUrl URL to image
 * @param  {Number[]} scale max scale resolution
 * @param  {String?} jimpFormat mime type of result, `null` to keep the original
 * @return {Promise} - resolves {Object} base64img instance
 */
module.exports = async function base64Image(
  imgUrl,
  scale = [500, 500],
  jimpFormat = JimpMime.jpeg
) {
  assert(imgUrl && typeof imgUrl === 'string', 'has image url');
  assert(
    Array.isArray(scale) && scale.every(s => typeof s === 'number'),
    'has numeric scale array'
  );

  try {
    const img = await Jimp.read(imgUrl, { exifRotate: false });
    const [w, h] = scale;
    const mimeType = jimpFormat || img.mime;
    const datauri = await img
      .scaleToFit({ w, h })
      .getBase64(mimeType, mimeType === JimpMime.jpeg ? { quality: 100 } : {});

    return {
      datauri,
      downloadURL: imgUrl,
      width: img.bitmap.width,
      height: img.bitmap.height,
    };
  } catch (err) {
    return ''; // resolve nothing
  }
};

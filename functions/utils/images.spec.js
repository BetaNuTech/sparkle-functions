const fs = require('fs');
const path = require('path');
const { expect } = require('chai');
const { Jimp } = require('jimp');
const images = require('./images');

const IMG = fs.readFileSync(
  path.join(__dirname, '../test/end-to-end/test-image.jpg')
);

describe('Images | Utils', () => {
  it('resizes an image while maintaining its aspect ratio', async () => {
    const src = await images.createImage(IMG);
    const ratio = src.bitmap.width / src.bitmap.height;
    const actual = await images.optimizeImage(src, 'image/jpeg');
    const { mime, bitmap } = await Jimp.read(actual);

    expect(mime).to.equal('image/jpeg');
    expect(bitmap.width).to.equal(1500);
    expect(bitmap.height).to.equal(Math.round(1500 / ratio));
  });

  it('converts to the requested mime type', async () => {
    const src = await images.createImage(IMG);
    const actual = await images.optimizeImage(src, 'image/png');
    expect((await Jimp.read(actual)).mime).to.equal('image/png');
  });

  // Hung the process with vulnerable
  // versions of file-type (GHSA-5v7r-6r5c-r473)
  it('rejects a file that is not an image', async () => {
    const asf = Buffer.concat([
      Buffer.from('3026b2758e66cf11a6d900aa0062ce6c', 'hex'),
      Buffer.alloc(214),
    ]);
    const err = await images.createImage(asf).catch(e => e);
    expect(err).to.be.an('error');
    expect(err.message).to.contain('error reading file');
  });
});

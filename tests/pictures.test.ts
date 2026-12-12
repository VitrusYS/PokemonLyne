import test from 'node:test';
import assert from 'node:assert/strict';
import { pictureName, pictureUrl, savePicture } from '../src/pictures';

function fakeFolder() {
  const files = new Map<string, Blob>();
  return {
    files,
    name: 'pics',
    async getFileHandle(name: string, o?: { create?: boolean }) {
      if (!files.has(name) && !o?.create) throw new Error('NotFoundError');
      return {
        getFile: async () => files.get(name)!,
        createWritable: async () => ({ write: async (d: Blob) => void files.set(name, d), close: async () => {} }),
      };
    },
  };
}

test('picture names are safe and unique per moment', () => {
  assert.equal(pictureName('Roxanne plan (final).PNG', 1000), 'lyne-rs-Roxanne-plan-final.png');
  assert.equal(pictureName('../../x', 1), 'lyne-1-x.png');
  assert.notEqual(pictureName('a.png', 1), pictureName('a.png', 2));
});

test('pictures are written into the folder and read back; missing files give nothing', async () => {
  const folder = fakeFolder();
  const name = await savePicture(folder, new File(['abc'], 'map.png'), 5);
  assert.ok(folder.files.has(name));
  assert.match((await pictureUrl(folder, name))!, /^blob:/);
  assert.equal(await pictureUrl(folder, 'gone.png'), undefined);
});

import { pictureLink, PICTURE_TYPES } from '../src/pictures';
test('picture links accept web addresses and image data only', () => {
  assert.equal(pictureLink(' https://example.com/a.gif '), 'https://example.com/a.gif');
  assert.equal(pictureLink('javascript:alert(1)'), undefined);
  assert.equal(pictureLink('C:\\Users\\me\\pic.png'), undefined);
  assert.ok(pictureLink('data:image/png;base64,AAAA'));
  assert.ok(PICTURE_TYPES.test('team.GIF') && !PICTURE_TYPES.test('notes.txt'));
});

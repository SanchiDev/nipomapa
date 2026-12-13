import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidatesFromTags, cleanArtist, evaluatePage, fileFromImageTag, judgeLicense, normalizeFileTitle, p18FromEntity, type ExtMetadata } from './commons.ts';

const md = (o: Record<string, string>): ExtMetadata => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));

test('normaliza títulos de archivo', () => {
  assert.equal(normalizeFileTitle('File:Jardín_japonés_Zaragoza.jpg'), 'File:Jardín japonés Zaragoza.jpg');
  assert.equal(normalizeFileTitle('Image:foo%20bar.JPG'), 'File:Foo bar.JPG');
  assert.equal(normalizeFileTitle('Templo.jpeg'), 'File:Templo.jpeg');
  assert.equal(normalizeFileTitle('Category:Japanese gardens in Spain'), null);
  assert.equal(normalizeFileTitle('File:Logo.svg'), null);
  assert.equal(normalizeFileTitle('File:Folleto.pdf'), null);
});

test('etiqueta image: sólo Commons', () => {
  assert.equal(fileFromImageTag('https://commons.wikimedia.org/wiki/File:Casa_Asia_Barcelona.jpg'), 'File:Casa Asia Barcelona.jpg');
  assert.equal(fileFromImageTag('https://upload.wikimedia.org/wikipedia/commons/a/ab/Casa_Asia.jpg'), 'File:Casa Asia.jpg');
  assert.equal(fileFromImageTag('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Casa_Asia.jpg/800px-Casa_Asia.jpg'), 'File:Casa Asia.jpg');
  assert.equal(fileFromImageTag('https://commons.wikimedia.org/w/index.php?title=File:X_y.png'), 'File:X y.png');
  assert.equal(fileFromImageTag('https://www.flickr.com/photos/abc/123'), null);
  assert.equal(fileFromImageTag('https://lh3.googleusercontent.com/p/foto.jpg'), null);
  assert.equal(fileFromImageTag('https://upload.wikimedia.org/wikipedia/en/a/ab/NoLibre.jpg'), null);
});

test('candidatos en orden y sin repetir', () => {
  const c = candidatesFromTags(
    { wikimedia_commons: 'Category:Algo;File:A.jpg', image: 'https://commons.wikimedia.org/wiki/File:A.jpg;https://commons.wikimedia.org/wiki/File:B.jpg', wikidata: 'Q42' },
    null,
  );
  assert.deepEqual(c, [
    { via: 'wikimedia_commons', ref: 'File:A.jpg' },
    { via: 'image', ref: 'File:B.jpg' },
    { via: 'wikidata', ref: 'Q42' },
  ]);
  assert.deepEqual(candidatesFromTags({ wikidata: 'Q1' }, 'Q2'), [{ via: 'wikidata', ref: 'Q2' }]);
  assert.deepEqual(candidatesFromTags({ name: 'x' }, null), []);
});

test('licencias admitidas y rechazadas', () => {
  assert.deepEqual(judgeLicense(md({ LicenseShortName: 'CC BY-SA 4.0', License: 'cc-by-sa-4.0' })), { ok: true, short: 'CC BY-SA 4.0' });
  assert.deepEqual(judgeLicense(md({ LicenseShortName: 'CC BY 2.0', License: 'cc-by-2.0' })), { ok: true, short: 'CC BY 2.0' });
  assert.deepEqual(judgeLicense(md({ LicenseShortName: 'CC BY-SA 3.0 es', License: 'cc-by-sa-3.0-es' })), { ok: true, short: 'CC BY-SA 3.0' });
  assert.deepEqual(judgeLicense(md({ LicenseShortName: 'CC0', License: 'cc0' })), { ok: true, short: 'CC0' });
  assert.deepEqual(judgeLicense(md({ LicenseShortName: 'Public domain', License: 'pd' })), { ok: true, short: 'Dominio público' });
  assert.equal(judgeLicense(md({ LicenseShortName: 'CC BY-NC-SA 2.0', License: 'cc-by-nc-sa-2.0' })).ok, false);
  assert.equal(judgeLicense(md({ LicenseShortName: 'CC BY-ND 4.0', License: 'cc-by-nd-4.0' })).ok, false);
  assert.equal(judgeLicense(md({ LicenseShortName: 'GFDL', License: 'gfdl' })).ok, false);
  assert.equal(judgeLicense(md({ LicenseShortName: 'Fair use', NonFree: 'true' })).ok, false);
  assert.equal(judgeLicense(md({})).ok, false);
});

test('autor sin HTML', () => {
  assert.equal(cleanArtist('<a href="//commons.wikimedia.org/wiki/User:Pepe" title="User:Pepe">Pepe&nbsp;Pérez</a>'), 'Pepe Pérez');
  assert.equal(cleanArtist('<bdi><a href="https://www.wikidata.org/wiki/Q1">Ana</a>\n</bdi> &amp; Luis'), 'Ana & Luis');
  assert.equal(cleanArtist('<span>Unknown author</span>'), null);
  assert.equal(cleanArtist(''), null);
});

test('evalúa una página de imageinfo', () => {
  const page = {
    title: 'File:Jardín japonés.jpg',
    imageinfo: [{
      url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/Jard%C3%ADn_japon%C3%A9s.jpg',
      thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Jard%C3%ADn_japon%C3%A9s.jpg/800px-Jard%C3%ADn_japon%C3%A9s.jpg',
      thumbwidth: 800, thumbheight: 533,
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Jard%C3%ADn_japon%C3%A9s.jpg',
      mime: 'image/jpeg',
      extmetadata: md({ Artist: '<a href="x">Marta</a>', LicenseShortName: 'CC BY-SA 4.0', License: 'cc-by-sa-4.0', LicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0' }),
    }],
  };
  const ok = evaluatePage(page);
  assert.ok('image' in ok);
  assert.equal(ok.image.author, 'Marta');
  assert.equal(ok.image.license, 'CC BY-SA 4.0');
  assert.equal(ok.image.width, 800);
  const noAuthor = evaluatePage({ ...page, imageinfo: [{ ...page.imageinfo[0]!, extmetadata: md({ LicenseShortName: 'CC BY 4.0', License: 'cc-by-4.0' }) }] });
  assert.deepEqual(noAuthor, { reason: 'CC BY 4.0 sin autor' });
  const svg = evaluatePage({ ...page, imageinfo: [{ ...page.imageinfo[0]!, mime: 'image/svg+xml' }] });
  assert.ok('reason' in svg);
  assert.deepEqual(evaluatePage({ title: 'File:X.jpg', missing: true }), { reason: 'el archivo no existe en Commons' });
});

test('P18 de Wikidata: preferida y sin obsoletas', () => {
  const claim = (v: string, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value: v } } });
  assert.deepEqual(p18FromEntity({ claims: { P18: [claim('A.jpg'), claim('B.jpg', 'preferred')] } }), ['File:B.jpg']);
  assert.deepEqual(p18FromEntity({ claims: { P18: [claim('A.jpg', 'deprecated'), claim('C.jpg')] } }), ['File:C.jpg']);
  assert.deepEqual(p18FromEntity(undefined), []);
});

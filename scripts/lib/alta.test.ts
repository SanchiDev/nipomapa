import assert from 'node:assert/strict';
import { test } from 'node:test';
import { duplicados, forbiddenSource, normalizePhone, revisar, slugLibre, type Existente } from './alta.ts';
import { parseAddress, pickPortal, portalQuery, sameTown, type Portal } from './nominatim.ts';

const ficha = (extra: Record<string, unknown> = {}) => ({
  name: 'Panda Patisserie',
  ciudad: 'Madrid',
  category: 'cafeterias-matcha',
  summary_es: 'Pastelería y café.',
  description_es: 'Pastelería y café de estilo japonés.',
  address_street: 'Calle de Viriato, 31',
  address_postcode: '28010',
  phone: '913 00 26 31',
  opening_hours: 'Mo-Fr 08:00-20:00; Sa,Su 09:00-20:00',
  fuentes: [{ url: 'https://panda-patisserie.com/es/content/71-reservas', campos: ['address_street', 'address_postcode', 'phone', 'opening_hours', 'textos'] }],
  ...extra,
});

test('una ficha completa y con fuentes es válida', () => {
  const r = revisar(ficha());
  assert.deepEqual(r.errores, []);
  assert.equal(r.ficha?.phone, '+34 913 00 26 31');
});

test('ningún dato sin fuente, ni de Google ni de quien copia sus datos', () => {
  assert.match(revisar(ficha({ fuentes: [] })).errores.join(), /phone no tiene fuente/);
  const url = 'https://www.google.com/maps/place/x';
  assert.match(revisar(ficha({ fuentes: [{ url, campos: ['phone'] }] })).errores.join(), /no permitida/);
  assert.match(revisar(ficha({ coords: { lat: 40.4, lon: -3.7, fuente: 'Google Maps' } })).errores.join(), /Google/);
  for (const u of ['https://maps.app.goo.gl/x', 'https://google.es/maps', 'https://x.business.site', 'https://wanderlog.com/a']) assert.ok(forbiddenSource(u), u);
  for (const u of ['https://www.guiarepsol.com/', 'https://notgoogle.com/']) assert.ok(!forbiddenSource(u), u);
});

test('rechaza formatos y campos incorrectos', () => {
  const errors = (x: Record<string, unknown>) => revisar(ficha(x)).errores.join();
  assert.match(errors({ opening_hours: 'L-V 8-20:00' }), /formato OSM/);
  assert.match(errors({ address_postcode: '99999' }), /código postal/);
  assert.match(errors({ category: 'pastelerias' }), /desconocida/);
  assert.match(errors({ summary_es: 'x'.repeat(301) }), /máximo 300/);
  assert.match(errors({ name_ja: 'Panda' }), /japonesa/);
  assert.match(errors({ telefono: '1' }), /Campo desconocido/);
  assert.match(errors({ osm: 'way/12x' }), /osm debe/);
  assert.equal(revisar([]).ficha, null);
});

test('teléfonos', () => {
  assert.equal(normalizePhone('+34 913 00 26 31'), '+34 913 00 26 31');
  assert.equal(normalizePhone('0034 913002631'), '+34 913002631');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('ext. 4'), null);
});

test('direcciones', () => {
  assert.deepEqual(parseAddress('Calle de Viriato, 31, bajo'), { street: 'Calle de Viriato', number: 31 });
  assert.deepEqual(parseAddress('Mercado de Antón Martín, C. de Santa Isabel, 5, Puesto 42'), { street: 'C. de Santa Isabel', number: 5 });
  assert.equal(parseAddress('Paseo de Carlos Mesa'), null);
  assert.equal(portalQuery('C. de Santa Isabel, 5', 'Madrid'), 'calle santa isabel 5, Madrid');
  assert.ok(sameTown('Vitoria-Gasteiz', 'Vitoria'));
  assert.ok(!sameTown('Las Rozas de Madrid', 'Madrid'));
});

test('solo vale el portal exacto', () => {
  const p = (address: string, portalNumber: number, muni = 'Madrid', postalCode = '28010'): Portal => ({ type: 'portal', address: `${address} ${portalNumber}, ${muni}`, muni, postalCode, portalNumber, lat: 40, lng: -3 });
  const list = [p('CALLE VIRIATO', 30), p('CALLE VIRIATO', 33), p('PLAZA VIRIATO', 31), p('CALLE VIRIATO', 31, 'Las Rozas de Madrid', '28231')];
  assert.equal(pickPortal(list, 'Calle de Viriato, 31', 'Madrid', '28010'), null);
  const exact = p('CALLE VIRIATO', 31);
  assert.equal(pickPortal([...list, exact], 'Calle de Viriato, 31', 'Madrid', '28010'), exact);
  assert.equal(pickPortal([exact], 'Calle de Viriato, 31', 'Madrid', '28011'), null);
});

test('duplicados: seguros a < 50 m, posibles a < 1 km', () => {
  const at = (name: string, lat: number): Existente => ({ id: name, name, slug: name, status: 'archived', lon: -3.7, lat, city: 'Madrid' });
  const d = duplicados('Pastelería Hanabusa', -3.7, 40.4, [at('Hanabusa', 40.4001), at('Hanabusa', 40.404), at('Sakura', 40.4), at('Hanabusa', 40.5)]);
  assert.deepEqual(d.seguros.map((p) => p.lat), [40.4001]);
  assert.deepEqual(d.posibles.map((p) => p.lat), [40.404]);
});

test('slug libre', () => {
  assert.equal(slugLibre('sakura', 'madrid', new Set()), 'sakura');
  assert.equal(slugLibre('sakura', 'madrid', new Set(['sakura', 'sakura-madrid'])), 'sakura-madrid-2');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enrichmentPatch, isDeadWeb, pickEnclosing, socialUrl, type PlaceFields } from './quality.ts';
import { nameWords, suspicion } from '../../src/lib/admin-quality.ts';

const empty: PlaceFields = {
  address_street: null,
  address_postcode: null,
  phone: null,
  website: null,
  email: null,
  social: {},
  opening_hours: null,
  wikidata_qid: null,
  locked_fields: [],
};

test('completar: etiquetas alternativas de OSM', () => {
  const e = enrichmentPatch(empty, {
    name: 'Sushi X',
    'contact:phone': '+34 973 000 001; +34 600 000 000',
    'contact:website': 'https://sushix.es',
    'contact:instagram': '@sushix',
    facebook: 'https://facebook.com/sushix',
    wikidata: 'Q123',
    'contact:email': 'hola@sushix.es',
  }, null);
  assert.deepEqual(e.patch, {
    phone: '+34 973 000 001',
    website: 'https://sushix.es',
    email: 'hola@sushix.es',
    wikidata_qid: 'Q123',
    social: { instagram: 'https://www.instagram.com/sushix', facebook: 'https://facebook.com/sushix' },
  });
  assert.equal(e.addressFromEnclosing, false);
});

test('completar: nunca pisa valores ni campos bloqueados', () => {
  const place = { ...empty, phone: '+34 1', locked_fields: ['website'], social: { instagram: 'https://www.instagram.com/yo' } };
  const e = enrichmentPatch(place, { phone: '+34 2', website: 'https://a.es', instagram: 'otro', opening_hours: 'off' }, null);
  assert.deepEqual(e.patch, {});
  assert.deepEqual(e.fields, []);
  // web sin http y wikidata mal formado, fuera.
  assert.deepEqual(enrichmentPatch(empty, { website: 'sushix.es', wikidata: 'X1' }, null).patch, {});
});

test('completar: dirección propia o del edificio contenedor', () => {
  const own = enrichmentPatch(empty, { 'addr:street': 'Carrer Major', 'addr:housenumber': '3', 'addr:postcode': '25630' }, { 'addr:street': 'Otra', building: 'yes' });
  assert.deepEqual(own.patch, { address_street: 'Carrer Major 3', address_postcode: '25630' });
  assert.equal(own.addressFromEnclosing, false);
  const enc = pickEnclosing([
    { boundary: 'administrative', 'addr:street': 'No' },
    { building: 'retail', 'addr:street': 'Calle A', 'addr:housenumber': '1' },
    { shop: 'mall', name: 'CC Sol', 'addr:street': 'Avenida del Sol', 'addr:housenumber': '10', 'addr:postcode': '28001' },
  ]);
  const e = enrichmentPatch(empty, { name: 'Sushi CC' }, enc);
  assert.deepEqual(e.patch, { address_street: 'Avenida del Sol 10', address_postcode: '28001' });
  assert.equal(e.addressFromEnclosing, true);
  assert.equal(pickEnclosing([{ landuse: 'retail', 'addr:street': 'X' }, { building: 'yes' }]), null);
  assert.equal(enrichmentPatch(empty, { brand: 'Sushi Shop' }, null).brand, 'Sushi Shop');
});

test('redes sociales como URL', () => {
  assert.equal(socialUrl('instagram', 'sushix'), 'https://www.instagram.com/sushix');
  assert.equal(socialUrl('instagram', 'instagram.com/sushix/'), 'https://www.instagram.com/sushix');
  assert.equal(socialUrl('facebook', 'con espacios'), null);
});

test('web caída: sólo DNS inexistente o 404/410', () => {
  assert.equal(isDeadWeb({ kind: 'dns', code: 'ENOTFOUND' }), true);
  assert.equal(isDeadWeb({ kind: 'dns', code: 'EAI_AGAIN' }), false);
  assert.equal(isDeadWeb({ kind: 'http', status: 404 }), true);
  assert.equal(isDeadWeb({ kind: 'http', status: 410 }), true);
  for (const status of [401, 403, 429, 500, 503]) assert.equal(isDeadWeb({ kind: 'http', status }), false);
  assert.equal(isDeadWeb({ kind: 'network', code: 'UND_ERR_CONNECT_TIMEOUT' }), false);
  assert.equal(isDeadWeb({ kind: 'ok', status: 200 }), false);
});

test('prioridad de posibles fantasmas', () => {
  assert.deepEqual(nameWords('Sushi-Bar «Kyoto»'), ['sushi', 'bar', 'kyoto']);
  const top = suspicion({ name: 'Sushi', rootSlug: 'gastronomia', municipalityPlaces: 1 });
  const smallTown = suspicion({ name: 'Restaurante Hana', rootSlug: 'gastronomia', municipalityPlaces: 1 });
  const oneWordShop = suspicion({ name: 'Mangaka', rootSlug: 'tiendas', municipalityPlaces: 40 });
  const city = suspicion({ name: 'Restaurante Hana', rootSlug: 'gastronomia', municipalityPlaces: 40 });
  const dojo = suspicion({ name: 'Dojo', rootSlug: 'cultura', municipalityPlaces: 40 });
  assert.ok(top.score > smallTown.score && smallTown.score > city.score);
  assert.ok(oneWordShop.score > city.score && oneWordShop.score > dojo.score);
  assert.ok(city.score > suspicion({ name: 'Jardín Zen Sur', rootSlug: 'naturaleza', municipalityPlaces: 40 }).score);
  assert.deepEqual(top.reasons, ['Municipio con pocos sitios', 'Nombre genérico']);
  // Borrado en OSM o web caída, siempre arriba.
  assert.ok(suspicion({ name: 'Casa Pepe Sushi', rootSlug: 'cultura', municipalityPlaces: null, osmMissing: true }).score > top.score);
});

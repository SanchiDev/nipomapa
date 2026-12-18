import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainOf, classify, enrichmentPatch, explicitTagOf, ignoredPlatform, isCommerce, isDeadWeb, rootOf, pickEnclosing, socialUrl, type PlaceFields, type Signals } from './quality.ts';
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

const NOW = new Date('2026-12-17T00:00:00Z');
const base: Signals = {
  osmMissing: false,
  closedReason: null,
  webDead: false,
  webDetail: null,
  version: 2,
  editedAt: new Date('2021-06-01T00:00:00Z'),
  commerce75: 1,
  commerce150: 2,
  chain: null,
  explicitTag: null,
  smallMunicipality: false,
  gastronomy: false,
  oneWord: false,
};
const groupOf = (s: Partial<Signals>) => classify({ ...base, ...s }, NOW).group;

test('clasificación: ninguna señal débil sola (ni todas juntas) marca cierre probable', () => {
  // Calonge Còmics: tienda de cómics en un pueblo, versión 1, sin cambios en años, aislada.
  const calonge = classify(
    { ...base, version: 1, editedAt: new Date('2014-01-01T00:00:00Z'), commerce75: 0, commerce150: 0, smallMunicipality: true, oneWord: false, explicitTag: 'shop=comics' },
    NOW,
  );
  assert.equal(calonge.group, 'revisar');
  assert.ok(calonge.evidence.includes('Etiqueta específica: shop=comics'));
  assert.equal(groupOf({ version: 1, editedAt: new Date('2010-01-01T00:00:00Z'), commerce150: 0, commerce75: 0, smallMunicipality: true, gastronomy: true, oneWord: true }), 'revisar');
});

test('clasificación: pruebas fuertes o dos señales independientes → cierre probable', () => {
  assert.equal(groupOf({ osmMissing: true }), 'cierre-probable');
  assert.equal(groupOf({ closedReason: 'cerrado en OSM (disused:*)' }), 'cierre-probable');
  assert.equal(groupOf({ webDead: true, version: 1 }), 'cierre-probable');
  assert.equal(groupOf({ webDead: true, editedAt: new Date('2017-01-01T00:00:00Z') }), 'cierre-probable');
  assert.equal(groupOf({ webDead: true, commerce150: 0, commerce75: 0 }), 'cierre-probable');
  // Web caída sola, o con respaldo: a revisar, nunca fuera ni cierre.
  assert.equal(groupOf({ webDead: true }), 'revisar');
  assert.equal(groupOf({ webDead: true, version: 1, commerce75: 5 }), 'revisar');
  assert.equal(groupOf({ webDead: true, version: 2, chain: 'Sushi Shop' }), 'revisar');
  // Web caída + edición antigua: cierre probable aunque haya calle comercial o cadena
  // (Baratie, Madrid: v1 de 2016, 15 comercios a 75 m, DNS ENOTFOUND).
  const baratie = classify({ ...base, webDead: true, webDetail: 'DNS ENOTFOUND', version: 1, editedAt: new Date('2016-03-01T00:00:00Z'), commerce75: 15, commerce150: 30 }, NOW);
  assert.equal(baratie.group, 'cierre-probable');
  assert.ok(baratie.evidence.includes('Calle comercial: 15 comercios a 75 m'));
  assert.equal(groupOf({ webDead: true, version: 2, editedAt: new Date('2019-01-01T00:00:00Z'), chain: 'Sushi Shop' }), 'cierre-probable');
  assert.equal(groupOf({ webDead: true, editedAt: new Date('2017-01-01T00:00:00Z'), explicitTag: 'shop=comics', commerce75: 9 }), 'revisar');
  // Dojo, asociación o tienda especializada con el dominio caducado: a revisar, no a cierre.
  assert.equal(groupOf({ webDead: true, editedAt: new Date('2020-01-01T00:00:00Z'), explicitTag: 'amenity=dojo' }), 'revisar');
  assert.match(classify({ ...base, closedReason: 'cerrado en OSM (disused:*)' }, NOW).evidence[0] ?? '', /^Cerrado en OSM \(disused:\*\)$/);
});

test('clasificación: una señal de respaldo saca de la cola', () => {
  assert.equal(groupOf({ commerce75: 3 }), 'respaldado');
  assert.equal(groupOf({ editedAt: new Date('2025-03-01T00:00:00Z'), version: 3 }), 'respaldado');
  // Crear no es confirmar: Ryokan Sushi (Talarn), nodo v1 creado en 2024, sigue en la cola.
  const talarn = classify({ ...base, editedAt: new Date('2024-05-01T00:00:00Z'), version: 1, smallMunicipality: true, gastronomy: true }, NOW);
  assert.equal(talarn.group, 'revisar');
  assert.ok(talarn.evidence.includes('Creado en OSM en 2024, sin cambios después'));
  // Cadena: respalda salvo en un nodo v1 viejo (las cadenas también cierran locales).
  assert.equal(groupOf({ chain: 'Sushi Shop', version: 2, editedAt: new Date('2012-01-01T00:00:00Z') }), 'respaldado');
  assert.equal(groupOf({ chain: 'Udon', version: 1, editedAt: new Date('2016-01-01T00:00:00Z') }), 'revisar');
  assert.equal(groupOf({ commerce75: 2 }), 'revisar');
  // En un municipio pequeño hacen falta 5 (Ryokan Sushi de Talarn tenía 3).
  assert.equal(groupOf({ commerce75: 3, smallMunicipality: true, version: 1, editedAt: new Date('2024-05-01T00:00:00Z') }), 'revisar');
  assert.equal(groupOf({ commerce75: 5, smallMunicipality: true }), 'respaldado');
  // Sin datos de OSM (consulta fallida): a revisar, nunca respaldado ni cierre.
  assert.equal(groupOf({ version: null, editedAt: null, commerce75: null, commerce150: null }), 'revisar');
  const r = classify({ ...base, commerce75: 4, version: 1 }, NOW);
  assert.match(r.evidence[0] ?? '', /Calle comercial: 4 comercios/);
});

test('clasificación: orden dentro de «revisar»', () => {
  const score = (s: Partial<Signals>) => classify({ ...base, ...s }, NOW).score;
  const old = score({ version: 1, editedAt: new Date('2013-01-01T00:00:00Z'), commerce150: 0, commerce75: 0, smallMunicipality: true, gastronomy: true });
  const mid = score({ editedAt: new Date('2019-01-01T00:00:00Z'), gastronomy: true });
  const fresh = score({});
  assert.ok(old > mid && mid > fresh);
  assert.ok(score({ explicitTag: 'shop=comics' }) < fresh);
  assert.ok(classify({ ...base, osmMissing: true }, NOW).score > old);
});

test('cadenas, etiquetas específicas y comercios', () => {
  const chains = new Set(['sushi shop', 'wok to walk', 'udon']);
  assert.equal(chainOf('Sushi Shop Gran Vía', {}, chains), 'sushi shop');
  assert.equal(chainOf('UDON', {}, chains), 'UDON');
  assert.equal(chainOf('Udon Valencia', {}, chains), null); // prefijo de < 5 letras: no basta
  assert.equal(chainOf('Restaurante Hana', { brand: 'Hana Group' }, chains), 'Hana Group');
  assert.equal(chainOf('Sushi Kyoto', {}, chains), null);
  assert.equal(explicitTagOf({ shop: 'comics' }), 'shop=comics');
  assert.equal(explicitTagOf({ amenity: 'restaurant', cuisine: 'sushi' }), null);
  assert.equal(isCommerce({ shop: 'comics' }), true);
  assert.equal(isCommerce({ amenity: 'restaurant' }), true);
  assert.equal(isCommerce({ amenity: 'bench' }), false);
});

test('webs: plataformas apagadas y raíz del dominio', () => {
  assert.match(ignoredPlatform('https://salut-restaurant.business.site/') ?? '', /Google Business/);
  assert.match(ignoredPlatform('https://kiwami-japanese-restaurant.negocio.site/') ?? '', /Google Business/);
  assert.equal(ignoredPlatform('https://www.gosushing.com/x'), null);
  assert.equal(rootOf('https://www.gosushing.com/restaurantes/coslada-28083/'), 'https://www.gosushing.com/');
  assert.equal(rootOf('http://www.zaragoza.es/ciudad?id=1'), 'http://www.zaragoza.es/');
  assert.equal(rootOf('https://ramen-ensi.eatbu.com'), null);
  assert.equal(rootOf('https://ramen-ensi.eatbu.com/'), null);
  assert.equal(isDeadWeb({ kind: 'moved', status: 404 }), false);
  assert.equal(isDeadWeb({ kind: 'ignored', reason: 'x' }), false);
});

test('enlaces y resumen de la cola de revisión', async () => {
  const { googleMapsUrl, archiveUrl, evidenceSummary, evidenceTone } = await import('../../src/lib/review-links.ts');
  assert.equal(
    googleMapsUrl({ name: 'Baratie', street: null, municipality: 'Madrid', coords: [-3.7038, 40.4168] }),
    'https://www.google.com/maps/search/Baratie%2C%20Madrid/@40.416800,-3.703800,18z',
  );
  assert.equal(
    googleMapsUrl({ name: 'Sushi & Co', street: 'Calle Mayor 3', municipality: 'Talarn', coords: null }),
    'https://www.google.com/maps/search/?api=1&query=Sushi%20%26%20Co%2C%20Calle%20Mayor%203%2C%20Talarn',
  );
  assert.equal(archiveUrl('https://x.es/'), 'https://web.archive.org/web/https://x.es/');
  const ev = ['Web caída (DNS ENOTFOUND)', 'Versión 1 en OSM (nunca retocado)', 'Sin cambios en OSM desde 2016', 'Gastronomía', 'Nombre de una palabra', 'Calle comercial: 15 comercios a 75 m'];
  assert.equal(evidenceSummary(ev), 'Web caída (DNS ENOTFOUND) · Sin cambios en OSM desde 2016 · Calle comercial: 15 comercios a 75 m');
  assert.equal(evidenceTone('Cadena conocida: Udon (nodo viejo sin tocar)'), 'neutral');
  assert.equal(evidenceTone('Borrado en OSM'), 'close');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKING_KEYS, P_JP, P_SHOP, P_DISH, P_MANGA, QUERIES, SWEETS, admit, categoryFor, hasBackingData, hasJapaneseName, lowConfidenceReason, selectedBy, words } from './osm-rules.ts';

test('categorías de las etiquetas nuevas', () => {
  assert.equal(categoryFor({ amenity: 'restaurant', cuisine: 'takoyaki', name: 'Tako' }), 'restaurantes-japoneses');
  assert.equal(categoryFor({ amenity: 'restaurant', cuisine: 'udon', name: 'X' }), 'ramen');
  assert.equal(categoryFor({ amenity: 'restaurant', name: 'Ramen Kagura' }), 'ramen');
  assert.equal(categoryFor({ amenity: 'restaurant', cuisine: 'japanese', name: 'Izakaya Tora' }), 'izakayas');
  assert.equal(categoryFor({ amenity: 'restaurant', cuisine: 'sushi', name: 'Kyoto' }), 'sushi');
  assert.equal(categoryFor({ leisure: 'park', 'garden:type': 'japanese', name: 'Parque' }), 'jardines-japoneses');
  assert.equal(categoryFor({ tourism: 'attraction', 'garden:type': 'japanese', name: 'Jardín' }), 'jardines-japoneses');
  assert.equal(categoryFor({ shop: 'gift', name: 'Otaku Store' }), 'manga-anime');
  assert.equal(categoryFor({ shop: 'books', name: 'Librería Manga Zone' }), 'manga-anime');
  assert.equal(categoryFor({ shop: 'books', name: 'Librería Japón' }), 'librerias');
  assert.equal(categoryFor({ shop: 'gift', name: 'Bonsai Sakura' }), 'ceramica-papeleria');
  assert.equal(categoryFor({ shop: 'convenience', name: 'Konbini Tokio' }), 'supermercados-asiaticos');
  assert.equal(categoryFor({ shop: 'tea', name: 'Matcha House' }), 'cafeterias-matcha');
  assert.equal(categoryFor({ sport: 'karate', leisure: 'sports_centre', name: 'Dojo' }), 'artes-marciales');
  assert.equal(categoryFor({ shop: 'comics', name: 'Norma Cómics' }), 'manga-anime');
  assert.equal(categoryFor({ shop: 'oriental', name: 'Tienda Oriental' }), 'supermercados-asiaticos');
  assert.equal(categoryFor({ shop: 'japanese', name: 'Nippon Shop' }), 'supermercados-asiaticos');
});

test('admisión: dojos sí, polideportivos no', () => {
  assert.equal(admit({ sport: 'judo', leisure: 'sports_centre', name: 'Club Deportivo Los Pinos' }), null);
  assert.equal(admit({ sport: 'judo;karate', name: 'Gimnasio Central' }), null);
  assert.equal(admit({ sport: 'karate', leisure: 'dojo', name: 'Escuela X' }), null);
  assert.equal(admit({ sport: 'judo;basketball;swimming', leisure: 'sports_centre', name: 'Polideportivo Municipal' }), 'polideportivo multideporte');
  assert.equal(admit({ sport: 'judo;fitness', leisure: 'sports_centre', name: 'Dojo Shotokan Fitness' }), null);
  assert.equal(admit({ sport: 'judo;fitness', leisure: 'sports_centre', name: 'Club Karate Vallecas' }), null);
  assert.equal(admit({ sport: 'judo;fitness', leisure: 'sports_centre', name: 'Vulkan Gym' }), 'polideportivo multideporte');
  assert.match(admit({ sport: 'judo', leisure: 'pitch', name: 'Pista' }) ?? '', /instalación/);
  assert.match(admit({ sport: 'karate', amenity: 'school', name: 'CEIP' }) ?? '', /instalación/);
  assert.equal(admit({ sport: 'jujitsu', name: 'Gracie Barra Madrid' }), 'jiu-jitsu brasileño');
  assert.equal(admit({ sport: 'jujitsu', name: 'Club Jujitsu Tradicional' }), null);
  assert.equal(admit({ leisure: 'dojo', name: 'Dojo Zen' }), null);
  assert.equal(admit({ leisure: 'dojo', sport: 'taekwondo', name: 'Dojang Kim' }), 'dojo de taekwondo (no japonés)');
  assert.equal(admit({ leisure: 'dojo', name: 'Gracie Barra Sevilla' }), 'jiu-jitsu brasileño');
  assert.equal(categoryFor({ leisure: 'sports_centre', name: 'Club Yudo Avilés' }), 'artes-marciales');
});

test('admisión: bazares con «Japón» fuera', () => {
  assert.equal(admit({ shop: 'supermarket', name: 'Bazar Japón' }), 'bazar con nombre «japonés»');
  assert.equal(admit({ shop: 'oriental', name: 'Bazar Oriental' }), 'bazar con nombre «japonés»');
  assert.equal(admit({ shop: 'convenience', name: 'Konbini Tokio' }), null);
  assert.equal(admit({ shop: 'supermarket', origin: 'asian', name: 'Bazar Asia' }), null);
  assert.equal(admit({ amenity: 'restaurant', cuisine: 'japanese' }), 'sin nombre');
});

test('karaoke y diplomáticos', () => {
  assert.equal(admit({ amenity: 'karaoke_box', name: 'Karaoke Tokyo' }), null);
  assert.equal(admit({ amenity: 'karaoke_box', name: 'Karaoke Paco', cuisine: 'japanese' }), null);
  assert.equal(admit({ amenity: 'karaoke_box', name: 'Karaoke Paco' }), 'karaoke sin temática japonesa');
  assert.equal(categoryFor({ diplomatic: 'consulate', country: 'JP', name: 'Consulado del Japón' }), 'embajada-consulados');
});

test('admit: fuera lo que OSM marca como cerrado', () => {
  const r = { amenity: 'restaurant', cuisine: 'japanese', name: 'Sushi Kyoto', 'addr:street': 'Calle Mayor' };
  assert.equal(admit(r), null);
  assert.match(admit({ ...r, 'disused:amenity': 'restaurant' }) ?? '', /disused:/);
  assert.match(admit({ ...r, 'abandoned:shop': 'anime' }) ?? '', /abandoned:/);
  assert.match(admit({ ...r, 'was:name': 'Otro' }) ?? '', /was:/);
  assert.match(admit({ ...r, 'demolished:building': 'yes' }) ?? '', /demolished:/);
  assert.match(admit({ ...r, disused: 'yes' }) ?? '', /disused=yes/);
  assert.equal(admit({ ...r, disused: 'no' }), null);
  assert.match(admit({ ...r, end_date: '2023-05' }) ?? '', /end_date/);
  assert.match(admit({ ...r, opening_hours: 'off' }) ?? '', /opening_hours=off/);
  assert.match(admit({ ...r, opening_hours: ' Closed ' }) ?? '', /opening_hours=closed/);
  assert.equal(admit({ ...r, opening_hours: 'Mo-Su 12:00-16:00; Tu off' }), null);
  // El cierre manda aunque no tenga nombre.
  assert.match(admit({ amenity: 'restaurant', 'disused:amenity': 'restaurant' }) ?? '', /cerrado/);
});

test('consultas: siempre en dos pasos, sin regex sobre el índice', () => {
  assert.ok(QUERIES.length >= 10);
  for (const { label, query } of QUERIES) {
    assert.match(query, /^\[out:json\]\[timeout:60\];/, label);
    for (const line of query.split('\n')) {
      // Candidatos: sólo valores exactos (índice). Los regex, sólo sobre un conjunto .cN.
      if (line.includes('~')) assert.match(line, /^ {2}nwr\.c\d+\[/, `${label}: ${line}`);
      if (/^ {2}nwr\[/.test(line)) assert.match(line, /\(area\.es\);$/, `${label}: ${line}`);
    }
  }
});

test('artes marciales: fuera escuelas chinas y coreanas', () => {
  const fuera = 'arte marcial china o coreana';
  assert.equal(admit({ sport: 'martial_arts', amenity: 'dojo', name: 'Escuela de Artes Marciales Chinas Hera' }), fuera);
  assert.equal(admit({ amenity: 'dojo', name: 'Wu Tao' }), fuera);
  assert.equal(admit({ leisure: 'dojo', name: 'Kung-Fu Shaolin Madrid' }), fuera);
  assert.equal(admit({ leisure: 'dojo', name: 'Kung Fu Center' }), fuera);
  assert.equal(admit({ sport: 'karate', leisure: 'dojo', name: 'Centro Tai Chi y Karate' }), fuera);
  assert.equal(admit({ sport: 'karate', name: 'Taichi Chuan Valencia' }), fuera);
  assert.equal(admit({ leisure: 'dojo', name: 'Escuela Wing Chun' }), fuera);
  assert.equal(admit({ leisure: 'dojo', name: 'Wushu Club' }), fuera);
  assert.equal(admit({ leisure: 'sports_centre', sport: 'judo', name: 'Taekwondo y Judo Sur' }), fuera);
  assert.equal(admit({ amenity: 'dojo', name: 'Hapkido Coreano' }), fuera);
  assert.equal(admit({ amenity: 'dojo', name: 'Artes marciales Corea' }), fuera);
  assert.equal(admit({ sport: 'karate', leisure: 'dojo', name: 'Chino Karate Dojo' }), fuera);
  // Límites de palabra: «china» dentro de otra palabra no cuenta.
  assert.equal(admit({ sport: 'judo', leisure: 'dojo', name: 'Dojo Chinchón' }), null);
  assert.equal(admit({ sport: 'karate', leisure: 'dojo', name: 'Club Karate Machina' }), null);
  assert.equal(admit({ sport: 'aikido', leisure: 'dojo', name: 'Aikido Taichikan' }), null);
  // Fuera de artes marciales la regla no se aplica.
  assert.equal(admit({ tourism: 'museum', name: 'Museo de Arte de China y Japón' }), null);
  assert.equal(admit({ amenity: 'restaurant', cuisine: 'japanese', name: 'Sushi Chinatown', phone: '+34 900 000 000' }), null);
});

test('nombres: sólo palabras completas (castella ≠ castellano)', () => {
  const decoys = ['Café Castellano', 'Horno Castellano', 'Panadería La Castellana', 'Bar Castellón', 'Peluquería Moreno', 'La Noria', 'Maquillaje Sara', 'Zenit Seguros', 'Café Habana', 'Koala Kids', 'Teatro Real', 'Mangar SL', 'Animex'];
  const sweets = words(SWEETS);
  for (const n of decoys) {
    for (const p of [P_JP, P_SHOP, P_DISH, P_MANGA, sweets]) assert.doesNotMatch(n, p.js, n);
    assert.equal(hasJapaneseName(n), false, n);
    for (const base of [{ shop: 'bakery' }, { amenity: 'cafe' }, { shop: 'gift' }, { amenity: 'restaurant' }, { leisure: 'park' }, { amenity: 'community_centre' }]) {
      assert.equal(selectedBy({ ...base, name: n }).selected, false, `${n} (${JSON.stringify(base)})`);
    }
  }
  // Los términos que se añadan en el futuro siguen la misma regla.
  const future = words(['mori', 'nori', 'maki', 'zen', 'hana', 'koi', 'tea']);
  for (const n of ['Moreno', 'Noria', 'Maquillaje', 'Zenit', 'Habana', 'Koala', 'Teatro', 'Morillo', 'Makinas']) assert.doesNotMatch(n, future.js, n);
  for (const n of ['Mori Café', 'Nori-Ya', 'Maki & Co', 'Jardín Zen', 'Hana', 'Estanque Koi', 'Tea House', 'Teas del mundo']) assert.match(n, future.js, n);
});

test('nombres: lo japonés sigue entrando (plurales y signos incluidos)', () => {
  assert.equal(selectedBy({ shop: 'pastry', name: 'Pastelería Castella' }).selected, true);
  assert.equal(selectedBy({ amenity: 'cafe', name: 'Mochis Lola' }).selected, true);
  assert.equal(selectedBy({ amenity: 'cafe', name: 'Matcha&Co' }).selected, true);
  assert.equal(selectedBy({ shop: 'bakery', name: 'Melon pan Madrid' }).selected, true);
  assert.equal(selectedBy({ office: 'association', name: 'Asociación Cultural Japonesa' }).selected, true);
  assert.equal(selectedBy({ club: 'culture', name: 'Club de Amigos Japoneses' }).selected, true);
  assert.equal(selectedBy({ tourism: 'museum', name: 'Museo de Arte Oriental' }).selected, true);
  assert.equal(selectedBy({ shop: 'supermarket', name: 'Supermercado Asiático' }).selected, true);
  assert.equal(selectedBy({ shop: 'supermarket', name: 'Eurasia Market' }).selected, false);
  assert.equal(selectedBy({ amenity: 'restaurant', name: 'Ramen-Ya Hiro' }).selected, true);
  assert.equal(admit({ amenity: 'karaoke_box', name: 'カラオケ館' }), null);
  // Por nombre o por etiqueta explícita.
  assert.deepEqual(selectedBy({ amenity: 'restaurant', name: 'Ramen Kagura' }), { selected: true, nameOnly: true });
  assert.deepEqual(selectedBy({ amenity: 'restaurant', cuisine: 'japanese;sushi', name: 'Kyoto' }), { selected: true, nameOnly: false });
  assert.deepEqual(selectedBy({ shop: 'anime', name: 'X' }), { selected: true, nameOnly: false });
  assert.deepEqual(selectedBy({ sport: 'judo', name: 'Club' }), { selected: true, nameOnly: false });
  // Clasificación con palabras completas (espejo SQL en 20261214130000).
  assert.equal(categoryFor({ amenity: 'restaurant', cuisine: 'japanese', name: 'Sobado Pasiego' }), 'restaurantes-japoneses');
  assert.equal(categoryFor({ amenity: 'restaurant', cuisine: 'japanese', name: 'Noodles Box' }), 'ramen');
  assert.equal(categoryFor({ shop: 'gift', name: 'Mangas y Más' }), 'manga-anime');
});

test('baja confianza: gastronomía con sólo nombre y cocina, fuera', () => {
  const fantasma = { amenity: 'restaurant', cuisine: 'japanese', name: 'Sushi Talarn' };
  assert.match(admit(fantasma) ?? '', /baja confianza/);
  assert.match(admit({ amenity: 'restaurant', name: 'Ramen Kagura' }) ?? '', /baja confianza/);
  assert.match(admit({ amenity: 'cafe', cuisine: 'japanese', name: 'Matcha Bar' }) ?? '', /baja confianza/);
  assert.match(admit({ shop: 'pastry', name: 'Mochis Lola' }) ?? '', /baja confianza/);
  // Ciudad o código postal sueltos no sitúan el local.
  assert.match(admit({ ...fantasma, 'addr:city': 'Talarn', 'addr:postcode': '25630' }) ?? '', /baja confianza/);
  // Un valor vacío tampoco respalda nada.
  assert.match(admit({ ...fantasma, website: ' ' }) ?? '', /baja confianza/);
  // Cualquier dato de respaldo basta.
  for (const k of BACKING_KEYS) assert.equal(admit({ ...fantasma, [k]: 'x' }), null, k);
  assert.equal(hasBackingData({ ...fantasma, 'contact:phone': '+34 973 000 000' }), true);
  assert.equal(hasBackingData(fantasma), false);
  // Fuera de gastronomía no se aplica: un dojo o un jardín sin web siguen entrando.
  assert.equal(lowConfidenceReason({ leisure: 'dojo', name: 'Dojo Zen' }), null);
  assert.equal(lowConfidenceReason({ leisure: 'garden', 'garden:type': 'japanese', name: 'Jardín' }), null);
  assert.equal(admit({ shop: 'anime', name: 'Otaku Shop' }), null);
  // El cierre y los demás descartes mandan sobre la baja confianza.
  assert.match(admit({ ...fantasma, 'disused:amenity': 'restaurant' }) ?? '', /cerrado/);
});

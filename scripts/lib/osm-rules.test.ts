import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUERIES, admit, categoryFor } from './osm-rules.ts';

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
  const r = { amenity: 'restaurant', cuisine: 'japanese', name: 'Sushi Kyoto' };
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
  assert.equal(admit({ amenity: 'restaurant', cuisine: 'japanese', name: 'Sushi Chinatown' }), null);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cruzar, deZona, estado, huecos, type Sitio } from './huecos.ts';

const sitio = (name: string, province: string, category: string, extra: Partial<Sitio> = {}): Sitio => ({
  id: null, name, slug: name.toLowerCase(), status: 'published', operational: 'open', province, city: null, street: null,
  root: category === 'ramen' || category === 'sushi' ? 'gastronomia' : 'cultura', category, ...extra,
});
const resumen = (s: Sitio[]) => huecos(s).map((h) => `${h.province}/${h.category ?? '*'}`);

test('con 2 sitios, uno más abre la provincia, la rama y la subcategoría', () => {
  assert.deepEqual(resumen([sitio('A', 'La Rioja', 'ramen'), sitio('B', 'La Rioja', 'ramen')]), ['La Rioja/*', 'La Rioja/gastronomia', 'La Rioja/ramen']);
});

test('una provincia con página puede tener huecos de categoría', () => {
  const navarra = [
    ...['A', 'B', 'C'].map((n) => sitio(n, 'Navarra', 'sushi')),
    sitio('D', 'Navarra', 'artes-marciales'), sitio('E', 'Navarra', 'centros-culturales'),
  ];
  assert.deepEqual(resumen(navarra), ['Navarra/cultura']);
});

test('archivados y cerrados definitivamente no cuentan; los pendientes se avisan', () => {
  const s = [
    sitio('A', 'Zamora', 'sushi'), sitio('B', 'Zamora', 'ramen', { operational: 'temporarily_closed' }),
    sitio('C', 'Zamora', 'sushi', { status: 'archived' }), sitio('D', 'Zamora', 'sushi', { operational: 'permanently_closed' }),
    sitio('E', 'Zamora', 'sushi', { status: 'pending' }),
  ];
  const [provincia] = huecos(s);
  assert.equal(provincia?.category, null);
  assert.deepEqual(provincia?.actuales.map((x) => x.name), ['A', 'B']);
  assert.deepEqual(provincia?.pendientes.map((x) => x.name), ['E']);
});

test('con 1 sitio o con 3 no hay hueco', () => {
  assert.deepEqual(resumen([sitio('A', 'Teruel', 'sushi')]), []);
  assert.deepEqual(resumen(['A', 'B', 'C'].map((n) => sitio(n, 'Teruel', 'sushi'))), []);
});

test('la zona vale como provincia, nombre alternativo o municipio, en cualquier estado', () => {
  const s = [
    sitio('A', 'Ourense', 'sushi', { status: 'archived', city: 'Ourense' }), sitio('B', 'Navarra', 'sushi', { city: 'Pamplona/Iruña' }),
    sitio('C', 'Madrid', 'ramen', { city: 'Getafe' }), sitio('D', 'Madrid', 'sushi', { city: 'Madrid' }),
  ];
  const names = (z: string, t?: string) => deZona(z, s, t).map((x) => x.name);
  assert.deepEqual(names('orense'), ['A']);
  assert.deepEqual(names('Getafe'), ['C']);
  assert.deepEqual(names('Madrid'), ['C', 'D']);
  assert.deepEqual(names('Madrid', 'sushi'), ['D']);
  assert.deepEqual(names('Pamplona'), ['B']);
  assert.deepEqual(names('Soria'), []);
});

test('cruce: parecidos en la provincia, solo el mismo nombre fuera', () => {
  const s = [
    sitio('Sushi Bar', 'Madrid', 'sushi', { city: 'Madrid' }), sitio('La Pecera', 'Málaga', 'sushi', { city: 'Málaga' }),
    sitio('Chiquito Sushi', 'Palencia', 'sushi', { city: 'Palencia', status: 'archived' }), sitio('Kyo', 'Madrid', 'sushi', { city: 'Getafe' }),
    sitio('Monroe Bakes', 'Madrid', 'sushi', { province: null }),
  ];
  const names = (n: string, c: string) => {
    const { aqui, fuera } = cruzar(n, c, s);
    return [aqui.map((x) => x.name), fuera.map((x) => x.name)];
  };
  assert.deepEqual(names('Kiro Sushi', 'Palencia'), [[], []]);
  assert.deepEqual(names('Chiguito Sushi', 'Palencia'), [['Chiquito Sushi'], []]);
  assert.deepEqual(names('La Pecera', 'Madrid'), [[], ['La Pecera']]);
  assert.deepEqual(names('KYŌ', 'Madrid'), [['Kyo'], []]);
  assert.deepEqual(names('Monroebakes', 'Getafe'), [['Monroe Bakes'], []]);
  assert.equal(cruzar('Chiguito Sushi', 'Palencia', s).zona, true);
  const lejos = cruzar('Chiguito Sushi', 'Villamuriel', s);
  assert.equal(lejos.zona, false);
  assert.ok(lejos.aqui.some((x) => x.name === 'Chiquito Sushi'));
});

test('estado legible', () => {
  assert.equal(estado(sitio('A', 'Soria', 'sushi', { status: 'archived' })), 'archivado');
  assert.equal(estado(sitio('A', 'Soria', 'sushi', { operational: 'permanently_closed' })), 'publicado, cerrado definitivamente');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlaceIndex, sameName, coreName } from './dedupe.ts';

test('nombres equivalentes', () => {
  assert.ok(sameName('Restaurante Sakura', 'Sakura'));
  assert.ok(sameName('Sakura', 'Sakura Sushi Bar'));
  assert.ok(sameName('Ramen Kagura', 'Ramen-Kagura'));
  assert.ok(sameName('Ramen Kagura', 'Ramen Kagura Madrid'));
  assert.ok(sameName('Kintsugi Café', 'Kintsugi Cafe'));
  assert.ok(sameName('Asociación Cultural Hispano Japonesa', 'Asociación Cultural Hispano-Japonesa'));
  assert.ok(!sameName('Club de Judo Getafe', 'Club de Karate Getafe'));
  assert.ok(!sameName('Ken', 'Ken Sushi Bar'), 'con menos de 4 letras útiles no basta con estar contenido');
  assert.ok(!sameName('Taberna Japonesa Ken', 'Restaurante Japonés Kyoto'));
  assert.equal(coreName('Restaurante Japonés'), 'restaurante japones');
});

test('índice: < 50 m y nombre', () => {
  const idx = new PlaceIndex();
  idx.add({ id: 'a', name: 'Sakura', status: 'published', lon: -3.7, lat: 40.4 });
  // ~33 m al norte
  assert.equal(idx.findDuplicate('Restaurante Sakura', -3.7, 40.4003)?.id, 'a');
  // ~67 m: fuera
  assert.equal(idx.findDuplicate('Sakura', -3.7, 40.4006), null);
  // mismo sitio, otro nombre
  assert.equal(idx.findDuplicate('Ramen Kagura', -3.7, 40.4001), null);
  // cruza el borde de la celda de la rejilla
  idx.add({ id: 'b', name: 'Udon Ya', status: 'pending', lon: -3.70001, lat: 40.40099 });
  assert.equal(idx.findDuplicate('Udon-Ya', -3.69999, 40.40101)?.id, 'b');
});

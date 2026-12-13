import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const context = vm.createContext({window: {}, location: {origin:'http://localhost'}, document: {addEventListener() {}}});
for (const file of ['data/catalog.js','data/photos.js','js/config.js','js/catalog/departments.js','js/catalog/search.js','js/catalog/recommendations.js']) {
  vm.runInContext(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),context);
}
const departments = vm.runInContext('groupDepartments(CATEGORIES, PRODUCTS)',context);
const products = vm.runInContext('PRODUCTS',context);
const search = context.createProductSearch(products, departments);

test('published items have photos and match the bundled iOS catalog', () => {
  const bundled = JSON.parse(fs.readFileSync(new URL('../ios/App/Resources/market.json',import.meta.url)));
  assert.ok(products.length > 0);
  assert.ok(products.every(p=>p.img));
  assert.deepEqual(Array.from(products,p=>p.id),bundled.items.map(p=>'p'+p.id));
});

test('milk search handles layout, typos and category scoping', () => {
  for (const store of [0,1]) {
    const milk = new Set(search.lookup('молоко',store).rows.map(p=>p.id));
    for (const term of ['vjkjrj','молко','молок']) {
      const {rows,chips} = search.lookup(term,store);
      assert.ok(rows.slice(0,40).some(p=>milk.has(p.id)));
      assert.ok(rows.every(p=>p.offers.some(o=>o[0]===store)));
      for (const chip of chips) assert.ok(search.lookup(term+' '+chip,store).rows.length);
    }
  }
  const ids = term=>Array.from(search.lookup(term,null).rows, p=>p.id);
  assert.ok(ids('2,5 кефир').length);
  assert.deepEqual(ids('2,5 кефир'),ids('кефир 2.5'));
});

test('recommendations stay stable while browsing and rotate on reload', () => {
  const values = new Map();
  const store = {get: (key, fallback)=>values.get(key) ?? fallback, set:(key,value)=>values.set(key,value)};
  const feed = context.createRecommendations(store);
  const first = feed.pick('home',products,10);
  assert.equal(new Set(first.map(p=>p.cat)).size,10);
  assert.equal(feed.pick('home',products,10),first);
  feed.learn('milk',3);
  assert.equal(values.get('interests').milk.score,3);
  const row = feed.pick('row:milk',products,12);
  for (let i = 0; i < 105; i++) feed.pick('related:' + i,products.slice(0,8),4);
  assert.equal(feed.pick('home',products,10),first);
  assert.equal(feed.pick('row:milk',products,12),row);
  const reloaded = context.createRecommendations(store);
  const second = reloaded.pick('home',products,10);
  assert.ok(second.every(p=>!first.includes(p)));
});

test('storefront departments cover both stores, with matching art and usable filters', () => {
  const available = new Map(departments.map(d => [d.id, d]));
  assert.equal(available.size, departments.length);
  for (const id of ['all', ...available.keys()]) {
    assert.ok(fs.existsSync(new URL('../assets/icons/departments/' + id + '.webp', import.meta.url)), id);
  }
  for (const p of products) {
    assert.ok(available.get(p.cat)?.subs.includes(p.sub), p.name);
    assert.equal(p.icon, 'departments/' + p.cat);
    assert.doesNotMatch(p.sub, /пересчет|Принадл,1|т\.п\./);
  }
  for (const d of departments) {
    const members = products.filter(p => p.cat === d.id);
    assert.ok(members.length);
    assert.equal(search.lookup(d.name, null).rows.length, members.length, d.name);
    assert.equal(new Set(members.map(p => p.sub)).size, d.subs.length);
  }
});

test('separate shelves for seafood, sauces, breakfast and cookies across suppliers', () => {
  const ids = new Map(products.map(p => [p.id, p]));
  for (const [id, category] of Object.entries({
    p1162:'chem', p478:'drinks', p1090:'fish', p1193:'canned', p3231:'sauces',
    p3813:'grocery', p3754:'snacks', p1933413281:'meat', p1933394217:'snacks'
  })) assert.equal(ids.get(id)?.cat, category, id);
  for (const store of [0,1]) {
    for (const [term, category] of [['печенье','pastry'],['кетчуп','sauces'],['хлопья','breakfast'],['кофе','tea']]) {
      assert.ok(search.lookup(term,store).categories.includes(category), term + ' in ' + store);
    }
  }
  assert.ok(!search.lookup('кофе', null).rows.some(p => p.cat === 'tea' && p.sub === 'Чай'));
  assert.ok(!search.lookup('рыба', null).rows.some(p => p.cat === 'meat'));
});

test('rotation balances departments and keeps loaded products in order as the list grows', () => {
  const values = new Map();
  const storage = {get: (key, fallback) => values.get(key) ?? fallback, set: (key, value) => values.set(key, value)};
  const products = Array.from({length: 20}, (_, i) => ({id: 'a' + i, cat: 'a'}))
    .concat([{id: 'b1', cat: 'b'}, {id: 'b2', cat: 'b'}, {id: 'c1', cat: 'c'}]);
  const feed = context.createRecommendations(storage);
  const first = feed.pick('browse', products, 3, 'cat');
  assert.equal(new Set(first.map(p => p.cat)).size, 3);
  const more = feed.pick('browse', products, 10, 'cat');
  assert.equal(new Set(more).size, 10);
  assert.deepEqual(more.slice(0, 3), first);

  const removed = first[1];
  const updated = feed.pick('browse', products.filter(p => p !== removed), 9, 'cat');
  assert.deepEqual(updated, more.filter(p => p !== removed));
});

test('the smaller store gets exposure when its products match the same departments', () => {
  const storage = {get: (_, fallback) => fallback, set() {}};
  const feed = context.createRecommendations(storage);
  const products = ['veg', 'meat', 'milk', 'tea'].flatMap(cat => (
    Array.from({length: 41}, (_, i) => ({id: cat + i, cat, offers: [[i === 0 ? 0 : 1]]}))
  ));
  const selected = feed.pick('home', products, 4);
  assert.equal(selected.filter(p => p.offers[0][0] === 0).length, 2);
});

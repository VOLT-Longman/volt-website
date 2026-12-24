// 무역플래너의 후보 계산(js/uex.js buildUexCandidateModel): 어느 곳을 먼저 골라 주는가, 고른 곳은 언제 남는가, 이번 운송 계획과 같은 금액인가.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import calc from '../../js/journey-calc.js';

let cargo = 0;
const page = { Date };
page.window = page;
for (const file of ['journey-calc', 'uex']) vm.runInNewContext(readFileSync(new URL(`../../js/${file}.js`, import.meta.url), 'utf8'), page);
const uex = page.VOLT_UEX;
uex.init({ getCargoTarget: () => cargo });

const now = Math.floor(Date.now() / 1000), HOUR = 3600, DAY = 86400;
const buy = (id, price_buy, scu_buy, extra) => ({ id_terminal: id, terminal_name: `Buy ${id}`, star_system_name: 'Stanton', price_buy, scu_buy, date_modified: now - HOUR, ...extra });
const sell = (id, price_sell, extra) => ({ id_terminal: id, terminal_name: `Sell ${id}`, star_system_name: 'Stanton', price_sell, scu_sell: 0, status_sell: 1, date_modified: now - HOUR, ...extra });
const auto = () => ({ buyKey: '', sellKey: '' });
const build = (rows, { hold = 100, picked = auto(), location = 'all', systems = [], ...trade } = {}) => { cargo = hold; return uex.buildUexCandidateModel(rows, { id: 1, name: 'Gold' }, picked, location, systems, trade); };
const ids = (options) => [...options].map((row) => row.id_terminal);

const shops = [buy(1, 80, 500, { date_modified: now - 4 * DAY }), buy(2, 90, 0), buy(3, 100, 12), buy(4, 104, 500), buy(5, 200, 500), sell(9, 180)];

test('buying places stand in the order of what each would earn; old reports and sold-out shops come last', () => {
  assert.deepEqual(ids(build(shops).buyOptions), [4, 3, 5, 2, 1]);                    // 76 x 100 > 80 x 12 > a loss, then sold out, then old
  assert.deepEqual(ids(build(shops, { budget: 1000 }).buyOptions), [3, 4, 5, 2, 1]);  // 80 x 10 > 76 x 9
  assert.deepEqual(ids(build(shops, { hold: 10 }).buyOptions), [3, 4, 5, 2, 1]);      // a small hold does not feel the small stock
  assert.deepEqual(ids(build(shops, { hold: 0 }).buyOptions), [3, 4, 5, 2, 1]);       // no hold: cheapest first
  assert.deepEqual(ids(build(shops, { quantity: 10 }).buyOptions), [3, 4, 5, 2, 1]);  // 80 x 10 > 76 x 10: a small typed amount does not feel the small stock either
  assert.deepEqual(ids(build(shops, { quantity: 13 }).buyOptions), [4, 3, 5, 2, 1]);  // 76 x 13 > 80 x 12
  assert.equal(build(shops).bestBuy.id_terminal, 4);
  assert.deepEqual([...build(shops).buyOptions].map((row) => [row.uexBlocked, row.uexOld]), [[false, false], [false, false], [false, false], [true, false], [false, true]]);
  // The chosen selling price counts: at 101 only shop 3 still earns anything.
  assert.deepEqual(ids(build([...shops, sell(8, 101)], { picked: { buyKey: '', sellKey: '8|' } }).buyOptions).slice(0, 2), [3, 4]);
  // Unknown stock is not zero stock.
  assert.deepEqual(ids(build([buy(1, 100, 0), buy(2, 120, null), sell(9, 180)]).buyOptions), [2, 1]);
});

test('selling places: old reports last, then shops reported full, then the highest price', () => {
  const rows = [buy(1, 100, 500), sell(2, 200, { date_modified: now - 4 * DAY }), sell(3, 190, { status_sell: 7, scu_sell: 840 }), sell(4, 180), sell(5, 170, { status_sell: 6, scu_sell: 1 })];
  const model = build(rows);
  assert.deepEqual(ids(model.sellOptions), [4, 5, 3, 2]);
  assert.equal(model.bestSell.id_terminal, 4); assert.equal(model.usableScu, 100);
  assert.deepEqual([...model.sellOptions].map((row) => row.uexBlocked), [false, false, true, false]);
});

test('an automatic place is chosen again when the hold or budget changes; it is never written down as a pressed one', () => {
  const picked = auto();
  assert.equal(build(shops, { picked }).bestBuy.id_terminal, 4);
  assert.deepEqual(picked, auto());
  const small = build(shops, { picked, budget: 1000 });
  assert.equal(small.bestBuy.id_terminal, 3); assert.deepEqual([small.buyPicked, small.sellPicked], [false, false]);
});

test('a pressed or handed-over place stays, whatever changes', () => {
  const key = build(shops).buyOptions.find((row) => row.id_terminal === 2).uexKey;
  for (const picked of [{ buyKey: key, sellKey: '' }, { buyKey: '2|', sellKey: '' }]) for (const change of [{}, { hold: 0 }, { budget: 1000 }, { systems: ['Pyro'] }, { mode: 'sell' }]) {
    const model = build(shops, { picked, ...change });
    assert.deepEqual([model.bestBuy.id_terminal, model.buyPicked, model.sellPicked], [2, true, false]);
    assert.ok(ids(model.buyOptions).includes(2));                                       // still on the list, even outside the filter
  }
  assert.equal(build(shops, { picked: { buyKey: key, sellKey: '' } }).usableScu, 0);    // sold out is really 0
  // The same place with a new price is the same place; a place without a price any more is not replaced silently.
  const later = shops.map((row) => (row.id_terminal === 2 ? { ...row, price_buy: 95 } : row));
  assert.equal(build(later, { picked: { buyKey: key, sellKey: '' } }).bestBuy.price_buy, 95);
  assert.equal(build(shops.filter((row) => row.id_terminal !== 2), { picked: { buyKey: key, sellKey: '' } }).buyPicked, false);
  assert.equal(build([buy(21, 90, 5), sell(9, 180)], { picked: { buyKey: '2|', sellKey: '' } }).buyPicked, false); // 2 is not 21
});

test('a filter narrows what is chosen automatically', () => {
  const rows = [buy(1, 100, 500), buy(2, 110, 500, { star_system_name: 'Pyro' }), sell(3, 180), sell(4, 150, { star_system_name: 'Pyro' })];
  const model = build(rows, { systems: ['Pyro'] });
  assert.deepEqual([ids(model.buyOptions), ids(model.sellOptions), model.estimatedProfit], [[2], [4], 4000]);
});

test('planner and trip plan are the same calculation for every hold, stock, budget, quantity and mode', () => {
  let compared = 0;
  for (const hold of [1, 8, 120, 4608]) for (const stock of [null, 0, 12, 500]) for (const budget of [null, 50, 5000, 123456]) for (const quantity of [null, 3, 100000]) for (const mode of ['buy', 'sell']) {
    const model = build([buy(1, 104, stock), sell(2, 180, { status_sell: 7 })], { hold, budget, quantity, mode });
    const plan = calc.trade(model.bestBuy, model.bestSell, { capacity: hold, budget, quantity, mode });
    assert.equal(plan.status, 'ok'); assert.equal(model.usableScu, plan.quantity); assert.equal(model.limitedBy, plan.limitedBy); assert.equal(model.grossRevenue, plan.revenue);
    if (mode === 'buy') { assert.equal(model.estimatedProfit, plan.profit); assert.equal(model.purchaseCost, plan.cost); }
    compared++;
  }
  assert.equal(compared, 384);
});

test('a commodity is doubtful without stock, without enough money or with only old reports', () => {
  const doubtful = (rows, options) => uex.scoreRecommendedCommodity(build(rows, options)).doubtful;
  assert.equal(doubtful([buy(1, 100, 500), sell(2, 180)]), false);
  assert.equal(doubtful([buy(1, 100, null), sell(2, 180, { scu_sell: 0 })]), false);
  assert.equal(doubtful([buy(1, 100, 0), sell(2, 180)]), true);
  assert.equal(doubtful([buy(1, 100, 0), sell(2, 180)], { hold: 0 }), true);
  assert.equal(doubtful([buy(1, 100, 500), sell(2, 180)], { budget: 50 }), true);
  assert.equal(doubtful([buy(1, 100, 500, { date_modified: now - 4 * DAY }), sell(2, 180)]), true);
});

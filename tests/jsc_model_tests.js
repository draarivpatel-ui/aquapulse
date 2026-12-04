/* Deterministic AquaPulse model tests, executed by macOS JavaScriptCore. */
(function runModelTests() {
  'use strict';

  var model = globalThis.AquaPulseModel;
  var tests = [];
  var passed = 0;
  var failed = 0;

  function test(name, fn) {
    tests.push({ name, fn });
  }

  function assert(condition, message) {
    if (!condition) {
      throw new Error(message || 'assertion failed');
    }
  }

  function assertNear(actual, expected, tolerance, label) {
    var diff = Math.abs(actual - expected);
    var scale = Math.max(1, Math.abs(expected));
    if (diff > tolerance * scale) {
      throw new Error((label || 'value') + ' expected ' + expected + ' but got ' + actual);
    }
  }

  function assertEqual(actual, expected, label) {
    if (actual !== expected) {
      throw new Error((label || 'value') + ' expected ' + JSON.stringify(expected) + ' but got ' + JSON.stringify(actual));
    }
  }

  function finiteDeep(value, path) {
    if (typeof value === 'number') {
      assert(Number.isFinite(value), 'non-finite number at ' + path);
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    Object.keys(value).forEach((key) => finiteDeep(value[key], path + '.' + key));
  }

  test('api-exposes-model', () => {
    assert(model, 'model missing');
    assertEqual(model.VERSION, '1.0.0', 'version');
    assertEqual(typeof model.computePlan, 'function', 'computePlan type');
  });

  test('storm-ladder-shares-sum-one', () => {
    var total = model.STORM_LADDER.reduce((sum, storm) => sum + storm.annualShare, 0);
    assertNear(total, 1, 1e-12, 'storm share total');
    assertEqual(model.STORM_LADDER.length, 6, 'storm ladder length');
  });

  test('site-shares-sum-one', () => {
    var total = model.SITES.reduce((sum, site) => sum + site.share, 0);
    assertNear(total, 1, 1e-12, 'site share total');
    assertEqual(model.SITES.filter((site) => site.terminal).length, 1, 'terminal count');
  });

  test('scenario-surface-mixes-sum-100', () => {
    Object.keys(model.SCENARIOS).forEach((key) => {
      var mix = model.SCENARIOS[key].surfaceMix;
      assertNear(mix.roof + mix.pavement + mix.landscape, 100, 1e-12, key + ' mix');
    });
  });

  test('normalization-clamps-extremes', () => {
    var state = model.normalizeState({
      catchmentAreaM2: 10,
      annualRainMm: 5000,
      soil: 'lava',
      slope: 'vertical',
      maintenance: 'none'
    });
    assertEqual(state.catchmentAreaM2, 500, 'minimum area');
    assertEqual(state.annualRainMm, 1800, 'maximum rain');
    assertEqual(state.soil, 'loam', 'fallback soil');
    assertEqual(state.slope, 'moderate', 'fallback slope');
    assertEqual(state.maintenance, 'standard', 'fallback maintenance');
  });

  test('surface-mix-renormalizes', () => {
    var state = model.normalizeState({ surfaceMix: { roof: 2, pavement: 1, landscape: 1 } });
    assertNear(state.surfaceMix.roof, 50, 1e-9, 'roof share');
    assertNear(state.surfaceMix.pavement, 25, 1e-9, 'pavement share');
    assertNear(state.surfaceMix.landscape, 25, 1e-9, 'landscape share');
    assertNear(state.surfaceMix.roof + state.surfaceMix.pavement + state.surfaceMix.landscape, 100, 1e-9, 'mix total');
  });

  test('invalid-placement-rejected', () => {
    var state = model.normalizeState({ placements: { northCurb: 'megaReactor', southCurb: 'rainGarden' } });
    assertEqual(state.placements.northCurb, undefined, 'invalid device accepted');
    assertEqual(state.placements.southCurb, 'rainGarden', 'valid device rejected');
  });

  test('unsupported-site-practice-rejected', () => {
    var state = model.normalizeState({ placements: { roofCourt: 'bioswale', alleyCut: 'rainGarden', northCurb: 'bioswale' } });
    assertEqual(state.placements.roofCourt, undefined, 'roof court should reject bioswale');
    assertEqual(state.placements.alleyCut, undefined, 'alley should reject rain garden');
    assertEqual(state.placements.northCurb, 'bioswale', 'north curb should accept bioswale');
  });

  test('empty-portfolio-zero-impact', () => {
    var result = model.computePlan(model.createEmptyState());
    assertEqual(result.captured.runoffReductionL, 0, 'empty retention');
    assertEqual(result.captured.filteredVolumeL, 0, 'empty filtered volume');
    assertEqual(result.captured.tssKg, 0, 'empty TSS capture');
    assertEqual(result.costs.capitalCost, 0, 'empty cost');
    assertEqual(result.installations.length, 0, 'empty installation count');
  });

  test('empty-portfolio-mass-closure', () => {
    var result = model.computePlan(model.createEmptyState());
    assertNear(result.after.runoffVolumeL, result.before.runoffVolumeL, 1e-9, 'runoff closure');
    assertNear(result.after.tssKg, result.before.tssKg, 1e-9, 'TSS closure');
    assertNear(result.after.microplasticParticles, result.before.microplasticParticles, 1e-9, 'microplastic closure');
  });

  test('baseline-runoff-exact', () => {
    var result = model.computePlan(model.createEmptyState());
    assertNear(result.before.runoffVolumeL, 2962419.2, 1e-9, 'baseline runoff liters');
  });

  test('baseline-pollution-exact', () => {
    var result = model.computePlan(model.createEmptyState());
    assertNear(result.before.tssKg, 264.301856, 1e-9, 'baseline TSS');
    assertNear(result.before.microplasticParticles, 30873024, 1e-9, 'baseline microplastics');
    assertNear(result.before.nitrogenKg, 6.4054016, 1e-9, 'baseline nitrogen');
    assertNear(result.before.phosphorusKg, 0.910414336, 1e-9, 'baseline phosphorus');
  });

  test('depth20-runoff-exact', () => {
    var loads = model.runoffForDepth(model.createEmptyState(), 20);
    assertNear(loads.volumeM3, 77.9584, 1e-9, '20mm runoff volume');
    assertNear(loads.tssKg, 6.955312, 1e-9, '20mm TSS');
    assertNear(loads.microplasticParticles, 812448, 1e-9, '20mm microplastics');
  });

  test('demo-before-after-exact', () => {
    var result = model.computePlan(model.createDemoState());
    assertNear(result.before.runoffVolumeL, 2962419.2, 1e-9, 'demo before');
    assertNear(result.after.runoffVolumeL, 1707863.884538701, 1e-9, 'demo after');
    assertNear(result.captured.runoffReductionL, 1254555.315461299, 1e-9, 'demo retained');
  });

  test('demo-captured-loads-exact', () => {
    var result = model.computePlan(model.createDemoState());
    assertNear(result.captured.filteredVolumeL, 1869676.2441095272, 1e-9, 'demo filtered');
    assertNear(result.captured.tssKg, 135.4415195073956, 1e-9, 'demo TSS captured');
    assertNear(result.captured.microplasticParticles, 15316028.978753649, 1e-9, 'demo microplastics captured');
    assertNear(result.captured.nitrogenKg, 1.7870062976882553, 1e-9, 'demo nitrogen captured');
    assertNear(result.captured.phosphorusKg, 0.30415114550937034, 1e-9, 'demo phosphorus captured');
  });

  test('demo-percentages-exact', () => {
    var result = model.computePlan(model.createDemoState());
    assertNear(result.percentages.runoffReduction, 42.34901378782918, 1e-9, 'runoff reduction percent');
    assertNear(result.percentages.filteredOfBefore, 63.11315576504254, 1e-9, 'filtered percent');
    assertNear(result.percentages.tssCapture, 51.24501263714002, 1e-9, 'TSS capture percent');
    assertNear(result.percentages.microplasticCapture, 49.60974661488829, 1e-9, 'microplastic capture percent');
  });

  test('demo-treated-at-least-once-exact', () => {
    var result = model.computePlan(model.createDemoState());
    assertNear(result.captured.treatedAtLeastOnceL, 1702041.756191295, 1e-9, 'treated-at-least-once liters');
    assertNear(result.percentages.treatedAtLeastOnceOfBefore, 57.45445331272816, 1e-9, 'treated-at-least-once percent');
    assert(result.captured.treatedAtLeastOnceL < result.captured.filteredVolumeL, 'repeat treatment should exceed first-time treatment');
  });

  test('treated-at-least-once-stays-within-runoff-and-throughput', () => {
    ['sand', 'loam', 'clay'].forEach((soil) => {
      ['low', 'standard', 'high'].forEach((maintenance) => {
        var state = model.createDemoState();
        state.soil = soil;
        state.maintenance = maintenance;
        var result = model.computePlan(state);
        assert(result.captured.treatedAtLeastOnceL + 1e-7 >= result.captured.runoffReductionL, 'treated volume below retained volume');
        assert(result.captured.treatedAtLeastOnceL <= result.captured.filteredVolumeL + 1e-7, 'treated volume exceeds throughput');
        assert(result.captured.treatedAtLeastOnceL <= result.before.runoffVolumeL + 1e-7, 'treated volume exceeds runoff');
      });
    });
  });

  test('demo-costs-exact', () => {
    var result = model.computePlan(model.createDemoState());
    assertNear(result.costs.capitalCost, 33089.2, 1e-9, 'capital cost');
    assertNear(result.costs.annualMaintenanceCost, 1369.0134, 1e-9, 'maintenance cost');
    assertNear(result.costs.lifecycle10Cost, 46779.334, 1e-9, 'lifecycle cost');
    assertNear(result.costs.costPerLiterFiltered, 0.017697823408864794, 1e-9, 'first-year cost per liter');
    assertNear(result.costs.lifecycleCostPerLiterFiltered, 0.0025020018384134548, 1e-9, 'lifecycle cost per liter');
  });

  test('summary-code-deterministic', () => {
    var first = model.computePlan(model.createDemoState());
    var second = model.computePlan(model.createDemoState());
    assertEqual(first.summaryCode, second.summaryCode, 'summary code repeatability');
    assertEqual(first.summaryCode, 'AP-087BT4S', 'summary code regression');
    assert(first.summaryCode.indexOf('AP-') === 0, 'summary code prefix');
  });

  test('mass-balance-closes-demo', () => {
    var result = model.computePlan(model.createDemoState());
    var closure = model.summarizeMassBalance(result);
    assertNear(closure.runoffClosureErrorL, 0, 1e-7, 'runoff closure error');
    assertNear(closure.tssClosureErrorKg, 0, 1e-7, 'TSS closure error');
    assertNear(closure.microplasticClosureError, 0, 1e-7, 'microplastic closure error');
    assertNear(closure.nitrogenClosureErrorKg, 0, 1e-7, 'nitrogen closure error');
    assertNear(closure.phosphorusClosureErrorKg, 0, 1e-7, 'phosphorus closure error');
  });

  test('outfall-receives-network-flow', () => {
    var result = model.computePlan(model.createDemoState());
    var outfall = result.sites.find((site) => site.siteId === 'outfallBench');
    var ownShareVolume = result.before.runoffVolumeL / 1000 * 0.24;
    assert(outfall.routedVolumeM3 > ownShareVolume * 2, 'outfall did not receive routed upstream flow');
    assertNear(outfall.routedVolumeM3, 2263.1355086881877, 1e-9, 'outfall routed regression');
  });

  test('distributed-beats-outfall-for-retention', () => {
    var upstreamState = model.createEmptyState();
    upstreamState.placements = model.clone(model.PORTFOLIOS.upstream.placements);
    var downstreamState = model.createEmptyState();
    downstreamState.placements = model.clone(model.PORTFOLIOS.downstream.placements);
    var upstream = model.computePlan(upstreamState);
    var downstream = model.computePlan(downstreamState);
    assert(upstream.percentages.runoffReduction > downstream.percentages.runoffReduction, 'distributed portfolio should retain more');
    assertNear(upstream.percentages.runoffReduction, 23.044937438427073, 1e-9, 'distributed regression');
    assertNear(downstream.percentages.runoffReduction, 18.797656352956167, 1e-9, 'outfall regression');
  });

  test('outfall-has-cheapest-marginal-liter', () => {
    var marginal = model.computeMarginalBenefits(model.createDemoState());
    var cheapest = marginal.reduce((best, item) => item.lifecycleCostPerAddedLiter < best.lifecycleCostPerAddedLiter ? item : best, marginal[0]);
    assertEqual(cheapest.siteId, 'outfallBench', 'cheapest marginal placement');
    assertNear(cheapest.lifecycleCostPerAddedLiter, 0.0014498732457887365, 1e-9, 'marginal cost regression');
  });

  test('sandy-soil-increases-retention', () => {
    var state = model.createDemoState();
    state.soil = 'sand';
    var result = model.computePlan(state);
    assert(result.percentages.runoffReduction > 53, 'sand retention too low');
    assertNear(result.percentages.runoffReduction, 53.76757495797598, 1e-9, 'sand regression');
  });

  test('clay-soil-decreases-retention', () => {
    var state = model.createDemoState();
    state.soil = 'clay';
    var result = model.computePlan(state);
    assert(result.percentages.runoffReduction < 32, 'clay retention too high');
    assertNear(result.percentages.runoffReduction, 30.9292767775171, 1e-9, 'clay regression');
  });

  test('low-maintenance-decreases-performance', () => {
    var high = model.computePlan(model.createDemoState());
    var state = model.createDemoState();
    state.maintenance = 'low';
    var low = model.computePlan(state);
    assert(low.percentages.filteredOfBefore < high.percentages.filteredOfBefore, 'filtered volume should fall');
    assert(low.percentages.tssCapture < high.percentages.tssCapture, 'TSS capture should fall');
    assertNear(low.percentages.tssCapture, 32.98760281584833, 1e-9, 'low maintenance regression');
  });

  test('maintenance-cost-scales-with-plan', () => {
    var state = model.createDemoState();
    var standard = model.createDemoState();
    standard.maintenance = 'standard';
    var standardCost = model.computePlan(standard).costs.annualMaintenanceCost;
    var highCost = model.computePlan(state).costs.annualMaintenanceCost;
    assert(highCost > standardCost, 'high maintenance should cost more');
  });

  test('rain-garden-sizing-capped', () => {
    var state = model.createEmptyState();
    var site = model.SITES.find((item) => item.id === 'outfallBench');
    var spec = model.sizeDevice('rainGarden', site, state);
    assertEqual(spec.areaM2, 42, 'rain garden cap');
    assert(spec.areaM2 < site.footprintM2, 'cap should be below outfall footprint');
  });

  test('missing-state-defaults-cleanly', () => {
    var state = model.normalizeState(null);
    var result = model.computePlan(state);
    assert(Number.isFinite(result.before.runoffVolumeL), 'default runoff not finite');
    assert(result.input.placements.northCurb === 'bioswale', 'default portfolio missing');
  });

  test('marginal-benefits-positive', () => {
    var marginal = model.computeMarginalBenefits(model.createDemoState());
    assertEqual(marginal.length, 5, 'marginal row count');
    marginal.forEach((item) => {
      assert(item.filteredDeltaL > 0, item.siteId + ' filtered delta not positive');
      assert(item.tssDeltaKg > 0, item.siteId + ' TSS delta not positive');
    });
  });

  test('small-storms-capture-more-proportionally', () => {
    var small = model.processStormEvent(model.createDemoState(), 5);
    var large = model.processStormEvent(model.createDemoState(), 75);
    var smallRatio = small.retainedVolumeM3 / small.generated.volumeM3;
    var largeRatio = large.retainedVolumeM3 / large.generated.volumeM3;
    assert(smallRatio > largeRatio, 'small storms should be easier to retain');
  });

  test('invalid-storm-depths-normalize-to-zero', () => {
    var state = model.createDemoState();
    [NaN, Infinity, -Infinity, -1].forEach((depth) => {
      var loads = model.runoffForDepth(state, depth);
      assertEqual(loads.volumeM3, 0, 'runoff volume for depth ' + String(depth));
      assertEqual(loads.tssKg, 0, 'TSS for depth ' + String(depth));
      var event = model.processStormEvent(state, depth);
      assertEqual(event.depthMm, 0, 'normalized depth for ' + String(depth));
      finiteDeep(event, 'event-' + String(depth));
    });
  });

  test('extreme-storm-depth-is-capped-and-finite', () => {
    var event = model.processStormEvent(model.createDemoState(), 1e308);
    assertEqual(event.depthMm, model.MAX_STORM_DEPTH_MM, 'storm depth cap');
    finiteDeep(event, 'extreme-event');
    assert(event.generated.volumeM3 > 0, 'capped storm should still generate finite runoff');
  });

  test('zero-storm-depth-preserves-empty-event-mass-balance', () => {
    var event = model.processStormEvent(model.createDemoState(), 0);
    assertEqual(event.generated.volumeM3, 0, 'zero-depth generated volume');
    assertEqual(event.discharge.volumeM3, 0, 'zero-depth discharge volume');
    assertEqual(event.retainedVolumeM3, 0, 'zero-depth retained volume');
    finiteDeep(event, 'zero-event');
  });

  test('all-demo-results-finite', () => {
    finiteDeep(model.computePlan(model.createDemoState()), 'result');
  });

  test('empty-portfolio-cost-and-summary-stable', () => {
    var result = model.computePlan(model.createEmptyState());
    assertEqual(result.costs.lifecycleCostPerLiterFiltered, 0, 'empty lifecycle unit cost');
    assertEqual(result.summaryCode, 'AP-0FRERVH', 'empty summary code regression');
  });

  test('demo-headline-depends-on-maintenance-plan', () => {
    // The headline runoff-retention figure is true only with High maintenance,
    // which the demo selects.  The application default is Standard maintenance.
    var high = model.computePlan(model.createDemoState());
    var standardState = model.createDemoState();
    standardState.maintenance = 'standard';
    var standard = model.computePlan(standardState);
    var basicState = model.createDemoState();
    basicState.maintenance = 'low';
    var basic = model.computePlan(basicState);
    assertNear(high.percentages.runoffReduction, 42.34901378782918, 1e-9, 'high maintenance runoff reduction');
    assertNear(standard.percentages.runoffReduction, 39.516751852974416, 1e-9, 'standard maintenance runoff reduction');
    assertNear(basic.percentages.runoffReduction, 33.9771305354795, 1e-9, 'basic maintenance runoff reduction');
    assert(high.percentages.runoffReduction > 40, 'high row should retain more than two fifths');
    assert(standard.percentages.runoffReduction < 40, 'standard row should retain less than two fifths');
    assertEqual(model.MAINTENANCE[high.input.maintenance].label, 'High maintenance', 'demo maintenance label');
    assertEqual(model.DEFAULT_STATE.maintenance, 'standard', 'application default maintenance');
    assertEqual(high.summaryCode, 'AP-087BT4S', 'high maintenance summary code');
    assertEqual(standard.summaryCode, 'AP-092NM84', 'standard maintenance summary code');
  });

  test('particle-counts-are-millions-not-trillions', () => {
    var result = model.computePlan(model.createDemoState());
    assert(result.before.microplasticParticles > 1000000, 'baseline particles should exceed one million');
    assert(result.before.microplasticParticles < 1000000000, 'baseline particles should stay below one billion');
    assertNear(result.before.microplasticParticles, 30873024, 1e-9, 'baseline particles');
  });

  tests.forEach((entry) => {
    try {
      entry.fn();
      passed += 1;
      print('JSCPASS ' + entry.name);
    } catch (error) {
      failed += 1;
      print('JSCFAIL ' + entry.name + ' :: ' + (error && error.message ? error.message : error));
    }
  });

  print('JSCSUMMARY passed=' + passed + ' failed=' + failed);
}());

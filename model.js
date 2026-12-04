/* AquaPulse deterministic stormwater model. No network access, no build step. */
(function attachAquaPulseModel(global) {
  'use strict';

  const VERSION = '1.0.0';
  const EVENT_HOURS = 7;
  const MAX_STORM_DEPTH_MM = 500;
  const CAPTURE_SHAPE = 2.35;
  const LITERS_PER_M3 = 1000;

  const SURFACE_ORDER = ['roof', 'pavement', 'landscape'];
  const SURFACES = {
    roof: {
      label: 'Roofs',
      runoffCoeff: 0.9,
      tssMgL: 22,
      microplasticsPerL: 1.6,
      nitrogenMgL: 1.5,
      phosphorusMgL: 0.18
    },
    pavement: {
      label: 'Streets and parking',
      runoffCoeff: 0.86,
      tssMgL: 145,
      microplasticsPerL: 18,
      nitrogenMgL: 2.5,
      phosphorusMgL: 0.38
    },
    landscape: {
      label: 'Lawns and open space',
      runoffCoeff: 0.24,
      tssMgL: 58,
      microplasticsPerL: 4.2,
      nitrogenMgL: 3.6,
      phosphorusMgL: 0.52
    }
  };

  const SOILS = {
    sand: {
      label: 'Sandy soil',
      infiltrationMmHr: 18,
      runoffFactor: 0.78,
      retentionBonus: 1.12
    },
    loam: {
      label: 'Loam soil',
      infiltrationMmHr: 9,
      runoffFactor: 1,
      retentionBonus: 1
    },
    clay: {
      label: 'Clay soil',
      infiltrationMmHr: 3.5,
      runoffFactor: 1.22,
      retentionBonus: 0.82
    }
  };

  const SLOPES = {
    gentle: {
      label: 'Gentle slope',
      runoffFactor: 0.94,
      storageFactor: 1.08
    },
    moderate: {
      label: 'Moderate slope',
      runoffFactor: 1,
      storageFactor: 1
    },
    steep: {
      label: 'Steep slope',
      runoffFactor: 1.1,
      storageFactor: 0.9
    }
  };

  const MAINTENANCE = {
    low: {
      label: 'Basic maintenance',
      performance: 0.72,
      costFactor: 0.55
    },
    standard: {
      label: 'Standard maintenance',
      performance: 0.9,
      costFactor: 1
    },
    high: {
      label: 'High maintenance',
      performance: 1,
      costFactor: 1.35
    }
  };

  const DEVICES = {
    rainGarden: {
      label: 'Rain garden',
      shortLabel: 'RG',
      fixedCost: 1400,
      costPerM2: 155,
      maxAreaM2: 42,
      storageDepthM: 0.28,
      voidRatio: 0.45,
      maxCapture: 0.94,
      retention: 0.72,
      maintenanceRate: 0.035,
      removal: {
        tss: 0.86,
        microplastics: 0.84,
        nitrogen: 0.45,
        phosphorus: 0.55
      }
    },
    bioswale: {
      label: 'Bioswale',
      shortLabel: 'BS',
      fixedCost: 1800,
      costPerM2: 145,
      maxAreaM2: 55,
      storageDepthM: 0.2,
      voidRatio: 0.5,
      maxCapture: 0.9,
      retention: 0.58,
      maintenanceRate: 0.03,
      removal: {
        tss: 0.82,
        microplastics: 0.78,
        nitrogen: 0.38,
        phosphorus: 0.46
      }
    },
    treeTrench: {
      label: 'Tree trench',
      shortLabel: 'TT',
      fixedCost: 1600,
      costPerM2: 190,
      maxAreaM2: 30,
      storageDepthM: 0.34,
      voidRatio: 0.5,
      maxCapture: 0.88,
      retention: 0.66,
      maintenanceRate: 0.025,
      removal: {
        tss: 0.76,
        microplastics: 0.7,
        nitrogen: 0.32,
        phosphorus: 0.4
      }
    }
  };

  const DEVICE_ORDER = ['rainGarden', 'bioswale', 'treeTrench'];

  const SITES = [
    {
      id: 'roofCourt',
      label: 'Roof leader court',
      zone: 'Source control',
      share: 0.12,
      x: 16,
      y: 23,
      footprintM2: 24,
      costFactor: 0.95,
      pollution: 0.62,
      terminal: false,
      accepts: ['rainGarden', 'treeTrench']
    },
    {
      id: 'northCurb',
      label: 'North curb strip',
      zone: 'Distributed edge',
      share: 0.14,
      x: 33,
      y: 38,
      footprintM2: 32,
      costFactor: 1,
      pollution: 1.05,
      terminal: false,
      accepts: ['rainGarden', 'bioswale', 'treeTrench']
    },
    {
      id: 'southCurb',
      label: 'South curb strip',
      zone: 'Distributed edge',
      share: 0.13,
      x: 30,
      y: 66,
      footprintM2: 30,
      costFactor: 1,
      pollution: 1.08,
      terminal: false,
      accepts: ['rainGarden', 'bioswale']
    },
    {
      id: 'parkingLow',
      label: 'Parking lot low point',
      zone: 'Hot spot',
      share: 0.17,
      x: 52,
      y: 31,
      footprintM2: 44,
      costFactor: 1.12,
      pollution: 1.48,
      terminal: false,
      accepts: ['rainGarden', 'bioswale', 'treeTrench']
    },
    {
      id: 'alleyCut',
      label: 'Alley convergence',
      zone: 'Hot spot',
      share: 0.11,
      x: 57,
      y: 59,
      footprintM2: 26,
      costFactor: 1.08,
      pollution: 1.25,
      terminal: false,
      accepts: ['bioswale', 'treeTrench']
    },
    {
      id: 'lawnInlet',
      label: 'Lawn inlet bench',
      zone: 'Distributed edge',
      share: 0.09,
      x: 69,
      y: 75,
      footprintM2: 36,
      costFactor: 0.88,
      pollution: 0.72,
      terminal: false,
      accepts: ['rainGarden', 'bioswale']
    },
    {
      id: 'outfallBench',
      label: 'Outfall bench',
      zone: 'Last chance',
      share: 0.24,
      x: 84,
      y: 48,
      footprintM2: 58,
      costFactor: 0.96,
      pollution: 1,
      terminal: true,
      accepts: ['rainGarden', 'bioswale', 'treeTrench']
    }
  ];

  const SCENARIOS = {
    neighborhood: {
      label: 'Neighborhood loop',
      description: 'Smaller roofs, two-way local streets, and a green edge.',
      catchmentAreaM2: 4200,
      annualRainMm: 760,
      surfaceMix: { roof: 38, pavement: 32, landscape: 30 },
      soil: 'loam',
      slope: 'gentle'
    },
    corridor: {
      label: 'Main street corridor',
      description: 'High traffic pavement share and a constrained outfall.',
      catchmentAreaM2: 5200,
      annualRainMm: 760,
      surfaceMix: { roof: 34, pavement: 46, landscape: 20 },
      soil: 'loam',
      slope: 'moderate'
    },
    maker: {
      label: 'Maker district edge',
      description: 'Large roof planes, compact open space, and clay soil.',
      catchmentAreaM2: 6100,
      annualRainMm: 690,
      surfaceMix: { roof: 42, pavement: 44, landscape: 14 },
      soil: 'clay',
      slope: 'moderate'
    }
  };

  const PORTFOLIOS = {
    empty: {
      label: 'No treatment',
      placements: {}
    },
    upstream: {
      label: 'Distributed upstream',
      placements: {
        roofCourt: 'rainGarden',
        northCurb: 'bioswale',
        southCurb: 'bioswale',
        parkingLow: 'treeTrench'
      }
    },
    downstream: {
      label: 'Outfall first',
      placements: {
        outfallBench: 'rainGarden'
      }
    },
    demo: {
      label: 'Judge demo portfolio',
      placements: {
        roofCourt: 'rainGarden',
        northCurb: 'bioswale',
        parkingLow: 'treeTrench',
        alleyCut: 'bioswale',
        outfallBench: 'rainGarden'
      }
    }
  };

  const STORM_LADDER = [
    { depthMm: 5, annualShare: 0.18 },
    { depthMm: 10, annualShare: 0.22 },
    { depthMm: 20, annualShare: 0.25 },
    { depthMm: 32, annualShare: 0.2 },
    { depthMm: 50, annualShare: 0.11 },
    { depthMm: 75, annualShare: 0.04 }
  ];

  const DEFAULT_STATE = {
    scenario: 'corridor',
    catchmentAreaM2: SCENARIOS.corridor.catchmentAreaM2,
    annualRainMm: SCENARIOS.corridor.annualRainMm,
    surfaceMix: clone(SCENARIOS.corridor.surfaceMix),
    soil: SCENARIOS.corridor.soil,
    slope: SCENARIOS.corridor.slope,
    maintenance: 'standard',
    placements: clone(PORTFOLIOS.upstream.placements)
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function numberOr(value, fallback) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  }

  function normalizeStormDepth(depthMm) {
    return clamp(numberOr(depthMm, 0), 0, MAX_STORM_DEPTH_MM);
  }

  function round(value, digits) {
    const scale = Math.pow(10, digits);
    return Math.round((value + Number.EPSILON) * scale) / scale;
  }

  function emptyLoads() {
    return {
      volumeM3: 0,
      tssKg: 0,
      microplasticParticles: 0,
      nitrogenKg: 0,
      phosphorusKg: 0
    };
  }

  function addLoads(target, source) {
    target.volumeM3 += source.volumeM3;
    target.tssKg += source.tssKg;
    target.microplasticParticles += source.microplasticParticles;
    target.nitrogenKg += source.nitrogenKg;
    target.phosphorusKg += source.phosphorusKg;
    return target;
  }

  function scaleLoads(source, scale) {
    return {
      volumeM3: source.volumeM3 * scale,
      tssKg: source.tssKg * scale,
      microplasticParticles: source.microplasticParticles * scale,
      nitrogenKg: source.nitrogenKg * scale,
      phosphorusKg: source.phosphorusKg * scale
    };
  }

  function copyLoads(source) {
    return scaleLoads(source, 1);
  }

  function subtractRetentionAndCapture(routed, retainedVolumeM3, captured) {
    return {
      volumeM3: Math.max(0, routed.volumeM3 - retainedVolumeM3),
      tssKg: Math.max(0, routed.tssKg - captured.tssKg),
      microplasticParticles: Math.max(0, routed.microplasticParticles - captured.microplasticParticles),
      nitrogenKg: Math.max(0, routed.nitrogenKg - captured.nitrogenKg),
      phosphorusKg: Math.max(0, routed.phosphorusKg - captured.phosphorusKg)
    };
  }

  function normalizeState(input) {
    const source = input && typeof input === 'object' ? input : clone(DEFAULT_STATE);
    const scenarioKey = Object.prototype.hasOwnProperty.call(SCENARIOS, source.scenario) ? source.scenario : DEFAULT_STATE.scenario;
    const scenario = SCENARIOS[scenarioKey];
    const mixSource = source.surfaceMix && typeof source.surfaceMix === 'object' ? source.surfaceMix : scenario.surfaceMix;

    const rawMix = {};
    let rawTotal = 0;
    SURFACE_ORDER.forEach((key) => {
      rawMix[key] = clamp(numberOr(mixSource[key], scenario.surfaceMix[key]), 0, 100);
      rawTotal += rawMix[key];
    });
    if (rawTotal <= 0) {
      SURFACE_ORDER.forEach((key) => {
        rawMix[key] = scenario.surfaceMix[key];
      });
      rawTotal = 100;
    }

    const mix = {};
    SURFACE_ORDER.forEach((key) => {
      mix[key] = round((rawMix[key] / rawTotal) * 100, 6);
    });
    const correction = round(100 - SURFACE_ORDER.reduce((total, key) => total + mix[key], 0), 6);
    mix.landscape = round(mix.landscape + correction, 6);

    const placements = {};
    SITES.forEach((site) => {
      const placementSource = source.placements && typeof source.placements === 'object' ? source.placements : DEFAULT_STATE.placements;
      const proposed = placementSource[site.id];
      if (Object.prototype.hasOwnProperty.call(DEVICES, proposed) && site.accepts.indexOf(proposed) !== -1) {
        placements[site.id] = proposed;
      }
    });

    return {
      scenario: scenarioKey,
      catchmentAreaM2: round(clamp(numberOr(source.catchmentAreaM2, scenario.catchmentAreaM2), 500, 50000), 3),
      annualRainMm: round(clamp(numberOr(source.annualRainMm, scenario.annualRainMm), 150, 1800), 3),
      surfaceMix: mix,
      soil: Object.prototype.hasOwnProperty.call(SOILS, source.soil) ? source.soil : scenario.soil,
      slope: Object.prototype.hasOwnProperty.call(SLOPES, source.slope) ? source.slope : scenario.slope,
      maintenance: Object.prototype.hasOwnProperty.call(MAINTENANCE, source.maintenance) ? source.maintenance : DEFAULT_STATE.maintenance,
      placements
    };
  }

  function createEmptyState() {
    const state = normalizeState(clone(DEFAULT_STATE));
    state.placements = {};
    return state;
  }

  function createDemoState() {
    const scenario = SCENARIOS.corridor;
    return normalizeState({
      scenario: 'corridor',
      catchmentAreaM2: scenario.catchmentAreaM2,
      annualRainMm: scenario.annualRainMm,
      surfaceMix: clone(scenario.surfaceMix),
      soil: scenario.soil,
      slope: scenario.slope,
      maintenance: 'high',
      placements: clone(PORTFOLIOS.demo.placements)
    });
  }

  function stateForScenario(key) {
    const scenarioKey = Object.prototype.hasOwnProperty.call(SCENARIOS, key) ? key : DEFAULT_STATE.scenario;
    const scenario = SCENARIOS[scenarioKey];
    return normalizeState({
      scenario: scenarioKey,
      catchmentAreaM2: scenario.catchmentAreaM2,
      annualRainMm: scenario.annualRainMm,
      surfaceMix: clone(scenario.surfaceMix),
      soil: scenario.soil,
      slope: scenario.slope,
      maintenance: 'standard',
      placements: clone(PORTFOLIOS.upstream.placements)
    });
  }

  function weightedQualityFactors() {
    const shareTotal = SITES.reduce((total, site) => total + site.share, 0);
    const mean = SITES.reduce((total, site) => total + site.share * site.pollution, 0) / shareTotal;
    const factors = {};
    SITES.forEach((site) => {
      factors[site.id] = site.pollution / mean;
    });
    return factors;
  }

  const QUALITY_FACTORS = weightedQualityFactors();

  function runoffForDepth(stateInput, depthMm) {
    const state = normalizeState(stateInput);
    const soil = SOILS[state.soil];
    const slope = SLOPES[state.slope];
    const normalizedDepthMm = normalizeStormDepth(depthMm);
    const result = emptyLoads();

    SURFACE_ORDER.forEach((surfaceKey) => {
      const surface = SURFACES[surfaceKey];
      const areaM2 = state.catchmentAreaM2 * (state.surfaceMix[surfaceKey] / 100);
      let coefficient = surface.runoffCoeff * slope.runoffFactor;
      if (surfaceKey === 'landscape') {
        coefficient *= soil.runoffFactor;
      }
      coefficient = clamp(coefficient, 0.02, 0.95);
      const volumeM3 = areaM2 * coefficient * (normalizedDepthMm / 1000);
      const liters = volumeM3 * LITERS_PER_M3;
      result.volumeM3 += volumeM3;
      result.tssKg += (liters * surface.tssMgL) / 1000000;
      result.microplasticParticles += liters * surface.microplasticsPerL;
      result.nitrogenKg += (liters * surface.nitrogenMgL) / 1000000;
      result.phosphorusKg += (liters * surface.phosphorusMgL) / 1000000;
    });

    return result;
  }

  function sizeDevice(typeKey, site, stateInput) {
    const state = normalizeState(stateInput);
    const type = DEVICES[typeKey];
    const soil = SOILS[state.soil];
    const slope = SLOPES[state.slope];
    const maintenance = MAINTENANCE[state.maintenance];
    const areaM2 = Math.min(site.footprintM2, type.maxAreaM2);
    const storageM3 = areaM2 * type.storageDepthM * type.voidRatio * slope.storageFactor * maintenance.performance;
    const infiltrationM3 = (areaM2 * soil.infiltrationMmHr * EVENT_HOURS * maintenance.performance) / 1000;
    const capitalCost = (type.fixedCost + areaM2 * type.costPerM2) * site.costFactor;
    const annualMaintenanceCost = capitalCost * type.maintenanceRate * maintenance.costFactor;
    const retentionFraction = clamp(type.retention * soil.retentionBonus * (0.82 + 0.18 * maintenance.performance), 0.2, 0.88);

    return {
      type: typeKey,
      label: type.label,
      shortLabel: type.shortLabel,
      siteId: site.id,
      siteLabel: site.label,
      areaM2,
      storageM3,
      infiltrationM3,
      effectiveCapacityM3: storageM3 + infiltrationM3,
      capitalCost,
      annualMaintenanceCost,
      retentionFraction,
      maxCapture: type.maxCapture,
      performance: maintenance.performance,
      removal: clone(type.removal)
    };
  }

  function captureRoutedLoads(routed, spec) {
    if (routed.volumeM3 <= 0.000000001) {
      return {
        captureRatio: 0,
        filteredVolumeM3: 0,
        retainedVolumeM3: 0,
        captured: emptyLoads(),
        outflow: copyLoads(routed)
      };
    }

    const captureRatio = Math.min(spec.maxCapture, 1 - Math.exp((-CAPTURE_SHAPE * spec.effectiveCapacityM3) / routed.volumeM3));
    const filteredVolumeM3 = routed.volumeM3 * captureRatio;
    const retainedVolumeM3 = filteredVolumeM3 * spec.retentionFraction;
    const captured = {
      volumeM3: retainedVolumeM3,
      tssKg: routed.tssKg * captureRatio * spec.removal.tss * spec.performance,
      microplasticParticles: routed.microplasticParticles * captureRatio * spec.removal.microplastics * spec.performance,
      nitrogenKg: routed.nitrogenKg * captureRatio * spec.removal.nitrogen * spec.performance,
      phosphorusKg: routed.phosphorusKg * captureRatio * spec.removal.phosphorus * spec.performance
    };

    return {
      captureRatio,
      filteredVolumeM3,
      retainedVolumeM3,
      captured,
      outflow: subtractRetentionAndCapture(routed, retainedVolumeM3, captured)
    };
  }

  function localLoadsForSite(generated, site) {
    const local = scaleLoads(generated, site.share);
    const quality = QUALITY_FACTORS[site.id];
    local.tssKg *= quality;
    local.microplasticParticles *= quality;
    local.nitrogenKg *= quality;
    local.phosphorusKg *= quality;
    return local;
  }

  function processStormEvent(stateInput, depthMm) {
    const state = normalizeState(stateInput);
    const normalizedDepthMm = normalizeStormDepth(depthMm);
    const generated = runoffForDepth(state, normalizedDepthMm);
    const generatedBeforeWeighting = copyLoads(generated);
    let carry = emptyLoads();
    let carryUntreatedVolumeM3 = 0;
    let carryTreatedVolumeM3 = 0;
    let terminalOutflow = emptyLoads();
    let firstTimeTreatedVolumeM3 = 0;
    const filteredAndRetained = {
      filteredVolumeM3: 0,
      retainedVolumeM3: 0,
      captured: emptyLoads()
    };
    const siteResults = [];

    SITES.forEach((site) => {
      const local = localLoadsForSite(generatedBeforeWeighting, site);
      const routed = copyLoads(local);
      let untreatedVolumeM3 = local.volumeM3;
      let treatedVolumeM3 = 0;
      if (site.terminal) {
        addLoads(routed, carry);
        untreatedVolumeM3 += carryUntreatedVolumeM3;
        treatedVolumeM3 += carryTreatedVolumeM3;
      }

      let outflow = copyLoads(routed);
      let capture = null;
      let spec = null;
      const typeKey = state.placements[site.id];
      if (typeKey) {
        spec = sizeDevice(typeKey, site, state);
        capture = captureRoutedLoads(routed, spec);
        outflow = capture.outflow;
        filteredAndRetained.filteredVolumeM3 += capture.filteredVolumeM3;
        filteredAndRetained.retainedVolumeM3 += capture.retainedVolumeM3;
        addLoads(filteredAndRetained.captured, capture.captured);
        firstTimeTreatedVolumeM3 += untreatedVolumeM3 * capture.captureRatio;
        const nextUntreatedVolumeM3 = untreatedVolumeM3 * (1 - capture.captureRatio);
        const nextTreatedVolumeM3 = Math.max(0, treatedVolumeM3 + untreatedVolumeM3 * capture.captureRatio - capture.retainedVolumeM3);
        untreatedVolumeM3 = nextUntreatedVolumeM3;
        treatedVolumeM3 = nextTreatedVolumeM3;
      }

      siteResults.push({
        siteId: site.id,
        label: site.label,
        terminal: site.terminal,
        device: typeKey || null,
        routed: copyLoads(routed),
        outflow: copyLoads(outflow),
        captureRatio: capture ? capture.captureRatio : 0,
        filteredVolumeM3: capture ? capture.filteredVolumeM3 : 0,
        retainedVolumeM3: capture ? capture.retainedVolumeM3 : 0
      });

      if (site.terminal) {
        terminalOutflow = copyLoads(outflow);
      } else {
        addLoads(carry, outflow);
        carryUntreatedVolumeM3 += untreatedVolumeM3;
        carryTreatedVolumeM3 += treatedVolumeM3;
      }
    });

    return {
      depthMm: normalizedDepthMm,
      generated: generatedBeforeWeighting,
      discharge: terminalOutflow,
      filteredVolumeM3: filteredAndRetained.filteredVolumeM3,
      retainedVolumeM3: filteredAndRetained.retainedVolumeM3,
      firstTimeTreatedVolumeM3,
      captured: filteredAndRetained.captured,
      sites: siteResults
    };
  }

  function installationList(stateInput) {
    const state = normalizeState(stateInput);
    return SITES.filter((site) => state.placements[site.id]).map((site) => sizeDevice(state.placements[site.id], site, state));
  }

  function computePlan(stateInput) {
    const state = normalizeState(stateInput);
    const generatedTotal = emptyLoads();
    const dischargeTotal = emptyLoads();
    const capturedTotal = emptyLoads();
    let filteredVolumeM3 = 0;
    let retainedVolumeM3 = 0;
    let firstTimeTreatedVolumeM3 = 0;
    const siteAnnual = {};
    const stormLadder = [];

    SITES.forEach((site) => {
      siteAnnual[site.id] = {
        siteId: site.id,
        label: site.label,
        device: state.placements[site.id] || null,
        routedVolumeM3: 0,
        filteredVolumeM3: 0,
        retainedVolumeM3: 0,
        meanCaptureRatioNumerator: 0,
        meanCaptureRatioDenominator: 0
      };
    });

    STORM_LADDER.forEach((storm) => {
      const eventResult = processStormEvent(state, storm.depthMm);
      const expectedEvents = (storm.annualShare * state.annualRainMm) / storm.depthMm;
      addLoads(generatedTotal, scaleLoads(eventResult.generated, expectedEvents));
      addLoads(dischargeTotal, scaleLoads(eventResult.discharge, expectedEvents));
      addLoads(capturedTotal, scaleLoads(eventResult.captured, expectedEvents));
      filteredVolumeM3 += eventResult.filteredVolumeM3 * expectedEvents;
      retainedVolumeM3 += eventResult.retainedVolumeM3 * expectedEvents;
      firstTimeTreatedVolumeM3 += eventResult.firstTimeTreatedVolumeM3 * expectedEvents;
      eventResult.sites.forEach((siteResult) => {
        const annual = siteAnnual[siteResult.siteId];
        annual.routedVolumeM3 += siteResult.routed.volumeM3 * expectedEvents;
        annual.filteredVolumeM3 += siteResult.filteredVolumeM3 * expectedEvents;
        annual.retainedVolumeM3 += siteResult.retainedVolumeM3 * expectedEvents;
        annual.meanCaptureRatioNumerator += siteResult.captureRatio * siteResult.routed.volumeM3 * expectedEvents;
        annual.meanCaptureRatioDenominator += siteResult.routed.volumeM3 * expectedEvents;
      });
      stormLadder.push({
        depthMm: storm.depthMm,
        annualShare: storm.annualShare,
        expectedEvents,
        generatedVolumeM3: eventResult.generated.volumeM3 * expectedEvents,
        dischargeVolumeM3: eventResult.discharge.volumeM3 * expectedEvents,
        retainedVolumeM3: eventResult.retainedVolumeM3 * expectedEvents,
        filteredVolumeM3: eventResult.filteredVolumeM3 * expectedEvents
      });
    });

    const installations = installationList(state);
    const capitalCost = installations.reduce((total, item) => total + item.capitalCost, 0);
    const annualMaintenanceCost = installations.reduce((total, item) => total + item.annualMaintenanceCost, 0);
    const lifecycle10Cost = capitalCost + annualMaintenanceCost * 10;
    const filteredVolumeL = filteredVolumeM3 * LITERS_PER_M3;
    const treatedAtLeastOnceL = firstTimeTreatedVolumeM3 * LITERS_PER_M3;
    const beforeRunoffVolumeL = generatedTotal.volumeM3 * LITERS_PER_M3;
    const afterRunoffVolumeL = dischargeTotal.volumeM3 * LITERS_PER_M3;
    const runoffReductionL = retainedVolumeM3 * LITERS_PER_M3;

    const sites = SITES.map((site) => {
      const annual = siteAnnual[site.id];
      return {
        siteId: site.id,
        label: site.label,
        zone: site.zone,
        device: annual.device,
        footprintM2: site.footprintM2,
        routedVolumeM3: annual.routedVolumeM3,
        filteredVolumeM3: annual.filteredVolumeM3,
        retainedVolumeM3: annual.retainedVolumeM3,
        meanCaptureRatio: annual.meanCaptureRatioDenominator > 0 ? annual.meanCaptureRatioNumerator / annual.meanCaptureRatioDenominator : 0
      };
    });

    const result = {
      meta: {
        version: VERSION,
        model: 'deterministic-storm-ladder-v1',
        eventHours: EVENT_HOURS,
        captureShape: CAPTURE_SHAPE
      },
      input: clone(state),
      before: {
        runoffVolumeL: beforeRunoffVolumeL,
        tssKg: generatedTotal.tssKg,
        microplasticParticles: generatedTotal.microplasticParticles,
        nitrogenKg: generatedTotal.nitrogenKg,
        phosphorusKg: generatedTotal.phosphorusKg
      },
      after: {
        runoffVolumeL: afterRunoffVolumeL,
        tssKg: dischargeTotal.tssKg,
        microplasticParticles: dischargeTotal.microplasticParticles,
        nitrogenKg: dischargeTotal.nitrogenKg,
        phosphorusKg: dischargeTotal.phosphorusKg
      },
      captured: {
        runoffReductionL,
        filteredVolumeL,
        treatedAtLeastOnceL,
        tssKg: capturedTotal.tssKg,
        microplasticParticles: capturedTotal.microplasticParticles,
        nitrogenKg: capturedTotal.nitrogenKg,
        phosphorusKg: capturedTotal.phosphorusKg
      },
      percentages: {
        runoffReduction: beforeRunoffVolumeL > 0 ? (runoffReductionL / beforeRunoffVolumeL) * 100 : 0,
        filteredOfBefore: beforeRunoffVolumeL > 0 ? (filteredVolumeL / beforeRunoffVolumeL) * 100 : 0,
        treatedAtLeastOnceOfBefore: beforeRunoffVolumeL > 0 ? (treatedAtLeastOnceL / beforeRunoffVolumeL) * 100 : 0,
        tssCapture: generatedTotal.tssKg > 0 ? (capturedTotal.tssKg / generatedTotal.tssKg) * 100 : 0,
        microplasticCapture: generatedTotal.microplasticParticles > 0 ? (capturedTotal.microplasticParticles / generatedTotal.microplasticParticles) * 100 : 0,
        nitrogenCapture: generatedTotal.nitrogenKg > 0 ? (capturedTotal.nitrogenKg / generatedTotal.nitrogenKg) * 100 : 0,
        phosphorusCapture: generatedTotal.phosphorusKg > 0 ? (capturedTotal.phosphorusKg / generatedTotal.phosphorusKg) * 100 : 0
      },
      costs: {
        capitalCost,
        annualMaintenanceCost,
        lifecycle10Cost,
        costPerLiterFiltered: filteredVolumeL > 0 ? capitalCost / filteredVolumeL : 0,
        lifecycleCostPerLiterFiltered: filteredVolumeL > 0 ? lifecycle10Cost / (filteredVolumeL * 10) : 0,
        costPer1000LFiltered: filteredVolumeL > 0 ? (capitalCost / filteredVolumeL) * 1000 : 0,
        lifecycleCostPer1000LFiltered: filteredVolumeL > 0 ? (lifecycle10Cost / (filteredVolumeL * 10)) * 1000 : 0
      },
      installations,
      sites,
      stormLadder
    };
    result.summaryCode = summaryCode(result);
    return result;
  }

  function computeMarginalBenefits(stateInput) {
    const state = normalizeState(stateInput);
    const full = computePlan(state);
    return SITES.filter((site) => state.placements[site.id]).map((site) => {
      const withoutInput = clone(state);
      delete withoutInput.placements[site.id];
      const without = computePlan(withoutInput);
      const filteredDeltaL = full.captured.filteredVolumeL - without.captured.filteredVolumeL;
      const runoffDeltaL = full.captured.runoffReductionL - without.captured.runoffReductionL;
      const tssDeltaKg = full.captured.tssKg - without.captured.tssKg;
      const microplasticDelta = full.captured.microplasticParticles - without.captured.microplasticParticles;
      const spec = sizeDevice(state.placements[site.id], site, state);
      return {
        siteId: site.id,
        siteLabel: site.label,
        device: state.placements[site.id],
        deviceLabel: DEVICES[state.placements[site.id]].label,
        capitalCost: spec.capitalCost,
        filteredDeltaL,
        runoffDeltaL,
        tssDeltaKg,
        microplasticDelta,
        lifecycleCostPerAddedLiter: filteredDeltaL > 0 ? (spec.capitalCost + spec.annualMaintenanceCost * 10) / (filteredDeltaL * 10) : 0
      };
    });
  }

  function summaryCode(result) {
    // Short fingerprint of six rounded outputs.  It lets two people confirm they
    // are looking at the same estimate.  It says nothing about whether the
    // model is right.
    const fields = [
      result.before.runoffVolumeL,
      result.after.runoffVolumeL,
      result.captured.filteredVolumeL,
      result.captured.tssKg,
      result.captured.microplasticParticles,
      result.costs.lifecycleCostPerLiterFiltered
    ].map((value) => Number(value).toFixed(5)).join('|');
    let hash = 5381;
    for (let index = 0; index < fields.length; index += 1) {
      hash = (hash * 33 + fields.charCodeAt(index)) % 1000000007;
    }
    return 'AP-' + hash.toString(36).toUpperCase().padStart(7, '0');
  }

  function summarizeMassBalance(result) {
    return {
      runoffClosureErrorL: (result.after.runoffVolumeL + result.captured.runoffReductionL) - result.before.runoffVolumeL,
      tssClosureErrorKg: (result.after.tssKg + result.captured.tssKg) - result.before.tssKg,
      microplasticClosureError: (result.after.microplasticParticles + result.captured.microplasticParticles) - result.before.microplasticParticles,
      nitrogenClosureErrorKg: (result.after.nitrogenKg + result.captured.nitrogenKg) - result.before.nitrogenKg,
      phosphorusClosureErrorKg: (result.after.phosphorusKg + result.captured.phosphorusKg) - result.before.phosphorusKg
    };
  }

  const api = {
    VERSION,
    EVENT_HOURS,
    MAX_STORM_DEPTH_MM,
    CAPTURE_SHAPE,
    SURFACES,
    SURFACE_ORDER,
    SOILS,
    SLOPES,
    MAINTENANCE,
    DEVICES,
    DEVICE_ORDER,
    SITES,
    SCENARIOS,
    PORTFOLIOS,
    STORM_LADDER,
    DEFAULT_STATE,
    clamp,
    round,
    clone,
    normalizeState,
    createEmptyState,
    createDemoState,
    stateForScenario,
    runoffForDepth,
    sizeDevice,
    processStormEvent,
    installationList,
    computePlan,
    computeMarginalBenefits,
    summaryCode,
    summarizeMassBalance
  };

  Object.freeze(api);
  global.AquaPulseModel = api;
}(globalThis));

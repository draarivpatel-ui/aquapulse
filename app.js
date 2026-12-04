/* AquaPulse browser interface. Uses only local vanilla JavaScript. */
(function bootAquaPulse() {
  'use strict';

  const model = globalThis.AquaPulseModel;
  if (!model) {
    throw new Error('AquaPulseModel did not load');
  }

  const DEMO_SECONDS = 30;
  const DEMO_STEP_SECONDS = 5;
  const DEMO_MESSAGES = [
    'Step 1: pavement turns rain into a fast first-flush pollution pulse.',
    'Step 2: five small green filters are placed at source-control and hot-spot locations, with the High maintenance plan selected.',
    'Step 3: the storm ladder routes small and large storms through the connected network.',
    'Step 4: liters retained, liters filtered, and pollutant capture are calculated together.',
    'Step 5: ten-year lifecycle cost is divided by treatment throughput for a comparable metric.',
    'Step 6: the estimate card is complete. Change any input and it recalculates locally.'
  ];

  const state = {
    current: model.normalizeState(model.DEFAULT_STATE),
    result: null,
    marginal: [],
    demoTimer: null,
    demoStartedAt: 0,
    demoRunning: false,
    lastDemoStep: -1
  };

  const els = {};

  function byId(id) {
    return document.getElementById(id);
  }

  function collectElements() {
    [
      'judge-demo', 'demo-status', 'demo-countdown', 'demo-bar', 'demo-steps',
      'estimate-runoff', 'estimate-tss', 'estimate-mp', 'estimate-cost', 'estimate-code', 'estimate-live', 'estimate-note',
      'scenario', 'area', 'rain', 'roof', 'pavement', 'landscape', 'soil', 'slope', 'maintenance',
      'area-out', 'rain-out', 'roof-out', 'pavement-out', 'landscape-out',
      'reset-plan', 'map-canvas', 'site-table-body', 'scenario-label',
      'before-runoff', 'after-runoff', 'bar-before', 'bar-after', 'retained-liters', 'retained-share',
      'filtered-liters', 'filtered-share', 'treated-once-share', 'capital-cost', 'maintenance-cost', 'cost-liter', 'cost-liter-detail',
      'plan-advice', 'pollutant-body', 'marginal-body', 'storm-body',
      'copy-summary', 'download-json', 'print-brief', 'export-status', 'json-preview'
    ].forEach((id) => {
      els[id] = byId(id);
    });
  }

  function numberFormat(maximumFractionDigits) {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits });
  }

  const fmt0 = numberFormat(0);
  const fmt1 = numberFormat(1);
  const fmt2 = numberFormat(2);

  function formatLiters(value) {
    if (value >= 1000000) {
      return fmt2.format(value / 1000000) + ' million L';
    }
    if (value >= 1000) {
      return fmt1.format(value / 1000) + 'k L';
    }
    return fmt0.format(value) + ' L';
  }

  function formatParticles(value) {
    if (value >= 1000000000) {
      return fmt2.format(value / 1000000000) + ' billion';
    }
    if (value >= 1000000) {
      return fmt2.format(value / 1000000) + ' million';
    }
    return fmt0.format(value);
  }

  function formatMoney(value) {
    if (value >= 1000) {
      return '$' + fmt0.format(value);
    }
    return '$' + fmt2.format(value);
  }

  function formatCostPerLiter(value) {
    if (!value) {
      return '$0.0000/L';
    }
    return '$' + value.toFixed(4) + '/L';
  }

  function formatKg(value) {
    return fmt2.format(value) + ' kg';
  }

  function percent(value) {
    return fmt1.format(value) + '%';
  }

  function throughputShare(value) {
    // Filtered liters are treatment throughput. Water treated upstream and again
    // at the outfall is counted twice, so the share can exceed all runoff.
    return value > 100 ? '100% or more' : percent(value);
  }

  function fillSelect(select, values) {
    select.textContent = '';
    Object.keys(values).forEach((key) => {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = values[key].label;
      select.appendChild(option);
    });
  }

  function populateControls() {
    fillSelect(els.scenario, model.SCENARIOS);
    fillSelect(els.soil, model.SOILS);
    fillSelect(els.slope, model.SLOPES);
    fillSelect(els.maintenance, model.MAINTENANCE);
  }

  function syncInputsFromState() {
    const input = state.current;
    els.scenario.value = input.scenario;
    els.area.value = String(Math.round(input.catchmentAreaM2));
    els.rain.value = String(Math.round(input.annualRainMm));
    els.roof.value = String(Math.round(input.surfaceMix.roof));
    els.pavement.value = String(Math.round(input.surfaceMix.pavement));
    els.landscape.value = String(Math.round(input.surfaceMix.landscape));
    els.soil.value = input.soil;
    els.slope.value = input.slope;
    els.maintenance.value = input.maintenance;
    syncOutputs();
  }

  function syncOutputs() {
    const normalized = model.normalizeState(state.current);
    els['area-out'].textContent = fmt0.format(normalized.catchmentAreaM2) + ' m2';
    els['rain-out'].textContent = fmt0.format(normalized.annualRainMm) + ' mm/year';
    els['roof-out'].textContent = percent(normalized.surfaceMix.roof);
    els['pavement-out'].textContent = percent(normalized.surfaceMix.pavement);
    els['landscape-out'].textContent = percent(normalized.surfaceMix.landscape);
  }

  function readControlInputs() {
    const next = model.clone(state.current);
    next.scenario = els.scenario.value;
    next.catchmentAreaM2 = Number(els.area.value);
    next.annualRainMm = Number(els.rain.value);
    next.surfaceMix = {
      roof: Number(els.roof.value),
      pavement: Number(els.pavement.value),
      landscape: Number(els.landscape.value)
    };
    next.soil = els.soil.value;
    next.slope = els.slope.value;
    next.maintenance = els.maintenance.value;
    state.current = model.normalizeState(next);
    render();
  }

  function renderMapButtons() {
    model.SITES.forEach((site) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'site-node empty';
      button.dataset.site = site.id;
      button.style.left = site.x + '%';
      button.style.top = site.y + '%';

      const type = document.createElement('span');
      type.className = 'node-type';
      type.textContent = '--';
      const name = document.createElement('span');
      name.className = 'node-name';
      name.textContent = site.label;
      const footprint = document.createElement('span');
      footprint.className = 'node-footprint';
      footprint.textContent = fmt0.format(site.footprintM2) + ' m2';

      button.append(type, name, footprint);
      button.addEventListener('click', () => cycleSite(site.id));
      els['map-canvas'].appendChild(button);
    });
  }

  function cycleSite(siteId) {
    const site = model.SITES.find((item) => item.id === siteId);
    if (!site) {
      return;
    }
    const currentType = state.current.placements[siteId] || 'none';
    const sequence = ['none'].concat(site.accepts);
    const nextType = sequence[(sequence.indexOf(currentType) + 1) % sequence.length];
    setSiteType(siteId, nextType);
  }

  function setSiteType(siteId, nextType) {
    const next = model.clone(state.current);
    if (nextType === 'none') {
      delete next.placements[siteId];
    } else {
      next.placements[siteId] = nextType;
    }
    state.current = model.normalizeState(next);
    render();
  }

  function renderSiteTableStructure() {
    els['site-table-body'].textContent = '';
    model.SITES.forEach((site) => {
      const row = document.createElement('tr');
      row.dataset.site = site.id;

      const siteCell = document.createElement('th');
      siteCell.scope = 'row';
      siteCell.textContent = site.label;

      const practiceCell = document.createElement('td');
      const select = document.createElement('select');
      select.dataset.siteSelect = site.id;
      select.setAttribute('aria-label', 'Practice at ' + site.label);
      const empty = document.createElement('option');
      empty.value = 'none';
      empty.textContent = 'Empty';
      select.appendChild(empty);
      site.accepts.forEach((typeKey) => {
        const option = document.createElement('option');
        option.value = typeKey;
        option.textContent = model.DEVICES[typeKey].label;
        select.appendChild(option);
      });
      select.addEventListener('change', () => setSiteType(site.id, select.value));
      practiceCell.appendChild(select);

      const footprintCell = document.createElement('td');
      footprintCell.textContent = fmt0.format(site.footprintM2) + ' m2';
      const filteredCell = document.createElement('td');
      filteredCell.dataset.filtered = site.id;
      const captureCell = document.createElement('td');
      captureCell.dataset.capture = site.id;

      row.append(siteCell, practiceCell, footprintCell, filteredCell, captureCell);
      els['site-table-body'].appendChild(row);
    });
  }

  function updateMapAndSites(result) {
    const siteResults = new Map(result.sites.map((site) => [site.siteId, site]));
    model.SITES.forEach((site) => {
      const typeKey = state.current.placements[site.id] || 'none';
      const button = els['map-canvas'].querySelector('[data-site="' + site.id + '"]');
      if (button) {
        button.classList.remove('empty', 'rainGarden', 'bioswale', 'treeTrench', 'terminal-site');
        button.classList.add(typeKey === 'none' ? 'empty' : typeKey);
        if (site.terminal) {
          button.classList.add('terminal-site');
        }
        const short = typeKey === 'none' ? '--' : model.DEVICES[typeKey].shortLabel;
        button.querySelector('.node-type').textContent = short;
        button.setAttribute('aria-label', site.label + ', ' + (typeKey === 'none' ? 'empty' : model.DEVICES[typeKey].label) + '. Activate to cycle practice.');
      }

      const row = els['site-table-body'].querySelector('tr[data-site="' + site.id + '"]');
      if (row) {
        const select = row.querySelector('select');
        select.value = typeKey;
        const siteResult = siteResults.get(site.id);
        row.querySelector('[data-filtered]').textContent = typeKey === 'none' ? '--' : formatLiters(siteResult.filteredVolumeM3 * 1000);
        row.querySelector('[data-capture]').textContent = typeKey === 'none' ? '--' : percent(siteResult.meanCaptureRatio * 100);
      }
    });
  }

  function updateEstimate(result) {
    els['estimate-runoff'].textContent = percent(result.percentages.runoffReduction) + ' less runoff';
    els['estimate-tss'].textContent = percent(result.percentages.tssCapture) + ' captured';
    els['estimate-mp'].textContent = percent(result.percentages.microplasticCapture) + ' captured';
    els['estimate-cost'].textContent = formatCostPerLiter(result.costs.lifecycleCostPerLiterFiltered);
    els['estimate-code'].textContent = result.summaryCode;
    // The headline numbers depend on the maintenance plan, so the card names it.
    els['estimate-note'].textContent = 'Planning estimate for the '
      + model.SCENARIOS[result.input.scenario].label + ' with '
      + model.MAINTENANCE[result.input.maintenance].label
      + ' selected. Recomputed in this browser from the visible inputs. No account, network, or external data feed is required.';
  }

  function updateResults(result) {
    els['scenario-label'].textContent = model.SCENARIOS[result.input.scenario].label;
    els['before-runoff'].textContent = formatLiters(result.before.runoffVolumeL);
    els['after-runoff'].textContent = formatLiters(result.after.runoffVolumeL);
    els['bar-before'].style.width = '100%';
    const afterWidth = result.before.runoffVolumeL > 0 ? (result.after.runoffVolumeL / result.before.runoffVolumeL) * 100 : 0;
    els['bar-after'].style.width = Math.max(0, Math.min(100, afterWidth)) + '%';

    els['retained-liters'].textContent = formatLiters(result.captured.runoffReductionL);
    els['retained-share'].textContent = percent(result.percentages.runoffReduction) + ' of before runoff';
    els['filtered-liters'].textContent = formatLiters(result.captured.filteredVolumeL);
    els['filtered-share'].textContent = throughputShare(result.percentages.filteredOfBefore) + ' of before runoff, counted as treatment throughput';
    els['treated-once-share'].textContent = percent(result.percentages.treatedAtLeastOnceOfBefore) + ' of before runoff treated at least once';
    els['capital-cost'].textContent = formatMoney(result.costs.capitalCost);
    els['maintenance-cost'].textContent = formatMoney(result.costs.annualMaintenanceCost) + '/year maintenance';
    els['cost-liter'].textContent = formatCostPerLiter(result.costs.lifecycleCostPerLiterFiltered);
    els['cost-liter-detail'].textContent = '$' + result.costs.lifecycleCostPer1000LFiltered.toFixed(2) + ' per 1,000 L of treatment throughput over 10 years';

    els['plan-advice'].textContent = buildAdvice(result);
  }

  function buildAdvice(result) {
    const placements = result.input.placements;
    if (result.installations.length === 0) {
      return 'Start with the parking lot low point or the outfall bench. Those locations intercept the largest pollution or volume shares.';
    }
    if (!placements.parkingLow && !placements.outfallBench) {
      return 'The current plan misses the biggest hot spot and the last-chance outfall. Add one of them before adding more upstream area.';
    }
    if (!placements.outfallBench && result.percentages.microplasticCapture < 55) {
      return 'Upstream treatment is active, but bypass still reaches the creek. A right-sized outfall practice can polish the remaining flow.';
    }
    if (placements.outfallBench && result.percentages.runoffReduction < 30) {
      return 'The outfall is polishing flow, but distributed retention is limited. Add source control near roofs or the parking lot low point.';
    }
    if (result.costs.lifecycleCostPerLiterFiltered > 0.004) {
      return 'Cost per liter is rising. Remove weak placements or compare sandy soil and higher maintenance assumptions before construction.';
    }
    return 'Strong portfolio: distributed capture and outfall polishing are working together. Export the estimate and validate the highest-value site in the field.';
  }

  function updatePollutantTable(result) {
    const rows = [
      {
        metric: 'Runoff volume',
        before: formatLiters(result.before.runoffVolumeL),
        captured: formatLiters(result.captured.runoffReductionL) + ' retained',
        after: formatLiters(result.after.runoffVolumeL),
        reduction: percent(result.percentages.runoffReduction)
      },
      {
        metric: 'Total suspended solids',
        before: formatKg(result.before.tssKg),
        captured: formatKg(result.captured.tssKg),
        after: formatKg(result.after.tssKg),
        reduction: percent(result.percentages.tssCapture)
      },
      {
        metric: 'Microplastic particles',
        before: formatParticles(result.before.microplasticParticles),
        captured: formatParticles(result.captured.microplasticParticles),
        after: formatParticles(result.after.microplasticParticles),
        reduction: percent(result.percentages.microplasticCapture)
      },
      {
        metric: 'Total nitrogen',
        before: formatKg(result.before.nitrogenKg),
        captured: formatKg(result.captured.nitrogenKg),
        after: formatKg(result.after.nitrogenKg),
        reduction: percent(result.percentages.nitrogenCapture)
      },
      {
        metric: 'Total phosphorus',
        before: formatKg(result.before.phosphorusKg),
        captured: formatKg(result.captured.phosphorusKg),
        after: formatKg(result.after.phosphorusKg),
        reduction: percent(result.percentages.phosphorusCapture)
      }
    ];

    els['pollutant-body'].textContent = '';
    rows.forEach((item) => {
      const row = document.createElement('tr');
      const metric = document.createElement('th');
      metric.scope = 'row';
      metric.textContent = item.metric;
      [item.before, item.captured, item.after, item.reduction].forEach((value) => {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.appendChild(cell);
      });
      row.insertBefore(metric, row.firstChild);
      els['pollutant-body'].appendChild(row);
    });
  }

  function updateMarginalTable() {
    els['marginal-body'].textContent = '';
    if (state.marginal.length === 0) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 4;
      cell.textContent = 'Place at least one practice to calculate marginal value.';
      row.appendChild(cell);
      els['marginal-body'].appendChild(row);
      return;
    }

    state.marginal.forEach((item) => {
      const row = document.createElement('tr');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = item.deviceLabel + ' at ' + item.siteLabel;
      row.appendChild(label);
      [
        formatLiters(item.filteredDeltaL),
        fmt2.format(item.tssDeltaKg) + ' kg',
        formatCostPerLiter(item.lifecycleCostPerAddedLiter)
      ].forEach((value) => {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.appendChild(cell);
      });
      els['marginal-body'].appendChild(row);
    });
  }

  function updateStormTable(result) {
    els['storm-body'].textContent = '';
    result.stormLadder.forEach((storm) => {
      const row = document.createElement('tr');
      const depth = document.createElement('th');
      depth.scope = 'row';
      depth.textContent = fmt0.format(storm.depthMm) + ' mm';
      row.appendChild(depth);
      [
        fmt1.format(storm.expectedEvents),
        formatLiters(storm.generatedVolumeM3 * 1000),
        formatLiters(storm.retainedVolumeM3 * 1000)
      ].forEach((value) => {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.appendChild(cell);
      });
      els['storm-body'].appendChild(row);
    });
  }

  function estimateSummary(result) {
    return {
      app: 'AquaPulse',
      deterministicSummaryCode: result.summaryCode,
      model: result.meta,
      input: result.input,
      before: result.before,
      after: result.after,
      captured: result.captured,
      percentages: result.percentages,
      costs: result.costs,
      note: 'Planning estimate for a synthetic example catchment, generated locally. Filtered liters are treatment throughput and can count the same water more than once; treated-at-least-once volume counts it only the first time. Validate with field measurements and engineering review before construction.'
    };
  }

  function updateJsonPreview(result) {
    els['json-preview'].textContent = JSON.stringify(estimateSummary(result), null, 2);
  }

  function render() {
    state.current = model.normalizeState(state.current);
    state.result = model.computePlan(state.current);
    state.marginal = model.computeMarginalBenefits(state.current);
    syncOutputs();
    updateEstimate(state.result);
    updateMapAndSites(state.result);
    updateResults(state.result);
    updatePollutantTable(state.result);
    updateMarginalTable();
    updateStormTable(state.result);
    updateJsonPreview(state.result);
  }

  function applyPortfolio(key) {
    const portfolio = model.PORTFOLIOS[key];
    if (!portfolio) {
      return;
    }
    const next = model.clone(state.current);
    next.placements = model.clone(portfolio.placements);
    state.current = model.normalizeState(next);
    render();
  }

  function setDemoStep(index) {
    state.lastDemoStep = index;
    els['demo-status'].textContent = DEMO_MESSAGES[index];
    Array.from(els['demo-steps'].children).forEach((item, itemIndex) => {
      item.classList.toggle('active', itemIndex === index);
      item.classList.toggle('complete', itemIndex < index);
    });
  }

  function finishDemo() {
    window.clearInterval(state.demoTimer);
    state.demoTimer = null;
    state.demoRunning = false;
    document.body.classList.remove('demo-active');
    els['demo-countdown'].textContent = 'Done';
    els['demo-bar'].style.width = '100%';
    setDemoStep(DEMO_MESSAGES.length - 1);
    els['demo-status'].textContent = 'Judge demo complete. The estimate card above is a deterministic planning estimate, calculated with High maintenance selected, and it recalculates live for any input.';
    els['judge-demo'].querySelector('span').textContent = 'Replay 30-second Judge Demo';
  }

  function updateDemoClock() {
    const elapsed = (performance.now() - state.demoStartedAt) / 1000;
    const remaining = Math.max(0, DEMO_SECONDS - elapsed);
    const progress = Math.min(1, elapsed / DEMO_SECONDS);
    els['demo-countdown'].textContent = remaining >= 1 ? Math.ceil(remaining) + ' s' : remaining.toFixed(1) + ' s';
    els['demo-bar'].style.width = (progress * 100).toFixed(2) + '%';
    const step = Math.min(DEMO_MESSAGES.length - 1, Math.floor(elapsed / DEMO_STEP_SECONDS));
    if (step !== state.lastDemoStep) {
      setDemoStep(step);
    }
    if (elapsed >= DEMO_SECONDS) {
      finishDemo();
    }
  }

  function startJudgeDemo() {
    if (state.demoRunning) {
      finishDemo();
      return;
    }
    state.current = model.createDemoState();
    syncInputsFromState();
    render();
    document.body.classList.add('demo-active');
    state.demoRunning = true;
    state.demoStartedAt = performance.now();
    state.lastDemoStep = -1;
    els['judge-demo'].querySelector('span').textContent = 'Stop Judge Demo';
    window.clearInterval(state.demoTimer);
    state.demoTimer = window.setInterval(updateDemoClock, 100);
    updateDemoClock();
  }

  function bindControls() {
    ['area', 'rain', 'roof', 'pavement', 'landscape'].forEach((id) => {
      els[id].addEventListener('input', readControlInputs);
    });
    ['soil', 'slope', 'maintenance'].forEach((id) => {
      els[id].addEventListener('change', readControlInputs);
    });
    els.scenario.addEventListener('change', () => {
      state.current = model.stateForScenario(els.scenario.value);
      syncInputsFromState();
      render();
    });
    els['reset-plan'].addEventListener('click', () => {
      state.current = model.normalizeState(model.DEFAULT_STATE);
      syncInputsFromState();
      render();
    });
    document.querySelectorAll('[data-portfolio]').forEach((button) => {
      button.addEventListener('click', () => applyPortfolio(button.dataset.portfolio));
    });
    els['judge-demo'].addEventListener('click', startJudgeDemo);
  }

  function setExportStatus(message) {
    els['export-status'].textContent = message;
  }

  function copyEstimate() {
    const text = els['json-preview'].textContent;
    const fallback = () => {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      setExportStatus(copied ? 'Copied deterministic JSON estimate.' : 'Copy failed. Select the JSON preview manually.');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setExportStatus('Copied deterministic JSON estimate.');
      }, fallback);
    } else {
      fallback();
    }
  }

  function downloadEstimate() {
    const blob = new Blob([els['json-preview'].textContent], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aquapulse-action-estimate.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportStatus('Downloaded aquapulse-action-estimate.json.');
  }

  function bindExports() {
    els['copy-summary'].addEventListener('click', copyEstimate);
    els['download-json'].addEventListener('click', downloadEstimate);
    els['print-brief'].addEventListener('click', () => window.print());
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        els['estimate-live'].textContent = 'Live local calculation';
      });
    }
  }

  function init() {
    collectElements();
    populateControls();
    renderMapButtons();
    renderSiteTableStructure();
    bindControls();
    bindExports();
    syncInputsFromState();
    render();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());

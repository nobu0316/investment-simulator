const LEGACY_STORAGE_KEY = "depositPowerCheckInputs";
const PREVIOUS_STORAGE_KEY = "depositPowerCheckInputs.v2";
const STORAGE_KEY = "depositPowerCheckInputs.v3";
const MONTHLY_SIMULATION_VERSION = 1;
const {
  canValue, compareContributionPlans, compareMonthlyPerformance, confirmBaseline, contributionBalanceThrough,
  correctContributionBalance, createFund, currentContributionPlan, firstActualMonth,
  forecastDeposits, fundBalance, monthlyPerformance, pendingDeposits, profitFrom, project, recordDeposit,
  recordValuation, regularAmount, scheduledChange, simulationAdditionalAmount, simulationChartPoints,
  simulationComparableRates
} = InvestmentLedger;

const defaults = {
  targetAmount: 30000000,
  targetYearMonth: addMonthsToYearMonth(currentYearMonth(), 20 * 12),
  rate1: 3,
  rate2: 5,
  rate3: 7,
  increaseScenarios: [5000, 10000, 20000],
  funds: [
    createFund(
      { id: "default-total", name: "合計入力", accountType: "NISA", memo: "" },
      currentYearMonth(),
      50000,
      null,
      { throughMonth: addMonthsToYearMonth(currentYearMonth(), -1), currentValue: 3000000, investedAmount: 2500000 }
    )
  ]
};

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

const targetFields = ["targetAmount", "targetYearMonth", "rate1", "rate2", "rate3"];
const increaseScenarioFields = ["increaseScenario1", "increaseScenario2", "increaseScenario3"];
let state = { ...cloneData(defaults), targetHistory: [], monthlySimulations: {} };

const targetForm = document.getElementById("targetForm");
const errorMessage = document.getElementById("errorMessage");
const targetPeriodSummary = document.getElementById("targetPeriodSummary");
const summaryGrid = document.getElementById("summaryGrid");
const conditionSummaryGrid = document.getElementById("conditionSummaryGrid");
const missingGuide = document.getElementById("missingGuide");
const checkResults = document.getElementById("checkResults");
const judgementCard = document.getElementById("judgementCard");
const requiredRateCard = document.getElementById("requiredRateCard");
const resultTableBody = document.getElementById("resultTableBody");
const forecastTable = resultTableBody.closest("table").cloneNode(true);
const forecastTableBody = forecastTable.tBodies[0];
forecastTableBody.id = "forecastTableBody";
document.getElementById("growthForecastTable").append(forecastTable);
const increaseScenarioTableBody = document.getElementById("increaseScenarioTableBody");
const increaseScenarioSummary = document.getElementById("increaseScenarioSummary");
const resetButton = document.getElementById("resetButton");
const tabNav = document.querySelector(".tab-nav");
const tabButtons = document.querySelectorAll(".tab-button");
const tabPanels = document.querySelectorAll(".tab-panel");
const growthTab = document.getElementById("growthTab");
const growthTabNav = growthTab.querySelector(".growth-tab-nav");
const growthTabs = [...growthTabNav.querySelectorAll("[role='tab']")];
const growthTabPanels = growthTab.querySelectorAll(".growth-tab-panel");
const growthPerformancePanel = document.getElementById("growthPerformancePanel");
const growthDepositPanel = document.getElementById("growthDepositPanel");
const forecastContent = document.getElementById("growthForecastContent");
const forecastMessage = document.getElementById("growthForecastMessage");
const scenarioChartDetails = document.querySelector(".scenario-chart-details");
const lineChartFallback = document.getElementById("lineChartFallback");
const achievementChartFallback = document.getElementById("achievementChartFallback");
const increaseScenarioChartFallback = document.getElementById("increaseScenarioChartFallback");
const monthlyPerformanceRange = document.getElementById("monthlyPerformanceRange");
const performanceChartControls = document.getElementById("performanceChartControls");
const performanceChartRange = document.getElementById("performanceChartRange");
const performanceChartRate1 = document.getElementById("performanceChartRate1");
const performanceChartRate3 = document.getElementById("performanceChartRate3");
const depositPowerRate = document.getElementById("depositPowerRate");
const depositPowerRange = document.getElementById("depositPowerRange");
const depositPowerMode = document.getElementById("depositPowerMode");

let lineChart;
let achievementChart;
let increaseScenarioChart;
let performanceChart;
let performanceChartData;
let depositPowerChart;
let depositPowerViewRecords = [];
let savedStateRaw = null;
let storageLoadError = null;

const numberFormatter = new Intl.NumberFormat("ja-JP", {
  maximumFractionDigits: 0
});

function getElement(id) {
  return document.getElementById(id);
}

function currentYearMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function parseYearMonth(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value));
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1 || month < 1 || month > 12) {
    return null;
  }

  return { year, month };
}

function addMonthsToYearMonth(yearMonth, monthsToAdd) {
  const parsed = parseYearMonth(yearMonth) || parseYearMonth(currentYearMonth());
  const monthIndex = parsed.year * 12 + (parsed.month - 1) + monthsToAdd;
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function monthsBetweenYearMonths(fromYearMonth, toYearMonth) {
  const from = parseYearMonth(fromYearMonth);
  const to = parseYearMonth(toYearMonth);
  if (!from || !to) return null;
  return (to.year - from.year) * 12 + (to.month - from.month);
}

function formatYearMonth(value) {
  const parsed = parseYearMonth(value);
  if (!parsed) return "";
  return `${parsed.year}年${parsed.month}月`;
}

function formatDurationMonths(months) {
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  if (years === 0) return `${remainingMonths}か月（${months}か月）`;
  if (remainingMonths === 0) return `${years}年（${months}か月）`;
  return `${years}年${remainingMonths}か月（${months}か月）`;
}

function durationPointLabel(months) {
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  if (months === 0) return "現在";
  if (remainingMonths === 0) return `${years}年後`;
  if (years === 0) return `${remainingMonths}か月後`;
  return `${years}年${remainingMonths}か月後`;
}

function formatYen(value) {
  return `${numberFormatter.format(Math.round(value))}円`;
}

function formatSignedYen(value) {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${formatYen(rounded)}`;
  if (rounded < 0) return `-${formatYen(Math.abs(rounded))}`;
  return formatYen(0);
}

function formatPercent(value) {
  return `${Number(value).toFixed(1)}%`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function createId(prefix = "fund") {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function writeTargetInputs() {
  targetFields.forEach((id) => {
    getElement(id).value = state[id];
  });
}

function readTargetInputs() {
  return Object.fromEntries(targetFields.map((id) => {
    const input = getElement(id);
    return [id, id === "targetYearMonth" ? input.value : input.valueAsNumber];
  }));
}

function targetSettingsChanged(previous, next) {
  return targetFields.some((id) => previous[id] !== next[id]);
}

function targetHistoryRecord(settings) {
  const now = new Date();
  return {
    id: createId("target"),
    savedAt: now.toISOString(),
    effectiveMonth: currentYearMonth(now),
    targetAmount: settings.targetAmount,
    targetYearMonth: settings.targetYearMonth,
    rates: [settings.rate1, settings.rate2, settings.rate3],
    baseRate: settings.rate2
  };
}

function writeIncreaseScenarioInputs() {
  increaseScenarioFields.forEach((id, index) => {
    getElement(id).value = state.increaseScenarios[index];
  });
}

function migrateSavedData(saved) {
  if (!saved || typeof saved !== "object") {
    return cloneData(defaults);
  }

  const savedTargetYearMonth = parseYearMonth(saved.targetYearMonth) ? saved.targetYearMonth : "";
  const savedTargetYears = normalizeNumber(saved.targetYears);
  const migratedTargetYearMonth = savedTargetYearMonth || (
    savedTargetYears > 0
      ? addMonthsToYearMonth(currentYearMonth(), Math.floor(savedTargetYears) * 12)
      : defaults.targetYearMonth
  );

  const migrated = {
    targetAmount: normalizeNumber(saved.targetAmount ?? defaults.targetAmount),
    targetYearMonth: migratedTargetYearMonth,
    rate1: normalizeNumber(saved.rate1 ?? defaults.rate1),
    rate2: normalizeNumber(saved.rate2 ?? defaults.rate2),
    rate3: normalizeNumber(saved.rate3 ?? defaults.rate3),
    increaseScenarios: Array.isArray(saved.increaseScenarios)
      ? saved.increaseScenarios.slice(0, 3).map((value) => normalizeNumber(value))
      : cloneData(defaults.increaseScenarios),
    funds: []
  };

  while (migrated.increaseScenarios.length < 3) {
    migrated.increaseScenarios.push(defaults.increaseScenarios[migrated.increaseScenarios.length]);
  }

  migrated.funds = InvestmentLedger.importLegacyFunds(saved);

  return migrated;
}

function checkSavedState() {
  if (localStorage.getItem(STORAGE_KEY) !== savedStateRaw) {
    throw new Error("別のタブで変更が保存されました。ページを再読み込みしてから操作してください。");
  }
}

async function commitState(makeNext, { restoring = false } = {}) {
  function save() {
    if (storageLoadError && !restoring) throw storageLoadError;
    let next;
    try {
      checkSavedState();
      next = makeNext();
      const raw = JSON.stringify(next);
      if (raw !== savedStateRaw) {
        localStorage.setItem(STORAGE_KEY, raw);
        savedStateRaw = raw;
      }
    } catch (error) {
      if (error instanceof DOMException) {
        throw new Error("ブラウザに保存できませんでした。ブラウザの保存設定や空き容量を確認してください。");
      }
      throw error;
    }
    state = next;
    if (restoring) storageLoadError = null;
  }

  if (navigator.locks) {
    await navigator.locks.request(STORAGE_KEY, save);
  } else {
    save();
  }
}

function updateState(applyChange) {
  return commitState(() => {
    const next = cloneData(state);
    applyChange(next);
    if (targetSettingsChanged(state, next) && !targetSettingsError(next)) {
      next.targetHistory.push(targetHistoryRecord(next));
    }
    return next;
  });
}

function initialMigratedGoal(saved, loaded, isLegacy) {
  const settings = Object.fromEntries(targetFields.map((id) => {
    const value = saved[id];
    if (id === "targetYearMonth") {
      const hasSavedDate = parseYearMonth(value) || (isLegacy && normalizeNumber(saved.targetYears) > 0);
      return [id, hasSavedDate ? loaded[id] : ""];
    }
    return [id, typeof value === "string" && value.trim() ? Number(value) : value];
  }));
  return targetSettingsError(settings) ? null : targetHistoryRecord(settings);
}

function migrateBackupData(data, version) {
  const loaded = version === 1 ? migrateSavedData(data) : cloneData(data);
  if (version < 3) {
    const initial = initialMigratedGoal(data, loaded, version === 1);
    loaded.targetHistory = initial ? [initial] : [];
  }
  loaded.monthlySimulations ??= {};
  return loaded;
}

async function loadState() {
  let saved;
  let sourceKey;
  let raw;
  try {
    savedStateRaw = localStorage.getItem(STORAGE_KEY);
    const previousRaw = savedStateRaw === null ? localStorage.getItem(PREVIOUS_STORAGE_KEY) : null;
    sourceKey = previousRaw === null ? LEGACY_STORAGE_KEY : PREVIOUS_STORAGE_KEY;
    raw = savedStateRaw ?? previousRaw ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    saved = JSON.parse(raw);
    if (raw !== null && (!saved || typeof saved !== "object" || Array.isArray(saved))) {
      throw new Error("Invalid stored state");
    }
    if (savedStateRaw !== null && saved.targetHistory !== undefined && !Array.isArray(saved.targetHistory)) {
      throw new Error("Invalid target history");
    }
  } catch {
    storageLoadError = new Error("保存済みデータを読み込めませんでした。保存データを確認してから再読み込みしてください。");
    writeTargetInputs();
    writeIncreaseScenarioInputs();
    throw storageLoadError;
  }

  const isLegacy = savedStateRaw === null && sourceKey === LEGACY_STORAGE_KEY;
  const loaded = isLegacy ? migrateSavedData(saved) : saved;
  Object.assign(state, loaded);
  writeTargetInputs();
  writeIncreaseScenarioInputs();

  if (savedStateRaw !== null || !saved) return;

  // Leave the source key intact as the pre-migration backup.
  await updateState((next) => {
    if (localStorage.getItem(sourceKey) !== raw) {
      throw new Error("移行元のデータが更新されました。ページを再読み込みしてください。");
    }
    if (!next.targetHistory.length) {
      const initial = initialMigratedGoal(saved, loaded, isLegacy);
      if (initial) next.targetHistory.push(initial);
    }
  });
}

function targetSettingsError(settings) {
  const labels = {
    targetAmount: "目標金額",
    targetYearMonth: "目標達成年月",
    rate1: "利回り1",
    rate2: "利回り2",
    rate3: "利回り3"
  };

  for (const id of targetFields) {
    if (id === "targetYearMonth") {
      if (!parseYearMonth(settings.targetYearMonth)) {
        return "目標達成年月を正しく入力してください。";
      }
      continue;
    }

    if (!Number.isFinite(settings[id])) {
      return `${labels[id]}を正しく入力してください。`;
    }
    if (settings[id] < 0) {
      return `${labels[id]}は0以上で入力してください。`;
    }
  }

  if (settings.targetAmount <= 0) {
    return "目標金額は1円以上で入力してください。";
  }

  return "";
}

function validateTargets() {
  const error = targetSettingsError(readTargetInputs());
  if (error) return error;
  const targetMonths = monthsBetweenYearMonths(currentYearMonth(), state.targetYearMonth);
  return targetMonths === null || targetMonths <= 0 ? "目標達成年月は現在より後の年月を入力してください。" : "";
}

function validateIncreaseScenarios() {
  for (let index = 0; index < increaseScenarioFields.length; index += 1) {
    const id = increaseScenarioFields[index];
    const rawValue = getElement(id).value.trim();
    if (rawValue === "" || !Number.isFinite(state.increaseScenarios[index])) {
      return `増額シナリオ${index + 1}を正しく入力してください。`;
    }
    if (state.increaseScenarios[index] < 0) {
      return `増額シナリオ${index + 1}は0以上で入力してください。`;
    }
  }
  return "";
}

function aggregateFunds(month) {
  return state.funds.reduce((total, fund) => {
    const balance = fundBalance(fund);
    total.currentValue += balance.currentValue ?? 0;
    total.totalDeposits += balance.investedAmount;
    total.monthlyContribution += fund.startMonth ? regularAmount(fund, month) : fund.baseline.legacyMonthlyAmount;
    total.hasMissingValuation ||= balance.currentValue === null;
    total.hasUnvaluedDeposits ||= balance.currentValue === null && balance.investedAmount > 0;
    return total;
  }, {
    currentValue: 0,
    totalDeposits: 0,
    monthlyContribution: 0,
    hasMissingValuation: false,
    hasUnvaluedDeposits: false
  });
}

function calculationValues() {
  const month = currentYearMonth();
  const targetMonths = monthsBetweenYearMonths(month, state.targetYearMonth) || 0;
  return {
    targetAmount: state.targetAmount,
    targetYearMonth: state.targetYearMonth,
    targetMonths,
    rate1: state.rate1,
    rate2: state.rate2,
    rate3: state.rate3,
    ...aggregateFunds(month),
    deposits: forecastDeposits(state.funds, month, Math.max(0, targetMonths))
  };
}

function hasSimulationData(targetError = validateTargets()) {
  return !targetError && state.funds.length > 0;
}

function futureValue(values, annualRate, monthlyExtra = 0) {
  return project(values.currentValue, values.deposits, annualRate, monthlyExtra).at(-1);
}

function chartMonthPoints(targetMonths) {
  const points = [];
  for (let month = 0; month <= targetMonths; month += 12) {
    points.push(month);
  }
  if (points.at(-1) !== targetMonths) points.push(targetMonths);
  return points;
}

function projectionRoundoff(values, future) {
  if (!Number.isFinite(future)) return 0;
  // Allow for floating-point error in the monthly projection without rounding away real yen fractions.
  const scale = Math.max(Math.abs(future), Math.abs(values.targetAmount));
  return Math.min(0.000001, Number.EPSILON * scale * (values.targetMonths + 2));
}

function projectedDifference(values, future) {
  const difference = future - values.targetAmount;
  return Math.abs(difference) <= projectionRoundoff(values, future) ? 0 : difference;
}

function requiredAdditionalContribution(values, annualRate, future) {
  const shortfall = -projectedDifference(values, future);
  if (shortfall <= 0) return 0;
  const extraGrowth = project(0, Array(values.targetMonths).fill(0), annualRate, 1).at(-1);
  return Math.ceil((shortfall - projectionRoundoff(values, future)) / extraGrowth);
}

function requiredAnnualRate(values) {
  const zeroRateValue = futureValue(values, 0);

  if (projectedDifference(values, zeroRateValue) >= 0) {
    return 0;
  }

  let low = 0;
  let high = 100;
  let highValue = futureValue(values, high);

  while (projectedDifference(values, highValue) < 0 && high < 1000) {
    high *= 2;
    highValue = futureValue(values, high);
  }

  if (projectedDifference(values, highValue) < 0) {
    return null;
  }

  for (let i = 0; i < 80; i += 1) {
    const mid = (low + high) / 2;
    const midValue = futureValue(values, mid);
    if (projectedDifference(values, midValue) >= 0) {
      high = mid;
    } else {
      low = mid;
    }
  }

  return high;
}

function getScenarioResults(values) {
  const rates = [values.rate1, values.rate2, values.rate3];

  return rates.map((rate) => {
    const series = project(values.currentValue, values.deposits, rate);
    const future = series.at(-1);
    const difference = projectedDifference(values, future);
    const additional = requiredAdditionalContribution(values, rate, future);

    return {
      rate,
      future,
      difference,
      requiredMonthly: values.deposits[0] + additional,
      additional,
      series,
      achieved: difference >= 0
    };
  });
}

function monthlySimulationGoal(next) {
  const rates = [next.rate1, next.rate2, next.rate3].map((rate) => Number.isFinite(rate) ? rate : null);
  const goal = {
    targetHistoryId: null,
    targetAmount: Number.isFinite(next.targetAmount) ? next.targetAmount : null,
    targetYearMonth: parseYearMonth(next.targetYearMonth) ? next.targetYearMonth : null,
    rates,
    baseRate: rates[1]
  };
  if (targetSettingsError(next)) return goal;

  let entry = next.targetHistory.at(-1);
  if (!entry || entry.targetAmount !== goal.targetAmount || entry.targetYearMonth !== goal.targetYearMonth ||
      rates.some((rate, index) => rate !== entry.rates[index])) {
    entry = targetHistoryRecord(next);
    next.targetHistory.push(entry);
  }
  return { ...goal, targetHistoryId: entry.id };
}

function calculateMonthlySimulation(record) {
  if (record.calculationVersion !== MONTHLY_SIMULATION_VERSION) {
    throw new Error("この計算バージョンの月次試算は再計算できません。");
  }
  const months = monthsBetweenYearMonths(record.month, record.targetYearMonth);
  const remainingMonths = months === null ? null : Math.max(0, months);
  // forecastDeposits starts the month after the confirmed valuation.
  const values = {
    currentValue: record.currentValue,
    targetAmount: record.targetAmount,
    targetMonths: remainingMonths,
    rate1: record.rates[0],
    rate2: record.rates[1],
    rate3: record.rates[2],
    deposits: forecastDeposits(record.futureContributionPlan, record.month, remainingMonths ?? 0)
  };
  const canCalculate = remainingMonths > 0 && !targetSettingsError({ ...values, targetYearMonth: record.targetYearMonth });
  const results = canCalculate ? getScenarioResults(values) : [];
  const finite = (value) => Number.isFinite(value) ? value : null;
  return {
    ...record,
    remainingMonths,
    requiredAnnualRate: canCalculate ? requiredAnnualRate(values) : null,
    results: record.rates.map((rate, index) => {
      const result = results[index];
      const forecastValue = finite(result?.future);
      return {
        rate,
        forecastValue,
        targetDifference: finite(result?.difference),
        requiredMonthly: forecastValue === null ? null : finite(result.requiredMonthly),
        additionalMonthly: forecastValue === null ? null : finite(result.additional),
        targetRatio: forecastValue === null ? null : finite(forecastValue / record.targetAmount)
      };
    })
  };
}

function saveMonthlySimulation(next, month, confirmedAt) {
  const funds = next.funds.filter((fund) => canValue(fund, month));
  if (!funds.length || next.funds.some((fund) => !fund.startMonth) ||
      funds.some((fund) => !Number.isFinite(fund.records[month]?.currentValue))) return;

  const existing = next.monthlySimulations[month];
  // Keep all future changes so a later explicit goal extension can reuse the same plan.
  const frozen = existing ?? {
    ...monthlySimulationGoal(next),
    calculationVersion: MONTHLY_SIMULATION_VERSION,
    monthlyContribution: next.funds.reduce((total, fund) => total + regularAmount(fund, month), 0),
    futureContributionPlan: next.funds.map((fund) => ({
      id: fund.id,
      startMonth: fund.startMonth,
      schedule: [
        { month, amount: regularAmount(fund, month) },
        ...fund.schedule.filter((change) => change.month > month).map(({ month, amount }) => ({ month, amount }))
      ]
    }))
  };
  const date = new Date(confirmedAt);
  next.monthlySimulations[month] = calculateMonthlySimulation({
    ...frozen,
    month,
    valuationConfirmedOn: `${currentYearMonth(date)}-${String(date.getDate()).padStart(2, "0")}`,
    recordedAt: new Date().toISOString(),
    fundIds: funds.map((fund) => fund.id),
    currentValue: funds.reduce((total, fund) => total + fund.records[month].currentValue, 0),
    totalDeposits: funds.reduce((total, fund) => total + fund.records[month].investedAmount, 0)
  });
}

function correctMonthlySimulationDeposits(next, fundId, fromMonth, difference, recordedAt, { preserveResults = false } = {}) {
  if (difference === 0) return;
  for (const [month, record] of Object.entries(next.monthlySimulations)) {
    if (month >= fromMonth && record.fundIds.includes(fundId)) {
      const corrected = {
        ...record, totalDeposits: record.totalDeposits + difference, recordedAt
      };
      next.monthlySimulations[month] = preserveResults ? corrected : calculateMonthlySimulation(corrected);
    }
  }
}

function applyMonthlySimulationGoal(next, month) {
  const record = next.monthlySimulations[month];
  if (!record) throw new Error("対象月の保存済み試算がありません。");
  const targetError = targetSettingsError(next);
  if (targetError) throw new Error(targetError);
  if (!(monthsBetweenYearMonths(month, next.targetYearMonth) > 0)) {
    throw new Error("対象月より後の目標達成年月を設定してください。");
  }
  const goal = monthlySimulationGoal(next);
  if (goal.targetHistoryId === record.targetHistoryId) return;
  next.monthlySimulations[month] = calculateMonthlySimulation({ ...record, ...goal, recordedAt: new Date().toISOString() });
}

function getIncreaseScenarioResults(values) {
  const rates = [values.rate1, values.rate2, values.rate3];
  const increases = [0, ...state.increaseScenarios];

  return increases.map((increase, index) => {
    const label = index === 0 ? "登録済みの積立予定" : `シナリオ${index}`;
    const predictions = rates.map((rate) => {
      const future = futureValue(values, rate, increase);
      const difference = projectedDifference(values, future);
      return {
        rate,
        future,
        difference,
        achieved: difference >= 0
      };
    });

    return {
      label,
      increase,
      predictions
    };
  });
}

function summaryMarkup(items) {
  return items.map(([label, value, className = ""]) => `
    <div class="summary-item">
      <span>${label}</span>
      <strong class="${className}">${value}</strong>
    </div>
  `).join("");
}

function renderSummary(values) {
  const { profit, profitRate } = profitFrom(values.hasUnvaluedDeposits ? null : values.currentValue, values.totalDeposits);
  const profitClass = profit >= 0 ? "profit-positive" : "profit-negative";

  const items = [
    ["現在評価額合計", formatYen(values.currentValue)],
    ["累計入金額合計", formatYen(values.totalDeposits)],
    ["評価損益合計", profit === null ? "—" : formatSignedYen(profit), profitClass],
    ["損益率", profitRate === null ? "—" : formatPercent(profitRate), profitClass],
    ["今月の積立予定合計", formatYen(values.monthlyContribution)]
  ];

  const summary = summaryMarkup(items);
  summaryGrid.innerHTML = summary;
  getElement("growthSummaryGrid").innerHTML = summary;
  for (const id of ["summaryNote", "growthSummaryNote"]) {
    const note = getElement(id);
    note.hidden = !values.hasMissingValuation;
    note.textContent = "評価額合計には、登録済みの評価額を集計しています。";
  }
}

function renderTargetPeriodSummary(values) {
  if (values.targetMonths <= 0) {
    targetPeriodSummary.textContent = "残り期間：目標達成年月は現在より後の年月を入力してください。";
    return;
  }

  targetPeriodSummary.textContent = `残り期間：${formatDurationMonths(values.targetMonths)}`;
}

function renderConditionSummary(values) {
  const items = [
    ["目標金額", formatYen(values.targetAmount)],
    ["目標達成年月", formatYearMonth(values.targetYearMonth)],
    ["残り期間", formatDurationMonths(values.targetMonths)],
    ["現在評価額合計", formatYen(values.currentValue)],
    ["翌月の積立予定合計", formatYen(values.deposits[0] ?? 0)],
    ["基準利回り", formatPercent(values.rate2)]
  ];

  conditionSummaryGrid.innerHTML = items.map(([label, value]) => `
    <div class="summary-item">
      <span>${label}</span>
      <strong>${value}</strong>
    </div>
  `).join("");
}

function setCheckResultVisibility(hasData) {
  missingGuide.classList.toggle("is-visible", !hasData);
  checkResults.classList.toggle("is-hidden", !hasData);
}

function renderJudgement(values, results) {
  const base = results[1];
  const diffText = formatSignedYen(base.difference);
  const statusText = base.achieved
    ? "登録済みの積立予定で達成見込みです。"
    : `目標達成には毎月あと${formatYen(base.additional)}の追加積立が必要です。`;

  judgementCard.innerHTML = `
    <h2>判定カード</h2>
    <p>年利${formatPercent(base.rate)}の場合、目標達成月時点は${formatYen(base.future)}。</p>
    <p>目標金額に対して${diffText}。${statusText}</p>
  `;
}

function renderRequiredRate(values) {
  const requiredRate = requiredAnnualRate(values);
  const body = requiredRate === null
    ? "登録済みの積立予定では、非常に高い利回りを想定しても目標達成が難しい条件です。残り期間や積立額の見直しを検討してください。"
    : `登録済みの積立予定で目標達成するには、年利${formatPercent(requiredRate)}が必要です。`;

  requiredRateCard.innerHTML = `
    <h2>必要利回り</h2>
    ${requiredRate === null ? "" : `<strong class="required-rate-value">年利${formatPercent(requiredRate)}</strong>`}
    <p>${body}</p>
  `;
}

function renderResultTable(results) {
  const rows = results.map((result) => {
    const diffClass = result.difference >= 0 ? "profit-positive" : "profit-negative";
    const judgementClass = result.achieved ? "" : "short";
    const judgementText = result.achieved ? "達成見込み" : "追加積立が必要";
    const additionalText = result.additional <= 0 ? "追加不要" : formatYen(result.additional);

    return `
      <tr>
        <td>${formatPercent(result.rate)}</td>
        <td>${formatYen(result.future)}</td>
        <td class="${diffClass}">${formatSignedYen(result.difference)}</td>
        <td>${formatYen(result.requiredMonthly)}</td>
        <td>${additionalText}</td>
        <td><span class="status-pill ${judgementClass}">${judgementText}</span></td>
      </tr>
    `;
  }).join("");
  resultTableBody.innerHTML = rows;
  forecastTableBody.innerHTML = rows;
}

function renderIncreaseScenarioTable(values, scenarioResults) {
  [values.rate1, values.rate2, values.rate3].forEach((rate, index) => {
    getElement(`scenarioRate${index + 1}Header`).textContent = `利回り${index + 1}(${formatPercent(rate)})の予測額`;
  });

  increaseScenarioTableBody.innerHTML = scenarioResults.map((scenario) => {
    const predictionCells = scenario.predictions.map((prediction) => {
      const diffClass = prediction.achieved ? "profit-positive" : "profit-negative";
      const statusText = prediction.achieved ? "達成" : "未達";

      return `
        <td>
          <div class="scenario-result">
            <strong>${formatYen(prediction.future)}</strong>
            <span class="${diffClass}">${statusText} ${formatSignedYen(prediction.difference)}</span>
          </div>
        </td>
      `;
    }).join("");

    return `
      <tr>
        <td>${scenario.label}</td>
        <td>${formatYen(scenario.increase)}</td>
        ${predictionCells}
      </tr>
    `;
  }).join("");
}

function renderIncreaseScenarioSummary(values, scenarioResults) {
  const baseRate = values.rate2;
  const currentScenario = scenarioResults[0];
  const firstAchievedScenario = scenarioResults.filter((scenario) => scenario.predictions[1].achieved)
    .sort((first, second) => first.increase - second.increase)[0];

  let message = "";
  if (currentScenario.predictions[1].achieved) {
    message = `年利${formatPercent(baseRate)}を基準にした場合、登録済みの積立予定で目標達成見込みです。`;
  } else if (firstAchievedScenario) {
    message = `年利${formatPercent(baseRate)}を基準にした場合、登録済みの積立予定に月${formatYen(firstAchievedScenario.increase)}を追加すると目標達成見込みです。`;
  } else {
    message = `年利${formatPercent(baseRate)}を基準にした場合、設定した増額シナリオでは目標未達です。さらに大きな増額、残り期間、目標金額の見直しを検討してください。`;
  }

  increaseScenarioSummary.innerHTML = `
    <h3>基準利回りでの最小増額</h3>
    <p>${message}</p>
  `;
}

function chartOptions(title) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      intersect: false,
      mode: "index"
    },
    plugins: {
      legend: {
        position: "bottom",
        labels: {
          boxWidth: 12,
          usePointStyle: true
        }
      },
      title: {
        display: true,
        text: title,
        color: "#15201f",
        font: {
          size: 15,
          weight: "700"
        }
      },
      tooltip: {
        callbacks: {
          label: (context) => `${context.dataset.label}: ${formatYen(context.parsed.y)}`
        }
      }
    },
    scales: {
      y: {
        ticks: {
          callback: (value) => formatYen(value)
        },
        grid: {
          color: "#e8efed"
        }
      },
      x: {
        grid: {
          display: false
        }
      }
    }
  };
}

function showChartFallback() {
  const message = "Chart.jsを読み込めなかったため、グラフは表示できません。入力結果、判定、表は利用できます。";
  lineChartFallback.textContent = message;
  achievementChartFallback.textContent = "インターネット接続後に再読み込みするとグラフが表示されます。";
  increaseScenarioChartFallback.textContent = "インターネット接続後に再読み込みするとグラフが表示されます。";
  lineChartFallback.classList.add("is-visible");
  achievementChartFallback.classList.add("is-visible");
  increaseScenarioChartFallback.classList.add("is-visible");
}

function renderCharts(values, results, increaseScenarioResults) {
  if (typeof Chart === "undefined") {
    showChartFallback();
    return;
  }

  lineChartFallback.classList.remove("is-visible");
  achievementChartFallback.classList.remove("is-visible");
  increaseScenarioChartFallback.classList.remove("is-visible");

  const monthPoints = chartMonthPoints(values.targetMonths);
  const labels = monthPoints.map(durationPointLabel);
  const colors = ["#2f80ed", "#157a6e", "#d97706"];
  const targetLine = Array(monthPoints.length).fill(values.targetAmount);
  const principalBalances = project(values.totalDeposits, values.deposits, 0);
  const principal = monthPoints.map((month) => principalBalances[month]);

  const lineData = {
    labels,
    datasets: [
      {
        label: "元本",
        data: principal,
        borderColor: "#64748b",
        backgroundColor: "#64748b",
        borderDash: [6, 5],
        tension: 0.25
      },
      ...results.map((result, index) => ({
        label: `年利${formatPercent(result.rate)}`,
        data: monthPoints.map((month) => result.series[month]),
        borderColor: colors[index],
        backgroundColor: colors[index],
        tension: 0.25
      })),
      {
        label: "目標金額ライン",
        data: targetLine,
        borderColor: "#b91c1c",
        backgroundColor: "#b91c1c",
        borderDash: [3, 4],
        pointRadius: 0
      }
    ]
  };

  const achievementData = {
    labels: ["元本", ...results.map((result) => `年利${formatPercent(result.rate)}`), "目標金額"],
    datasets: [{
      label: "目標達成月時点の予測額",
      data: [principal[principal.length - 1], ...results.map((result) => result.future), values.targetAmount],
      backgroundColor: ["#64748b", ...colors, "#b91c1c"],
      borderRadius: 4
    }]
  };

  const baseRate = values.rate2;
  const increaseScenarioData = {
    labels: [
      ...increaseScenarioResults.map((scenario) => scenario.label),
      "目標金額"
    ],
    datasets: [{
      label: `年利${formatPercent(baseRate)}の目標達成月時点予測`,
      data: [
        ...increaseScenarioResults.map((scenario) => scenario.predictions[1].future),
        values.targetAmount
      ],
      backgroundColor: ["#64748b", "#2f80ed", "#157a6e", "#d97706", "#b91c1c"],
      borderRadius: 4
    }]
  };

  if (lineChart) lineChart.destroy();
  if (achievementChart) achievementChart.destroy();
  if (increaseScenarioChart) increaseScenarioChart.destroy();

  lineChart = new Chart(document.getElementById("lineChart"), {
    type: "line",
    data: lineData,
    options: chartOptions("登録済みの積立予定での資産推移")
  });

  achievementChart = new Chart(document.getElementById("achievementChart"), {
    type: "bar",
    data: achievementData,
    options: chartOptions("登録済みの積立予定での達成判定")
  });

  increaseScenarioChart = new Chart(document.getElementById("increaseScenarioChart"), {
    type: "bar",
    data: increaseScenarioData,
    options: chartOptions("入金額を増やした場合の目標達成月時点予測")
  });
}

function render() {
  const values = calculationValues();
  renderTargetPeriodSummary(values);
  renderSummary(values);
  renderConditionSummary(values);
  if (growthTab.classList.contains("is-active") && !growthPerformancePanel.hidden) renderGrowthHistory();

  const targetError = validateTargets();
  const hasData = hasSimulationData(targetError);
  if (growthTab.classList.contains("is-active") && !growthDepositPanel.hidden) renderDepositPower(values, hasData);
  setCheckResultVisibility(hasData);

  const error = hasData ? validateIncreaseScenarios() : "";
  forecastContent.hidden = !hasData || Boolean(error);
  forecastMessage.hidden = !forecastContent.hidden;
  forecastMessage.textContent = error || "目標設定と保有銘柄を入力すると、将来予測を表示します。";
  errorMessage.textContent = error;
  if (forecastContent.hidden) return;

  const results = getScenarioResults(values);
  const increaseScenarioResults = getIncreaseScenarioResults(values);
  renderJudgement(values, results);
  renderRequiredRate(values);
  renderResultTable(results);
  renderIncreaseScenarioSummary(values, increaseScenarioResults);
  renderIncreaseScenarioTable(values, increaseScenarioResults);
  try {
    renderCharts(values, results, increaseScenarioResults);
  } catch {
    showChartFallback();
  }
}

function renderPerformanceRows(id, rows) {
  const labels = [...getElement(`${id}Columns`).cells].slice(1).map((cell) => cell.textContent);
  getElement(`${id}Rows`).innerHTML = rows.map(([heading, ...amounts]) => `<tr role="row">
    <th scope="row" role="rowheader">${heading}</th>
    ${amounts.map((amount, index) => `
      <td role="cell"><span class="performance-table-label" aria-hidden="true">${labels[index]}</span><span>${amount}</span></td>
    `).join("")}
  </tr>`).join("");
}

function renderMonthlyPerformance(rows = monthlyPerformance(state.funds, currentYearMonth())) {
  const visible = monthlyPerformanceRange.value === "all" ? rows : rows.slice(0, 6);
  getElement("monthlyPerformanceEmpty").hidden = visible.length > 0;
  getElement("monthlyPerformanceTable").hidden = visible.length === 0;
  getElement("monthlyPerformancePending").hidden = !state.funds.some((fund) => !fund.startMonth);

  renderPerformanceRows("monthlyPerformance", visible.map((row) => [
    formatYearMonth(row.month),
    row.currentValue === null ? "未記録" : formatYen(row.currentValue),
    row.monthlyDeposits === null ? "未記録" : formatYen(row.monthlyDeposits),
    formatYen(row.totalDeposits),
    row.valueChange === null ? "—" : formatSignedYen(row.valueChange),
    row.investmentChange === null ? "—" : formatSignedYen(row.investmentChange)
  ]));
}

function renderPerformanceComparison(rows, comparison, rates) {
  const first = comparison[0];
  const latest = comparison.findLast((row) => row.currentValue !== null);
  const period = getElement("performanceComparisonPeriod");
  const status = getElement("performanceComparisonStatus");
  const table = getElement("performanceComparisonTable");
  getElement("performanceComparisonPending").hidden = !state.funds.some((fund) => !fund.startMonth);

  period.hidden = !latest;
  table.hidden = !latest;
  if (!latest) {
    status.hidden = false;
    status.textContent = "対象銘柄すべての月次評価額が揃うと、比較を表示します。";
    return;
  }

  period.textContent = `比較開始年月 ${formatYearMonth(first.month)} ／ 最新評価額の対象年月 ${formatYearMonth(latest.month)}`;
  const gap = rows.findLast((row) => row.month > first.month && row.month <= latest.month && row.comparisonFlow === null);
  status.hidden = !gap;
  status.textContent = gap
    ? `${formatYearMonth(gap.month)}の入金実績または追加銘柄の初期評価額を確認できないため、同月以降の想定評価額と差額は未確定です。`
    : "";
  renderPerformanceRows("performanceComparison", rates.map((rate, index) => {
    const estimate = latest.estimates[index];
    return [
      rate === null ? "未設定" : formatPercent(rate),
      estimate === null ? "未確定" : formatYen(estimate),
      formatYen(latest.currentValue),
      estimate === null ? "未確定" : formatSignedYen(latest.currentValue - estimate)
    ];
  }));
}

function renderPerformanceChart() {
  const { history, rates } = performanceChartData;
  if (performanceChart) {
    performanceChart.destroy();
    performanceChart = undefined;
  }

  getElement("performanceChartSection").hidden = history.length === 0;
  if (!history.length) return;

  const plot = getElement("performanceChartPlot");
  const fallback = getElement("performanceChartFallback");
  const available = typeof Chart !== "undefined";
  plot.hidden = !available;
  performanceChartControls.hidden = !available;
  fallback.hidden = available;
  getElement("performanceChartSingle").hidden = history.filter((row) => row.currentValue !== null).length !== 1;
  if (!available) return;

  const span = performanceChartRange.value;
  const visible = span === "all" ? history : history.slice(-Number(span));
  const rateNames = ["想定利回り1", "基準利回り", "想定利回り3"];
  const rateLabels = rates.map((rate, index) => `${rateNames[index]}（${rate === null ? "未設定" : formatPercent(rate)}）`);
  getElement("performanceChartRate1Label").textContent = rateLabels[0];
  getElement("performanceChartRate3Label").textContent = rateLabels[2];
  performanceChartRate1.disabled = rates[0] === null;
  performanceChartRate3.disabled = rates[2] === null;

  const rateColors = ["#7952a8", "#157a6e", "#b45309"];
  const selectedRates = [performanceChartRate1.checked, true, performanceChartRate3.checked];
  const data = {
    labels: visible.map((row) => formatYearMonth(row.month)),
    datasets: [
      {
        label: "実際の評価額",
        data: visible.map((row) => row.currentValue),
        borderColor: "#2368bd",
        backgroundColor: "#2368bd",
        borderDash: []
      },
      {
        label: "累計入金額",
        data: visible.map((row) => row.totalDeposits),
        borderColor: "#64748b",
        backgroundColor: "#64748b"
      },
      ...rates.map((rate, index) => ({
        label: rateLabels[index],
        data: visible.map((row) => row.estimates[index]),
        borderColor: rateColors[index],
        backgroundColor: rateColors[index],
        borderDash: [6, 4],
        hidden: rate === null || !selectedRates[index]
      }))
    ]
  };
  const options = chartOptions("比較グラフ");
  options.animation = false;
  options.datasets = { line: { spanGaps: false, borderWidth: 2, pointRadius: visible.length === 1 ? 5 : 2 } };
  options.plugins.title.display = false;
  options.plugins.legend.onClick = null;
  options.plugins.legend.labels.filter = (item) => !item.hidden;
  options.scales.x.ticks = { maxTicksLimit: 6, maxRotation: 0 };
  options.scales.y.ticks.maxTicksLimit = 5;

  try {
    performanceChart = new Chart(getElement("performanceChart"), { type: "line", data, options });
  } catch {
    plot.hidden = true;
    performanceChartControls.hidden = true;
    fallback.hidden = false;
  }
}

function renderGrowthHistory() {
  const rows = monthlyPerformance(state.funds, currentYearMonth());
  const rates = ["rate1", "rate2", "rate3"].map((id) => {
    const rate = state[id];
    return getElement(id).value !== "" && Number.isFinite(rate) && rate >= 0 ? rate : null;
  });
  const comparison = compareMonthlyPerformance(rows, rates);
  const lastRecorded = rows.find((row, index) => row.currentValue !== null || row.monthlyDeposits !== null ||
    row.comparisonFlow !== null || (rows[index + 1] && row.totalDeposits !== rows[index + 1].totalDeposits));
  const depositsByMonth = new Map(rows.map((row) => [row.month, row.totalDeposits]));
  const history = comparison.filter((row) => row.month <= lastRecorded?.month)
    .map((row) => ({ ...row, totalDeposits: depositsByMonth.get(row.month) }));
  performanceChartData = { history, rates };
  renderPerformanceChart();
  renderPerformanceComparison(rows, comparison, rates);
  renderMonthlyPerformance(rows);
}

function depositPowerRecords() {
  return Object.values(state.monthlySimulations).sort((first, second) => first.month.localeCompare(second.month));
}

function formatMonthlyAmount(amount, missing = "—") {
  return Number.isFinite(amount) ? `${formatYen(amount)}/月` : missing;
}

function formatArchivedRate(rate, missing = "—") {
  if (!Number.isFinite(rate)) return missing;
  return `${Number.isInteger(rate) ? rate.toFixed(1) : rate}%`;
}

function formatAdditionalDifference(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return "—";
  return `${formatSignedYen(current - previous)}/月`;
}

function depositPowerFundChanges(previous, current) {
  const changes = [];
  const added = current.fundIds.filter((id) => !previous.fundIds.includes(id));
  const removed = previous.fundIds.filter((id) => !current.fundIds.includes(id));
  for (const [label, ids] of [["追加", added], ["除外", removed]]) {
    if (!ids.length) continue;
    const names = ids.map((id) => state.funds.find((fund) => fund.id === id)?.name).filter(Boolean);
    changes.push(`管理対象銘柄の${label} ${ids.length}件${names.length ? `（${names.join("、")}）` : ""}`);
  }
  return changes;
}

function depositPowerChanges(previous, current) {
  if (!previous) return ["初回記録"];
  const changes = [];
  if (previous.targetAmount !== current.targetAmount) {
    const amount = (value) => Number.isFinite(value) ? formatYen(value) : "—";
    changes.push(`目標金額 ${amount(previous.targetAmount)} → ${amount(current.targetAmount)}`);
  }
  if (previous.targetYearMonth !== current.targetYearMonth) {
    changes.push(`目標達成年月 ${formatYearMonth(previous.targetYearMonth) || "—"} → ${formatYearMonth(current.targetYearMonth) || "—"}`);
  }
  if (previous.rates.length !== current.rates.length || previous.rates.some((rate, index) => rate !== current.rates[index])) {
    const rates = (record) => record.rates.map((rate) => formatArchivedRate(rate)).join(" / ");
    changes.push(`想定利回り ${rates(previous)} → ${rates(current)}`);
  }
  if (previous.baseRate !== current.baseRate) {
    changes.push(`基準利回り ${formatArchivedRate(previous.baseRate)} → ${formatArchivedRate(current.baseRate)}`);
  }
  const amountChanged = previous.monthlyContribution !== current.monthlyContribution;
  if (amountChanged) {
    changes.push(`毎月積立額 ${formatMonthlyAmount(previous.monthlyContribution)} → ${formatMonthlyAmount(current.monthlyContribution)}`);
  }
  const plan = compareContributionPlans(previous.futureContributionPlan, current.futureContributionPlan, current.month);
  for (const change of plan.changes) {
    if (amountChanged && change.month === current.month &&
        change.before === previous.monthlyContribution && change.after === current.monthlyContribution) continue;
    changes.push(`積立予定（${formatYearMonth(change.month)}） ${formatMonthlyAmount(change.before)} → ${formatMonthlyAmount(change.after)}`);
  }
  if (plan.hasSameTotalChanges) changes.push("銘柄別の積立予定の内訳を変更（合計は同じ）");

  changes.push(...depositPowerFundChanges(previous, current));
  return changes.length ? changes : ["変更なし"];
}

function recalculateDepositPower(records, conditions) {
  const targetError = targetSettingsError(state);
  return records.map((record) => {
    const months = monthsBetweenYearMonths(record.month, conditions.targetYearMonth);
    let excludedReason = "";
    if (targetError) excludedReason = targetError;
    else if (!(months > 0)) excludedReason = "対象月が目標達成年月以降です。";
    else if (!Number.isFinite(record.currentValue) || record.currentValue < 0) excludedReason = "保存済みの評価額を確認できません。";

    const calculation = { ...record, ...conditions, month: record.month, calculationVersion: MONTHLY_SIMULATION_VERSION };
    return excludedReason ? { ...calculation, results: [], requiredAnnualRate: null, excludedReason }
      : calculateMonthlySimulation(calculation);
  });
}

function renderDepositPowerConditions(conditions, isCurrent) {
  getElement("depositPowerModeNote").textContent = isCurrent
    ? "各月の保存済み評価額を起点に、翌月から現在の積立額を適用したと仮定します。将来の変更予定は、登録された適用年月に反映します。"
    : "各月に保存した目標・利回り・積立予定で比較します。月別履歴で設定の変更内容を確認できます。";
  getElement("depositPowerConditions").hidden = !conditions;
  if (!conditions) return;

  getElement("depositPowerConditionsTitle").textContent = isCurrent
    ? "比較に使う現在の条件"
    : `${formatYearMonth(conditions.month)}の保存条件（最新記録）`;
  const fields = [
    ["目標金額", Number.isFinite(conditions.targetAmount) ? formatYen(conditions.targetAmount) : "—"],
    ["目標達成年月", formatYearMonth(conditions.targetYearMonth) || "—"],
    ["比較の基準利回り", formatArchivedRate(conditions.baseRate)],
    ["想定利回り", conditions.rates.map((rate) => formatArchivedRate(rate)).join(" / ")],
    ["毎月積立額", formatMonthlyAmount(conditions.monthlyContribution)]
  ];
  getElement("depositPowerConditionValues").innerHTML = fields.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
  const months = monthsBetweenYearMonths(conditions.month, conditions.targetYearMonth);
  let amount = conditions.monthlyContribution;
  const contributions = months > 0 ? forecastDeposits(conditions.futureContributionPlan, conditions.month, months) : [];
  const changes = contributions.flatMap((next, index) => {
    if (next === amount) return [];
    amount = next;
    const month = addMonthsToYearMonth(conditions.month, index + 1);
    return [`<li>${formatYearMonth(month)}から ${formatMonthlyAmount(next)}</li>`];
  });
  getElement("depositPowerPlanChanges").hidden = !changes.length;
  getElement("depositPowerNoPlanChanges").hidden = months <= 0 || Boolean(changes.length);
  getElement("depositPowerPlanMonths").innerHTML = changes.join("");
}

function renderDepositPowerChart(records = depositPowerViewRecords) {
  depositPowerChart?.destroy();
  depositPowerChart = undefined;
  if (!records.length) return;

  const rate = depositPowerRate.value === "base" ? null : Number(depositPowerRate.value);
  const points = simulationChartPoints(records, Number(depositPowerRange.value), rate);
  const plot = getElement("depositPowerChartPlot");
  const status = getElement("depositPowerChartStatus");
  const statusText = points.every((point) => point.amount === null)
    ? "この期間には、選択した利回りで比較できる月がありません。"
    : typeof Chart === "undefined" ? "グラフを表示できません。金額は月別履歴で確認できます。" : "";
  plot.hidden = Boolean(statusText);
  status.hidden = !statusText;
  status.textContent = statusText;
  if (statusText) return;

  const options = chartOptions("追加必要積立額の推移");
  options.animation = false;
  options.plugins.title.display = false;
  options.plugins.legend.display = false;
  options.plugins.tooltip.callbacks.label = (context) => formatMonthlyAmount(context.parsed.y);
  options.scales.x.ticks = { maxTicksLimit: 6, maxRotation: 0 };
  options.scales.y.beginAtZero = true;
  options.scales.y.ticks = { callback: (value) => formatMonthlyAmount(value), maxTicksLimit: 5 };
  try {
    depositPowerChart = new Chart(getElement("depositPowerChart"), {
      type: "line",
      data: {
        labels: points.map((point) => formatYearMonth(point.month)),
        datasets: [{
          label: "追加必要積立額",
          data: points.map((point) => point.amount),
          borderColor: "#157a6e",
          backgroundColor: "#157a6e",
          borderWidth: 2,
          pointRadius: 3,
          spanGaps: false
        }]
      },
      options
    });
  } catch {
    plot.hidden = true;
    status.hidden = false;
    status.textContent = "グラフを表示できません。金額は月別履歴で確認できます。";
  }
}

function renderDepositPower(values = calculationValues(), hasData = hasSimulationData()) {
  const currentAdditional = hasData ? requiredAdditionalContribution(values, values.rate2, futureValue(values, values.rate2)) : null;
  getElement("depositPowerCurrentConditions").textContent = hasData
    ? `最新の目標と積立予定で試算（基準利回り ${formatArchivedRate(values.rate2)}）`
    : "目標設定と保有銘柄が揃うと、現在の試算を表示できます。";
  getElement("depositPowerCurrent").innerHTML = summaryMarkup([
    ["現在の毎月積立額", formatMonthlyAmount(values.monthlyContribution)],
    ["現在必要な追加積立額", formatMonthlyAmount(currentAdditional, hasData ? "算出不可" : "—")],
    ["現在の必要利回り", formatArchivedRate(hasData ? requiredAnnualRate(values) : null, hasData ? "算出不可" : "—")]
  ]);

  const archived = depositPowerRecords();
  const isCurrent = depositPowerMode.value === "current";
  const currentMonth = currentYearMonth();
  const conditions = isCurrent ? {
    month: currentMonth,
    targetHistoryId: null,
    targetAmount: values.targetAmount,
    targetYearMonth: values.targetYearMonth,
    monthlyContribution: values.monthlyContribution,
    rates: [values.rate1, values.rate2, values.rate3],
    baseRate: values.rate2,
    futureContributionPlan: currentContributionPlan(state.funds, currentMonth, archived[0]?.month ?? currentMonth)
  } : archived.at(-1);
  renderDepositPowerConditions(conditions, isCurrent);
  const referenceFunds = isCurrent
    ? state.funds.filter((fund) => !fund.startMonth || canValue(fund, currentMonth)).map((fund) => fund.id)
    : archived[0]?.fundIds ?? [];
  getElement("depositPowerAssetWarning").hidden = !archived.some((record) =>
    record.fundIds.length !== referenceFunds.length || record.fundIds.some((id) => !referenceFunds.includes(id)));

  depositPowerViewRecords = isCurrent ? recalculateDepositPower(archived, conditions) : archived;
  const records = depositPowerViewRecords;
  const latest = records.at(-1);
  getElement("depositPowerSavedTitle").textContent = isCurrent ? "現在の条件で再計算した月次記録" : "保存済みの月次記録";
  getElement("depositPowerEmpty").hidden = Boolean(latest);
  getElement("depositPowerSaved").hidden = !latest;
  getElement("depositPowerHistory").hidden = !latest;
  if (!latest) {
    renderDepositPowerChart(records);
    return;
  }

  const latestAdditional = simulationAdditionalAmount(latest);
  const baseRateLabel = isCurrent ? "現在の基準利回り" : "当時の基準利回り";
  getElement("depositPowerSavedPeriod").textContent =
    `最新記録 ${formatYearMonth(latest.month)}（${baseRateLabel} ${formatArchivedRate(latest.baseRate)}）／ 記録開始 ${formatYearMonth(records[0].month)}`;
  getElement("depositPowerSavedSummary").innerHTML = summaryMarkup([
    ["最新の月次記録の追加必要額", formatMonthlyAmount(latestAdditional, latest.excludedReason ? "比較対象外" : "未記録")],
    ["前回記録との差額", formatAdditionalDifference(latestAdditional, simulationAdditionalAmount(records.at(-2)))],
    ["記録開始時との差額", formatAdditionalDifference(latestAdditional, simulationAdditionalAmount(records[0]))]
  ]);
  getElement("depositPowerAmountColumn").textContent = isCurrent ? "現在の毎月積立額" : "当時の毎月積立額";
  getElement("depositPowerBaseRateColumn").textContent = baseRateLabel;
  getElement("depositPowerChangesColumn").textContent = isCurrent ? "残り期間・比較上の注意" : "設定変更内容";
  getElement("depositPowerTableNote").textContent = isCurrent
    ? "各月の残り期間は、その月から現在の目標達成年月までの月数です。"
    : "追加必要額の差には、運用実績に加えて目標や積立予定などの設定変更も影響します。";
  renderPerformanceRows("depositPower", records.map((record, index) => {
    const previous = records[index - 1];
    const additional = simulationAdditionalAmount(record);
    const details = isCurrent
      ? [record.excludedReason || `残り ${record.remainingMonths}か月`, ...(previous ? depositPowerFundChanges(previous, record) : [])]
      : depositPowerChanges(previous, record);
    return [
      formatYearMonth(record.month),
      formatMonthlyAmount(record.monthlyContribution),
      formatArchivedRate(record.baseRate),
      formatMonthlyAmount(additional, record.excludedReason ? "比較対象外" : "未記録"),
      formatAdditionalDifference(additional, simulationAdditionalAmount(previous)),
      formatArchivedRate(record.requiredAnnualRate, record.excludedReason ? "比較対象外" : "算出不可"),
      details.map(escapeHtml).join("<br>")
    ];
  }).reverse());

  const selection = depositPowerRate.value;
  const rates = simulationComparableRates(records);
  depositPowerRate.replaceChildren(new Option(baseRateLabel, "base"),
    ...rates.map((rate) => new Option(`年利 ${formatArchivedRate(rate)}`, String(rate))));
  depositPowerRate.value = rates.some((rate) => String(rate) === selection) ? selection : "base";
  depositPowerRate.disabled = !rates.length;
  renderDepositPowerChart(records);
}

function activateGrowthTab(tab) {
  const activePanel = getElement(tab.getAttribute("aria-controls"));
  for (const button of growthTabs) {
    button.setAttribute("aria-selected", String(button === tab));
    button.tabIndex = button === tab ? 0 : -1;
  }
  for (const panel of growthTabPanels) panel.hidden = panel !== activePanel;

  if (activePanel === growthPerformancePanel) renderGrowthHistory();
  if (activePanel === growthDepositPanel) renderDepositPower();
  if (activePanel.id === "growthForecastPanel") {
    requestAnimationFrame(() => {
      if (!growthTab.classList.contains("is-active") || activePanel.hidden || forecastContent.hidden) return;
      lineChart?.resize();
      achievementChart?.resize();
    });
  }
}

function activateTab(tabId) {
  const targetPanel = document.getElementById(tabId);
  if (!targetPanel) return;

  tabButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tab === tabId);
    button.setAttribute("aria-selected", String(button.dataset.tab === tabId));
  });
  tabPanels.forEach((panel) => {
    panel.classList.toggle("is-active", panel.id === tabId);
  });

  if (tabId === "growthTab") activateGrowthTab(growthTabs[0]);
  if (tabId === "checkTab") increaseScenarioChart?.resize();
}

growthTabNav.addEventListener("click", (event) => {
  const tab = event.target.closest(".growth-tab-button");
  if (tab) activateGrowthTab(tab);
});

growthTabNav.addEventListener("keydown", (event) => {
  const index = growthTabs.indexOf(event.target);
  if (index < 0) return;
  let next;
  switch (event.key) {
    case "ArrowRight": next = (index + 1) % growthTabs.length; break;
    case "ArrowLeft": next = (index + growthTabs.length - 1) % growthTabs.length; break;
    case "Home": next = 0; break;
    case "End": next = growthTabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  activateGrowthTab(growthTabs[next]);
  growthTabs[next].focus();
});

monthlyPerformanceRange.value = "recent";
monthlyPerformanceRange.addEventListener("change", () => renderMonthlyPerformance());
performanceChartRange.value = "12";
performanceChartRate1.checked = false;
performanceChartRate3.checked = false;
performanceChartControls.addEventListener("change", () => renderPerformanceChart());
depositPowerRange.value = "12";
depositPowerMode.value = "archived";
depositPowerMode.addEventListener("change", () => renderDepositPower());
depositPowerRange.addEventListener("change", () => renderDepositPowerChart());
depositPowerRate.addEventListener("change", () => renderDepositPowerChart());

async function saveTargetInputs() {
  const settings = readTargetInputs();
  const error = targetSettingsError(settings);
  if (error) {
    render();
    errorMessage.textContent = error;
    return;
  }
  try {
    await updateState((next) => Object.assign(next, settings));
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
}

async function saveIncreaseScenarioInputs() {
  try {
    await updateState((next) => {
      next.increaseScenarios = increaseScenarioFields.map((id) => normalizeNumber(getElement(id).value));
    });
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
}

targetFields.forEach((id) => getElement(id).addEventListener("change", saveTargetInputs));
getElement("targetYearMonth").addEventListener("input", (event) => {
  renderTargetPeriodSummary({ targetMonths: monthsBetweenYearMonths(currentYearMonth(), event.target.value) });
});
increaseScenarioFields.forEach((id) => getElement(id).addEventListener("input", saveIncreaseScenarioInputs));

if (tabNav) {
  tabNav.addEventListener("click", (event) => {
    const button = event.target.closest(".tab-button[data-tab]");
    if (!button || !tabNav.contains(button)) return;
    event.preventDefault();
    activateTab(button.dataset.tab);
  });
}

document.querySelectorAll("[data-go-tab]").forEach((button) => {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    activateTab(button.dataset.goTab);
  });
});

if (scenarioChartDetails) {
  scenarioChartDetails.addEventListener("toggle", () => {
    if (increaseScenarioChart) increaseScenarioChart.resize();
  });
}

resetButton.addEventListener("click", async () => {
  if (!confirm("目標設定、保有銘柄、積立予定、更新履歴を初期化しますか？")) return;
  try {
    await updateState((next) => Object.assign(next, cloneData(defaults), { monthlySimulations: {} }));
    writeTargetInputs();
    writeIncreaseScenarioInputs();
    resetFundForm();
    renderHoldings();
    render();
  } catch (error) {
    errorMessage.textContent = error.message;
  }
});

targetForm.addEventListener("submit", (event) => {
  event.preventDefault();
  saveTargetInputs();
});

loadState().catch((error) => {
  storageLoadError = error;
  errorMessage.textContent = error.message;
});
render();
activateTab("checkTab");

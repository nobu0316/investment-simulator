const InvestmentBackup = (() => {
  const format = "investment-simulator-backup";
  const schemaVersion = 4;
  const blockedKeys = new Set(["__proto__", "constructor", "prototype"]);
  const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const string = (value) => typeof value === "string";
  const id = (value) => string(value) && value.trim() !== "";
  const number = Number.isFinite;
  const nonNegative = (value) => number(value) && value >= 0;
  const month = (value) => string(value) && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const nullable = (check) => (value) => value === null || check(value);
  const three = (check) => (value) => Array.isArray(value) && value.length === 3 && value.every(check);

  function date(value) {
    if (!string(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return number(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }

  function timestamp(value) {
    return string(value) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
      date(value.slice(0, 10)) && number(Date.parse(value));
  }

  function expect(condition, path) {
    if (!condition) throw new Error(`バックアップの項目が不足しているか、値が正しくありません（${path}）。`);
  }

  function fields(value, path, checks) {
    expect(object(value), path);
    for (const [key, check] of Object.entries(checks)) {
      expect(Object.hasOwn(value, key) && check(value[key]), `${path}.${key}`);
    }
  }

  function unique(values, path) {
    expect(new Set(values).size === values.length, path);
  }

  function validateSchedule(schedule, path, hasDates) {
    expect(Array.isArray(schedule), path);
    for (const [index, change] of schedule.entries()) {
      fields(change, `${path}[${index}]`, { month, amount: nonNegative,
        ...(hasDates ? { updatedAt: nullable(timestamp) } : {}) });
    }
  }

  function validateFund(fund, path, version) {
    fields(fund, path, { id, name: string, accountType: string, memo: string, startMonth: nullable(month),
      baseline: nullable(object), records: object });
    validateSchedule(fund.schedule, `${path}.schedule`, true);
    validateSchedule(fund.scheduleHistory, `${path}.scheduleHistory`, true);
    if (fund.baseline) {
      fields(fund.baseline, `${path}.baseline`, { throughMonth: nullable(month), currentValue: nonNegative, investedAmount: number });
      if (Object.hasOwn(fund.baseline, "updatedAt")) expect(timestamp(fund.baseline.updatedAt), `${path}.baseline.updatedAt`);
    }
    if (fund.startMonth === null) {
      expect(fund.baseline?.throughMonth === null && nonNegative(fund.baseline.legacyMonthlyAmount) &&
        !fund.schedule.length && !fund.scheduleHistory.length && !Object.keys(fund.records).length, path);
    } else {
      expect(!fund.baseline || (fund.baseline.throughMonth !== null && fund.baseline.throughMonth < fund.startMonth), `${path}.baseline`);
      const months = fund.schedule.map((change) => change.month);
      expect(months[0] === fund.startMonth && months.every((value, index) => index === 0 || months[index - 1] < value), `${path}.schedule`);
      expect(fund.scheduleHistory.every((change) => change.month >= fund.startMonth), `${path}.scheduleHistory`);
    }
    for (const [key, record] of Object.entries(fund.records)) {
      const rowPath = `${path}.records.${key}`;
      fields(record, rowPath, {
        month, updatedAt: timestamp, regularAmount: nullable(number), extraAmount: nullable(number),
        currentValue: nullable(nonNegative), investedAmount: number, profit: nullable(number), profitRate: nullable(number)
      });
      expect(key === record.month && key >= (fund.baseline?.throughMonth ?? fund.startMonth), rowPath);
    }
    if (Object.hasOwn(fund, "contributionCorrections")) {
      expect(version >= 4 && Array.isArray(fund.contributionCorrections), `${path}.contributionCorrections`);
      for (const [index, correction] of fund.contributionCorrections.entries()) {
        const correctionPath = `${path}.contributionCorrections[${index}]`;
        fields(correction, correctionPath, {
          fundId: id, month, updatedAt: timestamp, before: number,
          after: (value) => Number.isSafeInteger(value) && value >= 0, difference: number
        });
        expect(fund.startMonth && correction.fundId === fund.id &&
          correction.month >= (fund.baseline?.throughMonth ?? fund.startMonth) &&
          correction.difference === correction.after - correction.before, correctionPath);
      }
    }
  }

  function validateSimulations(simulations, historyIds) {
    expect(object(simulations), "monthlySimulations");
    for (const [key, record] of Object.entries(simulations)) {
      const path = `monthlySimulations.${key}`;
      fields(record, path, {
        month, valuationConfirmedOn: date, recordedAt: timestamp, targetHistoryId: nullable(id),
        calculationVersion: (value) => value === 1, currentValue: nonNegative, totalDeposits: number,
        monthlyContribution: nonNegative, targetAmount: nullable(number), targetYearMonth: nullable(month),
        remainingMonths: nullable((value) => Number.isInteger(value) && value >= 0), rates: three(nullable(number)),
        baseRate: nullable(number), requiredAnnualRate: nullable(nonNegative),
        fundIds: (values) => Array.isArray(values) && values.length > 0 && values.every(id),
        futureContributionPlan: Array.isArray, results: three(object)
      });
      expect(key === record.month && record.baseRate === record.rates[1], path);
      expect(record.targetHistoryId === null || historyIds.has(record.targetHistoryId), `${path}.targetHistoryId`);
      unique(record.fundIds, `${path}.fundIds`);
      const planIds = [];
      for (const [index, plan] of record.futureContributionPlan.entries()) {
        const planPath = `${path}.futureContributionPlan[${index}]`;
        fields(plan, planPath, { id, startMonth: month });
        validateSchedule(plan.schedule, `${planPath}.schedule`, false);
        const months = plan.schedule.map((change) => change.month);
        expect(months[0] === record.month && months.every((value, index) => index === 0 || months[index - 1] < value), planPath);
        planIds.push(plan.id);
      }
      unique(planIds, `${path}.futureContributionPlan`);
      for (const [index, result] of record.results.entries()) {
        fields(result, `${path}.results[${index}]`, {
          rate: nullable(number), forecastValue: nullable(number), targetDifference: nullable(number),
          requiredMonthly: nullable(nonNegative), additionalMonthly: nullable(nonNegative), targetRatio: nullable(number)
        });
        expect(result.rate === record.rates[index], `${path}.results[${index}].rate`);
      }
    }
  }

  function validateModern(data, version, hasEnvelope) {
    fields(data, "data", {
      targetAmount: number, targetYearMonth: (value) => value === "" || month(value),
      rate1: number, rate2: number, rate3: number, increaseScenarios: three(number), funds: Array.isArray
    });
    for (const [index, fund] of data.funds.entries()) validateFund(fund, `funds[${index}]`, version);
    unique(data.funds.map((fund) => fund.id), "funds.id");

    if (version < 3) {
      expect(!Object.hasOwn(data, "targetHistory") && !Object.hasOwn(data, "monthlySimulations"), "schemaVersion");
      return;
    }
    expect(Array.isArray(data.targetHistory), "targetHistory");
    const ids = new Set();
    for (const [index, record] of data.targetHistory.entries()) {
      const path = `targetHistory[${index}]`;
      fields(record, path, { id, savedAt: timestamp, effectiveMonth: month, targetAmount: (value) => number(value) && value > 0,
        targetYearMonth: month, rates: three(nonNegative), baseRate: nonNegative });
      expect(!ids.has(record.id) && record.baseRate === record.rates[1], path);
      ids.add(record.id);
    }
    if (hasEnvelope || Object.hasOwn(data, "monthlySimulations")) validateSimulations(data.monthlySimulations, ids);
  }

  function validateLegacy(data) {
    const legacyNumber = (value) => number(value) || (string(value) && value.trim() !== "" && number(Number(value)));
    const legacyNonNegative = (value) => legacyNumber(value) && Number(value) >= 0;
    expect(legacyNumber(data.targetAmount), "targetAmount");
    for (const key of ["targetYears", "rate1", "rate2", "rate3"]) {
      if (Object.hasOwn(data, key)) expect(legacyNumber(data[key]), key);
    }
    if (Object.hasOwn(data, "targetYearMonth")) expect(data.targetYearMonth === "" || month(data.targetYearMonth), "targetYearMonth");
    if (Object.hasOwn(data, "increaseScenarios")) {
      expect(Array.isArray(data.increaseScenarios) && data.increaseScenarios.length <= 3 &&
        data.increaseScenarios.every(legacyNumber), "increaseScenarios");
    }
    expect(!Object.hasOwn(data, "targetHistory") && !Object.hasOwn(data, "monthlySimulations"), "schemaVersion");
    if (Object.hasOwn(data, "funds")) {
      expect(Array.isArray(data.funds), "funds");
      for (const [index, fund] of data.funds.entries()) {
        const path = `funds[${index}]`;
        fields(fund, path, { currentValue: legacyNonNegative, investedAmount: legacyNumber, monthlyContribution: legacyNonNegative });
        for (const key of ["id", "name", "accountType", "memo"]) {
          if (Object.hasOwn(fund, key)) expect(fund[key] === null || string(fund[key]) ||
            (key === "id" && number(fund[key])), `${path}.${key}`);
        }
      }
    } else {
      fields(data, "data", { currentValue: legacyNonNegative, totalDeposits: legacyNumber, monthlyContribution: legacyNonNegative });
    }
  }

  function decode(text) {
    let root;
    try {
      root = JSON.parse(text.replace(/^\uFEFF/, ""), (key, value) => {
        if (blockedKeys.has(key)) throw new Error();
        return value;
      });
    } catch {
      throw new Error("バックアップとして読み込めるJSONファイルを選択してください。");
    }
    expect(object(root), "data");
    const hasEnvelope = ["format", "schemaVersion", "data"].some((key) => Object.hasOwn(root, key));
    let data = root;
    let version;
    let exportedAt = null;
    if (hasEnvelope) {
      if (root.format !== format || ![1, 2, 3, schemaVersion].includes(root.schemaVersion)) {
        throw new Error("このバックアップ形式またはデータ構造バージョンには対応していません。");
      }
      expect(timestamp(root.exportedAt), "exportedAt");
      expect(object(root.data), "data");
      ({ data, schemaVersion: version, exportedAt } = root);
    } else if (Array.isArray(root.funds) && root.funds.some((fund) => object(fund) && Object.hasOwn(fund, "contributionCorrections"))) {
      version = schemaVersion;
    } else if (Object.hasOwn(root, "targetHistory") || Object.hasOwn(root, "monthlySimulations")) {
      version = 3;
    } else if (Array.isArray(root.funds) && (root.funds.some((fund) => object(fund) && Object.hasOwn(fund, "schedule")) ||
        (!root.funds.length && Array.isArray(root.increaseScenarios) && Object.hasOwn(root, "targetYearMonth")))) {
      version = 2;
    } else {
      version = 1;
    }
    if (version === 1) validateLegacy(data);
    else validateModern(data, version, hasEnvelope);
    return { data, version, exportedAt };
  }

  function encode(data, now = new Date()) {
    const exportedAt = now.toISOString();
    const two = (value) => String(value).padStart(2, "0");
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}`;
    return {
      filename: `investment-backup_${stamp}.json`,
      text: JSON.stringify({ format, schemaVersion, exportedAt, data }, null, 2)
    };
  }

  function monthlyPeriod(data) {
    const months = [
      ...data.funds.flatMap((fund) => Object.keys(fund.records)),
      ...Object.keys(data.monthlySimulations)
    ].sort();
    return [months[0] ?? null, months.at(-1) ?? null];
  }

  return { schemaVersion, decode, encode, monthlyPeriod, validateCurrent: (data) => validateModern(data, schemaVersion, true) };
})();

if (typeof module !== "undefined") module.exports = InvestmentBackup;

function initializeBackupControls() {
  const fileInput = getElement("backupFile");
  const preview = getElement("backupPreview");
  const restore = getElement("backupRestore");
  let prepared = null;
  let selection = 0;
  let restoring = false;

  getElement("backupExport").addEventListener("click", () => {
    try {
      if (storageLoadError) throw storageLoadError;
      checkSavedState();
      const { filename, text } = InvestmentBackup.encode(state);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      feedback("backupStatus", "バックアップのダウンロードを開始しました。");
    } catch (error) {
      feedback("backupStatus", error.message, true);
    }
  });

  fileInput.addEventListener("change", async () => {
    const request = ++selection;
    prepared = null;
    preview.hidden = true;
    restore.disabled = true;
    feedback("backupStatus");
    const file = fileInput.files[0];
    if (!file) return;

    try {
      const imported = InvestmentBackup.decode(await file.text());
      if (request !== selection) return;
      const data = migrateBackupData(imported.data, imported.version);
      InvestmentBackup.validateCurrent(data);
      const [first, last] = InvestmentBackup.monthlyPeriod(data);
      getElement("backupFundCount").textContent = `${data.funds.length}件`;
      getElement("backupRecordPeriod").textContent = !first ? "月次記録なし" :
        first === last ? formatYearMonth(first) : `${formatYearMonth(first)}〜${formatYearMonth(last)}`;
      getElement("backupTimestamp").textContent = imported.exportedAt
        ? new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" }).format(new Date(imported.exportedAt))
        : "記録なし";
      const version = InvestmentBackup.schemaVersion;
      getElement("backupVersion").textContent = imported.version === version
        ? String(version) : `${imported.version}（復元時に${version}へ移行）`;
      prepared = data;
      preview.hidden = false;
      restore.disabled = false;
    } catch (error) {
      if (request === selection) feedback("backupStatus", error.message, true);
    }
  });

  restore.addEventListener("click", async () => {
    if (!prepared || restoring || !confirm("現在の保存データを、選択したバックアップで置き換えますか？")) return;
    restoring = true;
    fileInput.disabled = true;
    restore.disabled = true;
    try {
      await commitState(() => cloneData(prepared), { restoring: true });
    } catch (error) {
      feedback("backupStatus", error.message, true);
      restore.disabled = false;
      return;
    } finally {
      restoring = false;
      fileInput.disabled = false;
    }

    prepared = null;
    fileInput.value = "";
    preview.hidden = true;
    feedback("backupStatus", "バックアップからデータを復元しました。");
    writeTargetInputs();
    writeIncreaseScenarioInputs();
    resetFundForm();
    renderMonthly();
    renderHoldings();
    render();
  });
}

if (typeof document !== "undefined") initializeBackupControls();

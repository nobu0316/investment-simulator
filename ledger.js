const InvestmentLedger = (() => {
  function regularAmount(fund, month) {
    return fund.schedule.reduce((amount, change) => change.month <= month ? change.amount : amount, 0);
  }

  function scheduledChange(fund, month, amount, updatedAt) {
    if (month < fund.startMonth || (fund.baseline && month <= fund.baseline.throughMonth)) {
      throw new Error("積立額の適用年月は積立開始月以降を指定してください。");
    }
    const change = { month, amount, updatedAt };
    fund.schedule = [...fund.schedule.filter((entry) => entry.month !== month), change]
      .sort((first, second) => first.month.localeCompare(second.month));
    fund.scheduleHistory.push(change);
  }

  function createFund({ id, name, accountType, memo }, startMonth, amount, updatedAt, baseline = null) {
    const fund = { id, name, accountType, memo, startMonth, baseline, schedule: [], scheduleHistory: [], records: {} };
    if (startMonth) scheduledChange(fund, startMonth, amount, updatedAt);
    return fund;
  }

  function importLegacyFunds(saved) {
    const legacyFunds = Array.isArray(saved.funds) ? saved.funds : (
      ["currentValue", "totalDeposits", "monthlyContribution"].some((key) => key in saved)
        ? [{
          id: "migrated-total", name: "合計入力", accountType: "その他", memo: "以前の入力値から作成",
          currentValue: saved.currentValue, investedAmount: saved.totalDeposits,
          monthlyContribution: saved.monthlyContribution
        }]
        : []
    );
    const usedIds = new Set();
    const amount = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
    return legacyFunds.map((item, index) => {
      let id = String(item.id || `legacy-${index}`);
      while (usedIds.has(id)) id += "-legacy";
      usedIds.add(id);
      return createFund({
        id, name: item.name || "名称未設定", accountType: item.accountType || "その他", memo: item.memo || ""
      }, null, 0, null, {
        throughMonth: null,
        currentValue: amount(item.currentValue),
        investedAmount: amount(item.investedAmount),
        legacyMonthlyAmount: amount(item.monthlyContribution)
      });
    });
  }

  function confirmBaseline(fund, throughMonth, updatedAt) {
    if (!fund.baseline || fund.startMonth) throw new Error("初期実績は確認済みです。");
    const { legacyMonthlyAmount, ...baseline } = fund.baseline;
    fund.baseline = { ...baseline, throughMonth, updatedAt };
    fund.startMonth = addMonth(throughMonth);
    scheduledChange(fund, fund.startMonth, legacyMonthlyAmount, updatedAt);
  }

  function profitFrom(currentValue, investedAmount) {
    const profit = currentValue === null ? null : currentValue - investedAmount;
    return {
      profit,
      profitRate: profit === null || investedAmount === 0 ? null : profit / investedAmount * 100
    };
  }

  function contributionBalances(fund) {
    const adjustments = new Map();
    for (const { month, difference } of fund.contributionCorrections ?? []) {
      adjustments.set(month, (adjustments.get(month) ?? 0) + difference);
    }
    const months = [...new Set([...Object.keys(fund.records), ...adjustments.keys()])].sort();
    let investedAmount = fund.baseline?.investedAmount ?? 0;
    return new Map(months.map((month) => {
      const record = fund.records[month];
      investedAmount += (record?.regularAmount ?? 0) + (record?.extraAmount ?? 0) + (adjustments.get(month) ?? 0);
      return [month, investedAmount];
    }));
  }

  function contributionBalanceThrough(fund, throughMonth) {
    let investedAmount = fund.baseline?.investedAmount ?? 0;
    for (const [month, balance] of contributionBalances(fund)) {
      if (throughMonth && month > throughMonth) break;
      investedAmount = balance;
    }
    return investedAmount;
  }

  function refreshRecords(fund, fromMonth) {
    for (const [month, investedAmount] of contributionBalances(fund)) {
      const record = fund.records[month];
      if (!record || (fromMonth && month < fromMonth)) continue;
      Object.assign(record, { investedAmount, ...profitFrom(record.currentValue, investedAmount) });
    }
  }

  function correctContributionBalance(fund, month, after, updatedAt) {
    if (!canValue(fund, month)) throw new Error("積立開始月または初期実績の反映済み年月以降を指定してください。");
    if (!Number.isSafeInteger(after) || after < 0) throw new Error("累計入金額は0円以上の整数で入力してください。");
    const before = contributionBalanceThrough(fund, month);
    const difference = after - before;
    if (difference === 0) return null;

    const correction = { fundId: fund.id, month, updatedAt, before, after, difference };
    (fund.contributionCorrections ??= []).push(correction);
    refreshRecords(fund, month);
    return correction;
  }

  function fundBalance(fund) {
    let currentValue = fund.baseline?.currentValue ?? null;
    let valuationMonth = fund.baseline?.throughMonth ?? null;
    const investedAmount = contributionBalanceThrough(fund);
    let depositMonth = null;
    for (const month of Object.keys(fund.records).sort()) {
      const record = fund.records[month];
      if (record.regularAmount !== null || record.extraAmount !== null) depositMonth = month;
      if (record.currentValue !== null) {
        currentValue = record.currentValue;
        valuationMonth = month;
      }
    }
    return { currentValue, valuationMonth, investedAmount, depositMonth, ...profitFrom(currentValue, investedAmount) };
  }

  function addMonth(month) {
    const year = Number(month.slice(0, 4));
    const monthNumber = Number(month.slice(5));
    return monthNumber === 12
      ? `${String(year + 1).padStart(4, "0")}-01`
      : `${month.slice(0, 4)}-${String(monthNumber + 1).padStart(2, "0")}`;
  }

  function monthlyPerformance(funds, throughMonth) {
    const tracked = funds.filter((fund) => fund.startMonth).map((fund) => ({
      fund,
      firstMonth: fund.baseline?.throughMonth ?? fund.startMonth,
      investedAmount: fund.baseline?.investedAmount ?? 0,
      balances: contributionBalances(fund)
    }));
    const firstMonth = tracked.flatMap(({ fund, balances }) => [fund.baseline?.throughMonth, ...balances.keys()])
      .filter((month) => month && month <= throughMonth).sort()[0];
    if (!firstMonth) return [];

    const rows = [];
    let previousValue = null;
    for (let month = firstMonth; month <= throughMonth; month = addMonth(month)) {
      let currentValue = 0;
      let monthlyDeposits = 0;
      let totalDeposits = 0;
      let openingValue = 0;
      let hasDeposit = false;
      let missingDeposit = false;

      for (const position of tracked) {
        if (month < position.firstMonth) continue;
        const { fund } = position;
        const record = fund.records[month];
        const hasRecordedDeposit = record?.regularAmount != null || record?.extraAmount != null;
        const isOpeningMonth = fund.baseline?.throughMonth === month;

        currentValue = currentValue === null || record?.currentValue == null ? null : currentValue + record.currentValue;
        monthlyDeposits += (record?.regularAmount ?? 0) + (record?.extraAmount ?? 0);
        hasDeposit ||= hasRecordedDeposit;
        missingDeposit ||= !isOpeningMonth && !hasRecordedDeposit;
        position.investedAmount = position.balances.get(month) ?? position.investedAmount;
        totalDeposits += position.investedAmount;

        if (isOpeningMonth) {
          // An opening balance joins the portfolio without an investment gain.
          openingValue = openingValue === null || fund.baseline.currentValue == null
            ? null : openingValue + fund.baseline.currentValue;
        }
      }

      const valueChange = currentValue === null || previousValue === null ? null : currentValue - previousValue;
      const comparisonFlow = missingDeposit || openingValue === null ? null : monthlyDeposits + openingValue;
      const investmentChange = valueChange === null || comparisonFlow === null ? null : valueChange - comparisonFlow;
      rows.push({
        month, currentValue, monthlyDeposits: hasDeposit ? monthlyDeposits : null, totalDeposits,
        valueChange, investmentChange, comparisonFlow
      });
      previousValue = currentValue;
      if (month === throughMonth) break;
    }
    return rows.reverse();
  }

  function canValue(fund, month) {
    return Boolean(month && fund.startMonth && month >= (fund.baseline?.throughMonth ?? fund.startMonth));
  }

  function firstActualMonth(fund) {
    if (!fund.startMonth) return null;
    return fund.baseline ? addMonth(fund.baseline.throughMonth) : fund.startMonth;
  }

  function pendingDeposits(fund, throughMonth) {
    const deposits = [];
    const firstMonth = firstActualMonth(fund);
    if (!firstMonth || throughMonth < firstMonth) return deposits;
    for (let month = firstMonth; month <= throughMonth; month = addMonth(month)) {
      if (!fund.records[month]) deposits.push({ month, amount: regularAmount(fund, month) });
      if (month === throughMonth) break;
    }
    return deposits;
  }

  function recordValuation(fund, month, currentValue, updatedAt) {
    if (!canValue(fund, month)) throw new Error("この年月の評価額は登録できません。");
    for (const deposit of pendingDeposits(fund, month)) {
      fund.records[deposit.month] = {
        month: deposit.month,
        updatedAt,
        regularAmount: deposit.amount,
        extraAmount: 0,
        currentValue: null
      };
    }
    fund.records[month] = {
      regularAmount: null,
      extraAmount: null,
      ...fund.records[month],
      month,
      currentValue,
      updatedAt
    };
    refreshRecords(fund);
  }

  function recordDeposit(fund, month, regularAmount, extraAmount, updatedAt) {
    const firstMonth = firstActualMonth(fund);
    if (!firstMonth || month < firstMonth) {
      throw new Error("初期実績がある場合は反映済み年月の翌月以降、その他は積立開始月以降を指定してください。");
    }
    fund.records[month] = {
      currentValue: null,
      ...fund.records[month],
      month,
      regularAmount,
      extraAmount,
      updatedAt
    };
    refreshRecords(fund);
  }

  function forecastDeposits(funds, currentMonth, months) {
    const changes = new Map();
    let total = 0;
    for (const fund of funds) {
      const schedule = fund.startMonth ? fund.schedule : [{ month: currentMonth, amount: fund.baseline.legacyMonthlyAmount }];
      let previous = 0;
      for (const change of schedule) {
        const difference = change.amount - previous;
        if (change.month <= currentMonth) {
          total += difference;
        } else {
          changes.set(change.month, (changes.get(change.month) ?? 0) + difference);
        }
        previous = change.amount;
      }
    }
    let month = currentMonth;
    return Array.from({ length: months }, () => {
      month = addMonth(month);
      total += changes.get(month) ?? 0;
      return total;
    });
  }

  function currentContributionPlan(funds, currentMonth, firstMonth) {
    return funds.map((fund) => ({
      id: fund.id,
      startMonth: firstMonth,
      schedule: [
        {
          month: firstMonth,
          amount: fund.startMonth ? regularAmount(fund, currentMonth) : fund.baseline.legacyMonthlyAmount
        },
        ...fund.schedule.filter((change) => change.month > currentMonth).map(({ month, amount }) => ({ month, amount }))
      ]
    }));
  }

  function projectBalances(initialValue, deposits, multiplier, monthlyExtra = 0) {
    const series = [initialValue];
    let balance = initialValue;
    for (const deposit of deposits) {
      balance = balance === null || deposit === null ? null : balance * multiplier + deposit + monthlyExtra;
      series.push(balance);
    }
    return series;
  }

  function project(initialValue, deposits, annualRate, monthlyExtra = 0) {
    return projectBalances(initialValue, deposits, 1 + annualRate / 1200, monthlyExtra);
  }

  function compareMonthlyPerformance(rows, annualRates) {
    const startIndex = rows.findLastIndex((row) => row.currentValue !== null);
    if (startIndex < 0) return [];

    const months = rows.slice(0, startIndex + 1).reverse();
    const flows = months.slice(1).map((row) => row.comparisonFlow);
    const projections = annualRates.map((rate) => {
      if (!Number.isFinite(rate) || rate < 0) return null;
      const multiplier = (1 + rate / 100) ** (1 / 12);
      return projectBalances(months[0].currentValue, flows, multiplier);
    });

    return months.map(({ month, currentValue }, index) => ({
      month,
      currentValue,
      estimates: projections.map((series) => Number.isFinite(series?.[index]) ? series[index] : null)
    }));
  }

  function simulationAdditionalAmount(record, rate = record?.baseRate) {
    if (!Number.isFinite(rate)) return null;
    return record?.results?.find((result) => result.rate === rate && Number.isFinite(result.additionalMonthly))
      ?.additionalMonthly ?? null;
  }

  function simulationComparableRates(records) {
    const counts = new Map();
    for (const record of records) {
      const rates = new Set((record.results ?? []).filter((result) =>
        Number.isFinite(result.rate) && Number.isFinite(result.additionalMonthly)).map((result) => result.rate));
      for (const rate of rates) counts.set(rate, (counts.get(rate) ?? 0) + 1);
    }
    return [...counts].filter(([, count]) => count >= 2).map(([rate]) => rate).sort((a, b) => a - b);
  }

  function simulationChartPoints(records, limit, fixedRate) {
    if (!records.length) return [];
    const byMonth = new Map(records.map((record) => [record.month, record]));
    const end = records.at(-1).month;
    const points = [];
    for (let month = records[0].month; month <= end; month = addMonth(month)) {
      const record = byMonth.get(month);
      points.push({ month, amount: simulationAdditionalAmount(record, fixedRate ?? record?.baseRate) });
      if (month === end) break;
    }
    return limit ? points.slice(-limit) : points;
  }

  function compareContributionPlans(previous, current, fromMonth) {
    const beforeByFund = new Map(previous.map((fund) => [fund.id, fund]));
    const afterByFund = new Map(current.map((fund) => [fund.id, fund]));
    const ids = new Set([...beforeByFund.keys(), ...afterByFund.keys()]);
    const months = new Set([fromMonth]);
    for (const fund of [...previous, ...current]) {
      for (const change of fund.schedule) {
        if (change.month >= fromMonth) months.add(change.month);
      }
    }

    const changes = [];
    let hasSameTotalChanges = false;
    let lastDifference = null;
    for (const month of [...months].sort()) {
      let before = 0;
      let after = 0;
      let hasFundChange = false;
      for (const id of ids) {
        const oldFund = beforeByFund.get(id);
        const newFund = afterByFund.get(id);
        const oldAmount = oldFund ? regularAmount(oldFund, month) : 0;
        const newAmount = newFund ? regularAmount(newFund, month) : 0;
        before += oldAmount;
        after += newAmount;
        hasFundChange ||= oldAmount !== newAmount;
      }
      if (before === after) {
        hasSameTotalChanges ||= hasFundChange;
        lastDifference = null;
      } else if (lastDifference?.before !== before || lastDifference?.after !== after) {
        lastDifference = { month, before, after };
        changes.push(lastDifference);
      }
    }
    return { changes, hasSameTotalChanges };
  }

  return { canValue, compareMonthlyPerformance, confirmBaseline, contributionBalanceThrough, correctContributionBalance,
    createFund, currentContributionPlan, firstActualMonth, forecastDeposits,
    fundBalance, importLegacyFunds, monthlyPerformance, pendingDeposits, profitFrom, project, recordDeposit,
    recordValuation, regularAmount, scheduledChange, simulationAdditionalAmount, simulationChartPoints,
    simulationComparableRates, compareContributionPlans };
})();

if (typeof module !== "undefined") module.exports = InvestmentLedger;

const valuationMonth = getElement("valuationMonth");
const monthlyFunds = getElement("monthlyFunds");
const fundForm = getElement("fundForm");
const fundList = getElement("fundList");
const historyFund = getElement("historyFund");
const scheduleFund = getElement("scheduleFund");
const depositFund = getElement("depositFund");
const depositMonth = getElement("depositMonth");
const correctionDialog = getElement("contributionCorrectionDialog");
const correctionMonth = getElement("contributionCorrectionMonth");
const correctionAmount = getElement("contributionCorrectionAmount");
const correctionSubmit = getElement("contributionCorrectionSubmit");
const correctionCancel = getElement("contributionCorrectionCancel");
let correctionFundId = null;
let correctionSaving = false;
let correctionPreview = null;
const yenOrEmpty = (value) => value === null ? "—" : formatYen(value);
const percentOrEmpty = (value) => value === null ? "—" : formatPercent(value);
const profitOrEmpty = (value) => value === null ? "—" : formatSignedYen(value);
const updateDateFormatter = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium" });
const correctionDateFormatter = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium", timeStyle: "short" });

function datesForDisplay(date) {
  return date ? updateDateFormatter.format(new Date(date)) : "—";
}

function monthInput(input, max) {
  if (!parseYearMonth(input.value) || (max && input.value > max)) {
    input.focus();
    throw new Error(max ? "今月までの年月を指定してください。" : "年月を正しく入力してください。");
  }
  return input.value;
}

function amountInput(input) {
  const value = input.valueAsNumber;
  if (!Number.isSafeInteger(value) || value < 0) {
    input.focus();
    throw new Error("金額は0円以上の整数で入力してください。");
  }
  return value;
}

function findFund(funds, id) {
  const fund = funds.find((item) => item.id === id);
  if (!fund) throw new Error("対象の銘柄を選んでください。");
  return fund;
}

function feedback(id, text = "", error = false) {
  const message = getElement(id);
  message.textContent = text;
  message.classList.toggle("has-error", error);
}

function figures(items) {
  return `<dl class="holding-figures">${items.map(([label, value]) => `
    <div><dt>${label}</dt><dd>${value}</dd></div>
  `).join("")}</dl>`;
}

function depositPreview(deposits) {
  if (deposits.length === 0) return ["0円", "自動加算される月はありません。"];
  const first = formatYearMonth(deposits[0].month);
  const last = formatYearMonth(deposits.at(-1).month);
  const period = first === last ? first : `${first}〜${last}`;
  const total = deposits.reduce((sum, deposit) => sum + deposit.amount, 0);
  const months = deposits.map(({ month, amount }) => `${formatYearMonth(month)} ${formatYen(amount)}`);
  return [
    formatYen(total),
    deposits.length === 1 ? period : `${period}（未確定 ${deposits.length}か月）
      <details class="deposit-breakdown"><summary>月ごとの内訳</summary><ul>
        ${months.map((month) => `<li>${month}</li>`).join("")}
      </ul></details>`
  ];
}

function renderMonthly({ preserveDrafts = false } = {}) {
  const drafts = preserveDrafts ? new Map(
    [...monthlyFunds.querySelectorAll("[data-valuation]")].map((input) => [input.dataset.valuation, input.value])
  ) : new Map();
  const month = valuationMonth.value;
  const validMonth = parseYearMonth(month) && month <= currentYearMonth();
  let eligible = 0;
  monthlyFunds.innerHTML = state.funds.map((fund, index) => {
    const { currentValue, valuationMonth: lastMonth, depositMonth, investedAmount, profit, profitRate } = fundBalance(fund);
    const enabled = validMonth && canValue(fund, month);
    if (enabled) eligible += 1;
    const [amount, period] = depositPreview(enabled ? pendingDeposits(fund, month) : []);
    const savedValue = fund.records[month]?.currentValue;
    const id = `valuation-${index}`;
    const value = drafts.get(fund.id) ?? (savedValue === null || savedValue === undefined ? "" : savedValue);
    return `<article class="holding-card">
      <h4>${escapeHtml(fund.name)}</h4>
      <p class="holding-account">${escapeHtml(fund.accountType)}</p>
      ${figures([
        ["前回評価額", yenOrEmpty(currentValue)],
        ["最終更新年月", formatYearMonth(lastMonth) || (currentValue === null ? "—" : "未確認")],
        ["累計入金額", formatYen(investedAmount)],
        ["評価損益・損益率", profit === null ? "—" : `${profitOrEmpty(profit)} / ${percentOrEmpty(profitRate)}`]
      ])}
      ${depositMonth && (!lastMonth || depositMonth > lastMonth)
        ? "<p class=\"holding-note\">評価額より新しい月の入金実績を含みます。</p>" : ""}
      ${enabled ? `
        <div class="deposit-preview">
          <span>今回の自動加算予定額</span>
          <strong>${amount}</strong>
          <div class="holding-note">${period}</div>
        </div>
        <label class="field">
          <span>今回の評価額</span>
          <div class="input-with-unit">
            <input type="number" id="${id}" data-valuation="${escapeHtml(fund.id)}"
              aria-label="${escapeHtml(fund.name)}の今回の評価額" min="0" step="1" inputmode="numeric" required value="${escapeHtml(value)}">
            <span>円</span>
          </div>
        </label>` : `<p class="holding-note">${!fund.startMonth
          ? "初期実績の確認後に更新できます。"
          : "この対象年月は更新できません。"}</p>`}
    </article>`;
  }).join("") || `<p class="section-copy">銘柄を追加すると評価額を更新できます。</p>
    <button class="ghost-button" type="button" data-open-settings>銘柄追加へ</button>`;
  getElement("monthlySubmit").disabled = !eligible;
}

function renderMigration() {
  const pending = state.funds.filter((fund) => !fund.startMonth);
  getElement("migrationPanel").hidden = pending.length === 0;
  getElement("migrationFunds").innerHTML = pending.map((fund) => `
    <form class="migration-form" data-baseline="${escapeHtml(fund.id)}">
      <div>
        <strong>${escapeHtml(fund.name)}</strong>
        <p class="holding-note">累計入金額 ${formatYen(fund.baseline.investedAmount)} ／ 評価額 ${formatYen(fund.baseline.currentValue)}</p>
      </div>
      <label class="field">
        <span>累計入金額の反映済み年月</span>
        <input class="plain-input" type="month" max="${currentYearMonth()}" required>
      </label>
      <button class="ghost-button" type="submit">初期実績を確定</button>
      <p class="fund-feedback" role="status"></p>
    </form>
  `).join("");
}

function setFundOptions(select, funds) {
  const selected = select.value;
  select.replaceChildren(...funds.map((fund) => new Option(fund.name, fund.id)));
  if (funds.some((fund) => fund.id === selected)) select.value = selected;
  select.disabled = funds.length === 0;
}

function renderFundList() {
  fundList.innerHTML = state.funds.map((fund) => {
    const amount = fund.startMonth ? regularAmount(fund, currentYearMonth()) : fund.baseline.legacyMonthlyAmount;
    return `<article class="holding-card">
      <h4>${escapeHtml(fund.name)}</h4>
      <p class="holding-account">${escapeHtml(fund.accountType)}</p>
      ${fund.memo ? `<p class="holding-note fund-memo">${escapeHtml(fund.memo)}</p>` : ""}
      ${figures([["今月の積立予定", formatYen(amount)]])}
      <div class="holding-actions">
        <button class="small-button" type="button" data-action="edit" data-id="${escapeHtml(fund.id)}">編集</button>
        <button class="small-button" type="button" data-action="correct-contributions" data-id="${escapeHtml(fund.id)}">累計入金額修正</button>
        <button class="danger-button" type="button" data-action="delete" data-id="${escapeHtml(fund.id)}">削除</button>
      </div>
    </article>`;
  }).join("") || '<p class="section-copy">登録された銘柄はありません。</p>';
}

function contributionStatus(fund, month) {
  const record = fund.records[month];
  if (record?.regularAmount != null || record?.extraAmount != null) return "確定済み";
  if (fund.baseline?.throughMonth === month) return "初期実績に反映済み";
  return "未確定";
}

function renderContributionCorrectionPreview(fund) {
  const today = currentYearMonth();
  const month = correctionMonth.value;
  const eligible = parseYearMonth(month) && month <= today && canValue(fund, month);
  const balance = fundBalance(fund);
  const before = eligible ? contributionBalanceThrough(fund, month) : null;
  const after = correctionAmount.valueAsNumber;
  const validAmount = Number.isSafeInteger(after) && after >= 0;
  const difference = validAmount && before !== null ? after - before : null;
  const projectedTotal = difference === null ? null : balance.investedAmount + difference;
  const { profit, profitRate } = projectedTotal === null
    ? { profit: null, profitRate: null } : profitFrom(balance.currentValue, projectedTotal);
  getElement("contributionCorrectionCurrent").innerHTML = figures([
    ["現在評価額", yenOrEmpty(balance.currentValue)],
    ["現在の累計入金額", formatYen(balance.investedAmount)],
    ["対象月時点の累計入金額", yenOrEmpty(before)]
  ]);
  getElement("contributionCorrectionConfirmed").textContent = `今月の入金実績 ${contributionStatus(fund, today)}` +
    (eligible && month !== today ? ` ／ 対象月の入金実績 ${contributionStatus(fund, month)}` : "");
  getElement("contributionCorrectionPreview").innerHTML = figures([
    ["修正差額", profitOrEmpty(difference)],
    ["修正後の現在累計入金額", yenOrEmpty(projectedTotal)],
    ["修正後の評価損益", profitOrEmpty(profit)],
    ["修正後の損益率", percentOrEmpty(profitRate)]
  ]);
  correctionPreview = difference === null ? null : { month, before, after, difference };
  correctionSubmit.disabled = !correctionPreview || difference === 0 || correctionSaving;
}

function openContributionCorrection(fund) {
  const firstMonth = fund.baseline?.throughMonth ?? fund.startMonth;
  const today = currentYearMonth();
  const balance = fundBalance(fund);
  const available = Boolean(firstMonth && firstMonth <= today);
  correctionFundId = fund.id;
  correctionMonth.min = firstMonth ?? "";
  correctionMonth.max = today;
  correctionMonth.value = available ? balance.depositMonth ?? fund.baseline?.throughMonth ?? firstMonth : "";
  correctionAmount.value = "";
  correctionMonth.disabled = !available;
  correctionAmount.disabled = !available;
  if (available) {
    const current = contributionBalanceThrough(fund, correctionMonth.value);
    if (Number.isSafeInteger(current) && current >= 0) correctionAmount.value = current;
  }
  getElement("contributionCorrectionFundName").textContent = fund.name;
  renderContributionCorrectionPreview(fund);
  feedback("contributionCorrectionStatus", !firstMonth ? "先に初期実績の反映済み年月を確定してください。" :
    !available ? "積立開始月以降に修正できます。" : "");
  correctionDialog.showModal();
  if (available) correctionAmount.focus();
}

function renderHistory() {
  const fund = state.funds.find((item) => item.id === historyFund.value);
  const history = getElement("historyRecords");
  if (!fund) {
    history.textContent = "表示できる銘柄はありません。";
    return;
  }
  const records = Object.values(fund.records).sort((first, second) => second.month.localeCompare(first.month));
  const baseline = fund.baseline;
  const activeMonths = new Set();
  const corrections = (fund.contributionCorrections ?? []).slice().reverse().map((correction) => `
    <li><strong>${formatYearMonth(correction.month)} ${formatYen(correction.before)} → ${formatYen(correction.after)}
      （${formatSignedYen(correction.difference)}）</strong>
      <span>${correctionDateFormatter.format(new Date(correction.updatedAt))}</span></li>
  `);
  const scheduleHistory = fund.scheduleHistory.slice().reverse().map((change) => {
    const replaced = activeMonths.has(change.month);
    activeMonths.add(change.month);
    return `<li><strong>${formatYearMonth(change.month)}から ${formatYen(change.amount)}／月</strong>
      <span>${datesForDisplay(change.updatedAt)}${replaced ? " ・ 変更前" : ""}</span></li>`;
  });
  history.innerHTML = `
    <h3>月次実績</h3>
    ${baseline ? `<article class="holding-card history-baseline">
      <h4>初期実績 ${formatYearMonth(baseline.throughMonth) || "（反映済み年月は未確認）"}</h4>
      ${figures([["累計入金額", formatYen(baseline.investedAmount)], ["評価額", yenOrEmpty(baseline.currentValue)]])}
    </article>` : ""}
    <div class="holding-grid">${records.map((record) => `<article class="holding-card">
      <h4>${formatYearMonth(record.month)}</h4>
      ${figures([
        ["実際の更新日", datesForDisplay(record.updatedAt)],
        ["当月積立額", yenOrEmpty(record.regularAmount)],
        ["臨時入金額", yenOrEmpty(record.extraAmount)],
        ["累計入金額", formatYen(record.investedAmount)],
        ["評価額", record.currentValue === null ? "未登録" : formatYen(record.currentValue)],
        ["評価損益", profitOrEmpty(record.profit)],
        ["損益率", percentOrEmpty(record.profitRate)]
      ])}
      ${record.regularAmount === null ? "" : `<button class="small-button" type="button" data-deposit-month="${record.month}">入金実績を修正</button>`}
      ${state.monthlySimulations[record.month] ? `<button class="small-button" type="button" data-simulation-goal-month="${record.month}">この月の試算に現在の目標設定を適用</button>` : ""}
    </article>`).join("") || '<p class="section-copy">月次実績はまだありません。</p>'}</div>
    <h3 class="schedule-history-heading">積立額の変更履歴</h3>
    ${scheduleHistory.length ? `<ul class="schedule-history">
      ${scheduleHistory.join("")}
    </ul>` : '<p class="section-copy">積立額の変更履歴はまだありません。</p>'}
    ${corrections.length ? `<h3 class="schedule-history-heading">累計入金額の修正履歴</h3>
      <ul class="schedule-history">${corrections.join("")}</ul>` : ""}
  `;
}

function fillDepositForm() {
  const fund = state.funds.find((item) => item.id === depositFund.value);
  const month = depositMonth.value;
  const earliest = fund && firstActualMonth(fund);
  const eligible = earliest && parseYearMonth(month) && month >= earliest && month <= currentYearMonth();
  const record = eligible ? fund.records[month] : null;
  getElement("depositRegular").value = eligible ? record?.regularAmount ?? regularAmount(fund, month) : "";
  getElement("depositExtra").value = eligible ? record?.extraAmount ?? 0 : "";
  getElement("depositSubmit").disabled = !eligible;
  feedback("depositStatus", fund && !eligible && month ?
    `${formatYearMonth(earliest)}から今月までの年月を指定してください。` : "");
}

function renderHoldings() {
  renderMigration();
  renderMonthly({ preserveDrafts: true });
  renderFundList();
  const started = state.funds.filter((fund) => fund.startMonth);
  setFundOptions(historyFund, state.funds);
  setFundOptions(scheduleFund, started);
  setFundOptions(depositFund, started);
  getElement("scheduleSubmit").disabled = started.length === 0;
  renderHistory();
  fillDepositForm();
}

function resetFundForm() {
  fundForm.reset();
  getElement("fundId").value = "";
  getElement("fundStartMonth").value = currentYearMonth();
  getElement("initialValues").open = false;
  toggleNewFundFields(true);
  getElement("fundCancelButton").hidden = true;
  getElement("fundFormHeading").textContent = "銘柄追加";
  getElement("fundSubmitButton").textContent = "銘柄を追加";
  feedback("fundFormStatus");
}

function editFund(fund) {
  getElement("fundId").value = fund.id;
  getElement("fundName").value = fund.name;
  getElement("accountType").value = fund.accountType;
  getElement("fundMemo").value = fund.memo;
  toggleNewFundFields(false);
  getElement("fundCancelButton").hidden = false;
  getElement("fundFormHeading").textContent = "銘柄情報の編集";
  getElement("fundSubmitButton").textContent = "銘柄情報を保存";
  feedback("fundFormStatus");
  getElement("fundName").focus();
}

function toggleNewFundFields(visible) {
  const fields = getElement("newFundFields");
  fields.hidden = !visible;
  for (const input of fields.querySelectorAll("input")) input.disabled = !visible;
}

async function submitHolding(event, status, change, onSuccess) {
  event.preventDefault();
  try {
    const result = await change();
    renderHoldings();
    render();
    onSuccess(result);
  } catch (error) {
    feedback(status, error.message, true);
  }
}

valuationMonth.value = currentYearMonth();
depositMonth.value = currentYearMonth();
getElement("scheduleMonth").value = currentYearMonth();
for (const field of [valuationMonth, depositMonth, getElement("fundBaselineMonth")]) {
  field.max = currentYearMonth();
  field.addEventListener("focus", () => { field.max = currentYearMonth(); });
}
resetFundForm();
renderHoldings();

valuationMonth.addEventListener("change", () => {
  renderMonthly();
  feedback("fundStatus", valuationMonth.value > currentYearMonth() ? "今月までの年月を指定してください。" : "");
});
monthlyFunds.addEventListener("click", (event) => {
  if (!event.target.closest("[data-open-settings]")) return;
  getElement("settingsSection").open = true;
  getElement("fundName").focus();
});

getElement("monthlyForm").addEventListener("submit", (event) => submitHolding(event, "fundStatus", async () => {
  const month = monthInput(valuationMonth, currentYearMonth());
  const inputs = [...monthlyFunds.querySelectorAll("[data-valuation]")];
  if (inputs.length === 0) throw new Error("更新できる銘柄がありません。");
  const valuations = inputs.map((input) => {
    const id = input.dataset.valuation;
    return { id, value: amountInput(input), pending: pendingDeposits(findFund(state.funds, id), month) };
  });
  const now = new Date().toISOString();
  await updateState((next) => {
    for (const { id, value, pending } of valuations) {
      const fund = findFund(next.funds, id);
      if (JSON.stringify(pending) !== JSON.stringify(pendingDeposits(fund, month))) {
        throw new Error("自動加算予定が変わりました。加算予定額を確認してから更新してください。");
      }
      recordValuation(fund, month, value, now);
    }
    saveMonthlySimulation(next, month, now);
  });
  return month;
}, (month) => {
  if (valuationMonth.value === month) renderMonthly();
  feedback("fundStatus", `${formatYearMonth(month)}の評価額と入金実績を保存しました。`);
}));

getElement("migrationFunds").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    const month = monthInput(form.querySelector("input"), currentYearMonth());
    await updateState((next) => confirmBaseline(findFund(next.funds, form.dataset.baseline), month, new Date().toISOString()));
    renderHoldings();
    render();
    if (getElement("migrationPanel").hidden) valuationMonth.focus();
    feedback("fundStatus", "初期実績を確定しました。");
  } catch (error) {
    form.querySelector("[role=status]").textContent = error.message;
  }
});

fundForm.addEventListener("submit", (event) => submitHolding(event, "fundFormStatus", () => {
  const id = getElement("fundId").value;
  const details = {
    name: getElement("fundName").value.trim(),
    accountType: getElement("accountType").value,
    memo: getElement("fundMemo").value.trim()
  };
  if (!details.name) throw new Error("銘柄名を入力してください。");
  if (id) return updateState((next) => Object.assign(findFund(next.funds, id), details));

  const startMonth = monthInput(getElement("fundStartMonth"));
  const amount = amountInput(getElement("fundMonthlyContribution"));
  const now = new Date().toISOString();
  let baseline = null;
  if (getElement("initialValues").open) {
    const throughMonth = monthInput(getElement("fundBaselineMonth"), currentYearMonth());
    if (throughMonth >= startMonth) throw new Error("積立開始月は累計入金額の反映済み年月より後を指定してください。");
    baseline = {
      throughMonth, updatedAt: now,
      investedAmount: amountInput(getElement("fundInvestedAmount")),
      currentValue: amountInput(getElement("fundCurrentValue"))
    };
  }
  return updateState((next) => next.funds.push(createFund({ id: createId(), ...details }, startMonth, amount, now, baseline)));
}, () => {
  resetFundForm();
  feedback("fundFormStatus", "銘柄情報を保存しました。");
}));

fundList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const fund = findFund(state.funds, button.dataset.id);
  if (button.dataset.action === "edit") {
    editFund(fund);
    return;
  }
  if (button.dataset.action === "correct-contributions") {
    openContributionCorrection(fund);
    return;
  }
  if (!confirm(`${fund.name}と、この銘柄の実績・積立予定を削除しますか？`)) return;
  await submitHolding(event, "fundFormStatus", () => updateState((next) => {
    next.funds = next.funds.filter((item) => item.id !== fund.id);
  }), () => {
    if (getElement("fundId").value === fund.id) resetFundForm();
    feedback("fundFormStatus", "銘柄を削除しました。");
  });
});

function updateContributionCorrectionInput() {
  if (correctionDialog.open) {
    const fund = findFund(state.funds, correctionFundId);
    renderContributionCorrectionPreview(fund);
    const invalidAmount = correctionAmount.value !== "" &&
      (!Number.isSafeInteger(correctionAmount.valueAsNumber) || correctionAmount.valueAsNumber < 0);
    feedback("contributionCorrectionStatus", invalidAmount ? "累計入金額は0円以上の整数で入力してください。" : "", invalidAmount);
  }
}

correctionMonth.addEventListener("input", updateContributionCorrectionInput);
correctionMonth.addEventListener("change", updateContributionCorrectionInput);
correctionAmount.addEventListener("input", updateContributionCorrectionInput);

correctionCancel.addEventListener("click", () => correctionDialog.close());
correctionDialog.addEventListener("cancel", (event) => {
  if (correctionSaving) event.preventDefault();
});
correctionDialog.addEventListener("close", () => {
  if (correctionDialog.open) return;
  [...fundList.querySelectorAll('[data-action="correct-contributions"]')]
    .find((button) => button.dataset.id === correctionFundId)?.focus();
  correctionFundId = null;
  correctionPreview = null;
});

getElement("contributionCorrectionForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (correctionSaving || !correctionDialog.open) return;
  const preview = correctionPreview;
  const id = correctionFundId;
  correctionSaving = true;
  correctionSubmit.disabled = true;
  correctionCancel.disabled = true;
  try {
    await submitHolding(event, "contributionCorrectionStatus", () => {
      const month = monthInput(correctionMonth, currentYearMonth());
      const amount = amountInput(correctionAmount);
      if (!preview || preview.month !== month || preview.after !== amount || preview.difference === 0) {
        throw new Error("修正差額を確認してください。");
      }
      return updateState((next) => {
        const fund = findFund(next.funds, id);
        if (contributionBalanceThrough(fund, month) !== preview.before) {
          throw new Error("累計入金額が更新されました。修正差額を確認してから保存してください。");
        }
        const now = new Date().toISOString();
        const correction = correctContributionBalance(fund, month, amount, now);
        if (correction) {
          correctMonthlySimulationDeposits(next, id, month, correction.difference, now, { preserveResults: true });
        }
      });
    }, () => {
      correctionDialog.close();
      feedback("fundListStatus", "累計入金額の修正を保存しました。");
    });
  } finally {
    correctionSaving = false;
    correctionCancel.disabled = false;
    if (correctionDialog.open) renderContributionCorrectionPreview(findFund(state.funds, id));
  }
});

getElement("fundCancelButton").addEventListener("click", resetFundForm);

getElement("scheduleForm").addEventListener("submit", (event) => submitHolding(event, "scheduleStatus", () => {
  const id = scheduleFund.value;
  const month = monthInput(getElement("scheduleMonth"));
  const amount = amountInput(getElement("scheduleAmount"));
  return updateState((next) => scheduledChange(findFund(next.funds, id), month, amount, new Date().toISOString()));
}, () => feedback("scheduleStatus", "積立額の変更を保存しました。確定済みの入金実績を修正する場合は「臨時入金・入金実績の修正」を開いてください。")));

historyFund.addEventListener("change", renderHistory);
getElement("historyRecords").addEventListener("click", (event) => {
  const goalButton = event.target.closest("[data-simulation-goal-month]");
  if (goalButton) {
    const month = goalButton.dataset.simulationGoalMonth;
    if (confirm(`${formatYearMonth(month)}の保存済み試算に現在の目標設定を適用しますか？`)) {
      submitHolding(event, "historyStatus", () => updateState((next) => applyMonthlySimulationGoal(next, month)),
        () => feedback("historyStatus", `${formatYearMonth(month)}の試算に現在の目標設定を適用しました。`));
    }
    return;
  }
  const button = event.target.closest("[data-deposit-month]");
  if (!button) return;
  const section = getElement("depositSection");
  section.open = true;
  depositFund.value = historyFund.value;
  depositMonth.value = button.dataset.depositMonth;
  fillDepositForm();
  getElement("depositRegular").focus();
});

depositFund.addEventListener("change", fillDepositForm);
depositMonth.addEventListener("change", fillDepositForm);
getElement("depositForm").addEventListener("submit", (event) => submitHolding(event, "depositStatus", () => {
  const id = depositFund.value;
  const month = monthInput(depositMonth, currentYearMonth());
  const regular = amountInput(getElement("depositRegular"));
  const extra = amountInput(getElement("depositExtra"));
  return updateState((next) => {
    const fund = findFund(next.funds, id);
    const before = fund.records[month];
    const difference = regular + extra - (before?.regularAmount ?? 0) - (before?.extraAmount ?? 0);
    const now = new Date().toISOString();
    recordDeposit(fund, month, regular, extra, now);
    correctMonthlySimulationDeposits(next, id, month, difference, now);
  });
}, () => feedback("depositStatus", "入金実績を保存しました。")));

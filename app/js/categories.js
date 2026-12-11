// Category list shared by the app, the mock API and (please) the backend.
// ids are the backend's category codes (heedifi-api src/categories.js, GET /ss/categories).
// Labels here follow the HMRC form wording and may differ from the backend's labels.
//
// Wording follows the HMRC forms as I know them:
//   SA103F (Self-employment (full)) allowable expenses boxes 17-30, income boxes 15-16.
//   SA105 (UK property) boxes 20, 24-29 and 44.
// VERIFY each tax year: box numbers move when forms change (for example SA105 after the
// furnished holiday lettings regime ended in April 2025), and SA103S (short) numbers
// differ from SA103F. Items marked "UNSURE" below need checking against the current form.

export const GROUPS = {
  se: 'Self-employment (SA103)',
  prop: 'UK property (SA105)',
  income: 'Income',
  other: 'Not business income or expense',
};

export const CATEGORIES = [
  // ---- SA103F expenses (boxes 17 to 30). `mtd` = field name in the MTD self-employment periodic update.
  { id: 'se_cost_of_goods', group: 'se', label: 'Cost of goods bought for resale or goods used', form: 'SA103F box 17', mtd: 'costOfGoods', dir: 'out' },
  { id: 'se_subcontractors', group: 'se', label: 'Construction industry: payments to subcontractors', form: 'SA103F box 18', mtd: 'paymentsToSubcontractors', dir: 'out' },
  { id: 'se_staff', group: 'se', label: 'Wages, salaries and other staff costs', form: 'SA103F box 19', mtd: 'wagesAndStaffCosts', dir: 'out' },
  { id: 'se_travel', group: 'se', label: 'Car, van and travel expenses', form: 'SA103F box 20', mtd: 'carVanTravelExpenses', dir: 'out' },
  { id: 'se_premises', group: 'se', label: 'Rent, rates, power and insurance costs', form: 'SA103F box 21', mtd: 'premisesRunningCosts', dir: 'out' },
  { id: 'se_repairs', group: 'se', label: 'Repairs and maintenance of property and equipment', form: 'SA103F box 22', mtd: 'maintenanceCosts', dir: 'out' },
  { id: 'se_office', group: 'se', label: 'Phone, fax, stationery and other office costs', form: 'SA103F box 23', mtd: 'adminCosts', dir: 'out' },
  // MTD splits this into advertisingCosts and businessEntertainmentCosts (entertainment is not allowable).
  { id: 'se_advertising', group: 'se', label: 'Advertising and business entertainment costs', form: 'SA103F box 24', mtd: 'advertisingCosts', dir: 'out' },
  { id: 'se_interest', group: 'se', label: 'Interest on bank and other loans', form: 'SA103F box 25', mtd: 'interestOnBankOtherLoans', dir: 'out' },
  { id: 'se_financial_charges', group: 'se', label: 'Bank, credit card and other financial charges', form: 'SA103F box 26', mtd: 'financeCharges', dir: 'out' },
  { id: 'se_bad_debts', group: 'se', label: 'Irrecoverable debts written off', form: 'SA103F box 27', mtd: 'irrecoverableDebts', dir: 'out' },
  { id: 'se_professional_fees', group: 'se', label: 'Accountancy, legal and other professional fees', form: 'SA103F box 28', mtd: 'professionalFees', dir: 'out' },
  { id: 'se_depreciation', group: 'se', label: 'Depreciation and loss or profit on sale of assets', form: 'SA103F box 29', mtd: 'depreciation', dir: 'out' },
  { id: 'se_other', group: 'se', label: 'Other business expenses', form: 'SA103F box 30', mtd: 'otherExpenses', dir: 'out' },

  // ---- SA105 UK property expenses. UNSURE: box numbers for the 2025-26 form onwards (FHL section removed).
  { id: 'prop_rent_rates_insurance', group: 'prop', label: 'Rent, rates, insurance, ground rents etc.', form: 'SA105 box 24', mtd: 'premisesRunningCosts', dir: 'out' },
  { id: 'prop_repairs', group: 'prop', label: 'Property repairs and maintenance', form: 'SA105 box 25', mtd: 'repairsAndMaintenance', dir: 'out' },
  // Backend label says "Loan interest and other financial costs" (the old furnished holiday lettings wording).
  // For UK property the SA105 heading is "Non-residential property finance costs". UNSURE: confirm on current form.
  { id: 'prop_finance_costs', group: 'prop', label: 'Non-residential property finance costs', form: 'SA105 box 26', mtd: 'financialCosts', dir: 'out' },
  { id: 'prop_professional_fees', group: 'prop', label: 'Legal, management and other professional fees', form: 'SA105 box 27', mtd: 'professionalFees', dir: 'out' },
  { id: 'prop_services', group: 'prop', label: 'Costs of services provided, including wages', form: 'SA105 box 28', mtd: 'costOfServices', dir: 'out' },
  { id: 'prop_other', group: 'prop', label: 'Other allowable property expenses', form: 'SA105 box 29', mtd: 'other', dir: 'out' },
  // Interest only: mortgage capital repayments are not an expense. Relief is a basic-rate tax reduction, not a deduction.
  { id: 'prop_residential_finance_costs', group: 'prop', label: 'Residential property finance costs (interest only)', form: 'SA105 box 44', mtd: 'residentialFinancialCost', dir: 'out' },
  // Not in the backend list (MTD property updates report travel separately as travelCosts; on SA105 it is part of box 29).
  // Offered to the user only; the API never returns it. UNSURE whether to keep: see open questions.
  { id: 'prop_travel', group: 'prop', label: 'Travel costs (property)', form: 'SA105 box 29 (MTD: travel costs)', mtd: 'travelCosts', dir: 'out', clientOnly: true },

  // ---- Income
  { id: 'income_turnover', group: 'income', label: 'Turnover (takings, fees, sales)', form: 'SA103F box 15', mtd: 'turnover', dir: 'in', type: 'se' },
  { id: 'income_rental', group: 'income', label: 'Rents and other income from property', form: 'SA105 box 20', mtd: 'periodAmount', dir: 'in', type: 'prop' },
  { id: 'income_other', group: 'income', label: 'Other income (for example interest or refunds)', form: 'SA103F box 16 if business income', mtd: 'other', dir: 'in' },

  // ---- Not income or expense
  { id: 'transfer', group: 'other', label: 'Transfer, loan or card repayment (not income or expense)', form: '', mtd: '', dir: 'any' },
  { id: 'personal', group: 'other', label: 'Personal or not allowable (leave out)', form: '', mtd: '', dir: 'any' },
  { id: 'uncategorised', group: 'other', label: 'Not sure yet (check this)', form: '', mtd: '', dir: 'any' },
];

export const BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/** Categories offered for an account type: 'self-employment' | 'property' | 'both' */
export function categoriesFor(accountType) {
  return CATEGORIES.filter((c) => {
    if (c.group === 'se') return accountType !== 'property';
    if (c.group === 'prop') return accountType !== 'self-employment';
    if (c.group === 'income' && c.type === 'se') return accountType !== 'property';
    if (c.group === 'income' && c.type === 'prop') return accountType !== 'self-employment';
    return true;
  });
}

export function labelFor(id) {
  return BY_ID[id] ? BY_ID[id].label : BY_ID.uncategorised.label;
}

/** Accept only known ids (the API might send something else). */
export function normaliseCategory(id, accountType) {
  if (!id || !BY_ID[id]) return 'uncategorised';
  if (!categoriesFor(accountType).some((c) => c.id === id)) return 'uncategorised';
  return id;
}

export const LOW_CONFIDENCE = 0.6;

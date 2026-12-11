// Balance check, in integer pence: opening + money in - money out = closing.
// Also walks the running balance column to point at where a transaction is probably missing.

/**
 * @param {{opening:number|null, closing:number|null, transactions:Array<{inPence:number,outPence:number,balancePence:number|null}>}} s
 * @returns {{status:'ok'|'mismatch'|'unverifiable', opening, closing, openingDerived, closingDerived,
 *            totalIn, totalOut, expectedClosing, difference, gaps:Array<{from:number,to:number,difference:number,swapped:number|null}>}}
 */
export function checkBalance({ opening = null, closing = null, transactions = [] }) {
  const tx = transactions;
  let totalIn = 0, totalOut = 0;
  for (const t of tx) { totalIn += t.inPence || 0; totalOut += t.outPence || 0; }

  let openingDerived = false, closingDerived = false;
  // derive a missing opening/closing balance from the running balance column
  if (opening === null) {
    const i = tx.findIndex((t) => t.balancePence !== null && t.balancePence !== undefined);
    if (i !== -1) {
      let net = 0;
      for (let k = 0; k <= i; k++) net += (tx[k].inPence || 0) - (tx[k].outPence || 0);
      opening = tx[i].balancePence - net; openingDerived = true;
    }
  }
  if (closing === null) {
    let i = -1;
    for (let k = tx.length - 1; k >= 0; k--) if (tx[k].balancePence !== null && tx[k].balancePence !== undefined) { i = k; break; }
    if (i !== -1) {
      let net = 0;
      for (let k = i + 1; k < tx.length; k++) net += (tx[k].inPence || 0) - (tx[k].outPence || 0);
      closing = tx[i].balancePence + net; closingDerived = true;
    }
  }

  const res = { status: 'unverifiable', opening, closing, openingDerived, closingDerived, totalIn, totalOut,
    expectedClosing: null, difference: null, gaps: [], balancesChecked: 0 };
  if (opening === null || closing === null || !tx.length) return res;

  res.expectedClosing = opening + totalIn - totalOut;
  res.difference = closing - res.expectedClosing;

  // running balance walk: between two printed balances, the transactions must account for the change
  let prev = opening, from = 0, net = 0;
  for (let k = 0; k < tx.length; k++) {
    net += (tx[k].inPence || 0) - (tx[k].outPence || 0);
    const b = tx[k].balancePence;
    if (b !== null && b !== undefined) {
      res.balancesChecked++;
      const diff = b - (prev + net);
      if (diff !== 0) res.gaps.push(gapInfo(tx, from, k, diff));
      prev = b; net = 0; from = k + 1;
    }
  }
  const endDiff = closing - (prev + net);
  if (endDiff !== 0 && (res.gaps.length === 0 || res.difference !== 0)) {
    // only report a final gap if it isn't already explained
    if (!res.gaps.length || from < tx.length) res.gaps.push({ ...gapInfo(tx, Math.min(from, tx.length - 1), tx.length - 1, endDiff), end: from >= tx.length });
  }
  // when opening/closing were derived from the balances, the walk is what counts
  const derived = openingDerived && closingDerived;
  if (derived && res.balancesChecked < 2) return { ...res, status: 'unverifiable' };
  res.status = res.difference === 0 && res.gaps.length === 0 ? 'ok' : 'mismatch';
  return res;
}

function gapInfo(tx, from, to, difference) {
  // a row in the wrong column changes the total by twice its amount
  let swapped = null;
  if (difference % 2 === 0) {
    for (let k = from; k <= to; k++) {
      const t = tx[k];
      if ((t.outPence && t.outPence * 2 === difference) || (t.inPence && -t.inPence * 2 === difference)) { swapped = k; break; }
    }
  }
  return { from, to, difference, swapped };
}

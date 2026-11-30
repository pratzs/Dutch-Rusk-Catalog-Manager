// Shared savings logic for both checkout targets.

export function formatMoney(amount, currencyCode) {
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: currencyCode,
    currencyDisplay: 'narrowSymbol',
  }).format(amount);
}

// "gid://shopify/ProductVariant/123" and "123" both become "123".
function numericId(id) {
  if (id == null) return null;
  const s = String(id);
  return s.slice(s.lastIndexOf('/') + 1);
}

// custom.standard_retail_price for this line's variant (set by the sync tool).
function retailPriceFor(line, appMetafields) {
  const variantId = numericId(line?.merchandise?.id);
  if (!variantId) return null;
  const entry = (appMetafields ?? []).find(
    (m) =>
      numericId(m?.target?.id) === variantId &&
      m?.metafield?.namespace === 'custom' &&
      m?.metafield?.key === 'standard_retail_price',
  );
  const value = entry ? parseFloat(entry.metafield.value) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

// Returns {originalPerUnit, currentPrice, totalSavings, currency} or null.
export function lineSavings(line, appMetafields) {
  if (!line?.cost) return null;

  // Net 30 B2B orders can report amountPerQuantity = 0 (nothing due today),
  // so fall back to totalAmount / quantity, which carries the real price.
  const qty = line.quantity ?? 1;
  const perQty = parseFloat(line.cost.amountPerQuantity?.amount ?? '0');
  const total = parseFloat(line.cost.totalAmount?.amount ?? '0');
  const currentPrice = perQty > 0 ? perQty : qty > 0 ? total / qty : 0;
  const currency =
    line.cost.amountPerQuantity?.currencyCode ??
    line.cost.totalAmount?.currencyCode ??
    'NZD';

  // 1. Retail price metafield (B2B catalog pricing).
  const retail = retailPriceFor(line, appMetafields);
  if (retail && retail > currentPrice + 0.01) {
    return {originalPerUnit: retail, currentPrice, totalSavings: (retail - currentPrice) * qty, currency};
  }

  // 2. Native compare-at price.
  const compareAt = parseFloat(line.cost.compareAtAmountPerQuantity?.amount ?? 'NaN');
  if (Number.isFinite(compareAt) && compareAt > currentPrice + 0.01) {
    return {originalPerUnit: compareAt, currentPrice, totalSavings: (compareAt - currentPrice) * qty, currency};
  }

  // 3. Discount allocations on the line.
  const discount = (line.discountAllocations ?? []).reduce(
    (sum, d) => sum + parseFloat(d?.discountedAmount?.amount ?? '0'),
    0,
  );
  if (discount > 0.01 && qty > 0) {
    return {originalPerUnit: currentPrice + discount / qty, currentPrice, totalSavings: discount, currency};
  }

  return null;
}

import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {formatMoney, lineSavings} from './savings.js';

// purchase.checkout.reductions.render-after: one "Total savings" row.
export default function extension() {
  render(<TotalSavings />, document.body);
}

function TotalSavings() {
  const metafields = shopify.appMetafields.value;
  let total = 0;
  let currency = 'NZD';

  for (const line of shopify.lines.value ?? []) {
    const result = lineSavings(line, metafields);
    if (!result) continue;
    total += result.totalSavings;
    currency = result.currency;
  }

  if (total <= 0.01) return null;

  return (
    <s-stack direction="block" gap="small-200">
      <s-divider></s-divider>
      <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
        <s-text type="strong">Total savings</s-text>
        <s-text type="strong" tone="success">-{formatMoney(total, currency)}</s-text>
      </s-stack>
    </s-stack>
  );
}

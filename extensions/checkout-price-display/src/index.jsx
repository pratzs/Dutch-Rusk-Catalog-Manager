import '@shopify/ui-extensions/preact';
import {render} from 'preact';
import {formatMoney, lineSavings} from './savings.js';

// purchase.checkout.cart-line-item.render-after: one instance per cart line.
export default function extension() {
  render(<CartLineSavings />, document.body);
}

function CartLineSavings() {
  const line = shopify.target.value;
  const result = lineSavings(line, shopify.appMetafields.value);
  if (!result) return null;

  const {originalPerUnit, currentPrice, totalSavings, currency} = result;
  return (
    <s-stack direction="block" gap="none">
      <s-stack direction="inline" gap="small-200" alignItems="center">
        <s-text type="redundant">{formatMoney(originalPerUnit, currency)}</s-text>
        <s-text type="strong" tone="success">{formatMoney(currentPrice, currency)}</s-text>
      </s-stack>
      <s-text type="small" tone="success">
        Total B2B Savings: {formatMoney(totalSavings, currency)}
      </s-text>
    </s-stack>
  );
}

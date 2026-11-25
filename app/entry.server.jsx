import { PassThrough } from "stream";
import { renderToPipeableStream } from "react-dom/server";
import { ServerRouter } from "react-router";
import { createReadableStreamFromReadable } from "@react-router/node";
import { isbot } from "isbot";
import { addDocumentResponseHeaders } from "./shopify.server";
import { startPricingHealthTimer } from "./lib/pricing-health.server";
import { startMetromartReportTimer } from "./lib/metromart-report.server";
import { startConsentSweepTimer } from "./lib/consent-default.server";
import { startBrevoSyncTimer } from "./lib/brevo-sync.server";
import { startOstendoPaidSyncTimer } from "./lib/ostendo-paid-sync.server";
import { startImageCheckTimer } from "./lib/image-check.server";
import { startDashboardWarmTimer } from "./lib/dashboard-warm.server";

// Watch the B2B pricing pair (cart transform + wholesale discount) and put it
// back if either half drops. Started here so it runs once per server process.
// See lib/pricing-health.server.js for why this matters and how to disable it.
startPricingHealthTimer();

// Default-subscribe new Shopify customers (verbal consent on file). See lib/consent-default.server.js.
startConsentSweepTimer();

// Shopify customer changes flow into Brevo, new customers land in the NEW list. See lib/brevo-sync.server.js.
startBrevoSyncTimer();

// Weekly + monthly Metromart North vs South report (Jira SUP-45). Does nothing
// until METROMART_REPORT_TO is set. See lib/metromart-report.server.js.
startMetromartReportTimer();

// Mark Shopify orders paid once Ostendo has them fully paid, every 15 min. See lib/ostendo-paid-sync.server.js.
startOstendoPaidSyncTimer();

// Monday email listing live products with no image or not 500x500 white PNG. See lib/image-check.server.js.
startImageCheckTimer();

// Call the Worthy Digital Dashboard's warm-up every 5 min so its figures stay cached. See lib/dashboard-warm.server.js.
startDashboardWarmTimer();

export const streamTimeout = 5000;

export default async function handleRequest(
  request,
  responseStatusCode,
  responseHeaders,
  reactRouterContext,
) {
  addDocumentResponseHeaders(request, responseHeaders);
  const userAgent = request.headers.get("user-agent");
  const callbackName = isbot(userAgent ?? "") ? "onAllReady" : "onShellReady";

  return new Promise((resolve, reject) => {
    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={reactRouterContext} url={request.url} />,
      {
        [callbackName]: () => {
          const body = new PassThrough();
          const stream = createReadableStreamFromReadable(body);

          responseHeaders.set("Content-Type", "text/html");
          resolve(
            new Response(stream, {
              headers: responseHeaders,
              status: responseStatusCode,
            }),
          );
          pipe(body);
        },
        onShellError(error) {
          reject(error);
        },
        onError(error) {
          responseStatusCode = 500;
          console.error(error);
        },
      },
    );

    // Automatically timeout the React renderer after 6 seconds, which ensures
    // React has enough time to flush down the rejected boundary contents
    setTimeout(abort, streamTimeout + 1000);
  });
}

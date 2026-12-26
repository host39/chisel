import { ErrorBoundary } from "@web/components/Error/ErrorBoundary";
import { Layout } from "@web/components/Layout/Base";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { UpdateNotice } from "@web/components/UpdateNotice/UpdateNotice";
import { isAndroidClient } from "@web/config";
import { startPwa } from "@web/pwa/release";
import { AppRouter } from "@web/routes";
import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";

// Keep the APK’s fixed document URL and server query intact on every route.
const Router = isAndroidClient ? HashRouter : BrowserRouter;

const container = document.getElementById("root");
if (container) {
  ReactDOM.createRoot(container).render(
    <React.StrictMode>
      <Router>
        <ErrorBoundary>
          <Layout>
            <Suspense fallback={<DefaultLoading />}>
              <AppRouter />
            </Suspense>
          </Layout>
        </ErrorBoundary>
        <UpdateNotice />
      </Router>
    </React.StrictMode>
  );
}

startPwa();

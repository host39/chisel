import { ErrorBoundary } from "@web/components/Error/ErrorBoundary";
import { Layout } from "@web/components/Layout/Base";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { UpdateNotice } from "@web/components/UpdateNotice/UpdateNotice";
import { startPwa } from "@web/pwa/release";
import { AppRouter } from "@web/routes";
import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

const container = document.getElementById("root");
if (container) {
  ReactDOM.createRoot(container).render(
    <React.StrictMode>
      <BrowserRouter>
        <ErrorBoundary>
          <Layout>
            <Suspense fallback={<DefaultLoading />}>
              <AppRouter />
            </Suspense>
          </Layout>
        </ErrorBoundary>
        <UpdateNotice />
      </BrowserRouter>
    </React.StrictMode>
  );
}

startPwa();

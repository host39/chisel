import genericErrorIllustration from "@web/assets/images/generic-error.svg";
import { CenteredPage } from "@web/components/Layout/CenteredPage";
import { isAndroidClient } from "@web/config";
import path from "@web/routes/path";
import type { FC } from "react";

type ErrorViewProps = {
  onRetry: () => void;
};

function goHome() {
  if (!isAndroidClient) return window.location.assign(path.homes);
  // Preserve the WebView's exact document and server query, changing only the hash route.
  window.history.replaceState(null, "", `#${path.homes}`);
  window.location.reload();
}

export const ErrorView: FC<ErrorViewProps> = ({ onRetry }) => (
  <CenteredPage>
    <img src={genericErrorIllustration} alt="" className="mx-auto mb-6 h-48 w-auto" />
    <h1 className="home-title">Something Went Wrong</h1>
    <p className="mt-2 text-muted">An unexpected error stopped this page.</p>
    <div className="mt-6 flex justify-center gap-2">
      <button type="button" className="primary" onClick={onRetry}>
        Try Again
      </button>
      {/* A full load: moving to another page alone would keep this view open. */}
      <button type="button" className="secondary" onClick={goHome}>
        Go Home
      </button>
    </div>
  </CenteredPage>
);

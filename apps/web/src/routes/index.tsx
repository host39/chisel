import "@web/assets/styles/main.css";
import { API_URL, isAndroidClient } from "@web/config";
import { ChooseServer } from "@web/routes/home/ChooseServer";
import { ComparePage } from "@web/routes/home/ComparePage";
import { Homes } from "@web/routes/home/Homes";
import { OptionsPage } from "@web/routes/home/OptionsPage";
import { PhotoPage } from "@web/routes/home/PhotoPage";
import { PlanPage } from "@web/routes/home/PlanPage";
import SignInGate from "@web/routes/home/page";
import { Settings } from "@web/routes/home/Settings";
import { Studio } from "@web/routes/home/Studio";
import { Workspace } from "@web/routes/home/Workspace";
import NotFoundPage from "@web/routes/not-found/page";
import path from "@web/routes/path";
import { Route, Routes } from "react-router-dom";

export function AppRouter() {
  if (isAndroidClient && !API_URL) return <ChooseServer />;
  return (
    <Routes>
      <Route element={<SignInGate />}>
        <Route path={path.homes} element={<Homes archived={false} />} />
        <Route path={path.archived} element={<Homes archived />} />
        <Route path={path.settings} element={<Settings />} />
        <Route path="/homes/:home" element={<Workspace />}>
          <Route index element={<Studio />} />
          <Route path="plan" element={<PlanPage />} />
          <Route path="options" element={<OptionsPage />} />
          <Route path="photo/:option/:room/:side" element={<PhotoPage />} />
          <Route path="compare/:before/:after/:room/:side" element={<ComparePage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

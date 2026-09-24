import React, { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api } from "./api.js";
import { Footer, Header } from "./components.jsx";
import { Home, RootPage, CategoryPage, SearchPage } from "./pages/Public.jsx";
import {
  AdminLayout,
  Login,
  Dashboard,
  ReviewsAdmin,
  CategoriesAdmin,
  TagsAdmin,
  ImagesAdmin,
} from "./pages/Admin.jsx";
import { ReviewEditor } from "./pages/ReviewEditor.jsx";
import { ReviewPage } from "./pages/ReviewPage.jsx";
import { SettingsAdmin } from "./pages/Settings.jsx";
import { defaultSettings } from "./site.js";
function RequireAdmin({ session, children }) {
  if (session === null)
    return <div className="loading full-height">Loading workspace...</div>;
  return session.authenticated ? children : <Navigate to="/login" replace />;
}
export default function App() {
  const [session, setSession] = useState(null),
    [settings, setSettings] = useState(defaultSettings),
    location = useLocation();
  useEffect(() => {
    api("/session")
      .then(setSession)
      .catch(() => setSession({ authenticated: false }));
  }, []);
  useEffect(() => {
    api("/settings")
      .then((data) => data && setSettings(data))
      .catch(() => {});
  }, []);
  useEffect(() => {
    document.title = `${settings.siteName} - Reviews from experience`;
  }, [settings.siteName]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const admin = location.pathname.startsWith("/admin");
  return (
    <>
      {!admin && <Header session={session} settings={settings} />}
      <Routes>
        <Route path="/" element={<Home settings={settings} />} />
        <Route
          path="/category/:id"
          element={<CategoryPage session={session} />}
        />
        <Route path="/search" element={<SearchPage />} />
        <Route
          path="/review/:slug"
          element={<ReviewPage session={session} />}
        />
        <Route path="/login" element={<Login onLogin={setSession} />} />
        <Route
          path="/admin/*"
          element={
            <RequireAdmin session={session}>
              <AdminLayout
                session={session}
                settings={settings}
                onLogout={() => setSession({ authenticated: false })}
              >
                <Routes>
                  <Route index element={<Dashboard />} />
                  <Route path="reviews" element={<ReviewsAdmin />} />
                  <Route
                    path="reviews/new"
                    element={
                      <ReviewEditor
                        maxUploadSizeMb={settings.maxUploadSizeMb || 15}
                      />
                    }
                  />
                  <Route
                    path="reviews/:id/edit"
                    element={
                      <ReviewEditor
                        maxUploadSizeMb={settings.maxUploadSizeMb || 15}
                      />
                    }
                  />
                  <Route path="categories" element={<CategoriesAdmin />} />
                  <Route path="tags" element={<TagsAdmin />} />
                  <Route path="images" element={<ImagesAdmin />} />
                  <Route
                    path="settings"
                    element={
                      <SettingsAdmin
                        session={session}
                        settings={settings}
                        onSettingsSaved={setSettings}
                      />
                    }
                  />
                  <Route path="*" element={<Navigate to="/admin" replace />} />
                </Routes>
              </AdminLayout>
            </RequireAdmin>
          }
        />
        <Route path="/:root" element={<RootPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!admin && <Footer settings={settings} />}
    </>
  );
}

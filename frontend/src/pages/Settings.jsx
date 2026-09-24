import React, { useEffect, useState } from "react";
import { Save, ShieldCheck } from "lucide-react";
import { api } from "../api.js";
import { FieldError, Message } from "../components.jsx";
import { validateSiteSettings } from "../validation.js";

const siteFields = [
  { key: "siteName", label: "Site name", max: 80 },
  { key: "siteTagline", label: "Footer tagline", max: 180 },
  { key: "heroEyebrow", label: "Hero label", max: 80 },
  { key: "heroLead", label: "Hero heading", max: 160 },
  { key: "heroHighlight", label: "Highlighted heading", max: 160 },
  {
    key: "heroDescription",
    label: "Hero description",
    max: 500,
    multiline: true,
  },
];

export function SettingsAdmin({ session, settings, onSettingsSaved }) {
  const [form, setForm] = useState(settings),
    [touched, setTouched] = useState({}),
    [attempted, setAttempted] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [password, setPassword] = useState({ current: "", next: "", confirm: "" }),
    [passwordTouched, setPasswordTouched] = useState({}),
    [passwordAttempted, setPasswordAttempted] = useState(false),
    [passwordBusy, setPasswordBusy] = useState(false),
    [passwordError, setPasswordError] = useState(""),
    [currentPasswordError, setCurrentPasswordError] = useState(""),
    [passwordSuccess, setPasswordSuccess] = useState("");

  useEffect(() => setForm(settings), [settings]);
  const errors = validateSiteSettings(form);
  const show = (key) => (attempted || touched[key] ? errors[key] : "");
  const passwordErrors = {
    current: password.current ? "" : "Enter your current password.",
    next: password.next.length >= 12 ? "" : "Use at least 12 characters.",
    confirm:
      password.confirm === password.next && password.confirm
        ? ""
        : "Passwords must match.",
  };
  if (password.next.length > 128)
    passwordErrors.next = "Use 128 characters or fewer.";
  if (password.next && password.next === password.current)
    passwordErrors.next = "Choose a different password.";
  const showPassword = (key) =>
    key === "current" && currentPasswordError
      ? currentPasswordError
      : passwordAttempted || passwordTouched[key]
        ? passwordErrors[key]
        : "";

  async function saveSite(event) {
    event.preventDefault();
    setAttempted(true);
    setError("");
    setSuccess("");
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      const updated = await api("/admin/settings", {
        method: "PATCH",
        body: JSON.stringify(form),
      });
      onSettingsSaved(updated);
      setSuccess(
        "Site settings saved. The public pages now use the updated text.",
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setPasswordAttempted(true);
    setPasswordError("");
    setCurrentPasswordError("");
    setPasswordSuccess("");
    if (Object.values(passwordErrors).some(Boolean)) return;
    setPasswordBusy(true);
    try {
      await api("/admin/password", {
        method: "PATCH",
        body: JSON.stringify({
          currentPassword: password.current,
          newPassword: password.next,
        }),
      });
      setPassword({ current: "", next: "", confirm: "" });
      setPasswordTouched({});
      setPasswordAttempted(false);
      setPasswordSuccess("Password changed successfully.");
    } catch (requestError) {
      if (/current password is incorrect/i.test(requestError.message))
        setCurrentPasswordError(requestError.message);
      else setPasswordError(requestError.message);
    } finally {
      setPasswordBusy(false);
    }
  }

  return (
    <div className="admin-content settings-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">CONFIGURATION</span>
          <h1>
            Settings<span>.</span>
          </h1>
          <p>Adjust the public site and manage your administrator account.</p>
        </div>
      </div>
      <div className="settings-grid">
        <form
          className="admin-panel settings-panel settings-form"
          onSubmit={saveSite}
          noValidate
        >
          <span className="eyebrow">PUBLIC WEBSITE</span>
          <h2>Site appearance</h2>
          <p>These words appear in the header, homepage, and footer.</p>
          <Message error={error} success={success} />
          {siteFields.map(({ key, label, max, multiline }) => {
            const message = show(key);
            const common = {
              id: `setting-${key}`,
              value: form[key] || "",
              maxLength: max + 1,
              "aria-invalid": !!message,
              "aria-describedby": message ? `setting-error-${key}` : undefined,
              onChange: (event) => {
                setForm((old) => ({ ...old, [key]: event.target.value }));
                setTouched((old) => ({ ...old, [key]: true }));
              },
              onBlur: () => setTouched((old) => ({ ...old, [key]: true })),
            };
            return (
              <label key={key} htmlFor={`setting-${key}`}>
                {label} <span className="required-mark">*</span>
                {multiline ? (
                  <textarea {...common} rows="4" />
                ) : (
                  <input {...common} />
                )}
                <span className="field-meta">
                  {String(form[key] || "").length} / {max}
                </span>
                <FieldError message={message} id={`setting-error-${key}`} />
              </label>
            );
          })}
          <button className="button primary" type="submit" disabled={saving}>
            <Save size={17} /> {saving ? "Saving..." : "Save site settings"}
          </button>
        </form>
        <div className="settings-side">
          <form
            className="admin-panel settings-panel settings-form"
            onSubmit={savePassword}
            noValidate
          >
            <span className="eyebrow">ACCOUNT SECURITY</span>
            <h2>Administrator</h2>
            <p>
              Signed in as <strong>{session?.email}</strong>
            </p>
            <Message error={passwordError} success={passwordSuccess} />
            {[
              ["current", "Current password", "current-password"],
              ["next", "New password", "new-password"],
              ["confirm", "Confirm new password", "new-password"],
            ].map(([key, label, autoComplete]) => {
              const message = showPassword(key);
              return (
                <label key={key} htmlFor={`password-${key}`}>
                  {label}
                  <input
                    id={`password-${key}`}
                    type="password"
                    autoComplete={autoComplete}
                    value={password[key]}
                    aria-invalid={!!message}
                    aria-describedby={
                      message ? `password-error-${key}` : undefined
                    }
                    onChange={(event) => {
                      setPassword((old) => ({
                        ...old,
                        [key]: event.target.value,
                      }));
                      setPasswordTouched((old) => ({ ...old, [key]: true }));
                      if (key === "current") setCurrentPasswordError("");
                    }}
                    onBlur={() =>
                      setPasswordTouched((old) => ({ ...old, [key]: true }))
                    }
                  />
                  <FieldError message={message} id={`password-error-${key}`} />
                </label>
              );
            })}
            <button
              className="button ghost"
              type="submit"
              disabled={passwordBusy}
            >
              <ShieldCheck size={17} />{" "}
              {passwordBusy ? "Updating..." : "Change password"}
            </button>
          </form>
          <div className="admin-panel settings-panel settings-facts">
            <span className="eyebrow">PLATFORM</span>
            <h2>Storage & templates</h2>
            <p>
              Upload limit:{" "}
              <strong>{settings.maxUploadSizeMb || 15} MB per image</strong>
            </p>
            <p>
              Product, Brand, Restaurant, and Food review templates are
              available automatically from each category root.
            </p>
            <p>Back up the PostgreSQL and uploads volumes together.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

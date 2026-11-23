import React, { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  FolderTree,
  Tags,
  Images,
  Settings,
  LogOut,
  Plus,
  Trash2,
  Copy,
  Archive,
  Eye,
  Edit3,
  ArrowRight,
  Save,
  Check,
} from "lucide-react";
import { api } from "../api.js";
import {
  Cover,
  Empty,
  FieldError,
  Message,
  Score,
  date,
  types,
  useDebouncedValue,
  useLoad,
} from "../components.jsx";
const nav = [
  ["/admin", "Dashboard", LayoutDashboard],
  ["/admin/reviews", "Reviews", FileText],
  ["/admin/categories", "Categories", FolderTree],
  ["/admin/tags", "Tags", Tags],
  ["/admin/images", "Images", Images],
  ["/admin/settings", "Settings", Settings],
];
export function Login({ onLogin }) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [touched, setTouched] = useState({}),
    [attempted, setAttempted] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    navigate = useNavigate();
  const emailError = !email.trim()
    ? "Enter your email address."
    : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ? "Enter a valid email address."
      : "";
  const passwordError = password ? "" : "Enter your password.";
  async function submit(e) {
    e.preventDefault();
    setAttempted(true);
    if (emailError || passwordError) return;
    setLoading(true);
    setError("");
    try {
      const session = await api("/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      onLogin(session);
      navigate("/admin");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit} noValidate>
        <div className="login-symbol">
          F<span>.</span>
        </div>
        <span className="eyebrow">YOUR PRIVATE WORKSPACE</span>
        <h1>Welcome back.</h1>
        <p>Sign in to manage your reviews and collections.</p>
        <Message error={error} />
        <label>
          Email address
          <input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setTouched((old) => ({ ...old, email: true }));
            }}
            onBlur={() => setTouched((old) => ({ ...old, email: true }))}
            aria-invalid={!!((touched.email || attempted) && emailError)}
            aria-describedby={
              (touched.email || attempted) && emailError
                ? "login-email-error"
                : undefined
            }
            autoComplete="username"
          />
          <FieldError
            message={(touched.email || attempted) && emailError}
            id="login-email-error"
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setTouched((old) => ({ ...old, password: true }));
            }}
            onBlur={() => setTouched((old) => ({ ...old, password: true }))}
            aria-invalid={!!((touched.password || attempted) && passwordError)}
            aria-describedby={
              (touched.password || attempted) && passwordError
                ? "login-password-error"
                : undefined
            }
            autoComplete="current-password"
          />
          <FieldError
            message={(touched.password || attempted) && passwordError}
            id="login-password-error"
          />
        </label>
        <button className="button primary" disabled={loading}>
          {loading ? "Signing in..." : "Sign in"} <ArrowRight size={17} />
        </button>
      </form>
    </div>
  );
}
export function AdminLayout({ children, session, settings, onLogout }) {
  const navigate = useNavigate();
  async function logout() {
    await api("/logout", { method: "POST" });
    onLogout();
    navigate("/");
  }
  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link className="brand" to="/">
          <span className="brand-mark">
            {settings.siteName.charAt(0).toUpperCase()}
          </span>
          <span>
            {settings.siteName}
            <span className="brand-dot">.</span>
          </span>
        </Link>
        <div className="admin-side-label">WORKSPACE</div>
        <nav>
          {nav.map(([path, label, Icon]) => (
            <NavLink key={path} end={path === "/admin"} to={path}>
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <span>{session.email?.slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>Administrator</strong>
              <small>{session.email}</small>
            </div>
          </div>
          <button onClick={logout}>
            <LogOut size={17} /> Sign out
          </button>
          <Link to="/">← View website</Link>
        </div>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  );
}
export function Dashboard() {
  const stats = useLoad("/admin/stats", []),
    reviews = useLoad("/reviews?admin=1&limit=5&sort=updated", []);
  const cards = [
    ["Total reviews", "total_reviews", FileText],
    ["Published", "published_reviews", Check],
    ["Drafts", "draft_reviews", Edit3],
    ["Categories", "categories", FolderTree],
    ["Images", "images", Images],
  ];
  return (
    <div className="admin-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">OVERVIEW</span>
          <h1>
            Your dashboard<span>.</span>
          </h1>
          <p>A clear view of everything in your review journal.</p>
        </div>
        <Link className="button primary" to="/admin/reviews/new">
          <Plus size={18} /> New review
        </Link>
      </div>
      <Message error={stats.error} />
      <div className="stat-grid">
        {cards.map(([label, key, Icon]) => (
          <div className="stat-card" key={key}>
            <Icon size={22} />
            <span>{label}</span>
            <strong>{stats.data?.[key] ?? "—"}</strong>
          </div>
        ))}
      </div>
      <div className="admin-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">RECENT ACTIVITY</span>
            <h2>Latest reviews</h2>
          </div>
          <Link to="/admin/reviews">
            View all <ArrowRight size={16} />
          </Link>
        </div>
        {reviews.error ? (
          <Message error={reviews.error} />
        ) : reviews.data?.length ? (
          <div className="admin-review-list">
            {reviews.data.map((r) => (
              <div className="admin-review-row" key={r.id}>
                <div className="mini-cover">
                  <Cover review={r} />
                </div>
                <div className="admin-review-title">
                  <strong>{r.title}</strong>
                  <small>
                    {r.category_name} · {types[r.review_type]?.short}
                  </small>
                </div>
                <span className={`status status-${r.status.toLowerCase()}`}>
                  {r.status}
                </span>
                <Score value={r.overall_score} />
                <Link to={`/admin/reviews/${r.id}/edit`}>
                  Edit <ArrowRight size={15} />
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="No reviews yet"
            body="Create your first review to start your journal."
          />
        )}
      </div>
      <div className="dashboard-note">
        <div>
          <span className="eyebrow">YOUR WORKFLOW</span>
          <h2>Write once. Publish beautifully.</h2>
          <p>
            Choose a category, fill in its review template, and the site takes
            care of the layout.
          </p>
        </div>
        <Link className="button ghost" to="/admin/reviews/new">
          Create a review <ArrowRight size={17} />
        </Link>
      </div>
    </div>
  );
}
export function ReviewsAdmin() {
  const [refresh, setRefresh] = useState(0),
    [status, setStatus] = useState(""),
    [search, setSearch] = useState(""),
    // One request after typing pauses, instead of one per keystroke.
    query = useDebouncedValue(search.trim()),
    state = useLoad(
      `/reviews?admin=1&limit=100&status=${status}&q=${encodeURIComponent(query)}&sort=updated`,
      [refresh, status, query],
    );
  async function action(method, path, question) {
    if (question && !confirm(question)) return;
    try {
      await api(path, { method });
      setRefresh((x) => x + 1);
    } catch (e) {
      alert(e.message);
    }
  }
  return (
    <div className="admin-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">CONTENT LIBRARY</span>
          <h1>
            Reviews<span>.</span>
          </h1>
          <p>Draft, publish, and manage every review from one place.</p>
        </div>
        <Link className="button primary" to="/admin/reviews/new">
          <Plus size={18} /> New review
        </Link>
      </div>
      <div className="admin-toolbar">
        <input
          placeholder="Search reviews..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option>DRAFT</option>
          <option>PUBLISHED</option>
          <option>ARCHIVED</option>
        </select>
      </div>
      {state.error ? (
        <Message error={state.error} />
      ) : state.data?.length ? (
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Review</th>
                <th>Type</th>
                <th>Category</th>
                <th>Rating</th>
                <th>Status</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {state.data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="table-review">
                      <div className="mini-cover">
                        <Cover review={r} />
                      </div>
                      <strong>{r.title}</strong>
                    </div>
                  </td>
                  <td>{types[r.review_type]?.short}</td>
                  <td>{r.category_name}</td>
                  <td>
                    <Score value={r.overall_score} />
                  </td>
                  <td>
                    <span className={`status status-${r.status.toLowerCase()}`}>
                      {r.status}
                    </span>
                  </td>
                  <td>{date(r.updated_at)}</td>
                  <td>
                    <div className="table-actions">
                      <Link title="View" to={`/review/${r.slug}`}>
                        <Eye size={17} />
                      </Link>
                      <Link title="Edit" to={`/admin/reviews/${r.id}/edit`}>
                        <Edit3 size={17} />
                      </Link>
                      <button
                        title="Duplicate"
                        onClick={() =>
                          action("POST", `/reviews/${r.id}/duplicate`)
                        }
                      >
                        <Copy size={17} />
                      </button>
                      <button
                        title="Archive"
                        onClick={() =>
                          action(
                            "POST",
                            `/reviews/${r.id}/archive`,
                            "Archive this review?",
                          )
                        }
                      >
                        <Archive size={17} />
                      </button>
                      <button
                        title="Delete"
                        onClick={() =>
                          action(
                            "DELETE",
                            `/reviews/${r.id}`,
                            `Delete “${r.title}” and its images permanently?`,
                          )
                        }
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="No reviews found"
          body="Create a review or adjust the filters."
        />
      )}
    </div>
  );
}
export function categoryOptions(categories, rootType = null, excludeId = null) {
  const byParent = new Map();
  for (const c of categories || []) {
    const list = byParent.get(c.parent_id) || [];
    list.push(c);
    byParent.set(c.parent_id, list);
  }
  const output = [];
  function walk(parent, depth) {
    for (const c of byParent.get(parent) || []) {
      if ((rootType && c.root_type !== rootType) || c.id === excludeId)
        continue;
      output.push({ category: c, depth });
      walk(c.id, depth + 1);
    }
  }
  walk(null, 0);
  return output;
}
export function CategoriesAdmin() {
  const [refresh, setRefresh] = useState(0),
    state = useLoad("/categories", [refresh]),
    [selected, setSelected] = useState(null),
    [form, setForm] = useState({ name: "", description: "", parentId: "" }),
    [touched, setTouched] = useState({}),
    [attempted, setAttempted] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const categories = state.data || [];
  function edit(c) {
    setSelected(c);
    setForm({
      name: c.name,
      description: c.description,
      parentId: c.parent_id || "",
    });
    setError("");
    setSuccess("");
    setTouched({});
    setAttempted(false);
  }
  function add(parent) {
    setSelected(null);
    setForm({
      name: "",
      description: "",
      parentId: parent?.id || categories.find((c) => c.is_root)?.id || "",
    });
    setError("");
    setSuccess("");
    setTouched({});
    setAttempted(false);
  }
  const nameError = !form.name.trim()
    ? "Enter a category name."
    : form.name.trim().length > 120
      ? "Use 120 characters or fewer."
      : "";
  const descriptionError =
    form.description.length > 600 ? "Use 600 characters or fewer." : "";
  const parentError =
    !selected?.is_root && !form.parentId ? "Choose a parent category." : "";
  const show = (key, message) => (attempted || touched[key] ? message : "");
  async function save(e) {
    e.preventDefault();
    setAttempted(true);
    if (nameError || descriptionError || parentError) return;
    setError("");
    try {
      if (selected)
        await api(`/categories/${selected.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...form,
            parentId: selected.is_root ? null : form.parentId,
          }),
        });
      else
        await api("/categories", {
          method: "POST",
          body: JSON.stringify(form),
        });
      setSuccess("Category saved.");
      setRefresh((x) => x + 1);
      setSelected(null);
      setForm({ name: "", description: "", parentId: form.parentId });
      setTouched({});
      setAttempted(false);
    } catch (e) {
      setError(e.message);
    }
  }
  async function remove() {
    if (!selected || !confirm(`Delete ${selected.name}?`)) return;
    try {
      await api(`/categories/${selected.id}`, { method: "DELETE" });
      setSelected(null);
      setRefresh((x) => x + 1);
      setSuccess("Category deleted.");
    } catch (e) {
      setError(e.message);
    }
  }
  const options = categoryOptions(
    categories,
    selected?.root_type || null,
    selected?.id,
  );
  return (
    <div className="admin-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">STRUCTURE</span>
          <h1>
            Categories<span>.</span>
          </h1>
          <p>
            Build as many levels as you need. Reviews can live at any level.
          </p>
        </div>
        <button className="button primary" onClick={() => add()}>
          <Plus size={18} /> New category
        </button>
      </div>
      <Message error={error || state.error} success={success} />
      <div className="admin-two-col">
        <div className="admin-panel category-tree">
          <div className="panel-head">
            <h2>Category tree</h2>
          </div>
          {categoryOptions(categories).map(({ category: c, depth }) => (
            <div
              key={c.id}
              className={`tree-row ${selected?.id === c.id ? "selected" : ""}`}
              style={{ paddingLeft: `${18 + depth * 20}px` }}
            >
              <button onClick={() => edit(c)}>
                <span className="tree-mark">
                  {c.is_root ? types[c.root_type]?.symbol : "↳"}
                </span>
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    {c.review_count} reviews · {c.subcategory_count}{" "}
                    subcategories
                  </small>
                </span>
              </button>
              {!c.is_root && (
                <button
                  className="icon-button"
                  title="Add subcategory"
                  onClick={() => add(c)}
                >
                  <Plus size={17} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="admin-panel edit-panel">
          <span className="eyebrow">
            {selected ? "EDIT CATEGORY" : "NEW CATEGORY"}
          </span>
          <h2>{selected ? selected.name : "Create a category"}</h2>
          <form onSubmit={save} noValidate>
            <label>
              Name
              <input
                disabled={selected?.is_root}
                value={form.name}
                onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                  setTouched((old) => ({ ...old, name: true }));
                }}
                onBlur={() => setTouched((old) => ({ ...old, name: true }))}
                aria-invalid={!!show("name", nameError)}
                aria-describedby={
                  show("name", nameError) ? "category-name-error" : undefined
                }
                maxLength="121"
              />
              <FieldError
                message={show("name", nameError)}
                id="category-name-error"
              />
            </label>
            <label>
              Description
              <textarea
                value={form.description}
                onChange={(e) => {
                  setForm({ ...form, description: e.target.value });
                  setTouched((old) => ({ ...old, description: true }));
                }}
                onBlur={() =>
                  setTouched((old) => ({ ...old, description: true }))
                }
                aria-invalid={!!show("description", descriptionError)}
                aria-describedby={
                  show("description", descriptionError)
                    ? "category-description-error"
                    : undefined
                }
                rows="3"
                maxLength="601"
              />
              <FieldError
                message={show("description", descriptionError)}
                id="category-description-error"
              />
            </label>
            <label>
              Parent category
              <select
                value={form.parentId}
                onChange={(e) => {
                  setForm({ ...form, parentId: e.target.value });
                  setTouched((old) => ({ ...old, parentId: true }));
                }}
                onBlur={() => setTouched((old) => ({ ...old, parentId: true }))}
                aria-invalid={!!show("parentId", parentError)}
                aria-describedby={
                  show("parentId", parentError)
                    ? "category-parent-error"
                    : undefined
                }
                disabled={selected?.is_root}
              >
                <option value="">Select a parent</option>
                {options.map(({ category: c, depth }) => (
                  <option key={c.id} value={c.id}>
                    {"— ".repeat(depth)}
                    {c.name}
                  </option>
                ))}
              </select>
              <FieldError
                message={show("parentId", parentError)}
                id="category-parent-error"
              />
            </label>
            <div className="form-actions">
              <button className="button primary" type="submit">
                <Save size={17} /> Save category
              </button>
              {selected && !selected.is_root && (
                <button
                  className="button danger"
                  type="button"
                  onClick={remove}
                >
                  <Trash2 size={16} /> Delete
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
export function TagsAdmin() {
  const [refresh, setRefresh] = useState(0),
    state = useLoad("/tags", [refresh]),
    [name, setName] = useState(""),
    [touched, setTouched] = useState(false),
    [attempted, setAttempted] = useState(false),
    [error, setError] = useState("");
  const nameError = !name.trim()
    ? "Enter a tag name."
    : name.trim().length > 60
      ? "Use 60 characters or fewer."
      : state.data?.some(
            (tag) => tag.name.toLowerCase() === name.trim().toLowerCase(),
          )
        ? "This tag already exists."
        : "";
  async function add(e) {
    e.preventDefault();
    setAttempted(true);
    if (nameError) return;
    try {
      await api("/tags", { method: "POST", body: JSON.stringify({ name }) });
      setName("");
      setRefresh((x) => x + 1);
      setError("");
      setTouched(false);
      setAttempted(false);
    } catch (e) {
      setError(e.message);
    }
  }
  async function remove(id) {
    if (!confirm("Delete this tag from all reviews?")) return;
    try {
      await api(`/tags/${id}`, { method: "DELETE" });
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <div className="admin-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">ORGANIZATION</span>
          <h1>
            Tags<span>.</span>
          </h1>
          <p>Reusable labels to help visitors find related reviews.</p>
        </div>
      </div>
      <Message error={error || state.error} />
      <form className="inline-form" onSubmit={add} noValidate>
        <div className="inline-field">
          <input
            placeholder="New tag name"
            aria-label="New tag name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setTouched(true);
            }}
            onBlur={() => setTouched(true)}
            aria-invalid={!!((touched || attempted) && nameError)}
            aria-describedby={
              (touched || attempted) && nameError ? "tag-name-error" : undefined
            }
            maxLength="61"
          />
          <FieldError
            message={(touched || attempted) && nameError}
            id="tag-name-error"
          />
        </div>
        <button className="button primary">
          <Plus size={17} /> Add tag
        </button>
      </form>
      <div className="admin-panel">
        {state.data?.length ? (
          <div className="tag-admin-list">
            {state.data.map((t) => (
              <div key={t.id}>
                <span>#{t.name}</span>
                <small>{t.review_count} reviews</small>
                <button
                  onClick={() => remove(t.id)}
                  aria-label={`Delete ${t.name}`}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="No tags yet"
            body="Tags can also be created while editing a review."
          />
        )}
      </div>
    </div>
  );
}
export function ImagesAdmin() {
  const [refresh, setRefresh] = useState(0),
    state = useLoad("/admin/images", [refresh]);
  async function remove(id) {
    if (!confirm("Delete this image permanently?")) return;
    try {
      await api(`/images/${id}`, { method: "DELETE" });
      setRefresh((x) => x + 1);
    } catch (e) {
      alert(e.message);
    }
  }
  return (
    <div className="admin-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">MEDIA LIBRARY</span>
          <h1>
            Images<span>.</span>
          </h1>
          <p>Every uploaded image, organized by its review.</p>
        </div>
      </div>
      <Message error={state.error} />
      {state.data?.length ? (
        <div className="media-grid">
          {state.data.map((i) => (
            <div className="media-card" key={i.id}>
              <img src={i.thumbnail_url} alt={i.original_filename} />
              <div>
                <strong>{i.review_title}</strong>
                <small>
                  {i.width} × {i.height} · {Math.round(i.size / 1024)} KB
                </small>
                <button onClick={() => remove(i.id)}>
                  <Trash2 size={15} /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          title="No images yet"
          body="Upload images while editing a review."
        />
      )}
    </div>
  );
}

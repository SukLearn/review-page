import React, { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Search,
  Menu,
  X,
  ArrowRight,
  Star,
  CalendarDays,
  ChevronRight,
  LogIn,
  LayoutDashboard,
} from "lucide-react";
import { api } from "./api.js";
import { formatDate } from "./format.js";
export const types = {
  PRODUCT: {
    label: "Product Reviews",
    short: "Products",
    path: "products",
    tone: "orange",
    symbol: "◈",
  },
  BRAND: {
    label: "Brand Reviews",
    short: "Brands",
    path: "brands",
    tone: "blue",
    symbol: "✦",
  },
  RESTAURANT: {
    label: "Restaurant Reviews",
    short: "Restaurants",
    path: "restaurants",
    tone: "violet",
    symbol: "✳",
  },
  FOOD: {
    label: "Food Reviews",
    short: "Food",
    path: "food",
    tone: "green",
    symbol: "✿",
  },
};
export const date = (value) => formatDate(value);
export function Score({ value, large = false }) {
  return value === null || value === undefined ? (
    <span className="score score-empty">Unrated</span>
  ) : (
    <span className={`score ${large ? "score-large" : ""}`}>
      <Star size={large ? 19 : 14} fill="currentColor" strokeWidth={0} />
      {Number(value).toFixed(1)}
      <small>/ 10</small>
    </span>
  );
}
export function Cover({ review, large = false }) {
  const url =
    review?.cover_url ||
    review?.images?.find((x) => x.is_cover)?.url ||
    review?.images?.[0]?.url;
  return url ? (
    <img src={url} alt={review.title} className="cover-img" />
  ) : (
    <div
      className={`cover-placeholder tone-${types[review?.review_type]?.tone || "orange"} ${large ? "cover-large" : ""}`}
    >
      <span className="placeholder-orbit orbit-one" />
      <span className="placeholder-orbit orbit-two" />
      <span className="placeholder-glyph">
        {types[review?.review_type]?.symbol || "◈"}
      </span>
      <span className="placeholder-label">
        {types[review?.review_type]?.short || "FIELDNOTES"}
      </span>
    </div>
  );
}
export function ReviewCard({ review }) {
  return (
    <Link className="review-card" to={`/review/${review.slug}`}>
      <div className="card-media">
        <Cover review={review} />
        <span className="card-type">{types[review.review_type]?.short}</span>
      </div>
      <div className="card-body">
        <div className="card-topline">
          <span>{review.category_name || review.trail?.at(-1)?.name}</span>
          {review.overall_score !== null &&
            review.overall_score !== undefined && (
              <Score value={review.overall_score} />
            )}
        </div>
        <h3>{review.title}</h3>
        {review.summary?.trim() && <p>{review.summary}</p>}
        <div className="card-footer">
          <span>
            <CalendarDays size={14} /> {date(review.updated_at)}
          </span>
          <span className="read-link">
            Read review <ArrowRight size={15} />
          </span>
        </div>
      </div>
    </Link>
  );
}
export function SectionHeader({
  eyebrow,
  title,
  description,
  link,
  linkText = "View all",
}) {
  return (
    <div className="section-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {link && (
        <Link className="section-link" to={link}>
          {linkText}
          <ArrowRight size={17} />
        </Link>
      )}
    </div>
  );
}
export function Empty({
  title = "Nothing here yet",
  body = "Reviews will appear here once published.",
}) {
  return (
    <div className="empty">
      <span>✳</span>
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}
export function Breadcrumbs({ trail = [], last }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link to="/">Home</Link>
      {trail.map((c) => (
        <React.Fragment key={c.id}>
          <ChevronRight size={14} />
          <Link
            to={
              c.is_root ? `/${types[c.root_type]?.path}` : `/category/${c.id}`
            }
          >
            {c.name}
          </Link>
        </React.Fragment>
      ))}
      {last && (
        <>
          <ChevronRight size={14} />
          <span>{last}</span>
        </>
      )}
    </nav>
  );
}
export function Header({ session, settings }) {
  const [menu, setMenu] = useState(false),
    [search, setSearch] = useState("");
  const navigate = useNavigate();
  useEffect(() => setMenu(false), [navigate]);
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/">
          <span className="brand-mark">
            {settings.siteName.charAt(0).toUpperCase()}
          </span>
          <span>
            {settings.siteName}
            <span className="brand-dot">.</span>
          </span>
        </Link>
        <nav className={`main-nav ${menu ? "open" : ""}`}>
          {Object.entries(types).map(([key, x]) => (
            <NavLink key={key} to={`/${x.path}`} onClick={() => setMenu(false)}>
              {x.short}
            </NavLink>
          ))}
        </nav>
        <div className="header-actions">
          <form
            className="header-search"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/search?q=${encodeURIComponent(search)}`);
              setSearch("");
              setMenu(false);
            }}
          >
            <Search size={18} />
            <input
              aria-label="Search reviews"
              placeholder="Search reviews..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <kbd>↵</kbd>
          </form>
          <Link
            className="admin-link"
            to={session?.authenticated ? "/admin" : "/login"}
          >
            {session?.authenticated ? (
              <LayoutDashboard size={18} />
            ) : (
              <LogIn size={18} />
            )}
            <span>{session?.authenticated ? "Dashboard" : "Admin"}</span>
          </Link>
          <button
            className="menu-toggle"
            onClick={() => setMenu(!menu)}
            aria-label="Toggle menu"
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
export function Footer({ settings }) {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div>
          <Link className="brand" to="/">
            <span className="brand-mark">
              {settings.siteName.charAt(0).toUpperCase()}
            </span>
            <span>
              {settings.siteName}
              <span className="brand-dot">.</span>
            </span>
          </Link>
          <p>{settings.siteTagline}</p>
        </div>
        <div className="footer-links">
          {Object.values(types).map((x) => (
            <Link key={x.path} to={`/${x.path}`}>
              {x.short}
            </Link>
          ))}
        </div>
        <span className="copyright">
          © {new Date().getFullYear()} {settings.siteName}
        </span>
      </div>
    </footer>
  );
}
export function useLoad(path, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: "" });
  useEffect(() => {
    if (!path) {
      setState({ data: null, loading: false, error: "" });
      return;
    }
    let active = true;
    setState((s) => ({ ...s, loading: true, error: "" }));
    api(path)
      .then((data) => active && setState({ data, loading: false, error: "" }))
      .catch(
        (e) =>
          active && setState({ data: null, loading: false, error: e.message }),
      );
    return () => {
      active = false;
    };
  }, [path, ...deps]);
  return state;
}
/** Returns `value` once it has stopped changing for `delay` ms (e.g. search-as-you-type). */
export function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
export function Message({ error, success }) {
  return error ? (
    <div className="alert error" role="alert">
      {error}
    </div>
  ) : success ? (
    <div className="alert success" role="status">
      {success}
    </div>
  ) : null;
}
export function FieldError({ message, id }) {
  return message ? (
    <small className="field-error" id={id} role="status">
      {message}
    </small>
  ) : null;
}

import React, { useEffect, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  SlidersHorizontal,
  Plus,
} from "lucide-react";
import { api } from "../api.js";
import {
  Breadcrumbs,
  Empty,
  Message,
  ReviewCard,
  Score,
  SectionHeader,
  date,
  types,
  useLoad,
} from "../components.jsx";
const categoryCopy = {
  PRODUCT:
    "Products put to the test, from daily essentials to the tech we live with.",
  BRAND:
    "A wider view of the names, values, and experiences behind the products.",
  RESTAURANT: "The meals, spaces, and people that make a place memorable.",
  FOOD: "From everyday staples to the occasional treat, tasted and considered.",
};
const categoryFeature = {
  PRODUCT: "Useful things, honestly reviewed.",
  BRAND: "The story behind the label.",
  RESTAURANT: "Good food. Good places.",
  FOOD: "A taste worth talking about.",
};
export function Home({ settings }) {
  const recent = useLoad("/reviews?limit=6&sort=newest", []),
    highest = useLoad("/reviews?limit=3&sort=highest", []),
    updated = useLoad("/reviews?limit=3&sort=updated", []);
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  return (
    <>
      <section className="hero">
        <div className="hero-grid container">
          <div className="hero-copy">
            <span className="eyebrow hero-kicker">
              <span className="live-dot" /> {settings.heroEyebrow}
            </span>
            <h1>
              {settings.heroLead} <em>{settings.heroHighlight}</em>
            </h1>
            <p>{settings.heroDescription}</p>
            <form
              className="hero-search"
              onSubmit={(e) => {
                e.preventDefault();
                navigate(`/search?q=${encodeURIComponent(q)}`);
              }}
            >
              <Search size={21} />
              <input
                aria-label="Search reviews"
                placeholder="What are you looking for?"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <button type="submit">
                Explore <ArrowRight size={17} />
              </button>
            </form>
            <div className="hero-foot">
              <span>INDEPENDENT REVIEWS</span>
              <span className="hero-separator" />
              <span>REAL WORLD EXPERIENCE</span>
            </div>
          </div>
          <div className="hero-art">
            <div className="art-disc art-disc-one" />
            <div className="art-disc art-disc-two" />
            <div className="art-card art-main">
              <span className="art-card-label">FIELD NOTES / 001</span>
              <div className="art-sculpture">
                <i />
                <i />
                <i />
              </div>
              <span className="art-card-bottom">
                Thoughtfully considered.
                <br />
                Simply explained.
              </span>
            </div>
            <div className="art-card art-small">
              <span>THE VERDICT</span>
              <strong>
                8.8<span>/10</span>
              </strong>
              <small>Worth a closer look ↗</small>
            </div>
            <span className="art-spark">✳</span>
          </div>
        </div>
      </section>
      <div className="container home-content">
        <section className="home-section">
          <SectionHeader
            eyebrow="EXPLORE THE JOURNAL"
            title="Find your next deep dive."
            description="Four worlds to explore. One place for the details that matter."
          />
          <div className="root-grid">
            {Object.entries(types).map(([key, type], index) => (
              <Link
                key={key}
                to={`/${type.path}`}
                className={`root-card tone-${type.tone}`}
              >
                <span className="root-index">0{index + 1} / 04</span>
                <span className="root-symbol">{type.symbol}</span>
                <div>
                  <h3>{type.label}</h3>
                  <p>{categoryCopy[key]}</p>
                  <span className="root-arrow">
                    <ArrowUpRight size={20} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
        <section className="home-section">
          <SectionHeader
            eyebrow="FRESH FROM THE JOURNAL"
            title="Recently reviewed."
            description="The latest notes, impressions, and verdicts."
            link="/search?sort=newest"
          />
          {recent.error ? (
            <Message error={recent.error} />
          ) : recent.loading ? (
            <div className="loading">Loading reviews...</div>
          ) : recent.data?.length ? (
            <div className="review-grid">
              {recent.data.map((r) => (
                <ReviewCard key={r.id} review={r} />
              ))}
            </div>
          ) : (
            <Empty />
          )}
        </section>
        <div className="split-section">
          <section>
            <SectionHeader
              eyebrow="TOP PICKS"
              title="Highest rated."
              link="/search?sort=highest"
            />
            {highest.data?.length ? (
              <div className="compact-list">
                {highest.data.map((r, i) => (
                  <Link
                    to={`/review/${r.slug}`}
                    key={r.id}
                    className="compact-item"
                  >
                    <span className="compact-number">0{i + 1}</span>
                    <div>
                      <h3>{r.title}</h3>
                      <p>
                        {types[r.review_type]?.short} · {r.category_name}
                      </p>
                    </div>
                    {r.overall_score !== null &&
                      r.overall_score !== undefined && (
                        <Score value={r.overall_score} />
                      )}
                  </Link>
                ))}
              </div>
            ) : (
              <Empty />
            )}
          </section>
          <section>
            <SectionHeader
              eyebrow="REVISITED"
              title="Recently updated."
              link="/search?sort=updated"
            />
            {updated.data?.length ? (
              <div className="compact-list">
                {updated.data.map((r, i) => (
                  <Link
                    to={`/review/${r.slug}`}
                    key={r.id}
                    className="compact-item"
                  >
                    <span className="compact-number">0{i + 1}</span>
                    <div>
                      <h3>{r.title}</h3>
                      <p>Updated {date(r.updated_at)}</p>
                    </div>
                    <ArrowUpRight size={18} />
                  </Link>
                ))}
              </div>
            ) : (
              <Empty />
            )}
          </section>
        </div>
      </div>
      <section className="closing-banner">
        <div className="container">
          <span className="eyebrow">A PLACE FOR PERSPECTIVE</span>
          <h2>Look closer. Choose better.</h2>
          <p>
            Every review is a little field note on what deserves your attention.
          </p>
          <Link to="/search">
            Browse all reviews <ArrowRight size={18} />
          </Link>
        </div>
      </section>
    </>
  );
}
function CategoryTile({ category }) {
  return (
    <Link className="category-tile" to={`/category/${category.id}`}>
      <span className="category-tile-icon">{category.name.slice(0, 1)}</span>
      <div>
        <h3>{category.name}</h3>
        <p>{category.description || "Explore this collection of reviews."}</p>
        <div className="category-counts">
          <span>{category.review_count} direct reviews</span>
          <span>·</span>
          <span>{category.subcategory_count} subcategories</span>
        </div>
      </div>
      <ArrowUpRight size={20} />
    </Link>
  );
}
export function RootPage() {
  const { root } = useParams(),
    type = Object.entries(types).find(([, x]) => x.path === root)?.[0],
    categories = useLoad("/categories", [root]),
    reviews = useLoad(`/reviews?type=${type || ""}&limit=100`, [type]);
  const rootCategory = categories.data?.find(
      (c) => c.is_root && c.root_type === type,
    ),
    children =
      categories.data?.filter((c) => c.parent_id === rootCategory?.id) || [];
  if (!type) return <Empty title="Section not found" />;
  return (
    <div className="container page-shell">
      <Breadcrumbs trail={rootCategory ? [rootCategory] : []} />
      <div className={`category-hero tone-${types[type].tone}`}>
        <div>
          <span className="eyebrow">THE COLLECTION / {root.toUpperCase()}</span>
          <h1>
            {types[type].label}
            <span>.</span>
          </h1>
          <p>
            {categoryFeature[type]} {categoryCopy[type]}
          </p>
        </div>
        <span className="category-hero-symbol">{types[type].symbol}</span>
      </div>
      <section className="content-section">
        <SectionHeader eyebrow="BROWSE BY TOPIC" title="Explore categories" />
        {categories.error ? (
          <Message error={categories.error} />
        ) : children.length ? (
          <div className="category-grid">
            {children.map((c) => (
              <CategoryTile key={c.id} category={c} />
            ))}
          </div>
        ) : (
          <Empty
            title="No categories yet"
            body="Create a category in the admin dashboard to organize this collection."
          />
        )}
      </section>
      <section className="content-section">
        <SectionHeader
          eyebrow="FROM THIS COLLECTION"
          title="All reviews"
          link={`/search?type=${type}`}
          linkText="Filter & sort"
        />
        {reviews.error ? (
          <Message error={reviews.error} />
        ) : reviews.loading ? (
          <div className="loading">Loading reviews...</div>
        ) : reviews.data?.length ? (
          <div className="review-grid">
            {reviews.data.map((r) => (
              <ReviewCard key={r.id} review={r} />
            ))}
          </div>
        ) : (
          <Empty />
        )}
      </section>
    </div>
  );
}
export function CategoryPage({ session }) {
  const { id } = useParams(),
    category = useLoad(`/categories/${id}`, [id]),
    reviews = useLoad(`/reviews?categoryId=${id}&limit=100`, [id]);
  const c = category.data;
  return (
    <div className="container page-shell">
      {category.error ? (
        <Message error={category.error} />
      ) : category.loading ? (
        <div className="loading">Loading category...</div>
      ) : (
        <>
          <Breadcrumbs trail={c.trail} />
          <div
            className={`category-hero inner tone-${types[c.root_type]?.tone}`}
          >
            <div>
              <span className="eyebrow">
                {types[c.root_type]?.label?.toUpperCase()} / COLLECTION
              </span>
              <h1>
                {c.name}
                <span>.</span>
              </h1>
              <p>{c.description || `Explore reviews in ${c.name}.`}</p>
              {session?.authenticated && (
                <Link
                  className="button primary"
                  to={`/admin/reviews/new?categoryId=${c.id}`}
                >
                  <Plus size={17} /> New Review
                </Link>
              )}
            </div>
            <span className="category-hero-symbol">
              {types[c.root_type]?.symbol}
            </span>
          </div>
          <section className="content-section">
            <SectionHeader eyebrow="GO DEEPER" title="Subcategories" />
            {c.children?.length ? (
              <div className="category-grid">
                {c.children.map((x) => (
                  <CategoryTile key={x.id} category={x} />
                ))}
              </div>
            ) : (
              <Empty
                title="No subcategories yet"
                body="Reviews can live directly in this category."
              />
            )}
          </section>
          <section className="content-section">
            <SectionHeader
              eyebrow="IN THIS CATEGORY"
              title="Reviews"
              description="Reviews filed directly here."
              link={`/search?categoryId=${id}`}
              linkText="Filter & sort"
            />
            {reviews.error ? (
              <Message error={reviews.error} />
            ) : reviews.loading ? (
              <div className="loading">Loading reviews...</div>
            ) : reviews.data?.length ? (
              <div className="review-grid">
                {reviews.data.map((r) => (
                  <ReviewCard key={r.id} review={r} />
                ))}
              </div>
            ) : (
              <Empty />
            )}
          </section>
        </>
      )}
    </div>
  );
}
export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams(),
    [draft, setDraft] = useState(searchParams.get("q") || "");
  useEffect(
    () => setDraft(searchParams.get("q") || ""),
    [searchParams.get("q")],
  );
  const query = searchParams.toString(),
    categories = useLoad("/categories", []),
    tags = useLoad("/tags", []);
  function set(key, value) {
    const next = new URLSearchParams(searchParams);
    value ? next.set(key, value) : next.delete(key);
    setSearchParams(next);
  }
  return (
    <div className="container page-shell">
      <span className="eyebrow">THE ARCHIVE</span>
      <div className="search-title">
        <h1>
          Explore reviews<span>.</span>
        </h1>
        <p>Find what you are looking for, or discover something unexpected.</p>
      </div>
      <form
        className="search-page-form"
        onSubmit={(e) => {
          e.preventDefault();
          set("q", draft);
        }}
      >
        <Search size={21} />
        <input
          aria-label="Search reviews"
          placeholder="Search products, brands, places, and more..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit">Search</button>
      </form>
      <div className="filters">
        <span>
          <SlidersHorizontal size={17} /> Filter & sort
        </span>
        <select
          aria-label="Review type"
          value={searchParams.get("type") || ""}
          onChange={(e) => set("type", e.target.value)}
        >
          <option value="">All types</option>
          {Object.entries(types).map(([key, x]) => (
            <option key={key} value={key}>
              {x.short}
            </option>
          ))}
        </select>
        <select
          aria-label="Category"
          value={searchParams.get("categoryId") || ""}
          onChange={(e) => set("categoryId", e.target.value)}
        >
          <option value="">All categories</option>
          {categories.data
            ?.filter(
              (c) =>
                !searchParams.get("type") ||
                c.root_type === searchParams.get("type"),
            )
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
        <select
          aria-label="Tag"
          value={searchParams.get("tag") || ""}
          onChange={(e) => set("tag", e.target.value)}
        >
          <option value="">All tags</option>
          {tags.data?.map((t) => (
            <option key={t.id} value={t.slug}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Minimum rating"
          value={searchParams.get("minRating") || ""}
          onChange={(e) => set("minRating", e.target.value)}
        >
          <option value="">Any rating</option>
          <option value="7">7+</option>
          <option value="8">8+</option>
          <option value="9">9+</option>
        </select>
        {["PRODUCT", "FOOD"].includes(searchParams.get("type")) && (
          <>
            <input
              aria-label="Brand"
              placeholder="Brand"
              value={searchParams.get("brand") || ""}
              onChange={(e) => set("brand", e.target.value)}
            />
            <input
              aria-label="Minimum price"
              type="number"
              min="0"
              placeholder="Min price"
              value={searchParams.get("minPrice") || ""}
              onChange={(e) => set("minPrice", e.target.value)}
            />
            <input
              aria-label="Maximum price"
              type="number"
              min="0"
              placeholder="Max price"
              value={searchParams.get("maxPrice") || ""}
              onChange={(e) => set("maxPrice", e.target.value)}
            />
          </>
        )}
        {searchParams.get("type") === "RESTAURANT" && (
          <>
            <input
              aria-label="Cuisine"
              placeholder="Cuisine"
              value={searchParams.get("cuisine") || ""}
              onChange={(e) => set("cuisine", e.target.value)}
            />
            <input
              aria-label="Location"
              placeholder="Location"
              value={searchParams.get("location") || ""}
              onChange={(e) => set("location", e.target.value)}
            />
            <select
              aria-label="Price range"
              value={searchParams.get("priceRange") || ""}
              onChange={(e) => set("priceRange", e.target.value)}
            >
              <option value="">Any price</option>
              {["$", "$$", "$$$", "$$$$"].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </>
        )}
        <select
          aria-label="Sort"
          value={searchParams.get("sort") || "newest"}
          onChange={(e) => set("sort", e.target.value)}
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="highest">Highest rated</option>
          <option value="lowest">Lowest rated</option>
          <option value="updated">Recently updated</option>
        </select>
      </div>
      <SearchResults key={query} query={query} />
    </div>
  );
}
function SearchResults({ query }) {
  const [items, setItems] = useState([]),
    [offset, setOffset] = useState(0),
    [loading, setLoading] = useState(true),
    [hasMore, setHasMore] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api(`/search?${query}${query ? "&" : ""}limit=24&offset=${offset}`)
      .then((page) => {
        if (!active) return;
        setItems((old) => (offset === 0 ? page : [...old, ...page]));
        setHasMore(page.length === 24);
        setLoading(false);
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [query, offset]);
  return (
    <>
      <div className="result-line">
        {loading && !items.length
          ? "Searching..."
          : `Showing ${items.length} reviews`}
      </div>
      <Message error={error} />
      {items.length ? (
        <>
          <div className="review-grid">
            {items.map((review) => (
              <ReviewCard key={review.id} review={review} />
            ))}
          </div>
          {hasMore && (
            <button
              className="button ghost load-more"
              disabled={loading}
              onClick={() => setOffset((value) => value + 24)}
            >
              {loading ? "Loading..." : "Load more reviews"}
            </button>
          )}
        </>
      ) : !loading && !error ? (
        <Empty
          title="No reviews found"
          body="Try another search or clear some filters."
        />
      ) : null}
    </>
  );
}

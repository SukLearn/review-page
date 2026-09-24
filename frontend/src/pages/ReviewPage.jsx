import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Tag,
  X,
} from "lucide-react";
import {
  Breadcrumbs,
  Cover,
  Message,
  Score,
  date,
  types,
  useLoad,
} from "../components.jsx";
import { hasMeaningfulRichText } from "../validation.js";
export function ReviewPage({ session }) {
  const { slug } = useParams(),
    { data: r, loading, error } = useLoad(`/reviews/${slug}`, [slug]);
  const [lightbox, setLightbox] = useState(-1);
  useEffect(() => {
    function key(e) {
      if (e.key === "Escape") setLightbox(-1);
      if (e.key === "ArrowRight")
        setLightbox((i) =>
          i < 0 ? i : Math.min(i + 1, (r?.images?.length || 1) - 1),
        );
      if (e.key === "ArrowLeft") setLightbox((i) => Math.max(i - 1, 0));
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [r]);
  if (error)
    return (
      <div className="container page-shell">
        <Message error={error} />
      </div>
    );
  if (loading || !r)
    return (
      <div className="container page-shell loading">Loading review...</div>
    );
  const type = types[r.review_type],
    pros = r.points.filter((x) => x.type === "PRO"),
    cons = r.points.filter((x) => x.type === "CON");
  return (
    <article className="review-page">
      <div className="container">
        <Breadcrumbs trail={r.trail} last={r.title} />
        <div className="review-head">
          <div>
            <span className={`type-pill tone-${type?.tone}`}>
              {type?.symbol} {type?.label}
            </span>
            {r.status !== "PUBLISHED" && (
              <span className="draft-pill">{r.status} PREVIEW</span>
            )}
            {r.logo_url && (
              <img
                className="brand-logo"
                src={r.logo_url}
                alt={`${r.title} logo`}
              />
            )}
            <h1>
              {r.title}
              <span>.</span>
            </h1>
            {r.summary?.trim() && <p>{r.summary}</p>}
            <div className="review-meta">
              <span>
                <CalendarDays size={16} /> Reviewed{" "}
                {date(r.review_date || r.created_at)}
              </span>
              <span>Updated {date(r.updated_at)}</span>
              {session?.authenticated && (
                <Link to={`/admin/reviews/${r.id}/edit`}>Edit review ↗</Link>
              )}
            </div>
          </div>
          {r.overall_score !== null && r.overall_score !== undefined && (
            <div className="review-head-score">
              <span>THE OVERALL VERDICT</span>
              <Score value={r.overall_score} large />
            </div>
          )}
        </div>
        {r.images?.length > 0 && (
          <div className="review-cover">
            <Cover review={r} large />
            <button
              className="cover-photo-count"
              onClick={() => setLightbox(0)}
            >
              View {r.images.length} photo{r.images.length !== 1 ? "s" : ""} ↗
            </button>
          </div>
        )}
        <div className="review-columns">
          <main className="review-main">
            {r.summary?.trim() && (
              <div className="article-intro">
                <span className="eyebrow">AT A GLANCE</span>
                <h2>The short take.</h2>
                <p>{r.summary}</p>
              </div>
            )}
            {[
              ["ingredients", "Ingredients"],
              ["nutrition", "Nutrition information"],
              ["productsUsed", "Products used"],
            ]
              .filter(([key]) => String(r.details?.[key] || "").trim())
              .map(([key, title]) => (
                <section className="article-section" key={key}>
                  <span className="eyebrow">REFERENCE</span>
                  <h2>{title}</h2>
                  <p className="plain-detail">{r.details[key]}</p>
                </section>
              ))}
            {r.ratings.length > 0 && (
              <section className="article-section">
                <span className="eyebrow">THE BREAKDOWN</span>
                <h2>Ratings</h2>
                <div className="rating-list">
                  {r.ratings.map((x) => (
                    <div className="rating-row" key={x.id}>
                      <span>{x.label}</span>
                      <div className="rating-track">
                        <span style={{ width: `${Number(x.score) * 10}%` }} />
                      </div>
                      <strong>{Number(x.score).toFixed(1)}</strong>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {(pros.length > 0 || cons.length > 0) && (
              <section className="article-section">
                <span className="eyebrow">THE TRADEOFFS</span>
                <h2>What stands out</h2>
                <div className="pro-con-grid">
                  {pros.length > 0 && (
                    <div className="points-block pros">
                      <h3>The good</h3>
                      {pros.map((x) => (
                        <p key={x.id}>
                          <span>+</span>
                          {x.text}
                        </p>
                      ))}
                    </div>
                  )}
                  {cons.length > 0 && (
                    <div className="points-block cons">
                      <h3>To consider</h3>
                      {cons.map((x) => (
                        <p key={x.id}>
                          <span>−</span>
                          {x.text}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}
            {hasMeaningfulRichText(r.body) && (
              <section className="article-section">
                <span className="eyebrow">THE FULL STORY</span>
                <h2>Review</h2>
                <div
                  className="rich-content"
                  dangerouslySetInnerHTML={{ __html: r.body }}
                />
              </section>
            )}
            {r.sections
              .filter((section) => hasMeaningfulRichText(section.content))
              .map((section) => (
                <section className="article-section" key={section.id}>
                  <span className="eyebrow">THE DETAILS</span>
                  <h2>{section.title}</h2>
                  <div
                    className="rich-content"
                    dangerouslySetInnerHTML={{ __html: section.content }}
                  />
                </section>
              ))}
            {r.dishes.length > 0 && (
              <section className="article-section">
                <span className="eyebrow">FROM THE MENU</span>
                <h2>What I ordered</h2>
                <div className="dish-list">
                  {r.dishes.map((d) => {
                    const image = r.images.find((i) => i.id === d.image_id);
                    return (
                      <div key={d.id} className="dish">
                        {image && (
                          <img
                            className="dish-image"
                            src={image.thumbnail_url}
                            alt={d.name}
                          />
                        )}
                        <div>
                          <h3>{d.name}</h3>
                          {d.comment?.trim() && <p>{d.comment}</p>}
                        </div>
                        {(d.price?.trim() || d.score !== null) && (
                          <div>
                            {d.price?.trim() && <strong>{d.price}</strong>}
                            {d.score !== null && <Score value={d.score} />}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            {r.images.length > 1 && (
              <section className="article-section">
                <span className="eyebrow">A CLOSER LOOK</span>
                <h2>Image gallery</h2>
                <div className="gallery-grid">
                  {r.images.map((img, i) => (
                    <button key={img.id} onClick={() => setLightbox(i)}>
                      <img
                        src={img.thumbnail_url}
                        alt={`${r.title} image ${i + 1}`}
                      />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {r.tags.length > 0 && (
              <div className="tag-list">
                <Tag size={16} />
                {r.tags.map((t) => (
                  <Link key={t.id} to={`/search?tag=${t.slug}`}>
                    {t.name}
                  </Link>
                ))}
              </div>
            )}
          </main>
          <aside className="review-sidebar">
            <div className="sidebar-card">
              <span className="eyebrow">REVIEW DETAILS</span>
              <h3>At a glance</h3>
              {Object.entries(r.details || {})
                .filter(
                  ([key, value]) =>
                    String(value || "").trim() &&
                    !["ingredients", "nutrition", "productsUsed"].includes(key),
                )
                .map(([key, value]) => (
                  <div className="detail-row" key={key}>
                    <span>
                      {key
                        .replace(/([A-Z])/g, " $1")
                        .replace(/^./, (m) => m.toUpperCase())}
                    </span>
                    {key === "website" || key === "mapsUrl" ? (
                      <a href={value} target="_blank" rel="noopener noreferrer">
                        Visit link <ExternalLink size={12} />
                      </a>
                    ) : (
                      <strong>{value}</strong>
                    )}
                  </div>
                ))}
              <div className="detail-row">
                <span>Category</span>
                <strong>{r.trail.at(-1)?.name}</strong>
              </div>
            </div>
            {r.related.length > 0 && (
              <div className="sidebar-card">
                <span className="eyebrow">KEEP EXPLORING</span>
                <h3>Related reviews</h3>
                {r.related.map((x) => (
                  <Link
                    className="related-link"
                    to={`/review/${x.slug}`}
                    key={x.id}
                  >
                    <span>{x.title}</span>
                    <ArrowUpRight size={16} />
                  </Link>
                ))}
              </div>
            )}
          </aside>
        </div>
      </div>
      {lightbox >= 0 && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Image gallery"
        >
          <button
            className="lightbox-close"
            onClick={() => setLightbox(-1)}
            aria-label="Close gallery"
          >
            <X />
          </button>
          <button
            onClick={() =>
              setLightbox((lightbox - 1 + r.images.length) % r.images.length)
            }
            aria-label="Previous image"
          >
            <ChevronLeft />
          </button>
          <img
            src={r.images[lightbox]?.url}
            alt={`${r.title} image ${lightbox + 1}`}
          />
          <button
            onClick={() => setLightbox((lightbox + 1) % r.images.length)}
            aria-label="Next image"
          >
            <ChevronRight />
          </button>
          <span>
            {lightbox + 1} / {r.images.length}
          </span>
        </div>
      )}
    </article>
  );
}

import React, { useEffect, useId, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Archive,
  Bold,
  Check,
  Eye,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Plus,
  Save,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { api, uploadImages } from "../api.js";
import { FieldError, Message, useLoad } from "../components.jsx";
import { validateReview } from "../validation.js";
import { categoryOptions } from "./Admin.jsx";
// Rendered as a <div>, not a <label>: a label forwards every click inside it to its first
// labelable descendant — here the "Heading" toolbar button — so clicking into the text
// area used to turn the current paragraph into an <h2>.
function RichEditor({ label, value, onChange, placeholder }) {
  const ref = useRef(null);
  const labelId = useId();
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value)
      ref.current.innerHTML = value || "";
  }, [value]);
  function command(type, arg) {
    ref.current?.focus();
    document.execCommand(type, false, arg);
    onChange(ref.current?.innerHTML || "");
  }
  return (
    <div className="rich-field">
      <span className="rich-field-label" id={labelId}>
        {label}
      </span>
      <div className="rich-editor">
        <div
          className="rich-toolbar"
          role="toolbar"
          aria-label={`${label} formatting`}
        >
          <button
            type="button"
            title="Heading"
            onClick={() => command("formatBlock", "h2")}
          >
            <Heading2 size={17} />
          </button>
          <button type="button" title="Bold" onClick={() => command("bold")}>
            <Bold size={17} />
          </button>
          <button
            type="button"
            title="Italic"
            onClick={() => command("italic")}
          >
            <Italic size={17} />
          </button>
          <button
            type="button"
            title="Bullet list"
            onClick={() => command("insertUnorderedList")}
          >
            <List size={17} />
          </button>
          <button
            type="button"
            title="Numbered list"
            onClick={() => command("insertOrderedList")}
          >
            <ListOrdered size={17} />
          </button>
          <button
            type="button"
            title="Link"
            onClick={() => {
              const url = prompt("Link URL (https://...)");
              if (url && /^https?:\/\//.test(url)) command("createLink", url);
            }}
          >
            <Link2 size={17} />
          </button>
        </div>
        <div
          ref={ref}
          className="rich-area"
          contentEditable
          role="textbox"
          aria-multiline="true"
          aria-labelledby={labelId}
          suppressContentEditableWarning
          data-placeholder={placeholder || "Write your thoughts here..."}
          onInput={(e) => onChange(e.currentTarget.innerHTML)}
        />
      </div>
    </div>
  );
}
function QueuedImage({ file }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img src={url} alt={file.name} /> : null;
}
const emptyForm = {
  title: "",
  summary: "",
  categoryId: "",
  body: "",
  details: {},
  overallMode: "MANUAL",
  overallScore: "",
  status: "DRAFT",
  reviewDate: "",
  notes: "",
  ratings: [],
  points: [],
  sections: [],
  tags: [],
  relatedIds: [],
  dishes: [],
};
export function ReviewEditor({ maxUploadSizeMb = 15 }) {
  const { id } = useParams(),
    [searchParams] = useSearchParams(),
    location = useLocation(),
    navigate = useNavigate(),
    categories = useLoad("/categories", []),
    templates = useLoad("/templates", []),
    allReviews = useLoad("/reviews?admin=1&limit=100", []),
    existing = useLoad(id ? `/reviews/${id}` : null, [id]),
    [form, setForm] = useState({
      ...emptyForm,
      categoryId: searchParams.get("categoryId") || "",
    }),
    [files, setFiles] = useState([]),
    [drag, setDrag] = useState(false),
    [uploadProgress, setUploadProgress] = useState(null),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(location.state?.uploadError || ""),
    [success, setSuccess] = useState(""),
    [images, setImages] = useState([]),
    [logoId, setLogoId] = useState(null),
    [touched, setTouched] = useState({}),
    [attempted, setAttempted] = useState(false),
    [attemptedStatus, setAttemptedStatus] = useState(null),
    [uploadError, setUploadError] = useState(""),
    fileInput = useRef();
  useEffect(() => {
    if (id && existing.data) {
      const r = existing.data;
      setForm({
        title: r.title,
        summary: r.summary,
        categoryId: r.category_id,
        body: r.body,
        details: r.details || {},
        overallMode: r.overall_mode,
        overallScore: r.overall_score ?? "",
        status: r.status,
        reviewDate: r.review_date?.slice(0, 10) || "",
        notes: r.notes,
        ratings: r.ratings.map((x) => ({ key: x.key, score: x.score })),
        points: r.points.map((x) => ({ type: x.type, text: x.text })),
        sections: r.sections.map((x) => ({ key: x.key, content: x.content })),
        tags: r.tags.map((x) => x.name),
        relatedIds: r.manual_related.map((x) => x.id),
        dishes: r.dishes.map((d) => ({ ...d, imageId: d.image_id })),
      });
      setImages(r.images || []);
      setLogoId(r.logo_image_id || null);
    }
  }, [id, existing.data]);
  const selectedCategory = categories.data?.find(
      (c) => c.id === form.categoryId,
    ),
    root = selectedCategory?.root_type,
    template = templates.data?.[root];
  const validation = validateReview(form, {
    status: attemptedStatus || form.status,
    files,
    maxFileMb: maxUploadSizeMb,
    template,
  });
  const showError = (key) =>
    attempted || touched[key] || touched[key.split(".")[0]]
      ? validation[key]
      : "";
  const markTouched = (key) =>
    setTouched((current) => ({ ...current, [key]: true }));
  const catOptions = categoryOptions(categories.data);
  const ratingValue = (key) =>
    form.ratings.find((x) => x.key === key)?.score ?? "";
  const sectionValue = (key) =>
    form.sections.find((x) => x.key === key)?.content ?? "";
  function field(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
    markTouched(key);
  }
  function detail(key, value) {
    setForm((f) => ({ ...f, details: { ...f.details, [key]: value } }));
    markTouched(`detail.${key}`);
  }
  function rating(key, value) {
    setForm((f) => ({
      ...f,
      ratings: [
        ...f.ratings.filter((x) => x.key !== key),
        { key, score: value },
      ],
    }));
    markTouched(`rating.${key}`);
  }
  function section(key, value) {
    setForm((f) => ({
      ...f,
      sections: [
        ...f.sections.filter((x) => x.key !== key),
        { key, content: value },
      ],
    }));
  }
  function point(type) {
    setForm((f) => ({ ...f, points: [...f.points, { type, text: "" }] }));
  }
  function addFiles(list) {
    const incoming = [...list];
    const types = ["image/jpeg", "image/png", "image/webp"];
    const accepted = incoming.filter(
      (file) =>
        types.includes(file.type) && file.size <= maxUploadSizeMb * 1024 * 1024,
    );
    if (incoming.some((file) => !types.includes(file.type)))
      setUploadError("Only JPEG, PNG, and WebP images are accepted.");
    else if (incoming.some((file) => file.size > maxUploadSizeMb * 1024 * 1024))
      setUploadError(`Each image must be ${maxUploadSizeMb} MB or smaller.`);
    else if (files.length + accepted.length > 12)
      setUploadError("Upload no more than 12 images at once.");
    else setUploadError("");
    setFiles((old) => [...old, ...accepted].slice(0, 12));
    markTouched("files");
  }
  async function save(status, preview = false) {
    const issues = validateReview(form, {
      status,
      files,
      maxFileMb: maxUploadSizeMb,
      template,
    });
    setAttempted(true);
    setAttemptedStatus(status);
    if (Object.keys(issues).length) {
      setError("Please fix the highlighted fields before saving.");
      requestAnimationFrame(() =>
        document.querySelector('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    let result;
    try {
      result = await api(id ? `/reviews/${id}` : "/reviews", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify({ ...form, status }),
      });
      if (files.length)
        await uploadImages(result.id, files, {
          onProgress: setUploadProgress,
          onFileUploaded: (file) =>
            setFiles((queue) => queue.filter((queued) => queued !== file)),
        });
      setForm((f) => ({ ...f, status }));
      setSuccess(
        status === "PUBLISHED"
          ? "Review published successfully."
          : status === "ARCHIVED"
            ? "Review archived."
            : "Draft saved successfully.",
      );
      if (preview) navigate(`/review/${result.slug}`);
      else navigate(`/admin/reviews/${result.id}/edit`, { replace: true });
      if (id) {
        const updated = await api(`/reviews/${result.id}`);
        setImages(updated.images);
      }
    } catch (e) {
      if (result && !id)
        navigate(`/admin/reviews/${result.id}/edit`, {
          replace: true,
          state: {
            uploadError: `Review saved, but image upload failed: ${e.message}`,
          },
        });
      else {
        setError(
          result
            ? `Review saved, but image upload failed: ${e.message}`
            : e.message,
        );
        window.scrollTo(0, 0);
        // Show images that were uploaded before the failure.
        if (result)
          api(`/reviews/${result.id}`)
            .then((updated) => setImages(updated.images))
            .catch(() => {});
      }
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  }
  async function imageAction(path, body) {
    try {
      await api(path, { method: "PATCH", body: JSON.stringify(body) });
      const updated = await api(`/reviews/${id}`);
      setImages(updated.images);
    } catch (e) {
      setError(e.message);
    }
  }
  async function removeImage(imageId) {
    if (!confirm("Delete this image?")) return;
    try {
      await api(`/images/${imageId}`, { method: "DELETE" });
      setImages((x) => x.filter((i) => i.id !== imageId));
    } catch (e) {
      setError(e.message);
    }
  }
  async function moveImage(index, delta) {
    const next = [...images],
      newIndex = index + delta;
    if (newIndex < 0 || newIndex >= next.length) return;
    [next[index], next[newIndex]] = [next[newIndex], next[index]];
    await imageAction(`/reviews/${id}/images/order`, {
      ids: next.map((x) => x.id),
    });
  }
  return (
    <div className="admin-content editor-content">
      <div className="admin-page-head">
        <div>
          <span className="eyebrow">
            {id ? "EDIT REVIEW" : "CREATE REVIEW"}
          </span>
          <h1>
            {id ? "Shape the story." : "A new field note."}
            <span></span>
          </h1>
          <p>
            Choose a category and complete the fields. Your review page builds
            itself.
          </p>
        </div>
        <Link className="button ghost" to="/admin/reviews">
          ← All reviews
        </Link>
      </div>
      <Message
        error={error || categories.error || templates.error}
        success={success}
      />
      <div className="editor-layout">
        <div className="editor-main">
          <div className="editor-card">
            <div className="editor-card-head">
              <span className="step-number">01</span>
              <div>
                <h2>Start with the basics</h2>
                <p>Where does this review belong?</p>
              </div>
            </div>
            <div className="field-grid">
              <label className="full">
                Category <span>*</span>
                <select
                  value={form.categoryId}
                  aria-invalid={!!showError("categoryId")}
                  aria-describedby={
                    showError("categoryId") ? "error-categoryId" : undefined
                  }
                  onChange={(e) => {
                    markTouched("categoryId");
                    setForm((f) => {
                      const nextRoot = categories.data?.find(
                        (c) => c.id === e.target.value,
                      )?.root_type;
                      return {
                        ...f,
                        categoryId: e.target.value,
                        ...(nextRoot !== root
                          ? {
                              details: {},
                              ratings: [],
                              sections: [],
                              dishes: [],
                            }
                          : {}),
                      };
                    });
                  }}
                  disabled={!!id}
                >
                  <option value="">Select a category</option>
                  {catOptions.map(({ category: c, depth }) => (
                    <option key={c.id} value={c.id}>
                      {"— ".repeat(depth)}
                      {c.name}
                    </option>
                  ))}
                </select>
                <FieldError
                  message={showError("categoryId")}
                  id="error-categoryId"
                />
              </label>
              {template && (
                <div className="template-notice full">
                  <span>{template.icon}</span>
                  <div>
                    <strong>{template.label} template selected</strong>
                    <small>
                      Fields and sections are ready for this category.
                    </small>
                  </div>
                </div>
              )}
              <label className="full">
                {template?.titleLabel || "Review title"} <span>*</span>
                <input
                  value={form.title}
                  onChange={(e) => field("title", e.target.value)}
                  onBlur={() => markTouched("title")}
                  aria-invalid={!!showError("title")}
                  aria-describedby={
                    showError("title") ? "error-title" : undefined
                  }
                  maxLength="180"
                  placeholder="Give this review a clear title"
                />
                <FieldError message={showError("title")} id="error-title" />
              </label>
              <label className="full">
                Short summary <span>* for publishing</span>
                <textarea
                  rows="3"
                  value={form.summary}
                  onChange={(e) => field("summary", e.target.value)}
                  onBlur={() => markTouched("summary")}
                  aria-invalid={!!showError("summary")}
                  aria-describedby={
                    showError("summary") ? "error-summary" : undefined
                  }
                  maxLength="800"
                  placeholder="The most important takeaway in a sentence or two"
                />
                <FieldError message={showError("summary")} id="error-summary" />
              </label>
              <label>
                Review date
                <input
                  type="date"
                  value={form.reviewDate}
                  onChange={(e) => field("reviewDate", e.target.value)}
                  aria-invalid={!!showError("reviewDate")}
                  aria-describedby={
                    showError("reviewDate") ? "error-reviewDate" : undefined
                  }
                />
                <FieldError
                  message={showError("reviewDate")}
                  id="error-reviewDate"
                />
              </label>
              <label>
                Tags
                <input
                  value={form.tags.join(", ")}
                  onChange={(e) =>
                    field(
                      "tags",
                      e.target.value.split(",").map((x) => x.trim()),
                    )
                  }
                  placeholder="audio, wireless, value"
                  aria-invalid={!!showError("tags")}
                  aria-describedby={
                    showError("tags") ? "error-tags" : undefined
                  }
                />
                <small>Separate tags with commas.</small>
                <FieldError message={showError("tags")} id="error-tags" />
              </label>
            </div>
          </div>
          {template && (
            <>
              <div className="editor-card">
                <div className="editor-card-head">
                  <span className="step-number">02</span>
                  <div>
                    <h2>{template.label} details</h2>
                    <p>Only fill in what applies to this review.</p>
                  </div>
                </div>
                <div className="field-grid">
                  {template.fields.map((f) => (
                    <label key={f.key}>
                      {f.label}
                      {f.key === "ownershipStatus" ? (
                        <select
                          value={form.details[f.key] || ""}
                          onChange={(e) => detail(f.key, e.target.value)}
                        >
                          <option value="">Select status</option>
                          {[
                            "Owned",
                            "Previously Owned",
                            "Borrowed / Tested",
                            "Store Demo",
                          ].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      ) : f.key === "priceRange" ? (
                        <select
                          value={form.details[f.key] || ""}
                          onChange={(e) => detail(f.key, e.target.value)}
                        >
                          <option value="">Select range</option>
                          {["$", "$$", "$$$", "$$$$"].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      ) : ["ingredients", "nutrition", "productsUsed"].includes(
                          f.key,
                        ) ? (
                        <textarea
                          rows="3"
                          value={form.details[f.key] || ""}
                          onChange={(e) => detail(f.key, e.target.value)}
                          aria-invalid={!!showError(`detail.${f.key}`)}
                          aria-describedby={
                            showError(`detail.${f.key}`)
                              ? `error-detail-${f.key}`
                              : undefined
                          }
                        />
                      ) : (
                        <input
                          value={form.details[f.key] || ""}
                          onChange={(e) => detail(f.key, e.target.value)}
                          aria-invalid={!!showError(`detail.${f.key}`)}
                          aria-describedby={
                            showError(`detail.${f.key}`)
                              ? `error-detail-${f.key}`
                              : undefined
                          }
                          type={
                            f.key.toLowerCase().includes("date")
                              ? "date"
                              : "text"
                          }
                          placeholder={f.label}
                        />
                      )}
                      <FieldError
                        message={showError(`detail.${f.key}`)}
                        id={`error-detail-${f.key}`}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <div className="editor-card">
                <div className="editor-card-head">
                  <span className="step-number">03</span>
                  <div>
                    <h2>Rate your experience</h2>
                    <p>Score each aspect from 0 to 10, including decimals.</p>
                  </div>
                </div>
                <div className="overall-control">
                  <div>
                    <strong>Overall rating</strong>
                    <small>
                      {form.overallMode === "CALCULATED"
                        ? "Averages the filled ratings below."
                        : "Set your own overall score."}
                    </small>
                  </div>
                  <select
                    value={form.overallMode}
                    onChange={(e) => field("overallMode", e.target.value)}
                  >
                    <option value="MANUAL">Manual</option>
                    <option value="CALCULATED">Calculated</option>
                  </select>
                  {form.overallMode === "MANUAL" && (
                    <input
                      aria-label="Overall score"
                      aria-invalid={!!showError("overallScore")}
                      aria-describedby={
                        showError("overallScore")
                          ? "error-overallScore"
                          : undefined
                      }
                      type="number"
                      min="0"
                      max="10"
                      step="0.1"
                      value={form.overallScore}
                      onChange={(e) => field("overallScore", e.target.value)}
                      placeholder="—"
                    />
                  )}
                </div>
                <FieldError
                  message={showError("overallScore")}
                  id="error-overallScore"
                />
                <div className="rating-editor-grid">
                  {template.ratings.map((x) => (
                    <label key={x.key}>
                      {x.label}
                      <div>
                        <input
                          aria-label={`${x.label} rating`}
                          aria-invalid={!!showError(`rating.${x.key}`)}
                          aria-describedby={
                            showError(`rating.${x.key}`)
                              ? `error-rating-${x.key}`
                              : undefined
                          }
                          type="number"
                          min="0"
                          max="10"
                          step="0.1"
                          value={ratingValue(x.key)}
                          onChange={(e) => rating(x.key, e.target.value)}
                          placeholder="—"
                        />
                        <span>/ 10</span>
                      </div>
                      <FieldError
                        message={showError(`rating.${x.key}`)}
                        id={`error-rating-${x.key}`}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <div className="editor-card">
                <div className="editor-card-head">
                  <span className="step-number">04</span>
                  <div>
                    <h2>The good & the tradeoffs</h2>
                    <p>Short, scannable points help readers decide.</p>
                  </div>
                </div>
                <div className="point-columns">
                  {["PRO", "CON"].map((type) => (
                    <div key={type}>
                      <h3>{type === "PRO" ? "Pros" : "Cons"}</h3>
                      {form.points.map(
                        (p, index) =>
                          p.type === type && (
                            <div className="point-input" key={index}>
                              <span>{type === "PRO" ? "+" : "−"}</span>
                              <input
                                value={p.text}
                                aria-invalid={!!showError(`point.${index}`)}
                                aria-describedby={
                                  showError(`point.${index}`)
                                    ? `error-point-${index}`
                                    : undefined
                                }
                                onChange={(e) =>
                                  field(
                                    "points",
                                    form.points.map((x, i) =>
                                      i === index
                                        ? { ...x, text: e.target.value }
                                        : x,
                                    ),
                                  )
                                }
                                placeholder={
                                  type === "PRO"
                                    ? "What worked well?"
                                    : "What could be better?"
                                }
                                maxLength="501"
                              />
                              <button
                                onClick={() =>
                                  field(
                                    "points",
                                    form.points.filter((_, i) => i !== index),
                                  )
                                }
                                aria-label="Remove point"
                              >
                                <Trash2 size={16} />
                              </button>
                              <FieldError
                                message={showError(`point.${index}`)}
                                id={`error-point-${index}`}
                              />
                            </div>
                          ),
                      )}
                      <button
                        className="text-button"
                        onClick={() => point(type)}
                      >
                        <Plus size={16} /> Add {type === "PRO" ? "pro" : "con"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="editor-card">
                <div className="editor-card-head">
                  <span className="step-number">05</span>
                  <div>
                    <h2>Tell the full story</h2>
                    <p>
                      Write in sections; empty ones stay off the published page.
                    </p>
                  </div>
                </div>
                <div className="section-editors">
                  <RichEditor
                    label="Full review"
                    value={form.body}
                    onChange={(v) => field("body", v)}
                  />
                  {template.sections.map((x) => (
                    <RichEditor
                      key={x.key}
                      label={x.label}
                      value={sectionValue(x.key)}
                      onChange={(v) => section(x.key, v)}
                    />
                  ))}
                </div>
              </div>
              {root === "RESTAURANT" && (
                <div className="editor-card">
                  <div className="editor-card-head">
                    <span className="step-number">06</span>
                    <div>
                      <h2>What you ordered</h2>
                      <p>Each dish gets its own details and rating.</p>
                    </div>
                  </div>
                  {form.dishes.map((d, index) => (
                    <div className="dish-edit" key={index}>
                      <input
                        placeholder="Dish name"
                        value={d.name || ""}
                        aria-label="Dish name"
                        aria-invalid={!!showError(`dish.${index}.name`)}
                        aria-describedby={
                          showError(`dish.${index}.name`)
                            ? `error-dish-${index}-name`
                            : undefined
                        }
                        onChange={(e) =>
                          field(
                            "dishes",
                            form.dishes.map((x, i) =>
                              i === index ? { ...x, name: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <input
                        placeholder="Price, e.g. 18 GEL"
                        value={d.price || ""}
                        aria-label="Dish price"
                        aria-invalid={!!showError(`dish.${index}.price`)}
                        aria-describedby={
                          showError(`dish.${index}.price`)
                            ? `error-dish-${index}-price`
                            : undefined
                        }
                        onChange={(e) =>
                          field(
                            "dishes",
                            form.dishes.map((x, i) =>
                              i === index ? { ...x, price: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <input
                        placeholder="Rating / 10"
                        aria-label="Dish rating"
                        aria-invalid={!!showError(`dish.${index}.score`)}
                        aria-describedby={
                          showError(`dish.${index}.score`)
                            ? `error-dish-${index}-score`
                            : undefined
                        }
                        type="number"
                        min="0"
                        max="10"
                        step="0.1"
                        value={d.score ?? ""}
                        onChange={(e) =>
                          field(
                            "dishes",
                            form.dishes.map((x, i) =>
                              i === index ? { ...x, score: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <input
                        placeholder="Comment"
                        value={d.comment || ""}
                        aria-label="Dish comment"
                        aria-invalid={!!showError(`dish.${index}.comment`)}
                        aria-describedby={
                          showError(`dish.${index}.comment`)
                            ? `error-dish-${index}-comment`
                            : undefined
                        }
                        onChange={(e) =>
                          field(
                            "dishes",
                            form.dishes.map((x, i) =>
                              i === index
                                ? { ...x, comment: e.target.value }
                                : x,
                            ),
                          )
                        }
                      />
                      <select
                        value={d.imageId || ""}
                        onChange={(e) =>
                          field(
                            "dishes",
                            form.dishes.map((x, i) =>
                              i === index
                                ? { ...x, imageId: e.target.value }
                                : x,
                            ),
                          )
                        }
                      >
                        <option value="">Dish image</option>
                        {images.map((img) => (
                          <option key={img.id} value={img.id}>
                            {img.original_filename}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() =>
                          field(
                            "dishes",
                            form.dishes.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <Trash2 size={17} />
                      </button>
                      <FieldError
                        message={showError(`dish.${index}.name`)}
                        id={`error-dish-${index}-name`}
                      />
                      <FieldError
                        message={showError(`dish.${index}.price`)}
                        id={`error-dish-${index}-price`}
                      />
                      <FieldError
                        message={showError(`dish.${index}.score`)}
                        id={`error-dish-${index}-score`}
                      />
                      <FieldError
                        message={showError(`dish.${index}.comment`)}
                        id={`error-dish-${index}-comment`}
                      />
                    </div>
                  ))}
                  <button
                    className="text-button"
                    onClick={() =>
                      field("dishes", [
                        ...form.dishes,
                        { name: "", price: "", score: "", comment: "" },
                      ])
                    }
                  >
                    <Plus size={16} /> Add dish
                  </button>
                </div>
              )}
              <div className="editor-card">
                <div className="editor-card-head">
                  <span className="step-number">
                    {root === "RESTAURANT" ? "07" : "06"}
                  </span>
                  <div>
                    <h2>Images & gallery</h2>
                    <p>
                      Upload JPEG, PNG, or WebP. Choose a cover after saving.
                    </p>
                  </div>
                </div>
                <div
                  className={`dropzone ${drag ? "dragging" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-label="Choose images to upload"
                  aria-invalid={!!(uploadError || showError("files"))}
                  aria-describedby={
                    uploadError || showError("files")
                      ? "error-files"
                      : undefined
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileInput.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    addFiles(e.dataTransfer.files);
                  }}
                  onClick={() => fileInput.current?.click()}
                >
                  <UploadCloud size={30} />
                  <strong>Drop images here or browse files</strong>
                  <span>Multiple images · up to {maxUploadSizeMb} MB each</span>
                  <input
                    ref={fileInput}
                    hidden
                    multiple
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>
                <FieldError
                  message={uploadError || showError("files")}
                  id="error-files"
                />
                {files.length > 0 && (
                  <div className="image-preview-grid">
                    {files.map((f, i) => (
                      <div key={`${f.name}-${i}`}>
                        <QueuedImage file={f} />
                        <button
                          onClick={() =>
                            setFiles(files.filter((_, n) => n !== i))
                          }
                          aria-label="Remove queued image"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {uploadProgress !== null && (
                  <div className="upload-progress">
                    <span style={{ width: `${uploadProgress}%` }} />
                    Uploading {uploadProgress}%
                  </div>
                )}
                {images.length > 0 && (
                  <div className="saved-images">
                    {images.map((img, i) => (
                      <div key={img.id}>
                        <img
                          src={img.thumbnail_url}
                          alt={img.original_filename}
                        />
                        <div className="image-buttons">
                          <button
                            onClick={() =>
                              imageAction(`/reviews/${id}/images/cover`, {
                                imageId: img.id,
                              })
                            }
                            disabled={img.is_cover}
                          >
                            {img.is_cover ? "Cover" : "Set cover"}
                          </button>
                          {root === "BRAND" && (
                            <button
                              onClick={async () => {
                                await imageAction(
                                  `/reviews/${id}/images/logo`,
                                  { imageId: img.id },
                                );
                                setLogoId(img.id);
                              }}
                              disabled={logoId === img.id}
                            >
                              {logoId === img.id ? "Logo" : "Set logo"}
                            </button>
                          )}
                          <button
                            onClick={() => moveImage(i, -1)}
                            disabled={i === 0}
                          >
                            ←
                          </button>
                          <button
                            onClick={() => moveImage(i, 1)}
                            disabled={i === images.length - 1}
                          >
                            →
                          </button>
                          <button onClick={() => removeImage(img.id)}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="editor-card">
                <div className="editor-card-head">
                  <span className="step-number">
                    {root === "RESTAURANT" ? "08" : "07"}
                  </span>
                  <div>
                    <h2>Connect the dots</h2>
                    <p>Link related reviews and add private notes.</p>
                  </div>
                </div>
                <label>
                  Related reviews
                  <select
                    multiple
                    size="5"
                    value={form.relatedIds}
                    onChange={(e) =>
                      field(
                        "relatedIds",
                        [...e.target.selectedOptions].map((x) => x.value),
                      )
                    }
                  >
                    {allReviews.data
                      ?.filter((x) => x.id !== id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                  </select>
                  <small>Hold Ctrl or Cmd to select multiple.</small>
                </label>
                <label className="notes-label">
                  Private notes
                  <textarea
                    rows="3"
                    value={form.notes}
                    onChange={(e) => field("notes", e.target.value)}
                    aria-invalid={!!showError("notes")}
                    aria-describedby={
                      showError("notes") ? "error-notes" : undefined
                    }
                    placeholder="Notes for yourself"
                  />
                  <FieldError message={showError("notes")} id="error-notes" />
                </label>
              </div>
            </>
          )}
        </div>
        <aside className="editor-aside">
          <div className="editor-publish">
            <span className="eyebrow">READY WHEN YOU ARE</span>
            <h3>Publish your review</h3>
            <p>
              Save a draft while you work, or publish when it is ready for
              readers.
            </p>
            <div className="publish-status">
              <span>Status</span>
              <strong className={`status status-${form.status.toLowerCase()}`}>
                {form.status}
              </strong>
            </div>
            <button
              className="button ghost wide"
              onClick={() => save("DRAFT")}
              disabled={saving}
            >
              <Save size={17} /> Save draft
            </button>
            <button
              className="button primary wide"
              onClick={() => save("PUBLISHED")}
              disabled={saving}
            >
              <Check size={17} /> {saving ? "Saving..." : "Publish review"}
            </button>
            {id && (
              <button
                className="text-button preview-button"
                onClick={() => save(form.status, true)}
                disabled={saving}
              >
                <Eye size={17} /> Save & preview
              </button>
            )}
            {id && form.status === "PUBLISHED" && (
              <button
                className="text-button"
                onClick={() => save("ARCHIVED")}
                disabled={saving}
              >
                <Archive size={17} /> Archive
              </button>
            )}
          </div>
          <div className="editor-tip">
            <span>✳</span>
            <strong>A little tip</strong>
            <p>
              You can leave any optional section blank. It will disappear from
              the public page automatically.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

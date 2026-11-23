export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    headers:
      options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" },
    ...options,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {}
  if (!response.ok)
    throw new Error(data?.error || `Request failed (${response.status})`);
  return data;
}
export const params = (obj) =>
  new URLSearchParams(
    Object.entries(obj).filter(
      ([, v]) => v !== "" && v !== null && v !== undefined,
    ),
  ).toString();
function uploadOne(id, file, onBytes) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(),
      form = new FormData();
    form.append("images", file);
    xhr.open("POST", `/api/reviews/${id}/images`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onBytes(Math.min(e.loaded, file.size));
    };
    xhr.onload = () => {
      let data;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data || []);
      const message =
        data?.error ||
        (xhr.status === 413
          ? "The image is larger than the server accepts."
          : `Upload failed (${xhr.status}).`);
      reject(new Error(`${file.name}: ${message}`));
    };
    xhr.onerror = () =>
      reject(new Error(`${file.name}: upload failed. Check your connection.`));
    xhr.send(form);
  });
}

/**
 * Uploads images one request per file. A single multi-file request could exceed the
 * proxy's body limit (e.g. four 27 MB photos > 100 MB) and made the API buffer every file
 * in memory at once. `onFileUploaded(file)` fires after each success so a caller can drop
 * it from its queue; if a later file fails, the earlier ones are not uploaded twice.
 */
export async function uploadImages(
  id,
  files,
  { onProgress, onFileUploaded } = {},
) {
  const total = files.reduce((sum, file) => sum + file.size, 0) || 1;
  let done = 0;
  const saved = [];
  for (const file of files) {
    saved.push(
      ...(await uploadOne(id, file, (bytes) =>
        onProgress?.(Math.round(((done + bytes) / total) * 100)),
      )),
    );
    done += file.size;
    onFileUploaded?.(file);
  }
  return saved;
}

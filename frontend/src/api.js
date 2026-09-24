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
export function uploadImages(id, files, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(),
      form = new FormData();
    files.forEach((file) => form.append("images", file));
    xhr.open("POST", `/api/reviews/${id}/images`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let data;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      xhr.status >= 200 && xhr.status < 300
        ? resolve(data)
        : reject(new Error(data?.error || "Upload failed."));
    };
    xhr.onerror = () =>
      reject(new Error("Upload failed. Check your connection."));
    xhr.send(form);
  });
}

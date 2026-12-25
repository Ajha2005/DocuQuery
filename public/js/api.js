// Calls to the DocuQuery API, which is served from the same address.

const JSON_HEADERS = { "Content-Type": "application/json" };
const BODY_LIMIT = 4.2 * 1024 * 1024; // Vercel rejects bodies over 4.5 MB

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function call(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new ApiError("Can’t reach the server. Check your connection and try again.", 0);
  }
  if (response.ok) return response.json();

  let detail = "";
  try {
    detail = (await response.json()).detail;
  } catch { /* not JSON, e.g. a gateway error page */ }
  if (typeof detail !== "string" || !detail) {
    detail = response.status === 504
      ? "That took too long, so the server stopped. A shorter document may work."
      : `The server had a problem (error ${response.status}). Try again in a moment.`;
  }
  throw new ApiError(detail, response.status);
}

/** Sends the PDF itself, or only its text when the file is too big to send. */
export async function addDocument(file, name, pageTexts) {
  let doc;
  if (file.size <= BODY_LIMIT) {
    const body = new FormData();
    body.append("file", file, name);
    doc = await call("/documents", { method: "POST", body });
  } else {
    const body = JSON.stringify({ filename: name, pages: pageTexts });
    if (new Blob([body]).size > BODY_LIMIT) {
      throw new ApiError("This PDF has more text than the server accepts at once. Try splitting it.", 413);
    }
    doc = await call("/documents/text", { method: "POST", headers: JSON_HEADERS, body });
  }

  // Only a server with a job queue answers before the document is ready.
  while (doc.status === "pending" || doc.status === "processing") {
    await new Promise(resolve => setTimeout(resolve, 1500));
    doc = await call(`/documents/${doc.id}`);
  }
  if (doc.status !== "ready") {
    throw new ApiError("The server couldn’t read this PDF.", 422);
  }
  return doc;
}

export function askDocument(id, question) {
  return call(`/documents/${id}/query`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ question }),
  });
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.statusCode = status;
  }
}

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function errorResponse(error) {
  const status = error.statusCode || 500;
  if (status >= 500) {
    console.error(error);
  }
  return json(
    { error: status === 500 ? 'Có lỗi server. Vui lòng thử lại.' : error.message },
    status,
  );
}

/** Enforces the real byte count, including requests without Content-Length. */
export async function readJson(request, maximum = 1024 * 1024) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request.body ?? []) {
    length += chunk.byteLength;
    if (length > maximum) {
      throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
    }
    chunks.push(chunk);
  }
  if (!length) {
    return {};
  }
  let value;
  try {
    value = JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new HttpError(400, 'JSON không hợp lệ.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'JSON không hợp lệ.');
  }
  return value;
}

/** 엔진 서버에 묻고 JSON으로 받아요. */
// biome-ignore lint/suspicious/noExplicitAny: 엔진마다 답의 모양이 달라요.
export async function http(method: string, url: string, body?: unknown): Promise<any> {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${url} ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

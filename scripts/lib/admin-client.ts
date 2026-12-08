// Calls the Worker's operator-only routes (`/api/admin/*`).
// Env: BASE_URL (default the local `pnpm preview`), ADMIN_JOBS_TOKEN.

export function adminTarget(): { baseUrl: string; token: string } {
  const token = process.env.ADMIN_JOBS_TOKEN;
  if (!token) throw new Error("Set ADMIN_JOBS_TOKEN (the Worker secret of the target).");
  return { baseUrl: process.env.BASE_URL ?? "http://localhost:8792", token };
}

export async function postAdmin(path: string, body: unknown): Promise<Response> {
  const { baseUrl, token } = adminTarget();
  return fetch(new URL(path, baseUrl), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

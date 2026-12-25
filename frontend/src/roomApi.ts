export const participantRoomUrl = (roomId: string) =>
  "/api/rooms/" + encodeURIComponent(roomId);
export const hostRoomUrl = (roomId: string) =>
  "/api/host/rooms/" + encodeURIComponent(roomId);

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let result = {} as T & { message?: string; error?: string };
  if (text) {
    try {
      result = JSON.parse(text) as T & { message?: string; error?: string };
    } catch {
      if (!response.ok) throw new Error(text || "Request failed");
      throw new Error("Unexpected non-JSON response");
    }
  }
  if (!response.ok)
    throw new Error(result.message || result.error || "Request failed");
  return result;
}

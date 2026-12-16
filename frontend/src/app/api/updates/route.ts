import { getUpdateStatus } from "@/lib/app-updates";

export async function GET() {
  try {
    return Response.json(await getUpdateStatus(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json(
      { detail: "Could not check for updates. Please try again later." },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60" } },
    );
  }
}
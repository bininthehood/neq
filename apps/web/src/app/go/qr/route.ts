/** GET /go/qr?s=<source> — App Store 캠페인 링크(pt·ct) QR SVG. 웹 'iPhone으로 받기' 배너용. */
import type { NextRequest } from "next/server";
import { toQR } from "toqr";
import { appStoreCampaignUrl, normalizeSource } from "@/lib/go-link";

export function GET(req: NextRequest) {
  const source = normalizeSource(req.nextUrl.searchParams.get("s"));
  const bits = toQR(appStoreCampaignUrl(source));
  const n = Math.sqrt(bits.length);
  let d = "";
  for (let i = 0; i < bits.length; i++) if (bits[i]) d += `M${(i % n) + 4} ${Math.floor(i / n) + 4}h1v1h-1z`;
  const size = n + 8; // 4모듈 quiet zone
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" }, // pt 교체 시 최대 1시간 옛 QR
  });
}

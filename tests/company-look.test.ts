import { describe, expect, it } from "vitest";
import { DEFAULT_SECTION_ORDER, docStyleOf, proposalPageOf, proofReady, trustReady, videoEmbedUrl } from "@/lib/company-look";

describe("company look settings", () => {
  it("fills defaults and drops bad values", () => {
    const s = docStyleOf({ font: "comic", logoSize: "large", quote: { columns: { tax: false } } });
    expect(s.font).toBe("default");
    expect(s.logoSize).toBe("large");
    expect(s.quote.columns).toEqual({ note: true, qty: true, price: true, subtotal: true, tax: false });
    expect(s.invoice.openInvoices).toBe(false);
    expect(docStyleOf(null).quote.signatureLine).toBe(true);
  });
  it("keeps the owner's section order and adds missing sections at the end", () => {
    const p = proposalPageOf({ order: ["video", "nope", "packages", "video"] });
    expect(p.order.slice(0, 2)).toEqual(["video", "packages"]);
    expect([...p.order].sort()).toEqual([...DEFAULT_SECTION_ORDER].sort());
    expect(p.trust).toHaveLength(3);
    expect(trustReady(p)).toBe(false);
    expect(proofReady(proposalPageOf({ proof: { projects: "500+", years: "12", rating: "4.9" } }))).toBe(true);
  });
  it("embeds only YouTube, Vimeo and Loom links", () => {
    expect(videoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbedUrl("https://vimeo.com/123456789")).toBe("https://player.vimeo.com/video/123456789");
    expect(videoEmbedUrl("http://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(videoEmbedUrl("https://evil.example/watch?v=x")).toBeNull();
  });
});

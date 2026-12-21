import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/help"],
        disallow: [
          "/dashboard",
          "/analytics",
          "/catalog",
          "/wms",
          "/inventory",
          "/reports",
          "/settings",
          "/team",
          "/login",
          "/billing",
          "/pos",
          "/v1/",
        ],
      },
    ],
    sitemap: "https://stockvera.dealnu.web.id/sitemap.xml",
  };
}

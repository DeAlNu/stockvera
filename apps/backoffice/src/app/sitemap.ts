import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    {
      url: "https://stockvera.dealnu.web.id/",
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://stockvera.dealnu.web.id/help",
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
  ];
}

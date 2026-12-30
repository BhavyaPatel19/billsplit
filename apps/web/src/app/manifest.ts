import type { MetadataRoute } from "next";

/** Lets phones install BillSplit to the home screen, where it opens full screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "BillSplit",
    short_name: "BillSplit",
    description:
      "Split bills with friends and roommates. Photograph a receipt, tap who had what, settle up.",
    // Signed-out visitors are sent on to /login.
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f4f1ea",
    theme_color: "#fffdf8",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // Edge-to-edge background, so Android can cut its own shape out of it.
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

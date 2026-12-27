/** @type {import('next').NextConfig} */
const nextConfig = {
  // The scaffold turned on Cache Components and partial prefetching. They add
  // rules (Suspense around dynamic data) that every page author would have to
  // learn, and our pages are plain client components, so they are left off.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

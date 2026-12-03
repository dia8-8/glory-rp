/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: '1mb' },
    // Don't reuse a page the browser loaded earlier when navigating with links: always get it fresh,
    // so new gallery pictures, updates, store items etc. show without a manual refresh.
    staleTimes: { dynamic: 0 },
  },
};
module.exports = nextConfig;

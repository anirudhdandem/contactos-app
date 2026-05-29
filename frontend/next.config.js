const path = require('path');

// Load the single root .env file. Next.js otherwise only reads .env files
// from the frontend/ directory; this ensures backend + frontend share one source.
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api',
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME || 'ContactOS',
  },
};

module.exports = nextConfig;

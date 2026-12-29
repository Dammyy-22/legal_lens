/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production'

const cspValue = [
    "default-src 'self'",
    isProd
        ? "script-src 'self' 'unsafe-inline'"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://api.fontshare.com",
    "img-src 'self' data: blob: https://images.unsplash.com",
    "font-src 'self' data: https://cdn.fontshare.com",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.ingest.sentry.io https://*.sentry.io",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
].join('; ')

const nextConfig = {
    poweredByHeader: false,
    reactStrictMode: true,
    turbopack: {
        root: __dirname,
    },
    images: {
        formats: ['image/avif', 'image/webp'],
        qualities: [75, 90],
        remotePatterns: [{
            protocol: 'https',
            hostname: 'images.unsplash.com',
        }],
    },
    env: {
        NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    },
    headers: async () => [
        {
            source: '/:path*',
            headers: [
                {
                    key: 'Content-Security-Policy',
                    value: cspValue,
                },
                {
                    key: 'X-Content-Type-Options',
                    value: 'nosniff',
                },
                {
                    key: 'X-Frame-Options',
                    value: 'DENY',
                },
                {
                    key: 'Referrer-Policy',
                    value: 'strict-origin-when-cross-origin',
                },
                {
                    key: 'Permissions-Policy',
                    value: 'camera=(), microphone=(self), geolocation=()',
                },
                ...(isProd ? [{
                    key: 'Strict-Transport-Security',
                    value: 'max-age=63072000; includeSubDomains',
                }] : []),
            ],
        },
        {
            source: '/dashboard/:path*',
            headers: [
                {
                    key: 'Cache-Control',
                    value: 'private, no-store, max-age=0',
                },
                {
                    key: 'Vary',
                    value: 'Cookie',
                },
            ],
        },
        {
            source: '/auth/:path*',
            headers: [
                {
                    key: 'Cache-Control',
                    value: 'private, no-store, max-age=0',
                },
                {
                    key: 'Vary',
                    value: 'Cookie',
                },
            ],
        },
    ],
}

module.exports = nextConfig

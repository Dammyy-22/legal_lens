/** @type {import('next').NextConfig} */
const nextConfig = {
    poweredByHeader: false,
    reactStrictMode: true,
    images: {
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
    headers: async() => [{
        source: '/:path*',
        headers: [{
                key: 'Content-Security-Policy',
                value: [
                    "default-src 'self'",
                    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
                    "style-src 'self' 'unsafe-inline' https://api.fontshare.com",
                    "img-src 'self' data: blob: https://images.unsplash.com",
                    "font-src 'self' data: https://cdn.fontshare.com",
                    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
                    "frame-ancestors 'none'",
                    "base-uri 'self'",
                    "form-action 'self'",
                ].join('; '),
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
                value: 'camera=(), microphone=(), geolocation=()',
            },
            ...(process.env.NODE_ENV === 'production' ? [{
                key: 'Strict-Transport-Security',
                value: 'max-age=31536000',
            }] : []),
        ],
    }, ],
}

module.exports = nextConfig

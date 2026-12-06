import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: true,
  workboxOptions: {
    disableDevLogs: true,
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // PDF reports (pdfmake → pdfkit) need plain Node require, not bundling
    serverComponentsExternalPackages: ['pdfmake', 'pdfkit'],
    outputFileTracingIncludes: {
      '/api/admin/reports/full': ['./node_modules/pdfkit/js/data/**'],
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'mtlgzeweanhdlscvjswx.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default withPWA(nextConfig);

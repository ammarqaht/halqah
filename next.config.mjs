/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  /* حسابات الطلاب صارت في مكان واحد: الإعدادات. الرابط القديم يبقى يعمل. */
  async redirects() {
    return [{ source: '/admin/students/accounts', destination: '/admin/settings?s=accounts', permanent: true }];
  },
};
export default nextConfig;

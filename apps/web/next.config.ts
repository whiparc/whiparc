import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // The Arena landing moved from /arena to the home page. Only the exact path
    // is matched: /arena/archive, /arena/challenges and /arena/profile are
    // still their own routes.
    return [{ source: "/arena", destination: "/", permanent: false }];
  },
};

export default nextConfig;

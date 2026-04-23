export { default } from "next-auth/middleware";

// Protect page routes at the edge; API routes enforce auth inside the handler via requireUser().
// After the product simplification, the only page routes are the mailbox and thread detail.
export const config = {
  matcher: ["/mailbox/:path*", "/threads/:path*"],
};

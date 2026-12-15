/** Production HTML may be embedded only by its own origin and the official CRM.
 * Existing CSP and X-Frame-Options restrictions are deliberately preserved.
 * Do not change other hosts (including Lovable preview), API responses or downloads.
 */
export function restrictProductionFraming(request: Request, response: Response): Response {
  if (new URL(request.url).origin !== "https://consultas.tvbancario.com.br" ||
      !(response.headers.get("content-type") ?? "").toLowerCase().includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.append("Content-Security-Policy", "frame-ancestors 'self' https://crm.tvbancario.com.br");
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

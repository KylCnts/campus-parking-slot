"""Security headers for responses Django serves (the API and, when enabled, the admin site).

The website itself is served by Vercel, whose headers are set in frontend/vercel.json.
"""

# The API returns data, never pages: nothing in a response may run, load or be framed.
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
ADMIN_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'"


class SecurityHeadersMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        admin = request.path.startswith("/admin/")
        response.headers.setdefault("Content-Security-Policy", ADMIN_CSP if admin else API_CSP)
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        if request.path.startswith("/api/"):
            # Account data, ID photos and tokens must not be kept by browsers or shared caches.
            response.headers.setdefault("Cache-Control", "no-store")
        return response

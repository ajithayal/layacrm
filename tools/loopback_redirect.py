"""Keep old laptop bookmarks working when the CRM runs on localhost port 80."""

from starlette.responses import RedirectResponse, Response


async def app(scope, receive, send):
    if scope["type"] != "http":
        return
    if scope["method"] not in ("GET", "HEAD"):
        response = Response(status_code=405, headers={"Allow": "GET, HEAD"})
    else:
        path = scope["raw_path"].decode("ascii")
        query = scope["query_string"].decode("ascii")
        # Always use the fixed loopback origin. Keep the route and query intact.
        destination = "http://localhost/" + path.lstrip("/")
        if query:
            destination += "?" + query
        response = RedirectResponse(destination, status_code=307)
    await response(scope, receive, send)
